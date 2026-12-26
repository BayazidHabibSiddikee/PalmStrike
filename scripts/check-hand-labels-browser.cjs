// Run with node --import tsx and Playwright/Chromium installed.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const { createServer } = require('node:http');
const { createReadStream } = require('node:fs');
const { resolve } = require('node:path');

const root = resolve(__dirname, '..');
const routes = new Map([
  ['/vision.mjs', ['node_modules/@mediapipe/tasks-vision/vision_bundle.mjs', 'text/javascript']],
  ['/model.task', ['public/mediapipe/hand_landmarker.task', 'application/octet-stream']],
  ...['vision_wasm_internal', 'vision_wasm_nosimd_internal'].flatMap(name => [
    ['/wasm/' + name + '.js', ['public/mediapipe/wasm/' + name + '.js', 'text/javascript']],
    ['/wasm/' + name + '.wasm', ['public/mediapipe/wasm/' + name + '.wasm', 'application/wasm']],
  ]),
  ...['left', 'right'].map(side => ['/' + side + '.jpg', ['tests/fixtures/hand-labels/' + side + '.jpg', 'image/jpeg']]),
]);

(async () => {
  const { assignAnatomicalHandSides } = await import('../src/input/handMapping.ts');
  const server = createServer((req, res) => {
    if (req.url === '/') { res.writeHead(200, { 'content-type': 'text/html' }); res.end('<!doctype html><title>Hand labels</title>'); return; }
    const route = routes.get(req.url);
    if (!route) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': route[1] });
    createReadStream(resolve(root, route[0])).pipe(res);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  let browser;
  try {
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH,
      args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
    const page = await browser.newPage();
    await page.goto('http://127.0.0.1:' + server.address().port);
    const results = await page.evaluate(async () => {
      const { HandLandmarker, FilesetResolver } = await import('/vision.mjs');
      const files = await FilesetResolver.forVisionTasks(location.origin + '/wasm');
      const model = await HandLandmarker.createFromOptions(files, {
        baseOptions: { modelAssetPath: location.origin + '/model.task', delegate: 'CPU' },
        runningMode: 'IMAGE', numHands: 2,
      });
      try {
        const results = [];
        for (const side of ['left', 'right']) {
          const image = new Image();
          image.src = '/' + side + '.jpg';
          await image.decode();
          const canvas = document.createElement('canvas');
          canvas.width = image.width;
          canvas.height = image.height;
          const context = canvas.getContext('2d');
          for (const mirrored of [false, true]) {
            context.setTransform(mirrored ? -1 : 1, 0, 0, 1, mirrored ? canvas.width : 0, 0);
            context.drawImage(image, 0, 0);
            const labels = model.detect(canvas).handedness.map(categories => categories[0]);
            results.push({ side, mirrored, labels });
          }
        }
        return results;
      } finally { model.close(); }
    });
    for (const result of results) {
      const expected = result.mirrored ? (result.side === 'left' ? 'right' : 'left') : result.side;
      const label = result.labels.find(label => label.categoryName.toLowerCase() === expected && label.score >= 0.55);
      assert.ok(label, JSON.stringify(result));
      assert.equal(assignAnatomicalHandSides([label.categoryName], [0.5], undefined, result.mirrored)[0], result.side);
    }
    console.log('Bundled MediaPipe model passed original and mirrored hand-label checks.');
  } finally {
    await browser?.close();
    await new Promise(resolve => server.close(resolve));
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
