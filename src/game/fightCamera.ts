import type { Vector3 } from 'three';

export const FIGHT_FOV = 46;

/** Smooth a duel camera around the fighters when their positions cross. */
export function dampDuelCamera(eye: Vector3, target: Vector3, focus: Vector3, amount: number): void {
  const blend = Number.isFinite(amount) ? Math.max(0, Math.min(1, amount)) : 0;
  const x = eye.x - focus.x, z = eye.z - focus.z;
  const tx = target.x - focus.x, tz = target.z - focus.z;
  const radius = Math.hypot(x, z), targetRadius = Math.hypot(tx, tz);
  if (radius < 0.01 || targetRadius < 0.01) {
    eye.lerp(target, blend);
    return;
  }
  const angle = Math.atan2(z, x), targetAngle = Math.atan2(tz, tx);
  let turn = Math.atan2(Math.sin(targetAngle - angle), Math.cos(targetAngle - angle));
  // Choose a consistent direction for exactly opposite camera positions.
  if (Math.abs(Math.abs(turn) - Math.PI) < 1e-8) turn = Math.PI;
  const nextAngle = angle + turn * blend;
  const nextRadius = radius + (targetRadius - radius) * blend;
  eye.set(focus.x + Math.cos(nextAngle) * nextRadius,
    eye.y + (target.y - eye.y) * blend,
    focus.z + Math.sin(nextAngle) * nextRadius);
}

/** Frame all living fighters, including the depth and height of each silhouette. */
export function frameGroup(
  eye: Vector3, focus: Vector3,
  fighters: readonly { x: number; z: number; ko: boolean }[],
  aspect: number,
): void {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const fighter of fighters) {
    if (fighter.ko || !Number.isFinite(fighter.x) || !Number.isFinite(fighter.z)) continue;
    minX = Math.min(minX, fighter.x); maxX = Math.max(maxX, fighter.x);
    minZ = Math.min(minZ, fighter.z); maxZ = Math.max(maxZ, fighter.z);
  }
  const hasFighters = Number.isFinite(minX);
  focus.set(hasFighters ? (minX + maxX) / 2 : 0, 1.1, hasFighters ? (minZ + maxZ) / 2 : 0);
  // Camera-facing basis for a fixed three-quarter view of the arena.
  const length = Math.hypot(0.48, 0.38, 1);
  const dx = 0.48 / length, dy = 0.38 / length, dz = 1 / length;
  const horizontal = Math.hypot(dx, dz);
  const rightX = dz / horizontal, rightZ = -dx / horizontal;
  const upX = -dy * dx / horizontal, upY = horizontal, upZ = -dy * dz / horizontal;
  const tangent = Math.tan(FIGHT_FOV * Math.PI / 360) * 0.82;
  const width = tangent * Math.max(0.3, Number.isFinite(aspect) ? aspect : 1);
  let distance = 4.8;
  for (const fighter of fighters) {
    if (fighter.ko || !Number.isFinite(fighter.x) || !Number.isFinite(fighter.z)) continue;
    const x = fighter.x - focus.x, z = fighter.z - focus.z;
    const depth = x * dx + z * dz;
    const lateral = Math.abs(x * rightX + z * rightZ) + 0.55;
    for (let end = 0; end < 2; end++) {
      const y = end * 2.2 - focus.y;
      const pointDepth = depth + y * dy;
      const vertical = Math.abs(x * upX + y * upY + z * upZ);
      distance = Math.max(distance, pointDepth + lateral / width, pointDepth + vertical / tangent);
    }
  }
  eye.set(focus.x + dx * distance, focus.y + dy * distance, focus.z + dz * distance);
}

/** Place the camera beside the line of combat with a slight view over the lead shoulder. */
export function frameDuel(
  eye: Vector3, focus: Vector3,
  player: Pick<Vector3, 'x' | 'z'>, opponent: Pick<Vector3, 'x' | 'z'>,
  aspect: number,
): void {
  const dx = opponent.x - player.x;
  const dz = opponent.z - player.z;
  const span = Math.hypot(dx, dz);
  const forwardX = span > 0.01 ? dx / span : 0;
  const forwardZ = span > 0.01 ? dz / span : -1;
  const bias = 0.29;
  const side = Math.sqrt(1 - bias * bias);
  const halfWidth = span * side / 2 + 0.72;
  const distance = Math.max(4.45, halfWidth / (Math.tan(FIGHT_FOV * Math.PI / 360) * Math.max(0.3, aspect) * 0.78))
    + span * bias / 2;
  focus.set((player.x + opponent.x) / 2, 0.99, (player.z + opponent.z) / 2);
  eye.set(
    focus.x + (-forwardZ * side - forwardX * bias) * distance,
    1.57 + distance * 0.095,
    focus.z + (forwardX * side - forwardZ * bias) * distance,
  );
}
