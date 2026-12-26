import * as THREE from 'three';

/** Place a soft contact patch in fighter-local coordinates. */
export function placeFootContact(
  patch: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>,
  ankle: THREE.Vector3,
  toe: THREE.Vector3,
): void {
  const dx = toe.x - ankle.x;
  const dz = toe.z - ankle.z;
  patch.position.set(ankle.x + dx * 0.45, 0.017, ankle.z + dz * 0.45);
  patch.rotation.order = 'YXZ';
  patch.rotation.set(-Math.PI / 2, dx * dx + dz * dz > 1e-8 ? Math.atan2(dx, dz) : 0, 0, 'YXZ');
  patch.material.opacity = 0.68 * THREE.MathUtils.clamp(1 - (ankle.y - 0.1) * 5, 0, 1);
}
