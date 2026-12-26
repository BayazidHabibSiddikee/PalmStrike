import * as THREE from 'three';

const smooth = (t: number): number => t * t * (3 - 2 * t);

function lattice(x: number, y: number, period: number): number {
  const wrap = (n: number) => ((n % period) + period) % period;
  let h = Math.imul(wrap(x) + 19, 0x45d9f3b) ^ Math.imul(wrap(y) + 71, 0x27d4eb2d);
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  return ((h ^ (h >>> 16)) >>> 0) / 0xffffffff;
}

/** Periodic value noise keeps the cloud field continuous across texture edges. */
export function cloudNoise(u: number, v: number): number {
  let result = 0;
  let weight = 0.55;
  for (let period = 4; period <= 32; period *= 2) {
    const x = u * period, y = v * period;
    const ix = Math.floor(x), iy = Math.floor(y);
    const fx = smooth(x - ix), fy = smooth(y - iy);
    const a = lattice(ix, iy, period) * (1 - fx) + lattice(ix + 1, iy, period) * fx;
    const b = lattice(ix, iy + 1, period) * (1 - fx) + lattice(ix + 1, iy + 1, period) * fx;
    result += (a * (1 - fy) + b * fy) * weight;
    weight *= 0.5;
  }
  return result / (0.55 * (1 + 0.5 + 0.25 + 0.125));
}

let cloudPixels: Uint8Array | undefined;

/** Bake once per session so the sky needs only two texture samples per pixel. */
export function createCloudTexture(): THREE.DataTexture {
  const size = 128;
  if (!cloudPixels) {
    const pixels = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const i = (y * size + x) * 4;
        const value = Math.round(cloudNoise((x + 0.5) / size, (y + 0.5) / size) * 255);
        pixels[i] = pixels[i + 1] = pixels[i + 2] = value;
        pixels[i + 3] = 255;
      }
    }
    cloudPixels = pixels;
  }
  const pixels = cloudPixels.slice();
  const texture = new THREE.DataTexture(pixels, size, size);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}
