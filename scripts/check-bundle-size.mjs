import { readdir, readFile, stat } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { join } from 'node:path';

const assetsDir = join(process.cwd(), process.argv.includes('--static-beta')?'dist-static-beta':process.argv.includes('--rehearsal')?'dist-rehearsal':'dist', 'assets');
const files = await readdir(assetsDir);

function requiredChunk(pattern, label) {
  const matches = files.filter((file) => pattern.test(file));
  if (matches.length !== 1) {
    throw new Error(`Expected exactly one ${label} chunk; found ${matches.length}.`);
  }
  return matches[0];
}

async function measure(file) {
  const path = join(assetsDir, file);
  const [content, info] = await Promise.all([readFile(path), stat(path)]);
  return {
    file,
    bytes: info.size,
    gzipBytes: gzipSync(content).byteLength,
  };
}

function kb(bytes) {
  return (bytes / 1024).toFixed(1);
}

const entryName = requiredChunk(/^index-.*[.]js$/, 'application entry');
const engineName = requiredChunk(/^engine-vendor-.*[.]js$/, '3D engine vendor');
requiredChunk(/^gestureEngine-.*[.]js$/, 'deferred gesture engine');
const hudName = requiredChunk(/^game-hud-.*[.]js$/, 'game HUD');
const arenaBudgetName = requiredChunk(/^arena-camera-budget-.*[.]js$/, 'arena camera budget');
const handWorkerName = requiredChunk(/^handTracking[.]worker-.*[.]js$/, 'deferred hand-tracking worker');
requiredChunk(/^vrmAvatar-.*[.]js$/, 'deferred VRM avatar');

const [entry, engine, handWorker, arenaBudget, hud] = await Promise.all([measure(entryName), measure(engineName), measure(handWorkerName), measure(arenaBudgetName), measure(hudName)]);

const limits = [
  { item: hud, maxBytes: 256 * 1024, maxGzipBytes: 80 * 1024, label: 'game HUD' },
  { item: entry, maxBytes: 500 * 1024, maxGzipBytes: 150 * 1024, label: 'application entry' },
  { item: arenaBudget, maxBytes: 16 * 1024, maxGzipBytes: 8 * 1024, label: 'arena camera budget' },
  { item: handWorker, maxBytes: 256 * 1024, maxGzipBytes: 80 * 1024, label: 'hand-tracking worker' },
  { item: engine, maxBytes: 3 * 1024 * 1024, maxGzipBytes: 900 * 1024, label: '3D engine vendor' },
];

for (const { item, maxBytes, maxGzipBytes, label } of limits) {
  if (item.bytes > maxBytes || item.gzipBytes > maxGzipBytes) {
    throw new Error(
      `${label} exceeds its budget: ${kb(item.bytes)} KB / ${kb(item.gzipBytes)} KB gzip.`,
    );
  }
}

console.log(
  `PalmStrike bundle budget OK — entry: ${kb(entry.bytes)} KB (${kb(entry.gzipBytes)} KB gzip); ` +
  `3D engine: ${kb(engine.bytes)} KB (${kb(engine.gzipBytes)} KB gzip). ` +
  'Gesture tracking and VRM remain separate deferred chunks.',
);
