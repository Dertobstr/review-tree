// Runs the script against a throwaway git repository: `node --test`
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync, execFileSync } from 'node:child_process';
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
