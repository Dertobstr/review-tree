#!/usr/bin/env node
// Review tree: lists changed files and builds a self-contained HTML view
// from a classification file (review.json). Workflow in ../SKILL.md.
//
//   node review-tree.mjs list  [--base <ref>] [--worktree]
//   node review-tree.mjs build <review.json> [--out <file.html>] [--check] [--worktree] [--editor phpstorm|vscode|none] [--no-backgrounds] [--all-backgrounds]
//   node review-tree.mjs serve <review.json> [--port 4711] [options as for build]
//   node review-tree.mjs report <review.json>
//
// Working files live in the repository under .review-tree/<id>/ and are ignored
// locally via .git/info/exclude, without touching the project's .gitignore.

import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const TREE_LEVELS = ['root', 'trunk', 'branch', 'twig', 'leaf'];
const OFF_LEVELS = ['bird', 'cloud', 'flower'];
const MAX_DIFF_BYTES = 400_000;
const MAX_LINE_LENGTH = 1500;

const args = process.argv.slice(2);
const command = args.shift();

function option(name) {
    const index = args.indexOf(name);
    if (index === -1) {
        return undefined;
    }
    const value = args[index + 1];
    args.splice(index, 2);

    return value;
}

function flag(name) {
    const index = args.indexOf(name);
    if (index === -1) {
        return false;
    }
    args.splice(index, 1);

    return true;
}

function fail(message) {
    console.error(`Fehler: ${message}`);
    process.exit(1);
}

function git(gitArgs, { allowExitCode1 = false } = {}) {
    try {
        // Colour output from the user config would break parsing.
        return execFileSync('git', ['-c', 'color.ui=never', ...gitArgs], { encoding: 'utf8', maxBuffer: 512 * 1024 * 1024, cwd: repoRoot, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (error) {
        if (allowExitCode1 && error.status === 1) {
            return error.stdout;
        }
        fail(`git ${gitArgs.join(' ')}\n${error.stderr || error.message}`);
    }
}

let repoRoot = process.cwd();
repoRoot = git(['rev-parse', '--show-toplevel']).trim();

/** Adds .review-tree/ to the local ignore list unless it is already ignored. */
function ensureIgnored() {
    try {
        execFileSync('git', ['check-ignore', '-q', '.review-tree/x'], { cwd: repoRoot, stdio: 'ignore' });

        return;
    } catch {
        // not ignored yet
    }
    let excludePath = git(['rev-parse', '--git-path', 'info/exclude']).trim();
    if (!isAbsolute(excludePath)) {
        excludePath = join(repoRoot, excludePath);
    }
    mkdirSync(dirname(excludePath), { recursive: true });
    appendFileSync(excludePath, '\n# Review-Baum (Arbeitsdateien des review-tree-Skills)\n/.review-tree/\n');
}

/** Link template for "Im Editor öffnen"; {path} is the path from the repository root, {line} the line. */
function editorUrl(editor) {
    const distro = process.env.WSL_DISTRO_NAME;
    if (editor === 'vscode') {
        return distro ? `vscode://vscode-remote/wsl+${distro}${repoRoot}/{path}:{line}` : `vscode://file${repoRoot}/{path}:{line}`;
    }
    if (editor === 'phpstorm') {
        const root = distro ? `//wsl.localhost/${distro}${repoRoot}` : repoRoot;

        return `phpstorm://open?file=${root}/{path}&line={line}`;
    }

    return '';
}

function defaultBase() {
    for (const candidate of ['origin/develop', 'develop', 'origin/master', 'master', 'origin/main', 'main']) {
        try {
            execFileSync('git', ['rev-parse', '--verify', '-q', candidate], { cwd: repoRoot, stdio: 'ignore' });

            return candidate;
        } catch {
            // next candidate
        }
    }
    fail('Keine Vergleichsbasis gefunden. Mit --base <ref> angeben.');
}

/** Changed files between merge base and HEAD (or the working tree). */
function collectFiles(base, worktree) {
    const mergeBase = git(['merge-base', base, 'HEAD']).trim();
    const range = worktree ? [mergeBase] : [mergeBase, 'HEAD'];
    const files = new Map();

    const status = git(['diff', '--name-status', '-z', '-M', ...range]).split('\0');
    for (let i = 0; i < status.length - 1; i++) {
        const code = status[i][0];
        if (code === 'R' || code === 'C') {
            files.set(status[i + 2], { path: status[i + 2], oldPath: status[i + 1], status: code });
            i += 2;
        } else {
            files.set(status[i + 1], { path: status[i + 1], status: code });
            i += 1;
        }
    }

    const numstat = git(['diff', '--numstat', '-z', '-M', ...range]).split('\0');
    for (let i = 0; i < numstat.length - 1; i++) {
        // Split on the first two tabs only: file names may contain tabs themselves.
        const first = numstat[i].indexOf('\t');
        const second = numstat[i].indexOf('\t', first + 1);
        const [added, deleted, path] = [numstat[i].slice(0, first), numstat[i].slice(first + 1, second), numstat[i].slice(second + 1)];
        let target = path;
        if (path === '') {
            target = numstat[i + 2];
            i += 2;
        }
        const file = files.get(target);
        if (file) {
            file.binary = added === '-';
            file.added = file.binary ? 0 : Number(added);
            file.deleted = file.binary ? 0 : Number(deleted);
        }
    }

    if (worktree) {
        const untracked = git(['ls-files', '--others', '--exclude-standard', '-z']).split('\0').filter(Boolean);
        for (const path of untracked) {
            if (!isRegularFile(join(repoRoot, path))) {
                continue;
            }
            const content = readFileSync(join(repoRoot, path));
            const binary = content.includes(0);
            files.set(path, {
                path,
                status: 'A',
                untracked: true,
                binary,
                added: binary ? 0 : content.toString('utf8').split('\n').length,
                deleted: 0,
            });
        }
    }

    return { mergeBase, files: [...files.values()].sort((a, b) => a.path.localeCompare(b.path)) };
}

function globToRegExp(glob) {
    let pattern = '';
    for (let i = 0; i < glob.length; i++) {
        const char = glob[i];
        if (char === '*' && glob[i + 1] === '*') {
            if (glob[i + 2] === '/') {
                pattern += '(?:.*/)?';
                i += 2;
            } else {
                pattern += '.*';
                i += 1;
            }
        } else if (char === '*') {
            pattern += '[^/]*';
        } else if (char === '?') {
            pattern += '[^/]';
        } else {
            pattern += char.replace(/[.+^${}()|[\]\\]/g, '\\$&');
        }
    }

    return new RegExp(`^(?:.*/)?${pattern}$`);
}

/** Only regular files can be read: not symlinks to directories, submodules or broken links. */
function isRegularFile(path) {
    try {
        return statSync(path).isFile();
    } catch {
        return false;
    }
}

function isTest(path) {
    return /(^|\/)tests?\//i.test(path) || /Test\.php$/.test(path) || /\.(spec|test)\.[cm]?[jt]sx?$/.test(path);
}

function blobHashes(worktree, files) {
    const hashes = new Map();
    if (worktree) {
        for (const file of files) {
            if (file.status !== 'D' && existsSync(join(repoRoot, file.path))) {
                hashes.set(file.path, git(['hash-object', '-w', '--', file.path]).trim());
            }
        }

        return hashes;
    }
    for (const line of git(['ls-tree', '-r', '-z', 'HEAD']).split('\0')) {
        const tab = line.indexOf('\t');
        if (tab !== -1) {
            hashes.set(line.slice(tab + 1), line.slice(0, tab).split(' ')[2]);
        }
    }

    return hashes;
}

function fileDiff(file, mergeBase, worktree) {
    if (file.binary) {
        return { note: 'Binärdatei, kein Diff.' };
    }
    let diff;
    if (file.untracked) {
        diff = git(['diff', '--no-index', '--no-ext-diff', '--no-textconv', '-U4', '--', '/dev/null', file.path], { allowExitCode1: true });
    } else {
        const range = worktree ? [mergeBase] : [mergeBase, 'HEAD'];
        const paths = file.oldPath ? [file.oldPath, file.path] : [file.path];
        diff = git(['diff', '--no-ext-diff', '--no-textconv', '-U4', '-M', ...range, '--', ...paths]);
    }
    const start = diff.indexOf('\n@@');
    if (start === -1) {
        return { note: 'Kein inhaltlicher Diff (nur Umbenennung oder Dateirechte).' };
    }
    diff = diff.slice(start + 1);
    // When a file changes type (file <-> symlink) git yields two diffs: show only the first.
    const second = diff.indexOf('\ndiff --git ');
    if (second !== -1) {
        diff = diff.slice(0, second + 1);
    }
    if (diff.length > MAX_DIFF_BYTES) {
        return { note: 'Diff zu groß für die Ansicht. Bitte im Editor oder mit git diff prüfen.' };
    }
    if (diff.split('\n').some((line) => line.length > MAX_LINE_LENGTH)) {
        return { note: 'Datei enthält sehr lange Zeilen (vermutlich minifiziert oder generiert), kein Diff eingebettet.' };
    }

    return { diff };
}

/** Difference between the checked and the current version of a file, if git still knows both. */
function sinceDiff(oldHash, newHash) {
    if (!/^[0-9a-f]{40,64}$/.test(oldHash) || !/^[0-9a-f]{40,64}$/.test(newHash) || oldHash === newHash) {
        return null;
    }
    for (const hash of [oldHash, newHash]) {
        if (spawnSync('git', ['cat-file', '-e', hash], { cwd: repoRoot }).status !== 0) {
            return null;
        }
    }
    let diff = git(['diff', '--no-ext-diff', '--no-textconv', '-U4', oldHash, newHash], { allowExitCode1: true });
    const start = diff.indexOf('\n@@');
    if (start === -1) {
        return null;
    }
    diff = diff.slice(start + 1);

    return diff.length > MAX_DIFF_BYTES || diff.split('\n').some((line) => line.length > MAX_LINE_LENGTH) ? null : diff;
}

function readState(reviewPath) {
    const statePath = join(dirname(reviewPath), 'state.json');
    try {
        return existsSync(statePath) ? JSON.parse(readFileSync(statePath, 'utf8')) : null;
    } catch {
        return null;
    }
}

function commandList() {
    ensureIgnored();
    const base = option('--base') ?? defaultBase();
    const { mergeBase, files } = collectFiles(base, flag('--worktree'));
    console.log(`# Basis ${base} (${mergeBase.slice(0, 10)}), ${files.length} Dateien`);
    console.log('# Status\t+\t-\tPfad');
    for (const file of files) {
        const origin = file.oldPath ? `  (vorher ${file.oldPath})` : '';
        console.log(`${file.status}\t${file.binary ? 'bin' : file.added}\t${file.binary ? 'bin' : file.deleted}\t${file.path}${origin}`);
    }
}

function commandBuild() {
    const checkOnly = flag('--check');
    const worktreeFlag = flag('--worktree');
    const outOption = option('--out');
    const editor = option('--editor');
    const noBackgrounds = flag('--no-backgrounds');
    const allBackgrounds = flag('--all-backgrounds');
    ensureIgnored();
    const reviewPath = args[0] ? resolve(args[0]) : fail('Pfad zur review.json fehlt.');
    if (!existsSync(reviewPath)) {
        fail(`${reviewPath} nicht gefunden.`);
    }

    let review;
    try {
        review = JSON.parse(readFileSync(reviewPath, 'utf8'));
    } catch (error) {
        fail(`${reviewPath} ist kein gültiges JSON: ${error.message}`);
    }

    const worktree = worktreeFlag || review.worktree === true;
    const base = review.base ?? defaultBase();
    const { mergeBase, files } = collectFiles(base, worktree);
    const errors = [];
    const warnings = [];
    const state = readState(reviewPath);

    const entries = (review.entries ?? []).map((entry, index) => {
        const where = `Eintrag ${index + 1} (${entry.match ?? 'ohne match'})`;
        if (typeof entry.match !== 'string' || entry.match === '') {
            errors.push(`${where}: "match" fehlt.`);
        }
        if (![...TREE_LEVELS, ...OFF_LEVELS].includes(entry.level)) {
            errors.push(`${where}: "level" muss eines von ${[...TREE_LEVELS, ...OFF_LEVELS].join(', ')} sein.`);
        }
        if (TREE_LEVELS.includes(entry.level) && !entry.group) {
            errors.push(`${where}: Stufe "${entry.level}" braucht eine "group".`);
        }

        return {
            ...entry,
            index,
            wildcard: /[*?]/.test(entry.match ?? ''),
            regExp: globToRegExp(entry.match ?? ''),
            hits: 0,
        };
    });

    const groups = (review.groups ?? []).map((group) => (typeof group === 'string' ? { name: group } : group));
    // Subtopics are separate rules so files matched by globs also land on the right twig.
    const subRules = (review.subs ?? []).map((rule, index) => {
        if (typeof rule.match !== 'string' || rule.match === '' || typeof rule.sub !== 'string' || rule.sub === '') {
            errors.push(`Unterthema ${index + 1}: "match" und "sub" müssen gesetzt sein.`);
        }

        return { ...rule, regExp: globToRegExp(rule.match ?? ''), hits: 0 };
    });
    const hashes = blobHashes(worktree, files);
    if (files.length === 0) {
        fail(`Keine Änderungen gegenüber ${base}${worktree ? '' : ' (uncommittete Änderungen zählen nur mit --worktree)'}.`);
    }
    const unmatched = [];
    const out = [];

    for (const file of files) {
        const candidates = entries.filter((entry) => entry.regExp.test(file.path));
        for (const candidate of candidates) {
            candidate.matched = true;
        }
        const exact = candidates.filter((entry) => !entry.wildcard);
        const entry = (exact.length > 0 ? exact : candidates).at(-1);
        if (!entry) {
            unmatched.push(file.path);
            continue;
        }
        entry.hits++;

        const tree = TREE_LEVELS.includes(entry.level);
        const subRule = tree ? subRules.filter((rule) => rule.regExp.test(file.path)).at(-1) : null;
        if (subRule) {
            subRule.hits++;
        }
        if (tree && !groups.some((group) => group.name === entry.group)) {
            groups.push({ name: entry.group });
        }

        const fullPath = join(repoRoot, file.path);
        const lineCount = !file.binary && isRegularFile(fullPath) ? readFileSync(fullPath, 'utf8').replace(/\n$/, '').split('\n').length : 0;
        const checks = (entry.wildcard ? [] : entry.checks ?? []).map((check) => {
            const normalized = typeof check === 'string' ? { text: check } : { text: String(check.text ?? ''), line: check.line };
            if (normalized.line !== undefined && !(Number.isInteger(normalized.line) && normalized.line > 0)) {
                warnings.push(`${file.path}: Prüfpunkt hat keine gültige Zeilennummer (${JSON.stringify(normalized.line)}), sie wird ignoriert.`);
                delete normalized.line;
            }
            if (normalized.line && lineCount && normalized.line > lineCount) {
                warnings.push(`${file.path}: Prüfpunkt verweist auf Zeile ${normalized.line}, die Datei hat ${lineCount}.`);
            }

            return normalized;
        });
        // Checks of a glob apply to every matched file, but without line references.
        if (entry.wildcard) {
            for (const check of entry.checks ?? []) {
                checks.push({ text: typeof check === 'string' ? check : check.text });
            }
        }

        const item = {
            path: file.path,
            level: entry.level,
            group: tree ? entry.group : null,
            // A subtopic set directly on a single entry beats the glob rules.
            sub: tree ? (!entry.wildcard && entry.sub) || subRule?.sub || entry.sub || null : null,
            why: entry.why ?? '',
            checks,
            status: file.status,
            added: file.added ?? 0,
            deleted: file.deleted ?? 0,
            hash: hashes.get(file.path) ?? 'deleted',
            order: entry.index,
            test: isTest(file.path),
        };
        if (file.oldPath) {
            item.oldPath = file.oldPath;
        }
        if (!checkOnly) {
            Object.assign(item, entry.level === 'cloud' ? { note: 'Generierte Datei, kein Diff eingebettet.' } : fileDiff(file, mergeBase, worktree));
            // Changed since checked: include only the difference to the checked version (from state.json, see serve).
            const checked = state?.files?.[file.path]?.done;
            const since = item.diff && checked && checked !== item.hash ? sinceDiff(checked, item.hash) : null;
            if (since) {
                item.since = since;
                item.sinceFrom = checked;
            }
        }
        out.push(item);
    }

    for (const entry of entries) {
        if (entry.hits === 0) {
            warnings.push(entry.matched
                ? `Eintrag "${entry.match}" wird bei jeder Datei von einem anderen Eintrag überstimmt.`
                : `Eintrag "${entry.match}" trifft keine geänderte Datei.`);
        }
    }
    for (const rule of subRules) {
        if (rule.hits === 0) {
            warnings.push(`Unterthema "${rule.sub}" (${rule.match}) trifft keine Datei am Baum.`);
        }
    }
    if (unmatched.length > 0) {
        errors.push(`${unmatched.length} geänderte Dateien sind nicht eingeordnet:\n  ${unmatched.join('\n  ')}`);
    }

    for (const warning of warnings) {
        console.warn(`Hinweis: ${warning}`);
    }
    if (errors.length > 0) {
        fail(errors.join('\n'));
    }

    const counts = {};
    for (const item of out) {
        counts[item.level] = (counts[item.level] ?? 0) + 1;
    }
    const summary = [...TREE_LEVELS, ...OFF_LEVELS].map((level) => `${level} ${counts[level] ?? 0}`).join(', ');
    if (checkOnly) {
        console.log(`Einordnung vollständig: ${out.length} Dateien (${summary}).`);

        return;
    }

    const branch = git(['rev-parse', '--abbrev-ref', 'HEAD']).trim();
    const data = {
        id: review.id ?? branch,
        title: review.title ?? branch,
        subtitle: review.subtitle ?? '',
        branch,
        base,
        baseSha: mergeBase.slice(0, 10),
        headSha: git(['rev-parse', '--short=10', 'HEAD']).trim(),
        worktree,
        generated: new Date().toISOString(),
        repoRoot,
        editorUrl: editorUrl(editor ?? review.editor ?? 'phpstorm'),
        groups: groups.filter((group) => out.some((item) => item.group === group.name)),
        files: out,
    };

    const assets = join(dirname(fileURLToPath(import.meta.url)), '..', 'assets');
    const backgroundDir = join(assets, 'backgrounds');
    const mime = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
    let backgroundFiles = noBackgrounds || !existsSync(backgroundDir) ? [] : readdirSync(backgroundDir).filter((name) => mime[name.split('.').pop().toLowerCase()]).sort();
    if (!allBackgrounds) {
        // One day and one night image per review keeps the file small. The id decides which.
        const rank = (name) => createHash('sha1').update(data.id + name).digest('hex');
        const pick = (list) => list.sort((x, y) => rank(x).localeCompare(rank(y))).slice(0, 1);
        backgroundFiles = [...pick(backgroundFiles.filter((name) => !name.startsWith('nacht'))), ...pick(backgroundFiles.filter((name) => name.startsWith('nacht')))];
    }
    data.backgrounds = backgroundFiles.slice(0, 8).map((name) => ({
        name: name.replace(/\.[^.]+$/, ''),
        src: `data:${mime[name.split('.').pop().toLowerCase()]};base64,${readFileSync(join(backgroundDir, name)).toString('base64')}`,
    }));
    // Sprites (assets/sprites/<category>/*.png): a different subset per review keeps the file small.
    const spriteDir = join(assets, 'sprites');
    const spriteLimits = { animals: 10, sky: 6, flowers: 6, bugs: 4, buried: 8 };
    data.sprites = { animals: [], sky: [], flowers: [], bugs: [], buried: [] };
    if (!noBackgrounds && existsSync(spriteDir)) {
        for (const [dir, category, where] of [['animals-air', 'animals', 'low'], ['animals-ground', 'animals', 'ground'], ['animals-soil', 'animals', 'soil'], ['sky', 'sky'], ['flowers', 'flowers'], ['bugs', 'bugs'], ['soil', 'buried']]) {
            if (!existsSync(join(spriteDir, dir))) { continue; }
            for (const name of readdirSync(join(spriteDir, dir)).filter((file) => /\.(png|webp)$/i.test(file))) {
                data.sprites[category].push({ name: name.replace(/\.[^.]+$/, ''), where, file: join(spriteDir, dir, name) });
            }
        }
        for (const category of Object.keys(data.sprites)) {
            const rank = (sprite) => createHash('sha1').update(data.id + sprite.name).digest('hex');
            data.sprites[category] = data.sprites[category]
                .sort((a, b) => rank(a).localeCompare(rank(b)))
                .slice(0, spriteLimits[category])
                .map(({ name, where, file }) => ({ name, where, src: `data:image/${file.endsWith('webp') ? 'webp' : 'png'};base64,${readFileSync(file).toString('base64')}` }));
        }
    }
    const templatePath = join(assets, 'template.html');
    const template = readFileSync(templatePath, 'utf8');
    const marker = '<!--REVIEW_DATA-->';
    if (!template.includes(marker)) {
        fail(`Marker ${marker} fehlt in ${templatePath}.`);
    }
    const json = JSON.stringify(data)
        .replace(/</g, '\\u003c')
        .replace(/\u2028/g, '\\u2028')
        .replace(/\u2029/g, '\\u2029');
    const html = template.replace(marker, () => `<script id="review-data" type="application/json">${json}</script>`);

    const outPath = outOption ? resolve(outOption) : join(dirname(reviewPath), 'review-tree.html');
    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(outPath, html);
    console.log(`Review-Baum geschrieben: ${outPath}`);
    console.log(`${out.length} Dateien (${summary}), ${(html.length / 1024 / 1024).toFixed(1)} MB.`);
}

/** Local mode: serves the view and keeps checks, notes and findings in state.json next to review.json. */
function commandServe() {
    const port = Number(option('--port') ?? 4711);
    // Drop options that make no sense for the server; the rest go to build.
    option('--out');
    flag('--check');
    const valued = ['--editor', '--base'];
    const pathArg = args.find((arg, index) => !arg.startsWith('--') && !valued.includes(args[index - 1]));
    const reviewPath = pathArg ? resolve(pathArg) : fail('Pfad zur review.json fehlt.');
    if (!existsSync(reviewPath)) {
        fail(`${reviewPath} nicht gefunden.`);
    }
    ensureIgnored();
    const dir = dirname(reviewPath);
    const statePath = join(dir, 'state.json');
    const htmlPath = join(dir, 'review-tree.html');
    const script = fileURLToPath(import.meta.url);
    const build = () => spawnSync(process.execPath, [script, 'build', ...args], { cwd: process.cwd(), encoding: 'utf8' });
    const first = build();
    if (first.status !== 0) {
        fail(`Build fehlgeschlagen:\n${first.stderr || first.stdout}`);
    }

    const server = createServer((request, response) => {
        const send = (status, type, body) => {
            response.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
            response.end(body);
        };
        // Only local requests under a local host name: protects against foreign web pages (DNS rebinding).
        const host = (request.headers.host ?? '').replace(/:\d+$/, '');
        if (!['127.0.0.1', 'localhost'].includes(host)) {
            return send(403, 'text/plain; charset=utf-8', 'Nur lokal erreichbar.');
        }
        let path;
        try {
            path = new URL(request.url, 'http://localhost').pathname;
        } catch {
            return send(400, 'text/plain; charset=utf-8', 'Ungültige Anfrage.');
        }
        if (request.method === 'GET' && (path === '/' || path === '/index.html')) {
            // Rebuild on every load so new commits and the difference to the checked version show up at once.
            const result = build();
            if (result.status !== 0) {
                return send(500, 'text/plain; charset=utf-8', `Build fehlgeschlagen:\n${result.stderr || result.stdout}`);
            }

            return send(200, 'text/html; charset=utf-8', readFileSync(htmlPath));
        }
        if (request.method === 'GET' && path === '/state') {
            // 404 means no progress on disk yet. The view then asks before uploading its local cache.
            return existsSync(statePath) ? send(200, 'application/json', readFileSync(statePath)) : send(404, 'application/json', '{}');
        }
        if (request.method === 'PUT' && path === '/state') {
            // The custom header forces a CORS preflight for foreign pages, which is never answered here.
            if (request.headers['x-review-tree'] !== '1') {
                return send(403, 'text/plain; charset=utf-8', 'Header fehlt.');
            }
            const chunks = [];
            let size = 0;
            request.on('data', (chunk) => {
                size += chunk.length;
                if (size > 8 * 1024 * 1024) {
                    request.destroy();
                } else {
                    chunks.push(chunk);
                }
            });
            request.on('end', () => {
                try {
                    const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
                    const plain = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
                    if (!plain(parsed) || !plain(parsed.files)) {
                        throw new Error('unerwartete Form');
                    }
                    // Merge instead of overwrite: an old tab must not delete another tab's state.
                    const disk = readState(reviewPath);
                    const old = plain(disk) && plain(disk.files) ? disk : { files: {} };
                    const resetAt = Math.max(Number(parsed.resetAt) || 0, Number(old.resetAt) || 0);
                    const merged = { ...old, ...parsed, files: {} };
                    if (resetAt) {
                        merged.resetAt = resetAt;
                    }
                    for (const key of new Set([...Object.keys(old.files), ...Object.keys(parsed.files)])) {
                        const mine = parsed.files[key];
                        const theirs = old.files[key];
                        const pick = !plain(theirs) || (plain(mine) && (Number(mine.t) || 0) >= (Number(theirs.t) || 0)) ? mine : theirs;
                        if (plain(pick) && (Number(pick.t) || 0) >= resetAt) {
                            merged.files[key] = pick;
                        }
                    }
                    const body = `${JSON.stringify(merged, null, 2)}\n`;
                    writeFileSync(`${statePath}.tmp`, body);
                    renameSync(`${statePath}.tmp`, statePath);
                    send(200, 'application/json', body);
                } catch (error) {
                    send(400, 'text/plain; charset=utf-8', `Ungültiger Zustand: ${error.message}`);
                }
            });

            return undefined;
        }

        return send(404, 'text/plain; charset=utf-8', 'Nicht gefunden.');
    });
    let tries = 0;
    server.on('error', (error) => {
        if (error.code === 'EADDRINUSE' && tries++ < 20) {
            server.listen(port + tries, '127.0.0.1');
        } else {
            fail(error.message);
        }
    });
    server.on('listening', () => {
        console.log(`Review-Baum: http://localhost:${server.address().port}/`);
        console.log(`Fortschritt: ${statePath}`);
        console.log('Beenden mit Strg+C.');
    });
    server.listen(port, '127.0.0.1');
}

/** Findings and notes from state.json as Markdown, for working through them. */
function commandReport() {
    const reviewPath = args[0] ? resolve(args[0]) : fail('Pfad zur review.json fehlt.');
    const state = readState(reviewPath);
    if (!state?.files) {
        fail(`Kein Fortschritt gefunden (${join(dirname(reviewPath), 'state.json')}). Er entsteht im Modus "serve".`);
    }
    let review = {};
    try {
        review = JSON.parse(readFileSync(reviewPath, 'utf8'));
    } catch (error) {
        fail(`${reviewPath} ist kein gültiges JSON: ${error.message}`);
    }
    // Current file versions: needed to tell which checks are still valid.
    const worktree = review.worktree === true;
    const { files } = collectFiles(review.base ?? defaultBase(), worktree);
    const hashes = blobHashes(worktree, files);
    const current = new Map();
    for (const file of files) {
        current.set(file.path, file.path);
        if (file.oldPath && !current.has(file.oldPath)) {
            current.set(file.oldPath, file.path);
        }
    }

    const names = { block: 'Blocker', frage: 'Frage', klein: 'Kleinigkeit' };
    const order = ['block', 'frage', 'klein'];
    const found = [];
    const notes = [];
    const stale = [];
    const gone = [];
    let done = 0;
    for (const [statePath, entry] of Object.entries(state.files)) {
        const path = current.get(statePath);
        // After a rename the entry of the new path counts, if it already exists.
        if (path && path !== statePath && state.files[path]) {
            continue;
        }
        const hasContent = entry.done || entry.flag || (entry.note ?? '').trim() || (entry.findings ?? []).length;
        if (!path) {
            if (hasContent) {
                gone.push(statePath);
            }
            continue;
        }
        if (entry.done) {
            if (entry.done === (hashes.get(path) ?? 'deleted')) {
                done++;
            } else {
                stale.push(path);
            }
        }
        for (const finding of entry.findings ?? []) {
            found.push({ path, ...finding });
        }
        if ((entry.note ?? '').trim()) {
            notes.push(`- \`${path}\`${entry.flag ? ' [Befund]' : ''}: ${entry.note.trim().replace(/\n+/g, ' / ')}`);
        } else if (entry.flag) {
            notes.push(`- \`${path}\` [Befund ohne Notiz]`);
        }
    }
    found.sort((a, b) => order.indexOf(a.sev) - order.indexOf(b.sev) || a.path.localeCompare(b.path) || a.line - b.line);
    console.log(`# Review-Befunde\n\n${done} von ${files.length} Dateien abgehakt, ${stale.length} seit der Prüfung geändert, ${found.length} Befunde an Zeilen.\n`);
    console.log('## Befunde an Zeilen\n');
    console.log(found.length ? found.map((finding) => `- [${names[finding.sev] ?? finding.sev}] \`${finding.path}:${finding.line}\` ${finding.text}`).join('\n') : 'Keine.');
    console.log('\n## Notizen und markierte Dateien\n');
    console.log(notes.length ? notes.join('\n') : 'Keine.');
    if (stale.length) {
        console.log(`\n## Seit der Prüfung geändert (Häkchen gilt nicht mehr)\n\n${stale.map((path) => `- \`${path}\``).join('\n')}`);
    }
    if (gone.length) {
        console.log(`\n## Nicht mehr Teil des Reviews (Einträge bleiben in state.json)\n\n${gone.map((path) => `- \`${path}\``).join('\n')}`);
    }
}

if (command === 'list') {
    commandList();
} else if (command === 'build') {
    commandBuild();
} else if (command === 'serve') {
    commandServe();
} else if (command === 'report') {
    commandReport();
} else {
    console.log('Aufruf:\n  review-tree.mjs list  [--base <ref>] [--worktree]\n  review-tree.mjs build <review.json> [--out <datei.html>] [--check] [--worktree] [--editor phpstorm|vscode|none] [--no-backgrounds] [--all-backgrounds]\n  review-tree.mjs serve <review.json> [--port 4711]\n  review-tree.mjs report <review.json>');
    process.exit(command ? 1 : 0);
}
