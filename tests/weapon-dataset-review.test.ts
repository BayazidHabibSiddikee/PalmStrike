import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { renderReview } from '../scripts/render-weapon-dataset-review.mjs';

const png = Buffer.from([137,80,78,71,13,10,26,10,0]);
async function fixture() {
  const parent = await mkdtemp(join(tmpdir(), 'palm-review-'));
  const root = join(parent, 'dataset');
  await mkdir(root);
  const images = [];
  for (const [index, split] of ['train', 'validation', 'test'].entries()) {
    const path = `frame-${index}.png`;
    await writeFile(join(root, path), Buffer.concat([png, Buffer.from([index])]));
    images.push({ id: `frame-${index}`, path, split, sessionId: `session-${index}`, environmentId: `environment-${index}`,
      rights: { license: 'permitted', evidence: 'record', consent: true },
      objects: [
        { classId: 'chevalier_sword', x: .1, y: .2, width: .3, height: .4 },
        { classId: 'soulsucker_sword', x: .5, y: .2, width: .3, height: .4 },
      ] });
  }
  const manifestPath = join(root, 'manifest.json');
  await writeFile(manifestPath, JSON.stringify({ version: 'review-fixture', images }));
  return { parent, root, manifestPath };
}

test('dataset review renders validated local images and normalized box overlays', async () => {
  const f = await fixture();
  try {
    const output = await renderReview(f.manifestPath);
    const html = await readFile(output, 'utf8');
    assert.match(html, /frame-0\.png/);
    assert.match(html, /left:10%;top:20%;width:30%;height:40%/);
    assert.match(html, /chevalier_sword/);
    assert.match(html, /data-split="test"/);
    assert.match(html, /addEventListener\('change'/);
    assert.match(html, /default-src 'none'/);
    assert.doesNotMatch(html, /https?:\/\//);
  } finally { await rm(f.parent, { recursive: true, force: true }); }
});

test('dataset review refuses invalid datasets, outside paths and overwrites', async () => {
  const f = await fixture();
  try {
    const output = join(f.root, 'review.html');
    await renderReview(f.manifestPath, output);
    await assert.rejects(renderReview(f.manifestPath, output), /EEXIST/);
    await assert.rejects(renderReview(f.manifestPath, join(f.parent, 'outside.html')), /inside the dataset/);
    const manifest = JSON.parse(await readFile(f.manifestPath, 'utf8'));
    manifest.images[0].objects[0].width = 2;
    await writeFile(f.manifestPath, JSON.stringify(manifest));
    await assert.rejects(renderReview(f.manifestPath, join(f.root, 'invalid-review.html')), /Dataset validation failed/);
  } finally { await rm(f.parent, { recursive: true, force: true }); }
});
