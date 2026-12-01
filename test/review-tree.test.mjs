// Runs the script against a throwaway git repository: `node --test`
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../skills/review-tree/scripts/review-tree.mjs', import.meta.url));

function makeRepo() {
    const dir = mkdtempSync(join(tmpdir(), 'review-tree-test-'));
    const git = (...args) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', ...args], { cwd: dir, stdio: 'pipe' });
    git('init', '-q', '-b', 'main');
    writeFileSync(join(dir, 'README.md'), 'base\n');
    git('add', '.');
    git('commit', '-q', '-m', 'base');
    git('checkout', '-q', '-b', 'feature');
    mkdirSync(join(dir, 'src'));
    writeFileSync(join(dir, 'src/price.js'), 'export const net = (gross) => gross / 1.19;\n');
    writeFileSync(join(dir, 'src/label.js'), 'export const label = "Preis";\n');
    git('add', '.');
    git('commit', '-q', '-m', 'feature');

    return dir;
}

function run(dir, ...args) {
    return spawnSync(process.execPath, [script, ...args], { cwd: dir, encoding: 'utf8' });
}

function writeReview(dir, entries) {
    const reviewDir = join(dir, '.review-tree', 'test');
    mkdirSync(reviewDir, { recursive: true });
    const path = join(reviewDir, 'review.json');
    writeFileSync(path, JSON.stringify({ id: 'test', title: 'Test', base: 'main', groups: [{ name: 'Preise' }], entries }));

    return path;
}

test('build --check reports unclassified files, build writes the HTML file', (t) => {
    const dir = makeRepo();
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const priceEntry = { match: 'src/price.js', level: 'root', group: 'Preise', why: 'Rechnet Preise um.', checks: [{ text: 'Steuersatz?', line: 1 }] };

    const partial = run(dir, 'build', writeReview(dir, [priceEntry]), '--check');
    assert.equal(partial.status, 1);
    assert.match(partial.stderr, /1 geänderte Dateien sind nicht eingeordnet/);
    assert.match(partial.stderr, /src\/label\.js/);
    assert.doesNotMatch(partial.stderr, /src\/price\.js/);

    const reviewPath = writeReview(dir, [priceEntry, { match: 'src/*.js', level: 'leaf', group: 'Preise', why: 'Text.' }]);
    const check = run(dir, 'build', reviewPath, '--check');
    assert.equal(check.status, 0, check.stderr);
    assert.match(check.stdout, /Einordnung vollständig: 2 Dateien/);

    const build = run(dir, 'build', reviewPath, '--no-backgrounds');
    assert.equal(build.status, 0, build.stderr);
    const htmlPath = join(dir, '.review-tree', 'test', 'review-tree.html');
    assert.ok(existsSync(htmlPath));
    const data = JSON.parse(readFileSync(htmlPath, 'utf8').match(/<script id="review-data" type="application\/json">(.*?)<\/script>/s)[1]);
    assert.deepEqual(data.files.map((file) => [file.path, file.level]), [['src/label.js', 'leaf'], ['src/price.js', 'root']]);
    assert.match(data.files[1].diff, /\+export const net/);
    assert.match(readFileSync(join(dir, '.git', 'info', 'exclude'), 'utf8'), /\/\.review-tree\//);
});

test('build stops when the branch has no changes', (t) => {
    const dir = makeRepo();
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    execFileSync('git', ['checkout', '-q', 'main'], { cwd: dir });

    const result = run(dir, 'build', writeReview(dir, []), '--check');
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Keine Änderungen gegenüber main/);
});

test('serve merges state from two tabs and report lists findings and stale checks', async (t) => {
    const dir = makeRepo();
    const reviewPath = writeReview(dir, [{ match: 'src/*.js', level: 'leaf', group: 'Preise', why: 'Text.' }]);
    const server = spawn(process.execPath, [script, 'serve', reviewPath, '--port', '0', '--no-backgrounds'], { cwd: dir });
    t.after(() => {
        server.kill();
        rmSync(dir, { recursive: true, force: true });
    });
    const url = await new Promise((resolveUrl, reject) => {
        let output = '';
        server.stdout.on('data', (chunk) => {
            output += chunk;
            const match = output.match(/http:\/\/localhost:\d+\//);
            if (match) {
                // Node 18 fetch tries ::1 for localhost only; the server listens on 127.0.0.1.
                resolveUrl(match[0].replace('localhost', '127.0.0.1'));
            }
        });
        server.on('exit', (code) => reject(new Error(`serve exited with ${code}`)));
    });

    const page = await fetch(url);
    assert.equal(page.status, 200);
    const files = JSON.parse((await page.text()).match(/<script id="review-data" type="application\/json">(.*?)<\/script>/s)[1]).files;
    const hashOf = (path) => files.find((file) => file.path === path).hash;

    const put = (body, headers = { 'x-review-tree': '1' }) => fetch(`${url}state`, { method: 'PUT', headers, body: JSON.stringify(body) });
    assert.equal((await put({ files: {} }, {})).status, 403, 'PUT without the custom header must be refused');
    // Tab A checks label.js, tab B (older view) reports a finding on price.js without knowing A's check.
    await put({ files: { 'src/label.js': { done: hashOf('src/label.js'), t: 2 } } });
    await put({ files: { 'src/price.js': { done: 'outdated-hash', t: 3, findings: [{ line: 1, sev: 'block', text: 'Steuersatz falsch' }] } } });
    const state = await (await fetch(`${url}state`)).json();
    assert.deepEqual(Object.keys(state.files).sort(), ['src/label.js', 'src/price.js']);

    const report = run(dir, 'report', reviewPath);
    assert.equal(report.status, 0, report.stderr);
    assert.match(report.stdout, /1 von 2 Dateien abgehakt, 1 seit der Prüfung geändert, 1 Befunde/);
    assert.match(report.stdout, /\[Blocker\] `src\/price\.js:1` Steuersatz falsch/);
});
