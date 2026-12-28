/** Local graphics quality only. No effect on input, simulation, or network. */
export type GraphicsProfile = 'auto' | 'smooth' | 'cinematic';

export function normalizeGraphicsProfile(value: unknown): GraphicsProfile {
  return value === 'smooth' || value === 'cinematic' ? value : 'auto';
}

export interface GraphicsDevice {
  pixelRatio: number;
  maxTextureSize: number;
  constrained: boolean;
}

export interface GraphicsBudget {
  pixelRatio: number;
  shadowResolution: number;
  adaptive: boolean;
}

export function graphicsBudget(profile: GraphicsProfile, device: GraphicsDevice): GraphicsBudget {
  const dpr = Number.isFinite(device.pixelRatio) && device.pixelRatio > 0 ? device.pixelRatio : 1;
  const textureLimit = Number.isFinite(device.maxTextureSize) && device.maxTextureSize > 0
    ? device.maxTextureSize : 1024;
  const cap = profile === 'smooth' ? 0.85 : device.constrained ? 1.25 : 1.5;
  const preferredShadow = profile === 'smooth' ? 512
    : profile === 'cinematic' && textureLimit >= 4096 ? 2048
      : !device.constrained && textureLimit >= 4096 ? 2048 : 1024;
  return {
    pixelRatio: Math.min(dpr, cap),
    shadowResolution: Math.min(preferredShadow, Math.max(1, 2 ** Math.floor(Math.log2(textureLimit)))),
    adaptive: profile === 'auto',
  };
}
