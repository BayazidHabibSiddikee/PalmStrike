/**
 * Separate the elapsed active-play clock from bounded simulation work.
 * Never replay an entire background/stalled interval as movement or damage.
 * Local matches can stay real-time down to 10 updates/sec without taking
 * multiple expensive avatar/render steps. Network simulation is unchanged.
 */
export function combatFrameTiming(rawSeconds: number, activeLocal: boolean, visible: boolean) {
  const elapsed = visible && Number.isFinite(rawSeconds) ? Math.max(0, rawSeconds) : 0;
  return {
    step: Math.min(activeLocal ? .1 : .05, elapsed),
    activeClock: Math.min(.25, elapsed),
  };
}

/** Consume a short cinematic pause once in real time. Return only the
 * remaining portion of the frame for simulation, with no catch-up backlog. */
export function consumeImpactPause(remaining: number, elapsed: number, step: number) {
  const freeze = Math.max(0, Number.isFinite(remaining) ? remaining : 0);
  const delta = Math.max(0, Number.isFinite(elapsed) ? elapsed : 0);
  const used = Math.min(delta, freeze);
  return {
    remaining: Math.max(0, freeze - used),
    step: Math.min(Math.max(0, step), Math.max(0, delta - used)),
  };
}

/** Local attack animation/recovery follows elapsed active time, not the
 * deliberately capped physics step. It cannot replay a stalled interval or
 * advance time before a newly accepted gesture started. */
export function localAttackElapsed(nowMs:number,lastMs:number,maxActive:number):number{
  if(!Number.isFinite(nowMs+lastMs+maxActive)||nowMs<lastMs)return 0;
  return Math.max(0,Math.min(.25,maxActive,(nowMs-lastMs)/1000));
}
