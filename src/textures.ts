import * as THREE from 'three';
import { terrainDetailPixels } from './game/terrainTexture.ts';

export interface ProceduralTextureSet {
  outerTerrainMap: THREE.DataTexture;
  outerTerrainBump: THREE.DataTexture;
  villageFloorMap: THREE.CanvasTexture;
  villageFloorBump: THREE.CanvasTexture;
  dojoFloorMap: THREE.CanvasTexture;
  dojoFloorBump: THREE.CanvasTexture;
  darkFloorMap: THREE.CanvasTexture;
  darkFloorBump: THREE.CanvasTexture;
  fabricBump: THREE.CanvasTexture;
  woodMap: THREE.CanvasTexture;
  woodBump: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;
  dispose: () => void;
}

function makeCanvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function configureTexture(
  canvas: HTMLCanvasElement,
  isColor: boolean,
  anisotropy: number,
  repeatX = 1,
  repeatY = 1,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function createProceduralTextures(maxAnisotropy: number): ProceduralTextureSet {
  const aniso = Math.max(1, Math.min(8, maxAnisotropy || 4));
  const rand = seededRand(20261219);

  // 1. Village packed earth ring + bump
  const [vColC, vCol] = makeCanvas(512);
  const [vBmpC, vBmp] = makeCanvas(512);
  vCol.fillStyle = '#c59c6c';
  vCol.fillRect(0, 0, 512, 512);
  vBmp.fillStyle = '#808080';
  vBmp.fillRect(0, 0, 512, 512);

  for (let i = 0; i < 4800; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const r = 1 + rand() * 5;
    const shade = rand();
    vCol.fillStyle =
      shade > 0.6
        ? `rgba(218, 184, 134, ${0.18 + rand() * 0.16})`
        : `rgba(130, 92, 54, ${0.16 + rand() * 0.18})`;
    vCol.beginPath();
    vCol.arc(x, y, r, 0, Math.PI * 2);
    vCol.fill();

    const g = Math.floor(90 + shade * 85);
    vBmp.fillStyle = `rgba(${g},${g},${g},0.28)`;
    vBmp.beginPath();
    vBmp.arc(x, y, r * 0.9, 0, Math.PI * 2);
    vBmp.fill();
  }
  // Faint concentric raked sand circles
  vCol.strokeStyle = 'rgba(235, 206, 158, 0.25)';
  vCol.lineWidth = 4;
  for (let rad = 60; rad <= 240; rad += 34) {
    vCol.beginPath();
    vCol.arc(256, 256, rad, 0, Math.PI * 2);
    vCol.stroke();
  }
  // Outer carved sparring circle
  vCol.strokeStyle = 'rgba(135, 58, 34, 0.68)';
  vCol.lineWidth = 10;
  vCol.beginPath();
  vCol.arc(256, 256, 212, 0, Math.PI * 2);
  vCol.stroke();

  const villageFloorMap = configureTexture(vColC, true, aniso, 1, 1);
  const villageFloorBump = configureTexture(vBmpC, false, aniso, 1, 1);

  // 2. Mountain Dojo carved stone courtyard + gold crest
  const [dColC, dCol] = makeCanvas(512);
  const [dBmpC, dBmp] = makeCanvas(512);
  dCol.fillStyle = '#535866';
  dCol.fillRect(0, 0, 512, 512);
  dBmp.fillStyle = '#888888';
  dBmp.fillRect(0, 0, 512, 512);

  const tile = 64;
  for (let ty = 0; ty < 8; ty++) {
    for (let tx = 0; tx < 8; tx++) {
      const tint = Math.floor((rand() - 0.5) * 18);
      dCol.fillStyle = `rgb(${84 + tint}, ${89 + tint}, ${102 + tint})`;
      dCol.fillRect(tx * tile + 2, ty * tile + 2, tile - 4, tile - 4);
      dBmp.fillStyle = `rgb(${150 + tint}, ${150 + tint}, ${150 + tint})`;
      dBmp.fillRect(tx * tile + 3, ty * tile + 3, tile - 6, tile - 6);
    }
  }
  // Subtle stone speckles
  for (let i = 0; i < 2400; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const s = 1 + rand() * 2.5;
    dCol.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.06)' : 'rgba(15,18,28,0.12)';
    dCol.fillRect(x, y, s, s);
  }
  // Center ring motif
  dCol.strokeStyle = 'rgba(217, 72, 72, 0.72)';
  dCol.lineWidth = 8;
  dCol.beginPath();
  dCol.arc(256, 256, 198, 0, Math.PI * 2);
  dCol.stroke();
  dCol.strokeStyle = 'rgba(232, 194, 114, 0.55)';
  dCol.lineWidth = 3;
  dCol.beginPath();
  dCol.arc(256, 256, 174, 0, Math.PI * 2);
  dCol.stroke();
  dCol.beginPath();
  dCol.arc(256, 256, 62, 0, Math.PI * 2);
  dCol.stroke();

  const dojoFloorMap = configureTexture(dColC, true, aniso, 1, 1);
  const dojoFloorBump = configureTexture(dBmpC, false, aniso, 1, 1);

  // 3. Dark Arena volcanic obsidian slab with ember fissures
  const [kColC, kCol] = makeCanvas(512);
  const [kBmpC, kBmp] = makeCanvas(512);
  kCol.fillStyle = '#201c24';
  kCol.fillRect(0, 0, 512, 512);
  kBmp.fillStyle = '#7c7c7c';
  kBmp.fillRect(0, 0, 512, 512);

  for (let i = 0; i < 3200; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const r = 1 + rand() * 4;
    const b = 26 + Math.floor(rand() * 24);
    kCol.fillStyle = `rgb(${b + 4}, ${b}, ${b + 10})`;
    kCol.fillRect(x, y, r, r * 0.8);
    const gv = 90 + Math.floor(rand() * 75);
    kBmp.fillStyle = `rgb(${gv},${gv},${gv})`;
    kBmp.fillRect(x, y, r, r);
  }
  // Glowing lava cracks radiating from ring edge
  const drawCrack = (angle: number, len: number) => {
    kCol.save();
    kCol.translate(256, 256);
    kCol.rotate(angle);
    kCol.strokeStyle = 'rgba(255, 102, 36, 0.72)';
    kCol.lineWidth = 3;
    kCol.beginPath();
    kCol.moveTo(95, 0);
    let px = 95;
    let py = 0;
    for (let s = 0; s < 5; s++) {
      px += len / 5;
      py += (rand() - 0.5) * 26;
      kCol.lineTo(px, py);
    }
    kCol.stroke();
    kCol.restore();
  };
  for (let i = 0; i < 10; i++) {
    drawCrack((i / 10) * Math.PI * 2 + rand() * 0.25, 140);
  }
  kCol.strokeStyle = 'rgba(255, 130, 56, 0.82)';
  kCol.lineWidth = 6;
  kCol.beginPath();
  kCol.arc(256, 256, 206, 0, Math.PI * 2);
  kCol.stroke();
  kCol.strokeStyle = 'rgba(232, 182, 92, 0.45)';
  kCol.lineWidth = 2;
  kCol.beginPath();
  kCol.arc(256, 256, 92, 0, Math.PI * 2);
  kCol.stroke();

  const darkFloorMap = configureTexture(kColC, true, aniso, 1, 1);
  const darkFloorBump = configureTexture(kBmpC, false, aniso, 1, 1);

  // 4. Woven gi fabric bump
  const [fBmpC, fBmp] = makeCanvas(128);
  fBmp.fillStyle = '#808080';
  fBmp.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 128; y += 4) {
    for (let x = 0; x < 128; x += 4) {
      const bright = ((x + y) / 4) % 2 === 0;
      fBmp.fillStyle = bright ? '#9a9a9a' : '#656565';
      fBmp.fillRect(x, y, 3, 3);
    }
  }
  const fabricBump = configureTexture(fBmpC, false, aniso, 3, 3);

  // 5. Timber wood grain
  const [wColC, wCol] = makeCanvas(256);
  const [wBmpC, wBmp] = makeCanvas(256);
  wCol.fillStyle = '#6d4c31';
  wCol.fillRect(0, 0, 256, 256);
  wBmp.fillStyle = '#808080';
  wBmp.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 90; i++) {
    const y = rand() * 256;
    const h = 1 + rand() * 4;
    wCol.fillStyle =
      rand() > 0.45 ? 'rgba(138, 98, 60, 0.35)' : 'rgba(64, 42, 24, 0.38)';
    wCol.fillRect(0, y, 256, h);
    const gv = 100 + Math.floor(rand() * 65);
    wBmp.fillStyle = `rgba(${gv},${gv},${gv},0.45)`;
    wBmp.fillRect(0, y, 256, h);
  }
  const woodMap = configureTexture(wColC, true, aniso, 1, 2);
  const woodBump = configureTexture(wBmpC, false, aniso, 1, 2);

  // 6. Soft radial contact shadow
  const [sC, sCtx] = makeCanvas(128);
  const grad = sCtx.createRadialGradient(64, 64, 6, 64, 64, 60);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.62)');
  grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.28)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  sCtx.fillStyle = grad;
  sCtx.fillRect(0, 0, 128, 128);
  const contactShadow = new THREE.CanvasTexture(sC);
  contactShadow.colorSpace = THREE.SRGBColorSpace;
  contactShadow.needsUpdate = true;

  // Small original periodic albedo/bump maps add actual surface variation to
  // the outer arena, previously a single flat color. No extra draw calls.
  const terrain = terrainDetailPixels(256);
  const terrainTexture = (pixels: Uint8Array, color: boolean) => {
    const texture = new THREE.DataTexture(pixels, 256, 256);
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(16, 16);
    texture.magFilter = THREE.LinearFilter;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.generateMipmaps = true;
    texture.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    texture.anisotropy = aniso;
    texture.needsUpdate = true;
    return texture;
  };
  const outerTerrainMap = terrainTexture(terrain.color, true);
  const outerTerrainBump = terrainTexture(terrain.relief, false);

  return {
    outerTerrainMap,
    outerTerrainBump,
    villageFloorMap,
    villageFloorBump,
    dojoFloorMap,
    dojoFloorBump,
    darkFloorMap,
    darkFloorBump,
    fabricBump,
    woodMap,
    woodBump,
    contactShadow,
    dispose: () => {
      outerTerrainMap.dispose();
      outerTerrainBump.dispose();
      villageFloorMap.dispose();
      villageFloorBump.dispose();
      dojoFloorMap.dispose();
      dojoFloorBump.dispose();
      darkFloorMap.dispose();
      darkFloorBump.dispose();
      fabricBump.dispose();
      woodMap.dispose();
      woodBump.dispose();
      contactShadow.dispose();
    },
  };
}
