import { performance } from 'node:perf_hooks';
import { MarkerDetector } from '../src/input/weaponMarker.ts';

const width = 320, height = 240;
function frame(markers) {
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < rgba.length; i += 4) rgba[i] = rgba[i + 1] = rgba[i + 2] = 220, rgba[i + 3] = 255;
  for (const { cx, id, turn } of markers) {
    for (let y = Math.max(0, 120 - 44); y < Math.min(height, 120 + 44); y++) {
      for (let x = Math.max(0, cx - 44); x < Math.min(width, cx + 44); x++) {
        const radius = Math.hypot(x - cx, y - 120);
        if (radius >= 44) continue;
        const dark = Math.floor(radius / 11) % 2 === 1;
        const i = (y * width + x) * 4;
        rgba[i] = rgba[i + 1] = rgba[i + 2] = dark ? 28 : 220;
      }
    }
    const dots = id === 'chevalier_sword' ? [[0, -29, 1], [10, -27, 1], [20, -20, 1]]
      : [[0, -29, 1], [10, -27, 0], [20, -20, 1]];
    for (const [dx, dy, dark] of dots) {
      const x = cx + Math.round(dx * Math.cos(turn) - dy * Math.sin(turn));
      const y = 120 + Math.round(dx * Math.sin(turn) + dy * Math.cos(turn));
      for (let py = y - 2; py <= y + 2; py++) for (let px = x - 2; px <= x + 2; px++) {
        if ((px - x) ** 2 + (py - y) ** 2 > 4) continue;
        const i = (py * width + px) * 4;
        rgba[i] = rgba[i + 1] = rgba[i + 2] = dark ? 28 : 220;
      }
    }
  }
  return rgba;
}

function benchmark(label, rgba, detect) {
  const detector = new MarkerDetector();
  for (let i = 0; i < 5; i++) detect(detector, rgba);
  const samples = [];
  for (let i = 0; i < 50; i++) {
    const start = performance.now();
    detect(detector, rgba);
    samples.push(performance.now() - start);
  }
  samples.sort((a, b) => a - b);
  return { scenario: label, medianMs: +samples[25].toFixed(3), p95Ms: +samples[47].toFixed(3),
    detections: detector.metrics.detections };
}

const single = frame([{ cx: 160, id: 'chevalier_sword', turn: 0 }]);
const dual = frame([
  { cx: 80, id: 'chevalier_sword', turn: 0 },
  { cx: 240, id: 'soulsucker_sword', turn: Math.PI / 2 },
]);
const results = [
  benchmark('one coded marker', single, (detector, rgba) => detector.detect(rgba)),
  benchmark('two coded markers', dual, (detector, rgba) => detector.detectAll(rgba, 2)),
];
console.log(JSON.stringify({ width, height, iterations: 50, targetFpsBudgetMs: 1000 / 60,
  note: 'Synthetic CPU timings only; excludes capture, browser scheduling and rendering.', results }, null, 2));
