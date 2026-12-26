import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * Batch a static imported scene by material. Unsupported scenes are left intact.
 * The returned scene owns its geometry and shares the source materials.
 */
export function mergeStaticScene(root: THREE.Object3D): THREE.Object3D {
  const meshes: THREE.Mesh[] = [];
  let supported = true;
  root.traverse(object => {
    const mesh = object as THREE.Mesh;
    if (!object.visible || (object as THREE.SkinnedMesh).isSkinnedMesh ||
        (object as THREE.InstancedMesh).isInstancedMesh ||
        (object as THREE.Light).isLight || (object as THREE.Camera).isCamera ||
        (object as THREE.Line).isLine || (object as THREE.Points).isPoints ||
        (object as THREE.Sprite).isSprite || object.renderOrder !== 0 || object.layers.mask !== 1) supported = false;
    if (!mesh.isMesh) return;
    if (Array.isArray(mesh.material) || mesh.material.transparent || mesh.morphTargetInfluences?.length ||
        mesh.geometry.drawRange.start !== 0 || mesh.geometry.drawRange.count !== Infinity) supported = false;
    meshes.push(mesh);
  });
  if (!supported || meshes.length < 2) return root;

  root.updateWorldMatrix(true, true);
  const inverse = root.matrixWorld.clone().invert();
  const groups = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const copies: THREE.BufferGeometry[] = [];
  const merged: THREE.BufferGeometry[] = [];
  try {
    for (const mesh of meshes) {
      const transform = inverse.clone().multiply(mesh.matrixWorld);
      // Negative scales require winding correction, so retain the source scene.
      if (transform.determinant() <= 0) return root;
      const geometry = mesh.geometry.clone();
      copies.push(geometry);
      geometry.applyMatrix4(transform);
      const material = mesh.material as THREE.Material;
      const group = groups.get(material) ?? [];
      group.push(geometry);
      groups.set(material, group);
    }
    const result = new THREE.Group();
    result.name = root.name;
    result.position.copy(root.position);
    result.quaternion.copy(root.quaternion);
    result.scale.copy(root.scale);
    for (const [material, geometries] of groups) {
      const geometry = mergeGeometries(geometries, false);
      if (!geometry) return root;
      merged.push(geometry);
      const mesh = new THREE.Mesh(geometry, material);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      result.add(mesh);
    }
    // Only dispose source buffers once every batch has succeeded.
    for (const geometry of new Set(meshes.map(mesh => mesh.geometry))) geometry.dispose();
    merged.length = 0;
    return result;
  } catch {
    // A scene with unsupported geometry stays usable without batching.
    return root;
  } finally {
    for (const geometry of copies) geometry.dispose();
    for (const geometry of merged) geometry.dispose();
  }
}
