import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { stageRelease } from '../scripts/stage-release.mjs';

test('staging copies reviewed and generated files while excluding pending assets', () => {
  const root = mkdtempSync(join(tmpdir(), 'palmstrike-stage-'));
  try {
    for (const dir of ['public', 'dist', 'dist/assets', 'docs']) mkdirSync(join(root, dir));
    const hash = (value: string) => createHash('sha256').update(value).digest('hex');
    for (const dir of ['public', 'dist']) {
      writeFileSync(join(root, dir, 'approved.txt'), 'approved');
      writeFileSync(join(root, dir, 'pending.txt'), 'pending');
    }
    writeFileSync(join(root, 'dist/index.html'), '<html></html>');
    writeFileSync(join(root, 'dist/assets/app.js'), 'app');
    writeFileSync(join(root, 'docs/release-assets.json'), JSON.stringify({ assets: {
      'approved.txt': { sha256: hash('approved'), status: 'documented', evidence: 'grant' },
      'pending.txt': { sha256: hash('pending'), status: 'pending', evidence: 'review' },
    } }));
    const out = join(root, 'release');
    assert.equal(stageRelease(root, out).excluded, 1);
    if (process.platform !== 'win32') assert.equal(statSync(out).mode & 0o777, 0o755);
    assert.equal(readFileSync(join(out, 'approved.txt'), 'utf8'), 'approved');
    assert.equal(readFileSync(join(out, 'assets/app.js'), 'utf8'), 'app');
    assert.equal(existsSync(join(out, 'pending.txt')), false);
    assert.deepEqual(JSON.parse(readFileSync(join(out, 'release-availability.json'), 'utf8')).excluded, ['pending.txt']);
    assert.throws(() => stageRelease(root, out), /already exists/);
    writeFileSync(join(root, 'dist/unexpected.txt'), 'unexpected');
    assert.throws(() => stageRelease(root, join(root, 'failed')), /Unexpected build file/);
    assert.equal(existsSync(join(root, 'failed')), false);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
