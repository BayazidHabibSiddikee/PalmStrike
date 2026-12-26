import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { checkReleaseAssets } from '../scripts/check-release-assets.mjs';

test('release inventory detects changed, missing, unlisted and pending assets', () => {
  const root = mkdtempSync(join(tmpdir(), 'palmstrike-assets-'));
  try {
    const source = join(root, 'public');
    const dist = join(root, 'dist');
    mkdirSync(source); mkdirSync(dist);
    writeFileSync(join(source, 'a.txt'), 'hello');
    writeFileSync(join(dist, 'a.txt'), 'hello');
    const sha256 = createHash('sha256').update('hello').digest('hex');
    const manifest = { assets: { 'a.txt': { sha256, status: 'pending', evidence: 'Review required' } } };
    assert.deepEqual(checkReleaseAssets(source, manifest, dist), { errors: [], pending: ['a.txt'] });
    writeFileSync(join(source, 'a.txt'), 'changed');
    writeFileSync(join(source, 'new.txt'), 'new');
    const result = checkReleaseAssets(source, manifest, dist);
    assert.ok(result.errors.includes('Changed asset: a.txt'));
    assert.ok(result.errors.includes('Unlisted asset: new.txt'));
    assert.ok(result.errors.includes('Missing or changed in build: a.txt'));
    rmSync(join(source, 'a.txt'));
    assert.ok(checkReleaseAssets(source, manifest).errors.includes('Missing asset: a.txt'));
    symlinkSync(join(dist, 'a.txt'), join(source, 'link'));
    assert.throws(() => checkReleaseAssets(source, manifest), /Symbolic links/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
