import type { Vector3 } from 'three';

export const FIGHT_FOV = 46;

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
