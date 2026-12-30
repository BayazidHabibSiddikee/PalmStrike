import * as THREE from 'three';

export const OBSIDIAN_COURTYARD = '/models/obsidian-courtyard.glb';
export const OBSIDIAN_FLOOR_MAPS = [
  '/models/obsidian/floor-diff.jpg',
  '/models/obsidian/floor-normal.jpg',
  '/models/obsidian/floor-rough.jpg',
] as const;

/** Resources owned by a loaded decorative GLTF, not the shared arena materials. */
export function disposeDecorativeAsset(root: THREE.Object3D): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    geometries.add(mesh.geometry);
    for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      materials.add(material);
      for (const value of Object.values(material)) {
        if (value?.isTexture) textures.add(value as THREE.Texture);
      }
    }
  });
  for (const geometry of geometries) geometry.dispose();
  for (const material of materials) material.dispose();
  for (const texture of textures) texture.dispose();
  // GLTFLoader may decode to an ImageBitmap; close only this asset's owned
  // unique images after all its texture references have been disposed.
  const images = new Set([...textures].map(t => t.image));
  for (const image of images) {
    if (typeof ImageBitmap !== 'undefined' && image instanceof ImageBitmap) image.close();
  }
}

/** Keep the fallback scenery until the new local asset actually loaded.
 * Arena switching/disposal wins over a late async result. */
export async function attachDecorativeAsset(
  load: () => Promise<THREE.Object3D>,
  parent: THREE.Group,
  fallback: THREE.Object3D,
  isDisposed: () => boolean,
  own: (asset: THREE.Object3D) => void,
): Promise<boolean> {
  let asset: THREE.Object3D;
  try { asset = await load(); } catch { return false; }
  if (isDisposed()) { disposeDecorativeAsset(asset); return false; }
  asset.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    // Authored sector batches remain frustum culled, not permanent draw calls.
  });
  parent.add(asset);
  parent.remove(fallback);
  own(asset);
  return true;
}

/** All three local PBR textures must succeed before replacing the existing floor.
 * Missing or late results are disposed, the procedural ring remains playable. */
export async function installObsidianFloor(
  load: (url: string) => Promise<THREE.Texture>,
  material: THREE.MeshStandardMaterial,
  isDisposed: () => boolean,
  own: (textures: THREE.Texture[]) => void,
  maxAnisotropy = 1,
): Promise<boolean> {
  const results = await Promise.allSettled(OBSIDIAN_FLOOR_MAPS.map(url =>
    Promise.resolve().then(() => load(url))));
  const loaded = results.flatMap(r => r.status === 'fulfilled' ? [r.value] : []);
  if (loaded.length !== 3 || isDisposed()) {
    for (const t of new Set(loaded)) t.dispose();
    return false;
  }
  for (const [i, texture] of loaded.entries()) {
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(5, 5);
    texture.colorSpace = i === 0 ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    texture.magFilter = THREE.LinearFilter;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.generateMipmaps = true;
    texture.anisotropy = Math.max(1, Math.min(8, Number.isFinite(maxAnisotropy) ? maxAnisotropy : 1));
    texture.needsUpdate = true;
  }
  material.color.setHex(0xb0a8a6); // retain Dark Arena's muted palette
  material.map = loaded[0];
  material.normalMap = loaded[1];
  material.normalScale.set(.72, .72);
  material.roughnessMap = loaded[2];
  material.bumpMap = null;
  material.metalness = .03;
  material.roughness = 1;
  material.needsUpdate = true;
  own(loaded);
  return true;
}

export const OBSIDIAN_SKY = '/models/obsidian/wasteland-sky.hdr';

/** Owns only the outdoor sky and reflection target for the current arena.
 * Existing studio environment and gradient survive every failure or transition. */
export class ArenaSkyLifecycle {
  private generation = 0;
  private active: {
    texture: THREE.Texture;
    reflection: THREE.WebGLRenderTarget;
    sky: THREE.Object3D;
    oldBackground: THREE.Scene['background'];
    oldEnvironment: THREE.Scene['environment'];
    oldBackgroundIntensity: number;
    oldEnvironmentIntensity: number;
  } | null = null;
  constructor(private readonly scene: THREE.Scene) {}

  clear(): void {
    this.generation++;
    const a = this.active;
    this.active = null;
    if (!a) return;
    if (this.scene.background === a.texture) {
      this.scene.background = a.oldBackground;
      this.scene.backgroundIntensity = a.oldBackgroundIntensity;
    }
    if (this.scene.environment === a.reflection.texture) {
      this.scene.environment = a.oldEnvironment;
      this.scene.environmentIntensity = a.oldEnvironmentIntensity;
    }
    a.sky.visible = true;
    a.reflection.dispose();
    a.texture.dispose();
  }

  async install(
    load: () => Promise<THREE.Texture>,
    makeReflection: (texture: THREE.Texture) => THREE.WebGLRenderTarget,
    sky: THREE.Object3D,
    backgroundIntensity = .12,
  ): Promise<boolean> {
    this.clear();
    const generation = this.generation;
    let texture: THREE.Texture;
    try { texture = await load(); } catch { return false; }
    if (generation !== this.generation) { texture.dispose(); return false; }
    texture.mapping = THREE.EquirectangularReflectionMapping;
    let reflection: THREE.WebGLRenderTarget;
    try { reflection = makeReflection(texture); } catch { texture.dispose(); return false; }
    if (generation !== this.generation) {
      reflection.dispose();texture.dispose();return false;
    }
    this.active = {
      texture,reflection,sky,
      oldBackground: this.scene.background,
      oldEnvironment: this.scene.environment,
      oldBackgroundIntensity: this.scene.backgroundIntensity,
      oldEnvironmentIntensity: this.scene.environmentIntensity,
    };
    // The sunset photo provides natural sky detail and subtle reflections,
    // while the existing arena key/fill and emissive props remain the lighting.
    this.scene.background = texture;
    this.scene.backgroundIntensity = backgroundIntensity;
    this.scene.environment = reflection.texture;
    this.scene.environmentIntensity = .20;
    sky.visible = false;
    return true;
  }
}
