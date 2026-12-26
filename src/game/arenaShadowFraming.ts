import * as THREE from 'three';

type GroundPosition = { x: number; z: number };
const EXTENTS = [7, 10, 14, 20] as const;

/** Keep the directional shadow map over the active fighters at a stable resolution. */
export class ArenaShadowFraming {
  private extent = 7;
  private readonly center = new THREE.Vector3();
  private readonly direction = new THREE.Vector3();
  private readonly right = new THREE.Vector3();
  private readonly up = new THREE.Vector3();
  private readonly worldUp = new THREE.Vector3(0, 1, 0);

  update(light: THREE.DirectionalLight, sunOffset: THREE.Vector3, fighters: readonly GroundPosition[]): void {
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const fighter of fighters) {
      if (!Number.isFinite(fighter.x) || !Number.isFinite(fighter.z)) continue;
      minX = Math.min(minX, fighter.x); maxX = Math.max(maxX, fighter.x);
      minZ = Math.min(minZ, fighter.z); maxZ = Math.max(maxZ, fighter.z);
    }
    const hasFighters = Number.isFinite(minX);
    const x = hasFighters ? (minX + maxX) / 2 : 0;
    const z = hasFighters ? (minZ + maxZ) / 2 : 0;
    // A circular bound remains valid as the sun direction changes.
    const required = hasFighters ? Math.hypot((maxX - minX) / 2, (maxZ - minZ) / 2) + 2.5 : 7;
    let desired: number = EXTENTS[EXTENTS.length - 1];
    for (const size of EXTENTS) {
      if (size >= required) { desired = size; break; }
    }
    if (desired > this.extent || required < this.extent - 1.5) this.extent = desired;
    const camera = light.shadow.camera;
    if (camera.right !== this.extent) {
      camera.left = camera.bottom = -this.extent;
      camera.right = camera.top = this.extent;
      camera.updateProjectionMatrix();
    }

    // Snap the shadow center in the light's image plane to avoid shimmering
    // when the fighters move a fraction of a shadow-map texel.
    this.direction.copy(sunOffset).normalize();
    this.right.crossVectors(this.worldUp, this.direction);
    if (this.right.lengthSq() < 1e-8) this.right.set(1, 0, 0);
    else this.right.normalize();
    this.up.crossVectors(this.direction, this.right).normalize();
    this.center.set(x, 0, z);
    const texelX = 2 * this.extent / Math.max(1, light.shadow.mapSize.x);
    const texelY = 2 * this.extent / Math.max(1, light.shadow.mapSize.y);
    const projectedX = this.center.dot(this.right), projectedY = this.center.dot(this.up);
    const projectedDepth = this.center.dot(this.direction);
    this.center.addScaledVector(this.right, Math.round(projectedX / texelX) * texelX - projectedX);
    this.center.addScaledVector(this.up, Math.round(projectedY / texelY) * texelY - projectedY);
    this.center.addScaledVector(this.direction, Math.round(projectedDepth / texelX) * texelX - projectedDepth);
    light.target.position.copy(this.center);
    light.position.copy(this.center).add(sunOffset);
  }
}
