import { performance } from 'node:perf_hooks';
import { MarkerDetector } from '../src/input/weaponMarker.ts';

const width = 320, height = 240;
const rgba = new Uint8ClampedArray(width * height * 4);
for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
  const radius = Math.hypot(x - 160, y - 120);
  const dark = radius < 44 && Math.floor(radius / 11) % 2 === 1;
  const i = (y * width + x) * 4;
  rgba[i] = rgba[i + 1] = rgba[i + 2] = dark ? 28 : 220;
  rgba[i + 3] = 255;
}
const detector = new MarkerDetector();
for (let i = 0; i < 5; i++) detector.detect(rgba);
const samples = [];
for (let i = 0; i < 50; i++) {
  const start = performance.now();
  detector.detect(rgba);
  samples.push(performance.now() - start);
}
samples.sort((a, b) => a - b);
console.log(JSON.stringify({ width, height, iterations: samples.length,
  medianMs: +samples[25].toFixed(3), p95Ms: +samples[47].toFixed(3),
  targetFpsBudgetMs: 1000 / 60, marker: 'single synthetic ring' }, null, 2));
