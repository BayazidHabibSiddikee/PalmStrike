/** Local melee contact gate, aligned with the authoritative room hit cone. */
export function canLocalStrikeConnect(
  attackerX: number,
  attackerZ: number,
  yaw: number,
  targetX: number,
  targetZ: number,
  maxRange: number,
  bypassFacing = false,
): boolean {
  if (![attackerX, attackerZ, yaw, targetX, targetZ, maxRange].every(Number.isFinite) || maxRange < 0) return false;
  const dx = targetX - attackerX;
  const dz = targetZ - attackerZ;
  const distance = Math.hypot(dx, dz);
  if (distance > maxRange) return false;
  if (bypassFacing || distance <= 0.2) return true;
  const facingDot = (dx / distance) * Math.sin(yaw) + (dz / distance) * Math.cos(yaw);
  return facingDot >= 0.25;
}
