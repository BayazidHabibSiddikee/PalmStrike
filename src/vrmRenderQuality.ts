import * as THREE from 'three';

/** Loaded geometry counts, independent of frame visibility and shadow passes. */
export interface VrmGeometryStats {
  triangles: number;
  meshObjects: number;
  uniqueVertexRecords: number;
  materials: number;
}

export function measureVrmGeometry(root: THREE.Object3D): VrmGeometryStats {
  const positions = new Set<THREE.BufferAttribute | THREE.InterleavedBufferAttribute>();
  const materials = new Set<THREE.Material>();
  let triangles = 0;
  let meshObjects = 0;
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    meshObjects++;
    const position = mesh.geometry.getAttribute('position');
    if (position) positions.add(position);
    triangles += Math.floor((mesh.geometry.index?.count ?? position?.count ?? 0) / 3);
    for (const mat of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      if (mat) materials.add(mat);
    }
  });
  return {
    triangles, meshObjects, materials: materials.size,
    uniqueVertexRecords: [...positions].reduce((sum, p) => sum + p.count, 0),
  };
}

export interface VrmTextureQualityPolicy {
  anisotropy: number;
  maxTextureSize: number;
  extraMipBytes: number;
}

export interface VrmTextureQualityStats {
  enhancedMaps: number;
  estimatedExtraMipBytes: number;
}

export const NO_TEXTURE_ENHANCEMENT: VrmTextureQualityPolicy = {
  anisotropy: 1, maxTextureSize: 0, extraMipBytes: 0,
};

/** Explicitly cap the extra mip allocation per fighter; never assume a large GPU. */
export function chooseVrmTextureQuality(
  maxAnisotropy: number, maxTextureSize: number, constrained: boolean,
): VrmTextureQualityPolicy {
  if (!Number.isFinite(maxAnisotropy) || maxAnisotropy < 1 ||
      !Number.isFinite(maxTextureSize) || maxTextureSize < 256) {
    return { ...NO_TEXTURE_ENHANCEMENT };
  }
  return {
    anisotropy: Math.max(1, Math.min(constrained ? 4 : 8, Math.floor(maxAnisotropy))),
    maxTextureSize: Math.floor(maxTextureSize),
    extraMipBytes: (constrained ? 8 : 24) * 1024 * 1024,
  };
}

/** The additional levels of a 32-bit RGBA mip chain, excluding the original image. */
export function estimateExtraMipBytes(width: number, height: number): number {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) ||
      width < 1 || height < 1 || width > 32768 || height > 32768) {
    throw new RangeError('Invalid texture dimensions');
  }
  let bytes = 0;
  while (width > 1 || height > 1) {
    width = Math.max(1, Math.floor(width / 2));
    height = Math.max(1, Math.floor(height / 2));
    bytes += width * height * 4;
  }
  return bytes;
}

function mapPriority(name: string): number {
  if (/face|eye|skin|mouth/i.test(name)) return 3;
  if (/hair/i.test(name)) return 2;
  return 1;
}

/**
 * MToon and standard material color maps from VRoid commonly use LINEAR
 * minification without mipmaps. At arena distance this can alias/shimmer.
 * Enable trilinear + bounded anisotropic sampling on selected existing color
 * maps only; do not replace geometry, UVs, authored texture pixels, alpha,
 * color space, toon parameters, shaders, normal maps, or non-linear samplers.
 */
export function enhanceVrmColorSampling(
  root: THREE.Object3D,
  policy: VrmTextureQualityPolicy,
): VrmTextureQualityStats {
  const result = { enhancedMaps: 0, estimatedExtraMipBytes: 0 };
  if (policy.extraMipBytes <= 0 || policy.maxTextureSize <= 0) return result;
  const candidates = new Map<THREE.Texture, { priority: number; bytes: number }>();
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      // MToon exposes map via a getter. Other texture slots/masks are deliberately untouched.
      const tex = (material as THREE.MeshStandardMaterial | undefined)?.map;
      if (!tex?.isTexture || tex.magFilter !== THREE.LinearFilter ||
          tex.minFilter !== THREE.LinearFilter ||
          tex.type !== THREE.UnsignedByteType || tex.format !== THREE.RGBAFormat ||
          tex.mipmaps.length > 0 ||
          (tex as THREE.CompressedTexture).isCompressedTexture ||
          (tex as THREE.DataTexture).isDataTexture ||
          (tex as THREE.VideoTexture).isVideoTexture ||
          (tex as THREE.CubeTexture).isCubeTexture ||
          tex.isRenderTargetTexture) continue;
      const image = tex.image as { width?: number; height?: number } | undefined;
      const w = image?.width ?? 0, h = image?.height ?? 0;
      // Keep arbitrary user-imported samplers and unsupported dimensions unchanged.
      const powerOfTwo = (n: number) => Number.isSafeInteger(n) && n >= 1 &&
        n <= Math.min(policy.maxTextureSize, 32768) && Number.isInteger(Math.log2(n));
      if (!powerOfTwo(w) || !powerOfTwo(h) || Math.max(w, h) < 64) continue;
      const priority = mapPriority(material.name ?? '');
      const prev = candidates.get(tex);
      candidates.set(tex, {
        priority: Math.max(priority, prev?.priority ?? 0),
        bytes: estimateExtraMipBytes(w, h),
      });
    }
  });
  const ordered = [...candidates.entries()].sort((a, b) =>
    b[1].priority - a[1].priority || a[1].bytes - b[1].bytes);
  for (const [tex, meta] of ordered) {
    if (result.estimatedExtraMipBytes + meta.bytes > policy.extraMipBytes) continue;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.anisotropy = Math.max(1, policy.anisotropy);
    tex.needsUpdate = true;
    result.enhancedMaps++;
    result.estimatedExtraMipBytes += meta.bytes;
  }
  return result;
}
