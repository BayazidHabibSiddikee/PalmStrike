// Analytic first-order velocity response. The displacement integral is independent
// of the update rate for constant input, including braking and direction reversal.
export interface FootworkState { x: number; z: number }
export function advanceFootwork(state: FootworkState, position: FootworkState,
  targetX: number, targetZ: number, dt: number, hardStop = false): void {
  if (hardStop) { state.x = state.z = 0; return; }
  const rate = 18;
  const blend = -Math.expm1(-rate * dt);
  const travel = blend / rate;
  position.x += targetX * dt + (state.x - targetX) * travel;
  position.z += targetZ * dt + (state.z - targetZ) * travel;
  state.x += (targetX - state.x) * blend;
  state.z += (targetZ - state.z) * blend;
}
export function turnTowards(current: number, target: number, dt: number): number {
  const difference = Math.atan2(Math.sin(target-current), Math.cos(target-current));
  return current + difference * -Math.expm1(-24 * dt);
}
