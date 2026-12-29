// Local presentation preference; it never travels over the combat protocol.
export const FIGHT_VIEWPOINTS = [
  {id:'adaptive',label:'Auto',description:'Auto — dynamic duel framing'},
  {id:'side',label:'Side',description:'Side — lower side-on action'},
  {id:'wide',label:'Wide',description:'Wide — see more of the arena'},
  {id:'tactical',label:'High',description:'High — elevated tactical overview'},
  {id:'first-person',label:'FPV',description:'FPV — from your fighter’s eyes'},
] as const;
export const BROADCAST_FIGHT_VIEWPOINTS=FIGHT_VIEWPOINTS.filter(option=>option.id!=='first-person');
export type FightViewpoint = typeof FIGHT_VIEWPOINTS[number]['id'];

export function normalizeFightViewpoint(value:unknown):FightViewpoint {
  return FIGHT_VIEWPOINTS.find(option=>option.id===value)?.id ?? 'adaptive';
}
export function nextFightViewpoint(value:unknown):FightViewpoint {
  const current=normalizeFightViewpoint(value);
  return FIGHT_VIEWPOINTS[(FIGHT_VIEWPOINTS.findIndex(option=>option.id===current)+1)%FIGHT_VIEWPOINTS.length].id;
}
export function fightViewpointLabel(value:unknown):string {
  return FIGHT_VIEWPOINTS.find(option=>option.id===normalizeFightViewpoint(value))!.label;
}
