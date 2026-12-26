// Node 24: node --experimental-transform-types scripts/tune-footwork.mjs
// Simulate horizontal movement only. This counts reach opportunities, not damage.
import { CombatAI, FOOTWORK, handReach } from '../src/combatAI.ts';

export function spar(seed, fps, retreat, Controller=CombatAI) {
  const ai=new Controller();
  ai.reset(seed%4, false, ['measured','counter','adaptive','pressure'][Math.floor(seed/4)%4]);
  ai.setSeed(seed*7919);
  const dt=1/fps;
  let gap=2.1+(seed%9)*0.35, swings=0, contacts=0, first=15, crowd=0;
  for(let i=0;i<15*fps;i++) {
    const t=i*dt;
    const opponent=retreat ? 0.8*Math.sin(3*t)+0.2 : 0;
    const action=ai.update(dt,gap,1,false,false,1,1,0,0,seed%4);
    if(action.executeAttack) {
      swings++;
      if(gap<=handReach(action.executeAttack)) {
        contacts++;
        first=Math.min(first,t);
        gap+=0.45;
      }
    }
    gap=Math.hypot(gap+dt*(opponent-2.15*action.desiredAdvance),dt*2.15*action.desiredStrafe);
    if(gap<1.2) crowd+=dt;
    gap=Math.max(1.15,gap);
  }
  return {swings,contacts,first,crowd};
}

export function score(start, Controller=CombatAI) {
  let points=0, swings=0, contacts=0, idleMisses=0;
  for(let seed=start;seed<start+32;seed++) {
    for(const moving of [false,true]) {
      const r=spar(seed,[30,60,90][seed%3],moving,Controller);
      points+=Math.min(4,r.contacts)-2*(r.swings-r.contacts)-r.crowd-r.first*0.25;
      if(!moving && !r.contacts) idleMisses++;
      swings+=r.swings;
      contacts+=r.contacts;
    }
  }
  return {points,swings,contacts,idleMisses};
}

if(import.meta.main) {
  const original={...FOOTWORK};
  const candidates=[];
  for(const entry of [2.1,2.15,2.2])
    for(const plant of [1.35,1.38,1.42])
      for(const speed of [0.65,0.85,1]) {
        Object.assign(FOOTWORK,{entry,plant,speed});
        candidates.push({...FOOTWORK,...score(1)});
      }
  const best=candidates.sort((a,b)=>b.points-a.points)[0];
  const {entry,plant,speed}=best;
  Object.assign(FOOTWORK,{entry,plant,speed});
  console.log({best,heldOut:score(101)});
  Object.assign(FOOTWORK,original);
}
