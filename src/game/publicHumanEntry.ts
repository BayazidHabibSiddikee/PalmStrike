import type { CombatSnapshot } from '../types.ts';
export interface PublicHumanEntryControls {
  pending: () => boolean;
  disposed: () => boolean;
  ready: () => boolean;
  loadSlot: (slot: 'p1'|'p2') => Promise<void>;
  setStatus: (status: CombatSnapshot['publicFighterStatus']) => void;
  cancel: () => void;
  enter: () => void;
}
/** One serial load per title attempt; both exact models must be attached before
 * the parent consumes its live-camera action. A cancelled attempt may finish
 * downloading a cached asset but cannot start play or restart capture. */
export async function loadPublicHumanCast(c: PublicHumanEntryControls): Promise<void> {
  c.setStatus('loading');
  let loaded=false;
  try {
    for(const slot of ['p1','p2'] as const){
      if(c.disposed()||!c.pending())return;
      await c.loadSlot(slot);
    }
    loaded=c.ready();
  } finally {
    if(c.disposed())return;
    if(!c.pending())c.setStatus(undefined);
    else if(!loaded){c.cancel();c.setStatus('failed');}
    else {c.setStatus(undefined);c.enter();}
  }
}
