import * as THREE from 'three';
import { cloudNoise } from './skyAtmosphere.ts';

let terrainPixels: Uint8Array | undefined;

/** Tileable surface detail for the land surrounding the arena. */
export function createTerrainDetail(): THREE.DataTexture {
  const size = 128;
  if (!terrainPixels) {
    const data = new Uint8Array(size * size * 4);
    let seed = 0x5b19a2;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        const grain = seed / 0x100000000;
        const broad = cloudNoise((x + 0.5) / size, (y + 0.5) / size);
        const value = Math.round(255 * (0.63 + broad * 0.34 + grain * 0.09));
        const i = (y * size + x) * 4;
        data[i] = data[i + 1] = data[i + 2] = value;
        data[i + 3] = 255;
      }
    }
    terrainPixels = data;
  }
  const data = terrainPixels.slice();
  const texture = new THREE.DataTexture(data, size, size);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(18, 18);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipMapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}
