/** Deterministic, multiscale color and height maps for the village sand floor. */
export function createSandSurface(size = 512): { color: Uint8ClampedArray<ArrayBuffer>; height: Uint8ClampedArray<ArrayBuffer> } {
  if (!Number.isInteger(size) || size < 16 || size > 1024) throw new RangeError('Invalid sand texture size');
  let seed = 0x51a7d;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const layers = [8, 32, 128].map(cells => {
    const values = Float32Array.from({ length: (cells + 1) ** 2 }, random);
    return { cells, values };
  });
  const sample = (layer: typeof layers[number], x: number, y: number) => {
    const gx = x * layer.cells / size, gy = y * layer.cells / size;
    const ix = Math.floor(gx), iy = Math.floor(gy), stride = layer.cells + 1;
    const smooth = (t: number) => t * t * (3 - 2 * t);
    const u = smooth(gx - ix), v = smooth(gy - iy);
    const a = layer.values[iy * stride + ix], b = layer.values[iy * stride + ix + 1];
    const c = layer.values[(iy + 1) * stride + ix], d = layer.values[(iy + 1) * stride + ix + 1];
    return (a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v;
  };
  const color = new Uint8ClampedArray(size * size * 4);
  const height = new Uint8ClampedArray(color.length);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const broad = sample(layers[0], x, y) - 0.5;
    const medium = sample(layers[1], x, y) - 0.5;
    const fine = sample(layers[2], x, y) - 0.5;
    const grain = random() - 0.5;
    const dx = x / size - 0.5, dy = y / size - 0.5;
    const radius = Math.hypot(dx, dy);
    // Shallow irregular grooves fade out near the painted perimeter.
    const fade = Math.max(0, Math.min(1, (0.41 - radius) * 28));
    const groove = Math.cos((radius + broad * 0.008) * Math.PI * 2 * 42) * fade;
    const tone = broad * 15 + medium * 11 + fine * 13 + grain * 18 + groove * 2.5;
    const i = (y * size + x) * 4;
    color[i] = 199 + tone;
    color[i + 1] = 171 + tone * 0.87;
    color[i + 2] = 132 + tone * 0.72;
    color[i + 3] = 255;
    const elevation = 128 + medium * 15 + fine * 20 + grain * 25 + groove * 9;
    height[i] = height[i + 1] = height[i + 2] = elevation;
    height[i + 3] = 255;
  }
  return { color, height };
}
