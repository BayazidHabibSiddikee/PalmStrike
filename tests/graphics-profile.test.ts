import { test, expect } from 'bun:test';
import * as THREE from 'three';
import { graphicsBudget, normalizeGraphicsProfile } from '../src/game/graphicsProfile.ts';
import { applyGraphicsBudget } from '../src/game/renderer.ts';
import { RenderQualityGovernor } from '../src/game/renderQualityGovernor.ts';
import { getDefaultSave, loadSave, persistSave } from '../src/storage.ts';

test('device graphics budgets preserve existing auto and offer bounded manual modes', () => {
  const desktop = { pixelRatio: 2, maxTextureSize: 8192, constrained: false };
  const mobile = { pixelRatio: 3, maxTextureSize: 4096, constrained: true };
  expect(graphicsBudget('auto', desktop)).toEqual({ pixelRatio: 1.5, shadowResolution: 2048, adaptive: true });
  expect(graphicsBudget('auto', mobile)).toEqual({ pixelRatio: 1.25, shadowResolution: 1024, adaptive: true });
  expect(graphicsBudget('smooth', desktop)).toEqual({ pixelRatio: .85, shadowResolution: 512, adaptive: false });
  expect(graphicsBudget('smooth', mobile)).toEqual({ pixelRatio: .85, shadowResolution: 512, adaptive: false });
  expect(graphicsBudget('cinematic', mobile)).toEqual({ pixelRatio: 1.25, shadowResolution: 2048, adaptive: false });
  expect(graphicsBudget('cinematic', desktop)).toEqual({ pixelRatio: 1.5, shadowResolution: 2048, adaptive: false });
  expect(graphicsBudget('smooth', {...mobile, pixelRatio: .7, maxTextureSize: 256})).toEqual({
    pixelRatio: .7, shadowResolution: 256, adaptive: false,
  });
  expect(graphicsBudget('auto', {...mobile, pixelRatio: NaN, maxTextureSize: NaN})).toEqual({
    pixelRatio: 1, shadowResolution: 1024, adaptive: true,
  });
  for (const value of [undefined, null, 'ultra', {}, 1]) expect(normalizeGraphicsProfile(value)).toBe('auto');
});

test('applying a budget touches only pixel ratio and key-light shadow resolution', () => {
  const light = new THREE.DirectionalLight(0xffaa00, 2.4);
  light.position.set(7, 13, 8);
  light.shadow.mapSize.set(2048, 2048);
  const original = light.position.clone();
  const cameraProjection = light.shadow.camera.projectionMatrix.clone();
  let ratio = 1.5;
  let writes = 0;
  const renderer = {getPixelRatio: () => ratio, setPixelRatio: (v: number) => { ratio = v; writes++; }};
  const budget = graphicsBudget('smooth', {pixelRatio: 2, maxTextureSize: 8192, constrained: false});
  applyGraphicsBudget(renderer, light, budget);
  expect(ratio).toBe(.85);
  expect(light.shadow.mapSize.toArray()).toEqual([512, 512]);
  expect(light.shadow.needsUpdate).toBe(true);
  expect(light.position.equals(original)).toBe(true);
  expect(light.shadow.camera.projectionMatrix.equals(cameraProjection)).toBe(true);
  expect(light.intensity).toBe(2.4);
  light.shadow.needsUpdate = false;
  applyGraphicsBudget(renderer, light, budget);
  expect(writes).toBe(1);
  expect(light.shadow.needsUpdate).toBe(false);
});

test('preset reset clears adaptive history even at identical current ratio', () => {
  let ratio = 1.5;
  const g = new RenderQualityGovernor({getPixelRatio: () => ratio, setPixelRatio: v => {ratio = v;}},
    {quality_step: () => 1, quality_tier: state => state});
  for (let i = 0; i < 60; i++) g.sample(30, true);
  expect(ratio).toBeCloseTo(1.275);
  g.resetBase();
  for (let i = 0; i < 60; i++) g.sample(30, false);
  expect(ratio).toBeCloseTo(1.275);
  for (let i = 0; i < 60; i++) g.sample(30, true);
  expect(ratio).toBeCloseTo(1.275 * .85);
});

test('graphics choice persists without destroying older saves or other settings', () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'window');
  let raw: string | null = JSON.stringify({wins: 12, muted: true, sensitivity: 1.3});
  Object.defineProperty(globalThis, 'window', {configurable: true, value: {
    localStorage: {getItem: () => raw, setItem: (_key: string, value: string) => {raw = value;}},
  }});
  try {
    expect(getDefaultSave().graphicsProfile).toBe('auto');
    const save = loadSave();
    expect(save.graphicsProfile).toBe('auto');
    expect(save.wins).toBe(12);
    save.graphicsProfile = 'smooth';
    persistSave(save);
    expect(loadSave().graphicsProfile).toBe('smooth');
    expect(loadSave().wins).toBe(12);
    expect(loadSave().muted).toBe(true);
    expect(loadSave().sensitivity).toBe(1.3);
    raw = JSON.stringify({wins: 4, graphicsProfile: 'corrupt'});
    expect(loadSave().graphicsProfile).toBe('auto');
    expect(loadSave().wins).toBe(4);
  } finally {
    if (previous) Object.defineProperty(globalThis, 'window', previous);
    else Reflect.deleteProperty(globalThis, 'window');
  }
});
