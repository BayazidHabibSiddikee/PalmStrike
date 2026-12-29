/** A completed charge grants exactly two casts, 30 then 15 damage.
 * During the reserved second cast, no ordinary hit can refill the meter.
 * Recharging starts only after the second is spent. */
export type ChiDamage=30|15;
export function canCastChi(chi:number,reserve:boolean):boolean{
  return Number.isFinite(chi)&&(chi>=100||reserve&&chi===50);
}
export function chargeChi(chi:number,reserve:boolean,gain:number):number{
  if(reserve)return 50;
  return Math.max(0,Math.min(100,(Number.isFinite(chi)?chi:0)+Math.max(0,Number.isFinite(gain)?gain:0)));
}
export function spendChi(chi:number,reserve:boolean):{chi:number;reserve:boolean;damage:ChiDamage}|null{
  if(!canCastChi(chi,reserve))return null;
  return reserve?{chi:0,reserve:false,damage:15}:{chi:50,reserve:true,damage:30};
}
export function chiAuraRatio(chi:number,reserve:boolean):number{
  return canCastChi(chi,reserve)?1:Math.max(0,Math.min(1,chi/100));
}
