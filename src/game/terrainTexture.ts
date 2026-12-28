/** Original, periodic terrain detail. Deterministic and no external assets. */
export interface TerrainDetailPixels {
  color: Uint8Array;
  relief: Uint8Array;
}
const smooth = (x: number) => x * x * (3 - 2 * x);

function lattice(x: number, y: number, period: number, seed: number): number {
  const wx = ((x % period) + period) % period;
  const wy = ((y % period) + period) % period;
  let n = (Math.imul(wx + seed, 374761393) + Math.imul(wy + seed * 7, 668265263)) | 0;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}
function valueNoise(u: number, v: number, period: number, seed: number): number {
  const x = u * period, y = v * period;
  const ix = Math.floor(x), iy = Math.floor(y);
  const tx = smooth(x - ix), ty = smooth(y - iy);
  const a = lattice(ix, iy, period, seed), b = lattice(ix + 1, iy, period, seed);
  const c = lattice(ix, iy + 1, period, seed), d = lattice(ix + 1, iy + 1, period, seed);
  return (a + (b - a) * tx) * (1 - ty) + (c + (d - c) * tx) * ty;
}

export function terrainDetailPixels(size = 256, seed = 71): TerrainDetailPixels {
  if (!Number.isInteger(size) || size < 16 || size > 512) throw new RangeError('Unsupported terrain texture size');
  const color = new Uint8Array(size * size * 4), relief = new Uint8Array(color.length);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size, v = y / size;
    const large = valueNoise(u,v,4,seed), medium=valueNoise(u,v,12,seed+1);
    const grain=valueNoise(u,v,48,seed+2);
    const density=large*.48+medium*.34+grain*.18;
    const tint=Math.round(191+64*density);
    const h=Math.round(60+191*(medium*.55+grain*.45));
    const i=(y*size+x)*4;
    color[i]=color[i+1]=color[i+2]=tint;
    relief[i]=relief[i+1]=relief[i+2]=h;
    color[i+3]=relief[i+3]=255;
  }
  return {color,relief};
}
