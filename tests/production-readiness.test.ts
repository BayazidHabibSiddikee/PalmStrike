import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { productionReadiness } from '../server/productionReadiness.ts';

test('readiness rejects missing builds and incomplete local dependencies', t => {
  const root = mkdtempSync(join(tmpdir(), 'palmstrike-ready-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const put = (file: string, content = 'x') => {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), content);
  };
  assert.equal(productionReadiness(root), false);
  put('index.html', '<script src="/assets/main.js"></script><link href="/assets/main.css">');
  for (const file of ['assets/main.js', 'assets/main.css', 'mediapipe/hand_landmarker.task',
    'mediapipe/wasm/vision_wasm_internal.wasm', 'mediapipe/wasm/vision_wasm_internal.js',
    'fonts/space-grotesk-latin.woff2']) put(file);
  assert.equal(productionReadiness(root), true);
  rmSync(join(root, 'assets/main.css'));
  assert.equal(productionReadiness(root), false);
  put('index.html', '<script src="/assets/../../outside.js"></script>');
  assert.equal(productionReadiness(root), false);
});
