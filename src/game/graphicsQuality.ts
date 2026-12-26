export type GraphicsQuality = 'auto' | 'low' | 'high';
const KEY = 'palmstrike_graphics_quality_v1';

export function readGraphicsQuality(): GraphicsQuality {
  try {
    const value = localStorage.getItem(KEY);
    return value === 'low' || value === 'high' ? value : 'auto';
  } catch { return 'auto'; }
}

export function saveGraphicsQuality(quality: GraphicsQuality): void {
  try { localStorage.setItem(KEY, quality); } catch { /* Session preference still applies. */ }
}

export function graphicsProfile(quality: GraphicsQuality, pixelRatio: number, lowPower: boolean, scale: number) {
  const ratio = Number.isFinite(pixelRatio) && pixelRatio > 0 ? pixelRatio : 1;
  if (quality === 'low') return { pixelRatio: Math.min(ratio, 1) * 0.75, shadowSize: 512 };
  if (quality === 'high') return { pixelRatio: Math.min(ratio, 1.5), shadowSize: 1024 };
  const boundedScale = Number.isFinite(scale) ? Math.max(0.65, Math.min(1, scale)) : 1;
  return {
    pixelRatio: Math.min(ratio, lowPower ? 1 : 1.5) * boundedScale,
    shadowSize: lowPower || boundedScale <= 0.7 ? 512 : 1024,
  };
}
