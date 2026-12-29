// Text chat is local to the pinned direct peer bout. It never changes combat state.
export interface DuelChatLine { from:'you'|'opponent'; text:string }
export interface DuelChatSnapshot { available:boolean; boutId:string; lines:DuelChatLine[] }
export function cleanDuelChatText(value:unknown):string|null {
  if(typeof value!=='string'||value.length>400)return null;
  const clean=value.replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g,' ').trim();
  return clean&&[...clean].length<=160?clean:null;
}
export class DuelChatHistory {
  private boutId='';
  private lines:DuelChatLine[]=[];
  private times:Record<DuelChatLine['from'],number[]>={you:[],opponent:[]};
  useBout(id:string):void{
    if(id===this.boutId)return;
    this.boutId=id;this.lines=[];this.times={you:[],opponent:[]};
  }
  canAppend(from:DuelChatLine['from'],now:number):boolean{
    this.times[from]=this.times[from].filter(t=>now-t<5000);
    return !!this.boutId&&this.times[from].length<4;
  }
  append(from:DuelChatLine['from'],value:unknown,now:number):boolean{
    const text=cleanDuelChatText(value);
    if(!text||!this.canAppend(from,now))return false;
    this.times[from].push(now);this.lines.push({from,text});
    if(this.lines.length>30)this.lines.shift();
    return true;
  }
  snapshot(available:boolean):DuelChatSnapshot{return {available,boutId:this.boutId,lines:available?this.lines.map(line=>({...line})):[]};}
}
