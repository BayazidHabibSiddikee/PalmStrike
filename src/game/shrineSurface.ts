/** Color and shallow relief for the Sky Shrine's cut stone and inlaid rim. */
export function createShrineSurface(size = 512): { color: Uint8ClampedArray<ArrayBuffer>; height: Uint8ClampedArray<ArrayBuffer> } {
  if (!Number.isInteger(size) || size < 32 || size > 1024) throw new RangeError('Invalid shrine texture size');
  const color = new Uint8ClampedArray(size * size * 4);
  const height = new Uint8ClampedArray(color.length);
  let seed = 0x5a7e;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const tileTints = Array.from({ length: 256 }, () => (random() - 0.5) * 10);
  const line = (distance: number, width: number) => Math.max(0, 1 - distance / width);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = (x + 0.5) / size, v = (y + 0.5) / size;
    const dx = u - 0.5, dy = v - 0.5;
    const radius = Math.hypot(dx, dy);
    const row = Math.floor(v * 12);
    const tx = u * 12 + (row % 2) * 0.5;
    const fx = tx - Math.floor(tx), fy = v * 12 - row;
    const seam = Math.max(line(Math.min(fx, 1 - fx) / 12, 0.0018), line(Math.min(fy, 1 - fy) / 12, 0.0018));
    const tint = tileTints[(row * 13 + Math.floor(tx)) % tileTints.length];
    const grain = random() - 0.5;
    const flow = u * 32 + v * 19 + 2.1 * Math.sin(v * 13 + u * 8) + 0.7 * Math.sin(u * 27 - v * 17);
    const vein = Math.pow(Math.max(0, Math.cos(flow)), 24);
    const cloud = Math.sin(u * 17 + v * 9) * Math.cos(v * 21 - u * 6);
    let tone = tint + cloud * 4 + grain * 5 - vein * 9 - seam * 29;
    let r = 194 + tone, g = 205 + tone, b = 202 + tone;
    let relief = 135 + grain * 7 - vein * 3 - seam * 36;
    const ring = Math.min(Math.abs(radius - 0.407), Math.abs(radius - 0.448));
    const angle = Math.atan2(dy, dx);
    const segment = Math.abs(Math.sin(angle * 24));
    if (radius > 0.407 && radius < 0.448) {
      const join = Math.max(0, 1 - segment * 15);
      r = 75 + tone * 0.5 - join * 15;
      g = 133 + tone * 0.5 - join * 15;
      b = 128 + tone * 0.5 - join * 15;
      relief -= join * 20;
    }
    const edge = line(ring, 0.0025);
    if (edge > 0) {
      r = r * (1 - edge) + 190 * edge;
      g = g * (1 - edge) + 164 * edge;
      b = b * (1 - edge) + 105 * edge;
      relief += edge * 12;
    }
    const i = (y * size + x) * 4;
    color[i] = r; color[i + 1] = g; color[i + 2] = b; color[i + 3] = 255;
    height[i] = height[i + 1] = height[i + 2] = relief; height[i + 3] = 255;
  }
  return { color, height };
}
