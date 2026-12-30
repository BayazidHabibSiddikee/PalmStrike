// Browser adapter for the existing anonymous PalmStrike WebSocket protocol.
// The room server is the sole authority for combat, HP, Chi, map and rounds.
const ARENAS=new Set(['mountain_dojo','sky_shrine','dark_arena','amber_aqueduct','frostbell_monastery']);
const MOVE=new Set(['none','left_punch','right_punch','heavy_strike','special','block','strong_guard','dodge_left','dodge_right']);
const ACTION={LEFT_PUNCH:'left_punch',PUNCH:'right_punch',KICK:'heavy_strike',CHI:'special',BLOCK:'block'};
const finite=(v,min,max)=>Number.isFinite(v)&&v>=min&&v<=max;
function fighter(f){
 if(!f||!finite(f.x,-8,8)||!finite(f.z,-8,8)||!finite(f.yaw,-20,20)||!finite(f.hp,0,100)||!finite(f.chi,0,100)||!MOVE.has(f.move)||!finite(f.moveProgress,0,1))return null;
 return [f.x,f.z,f.yaw,f.hp,f.chi,f.chiReserve===true,f.move,f.moveProgress,f.blocking===true||f.strongGuard===true,f.hitstun===true,f.ko===true];
}
// Only compact, bounded authoritative special-cast state crosses into WASM.
export function compactChi(m,me,other){
 const spells=[],events=[],seen=new Set();
 if(!other||m.phase!=='fighting'||m.roundCountdown!==0)return {spells,events};
 const side=id=>id===me.id?0:id===other.id?1:-1;
 if(m.roundTransitionTimer===0&&Array.isArray(m.spells))for(const s of m.spells.slice(0,32)){
  if(!s||s.move!=='special'||!Number.isSafeInteger(s.id)||s.id<1||seen.has(s.id)||!finite(s.x,-8,8)||!finite(s.z,-8,8))continue;
  const owner=side(s.ownerId),target=side(s.targetId);if(owner<0||target<0||owner===target)continue;
  seen.add(s.id);spells.push([s.id,owner,target,s.x,s.z]);if(spells.length===8)break;
 }
 seen.clear();
 if(Array.isArray(m.events))for(const e of m.events.slice(-24)){
  if(!e||e.spell!=='special'||!['hit','break','block','slip'].includes(e.kind)||!Number.isSafeInteger(e.id)||e.id<1||seen.has(e.id)||!finite(e.x,-8,8)||!finite(e.z,-8,8))continue;
  const owner=side(e.attackerId),target=side(e.targetId);if(owner<0||target<0||owner===target)continue;
  const damage=/^-(30|15)$/.test(e.text)?Number(e.text.slice(1)):0;
  seen.add(e.id);events.push([e.id,owner,target,e.x,e.z,damage]);
 }
 return {spells,events:events.slice(-12)};
}
export function createAnonymousRoom({sendRig,onStatus=()=>{},origin=location.origin,clock=()=>performance.now(),makeSocket=url=>new WebSocket(url),canRenderArena=()=>true}) {
 let ws=null, search=null,timer=null,seq=0,renderSeq=0,selfId='',room='',state=null;
 let axis=[0,0],axisAt=-Infinity,blockUntil=-Infinity,current=false;
 let keyAxis=[0,0];
 const emit=(p)=>sendRig(JSON.stringify({v:1,seq:++renderSeq,...p}));
 function setStatus(status){onStatus(status);emit({kind:'status',status});}
 function clearInput(){axis=[0,0];keyAxis=[0,0];axisAt=-Infinity;blockUntil=-Infinity}
 function leave(status='Disconnected'){
  if(search!==null){clearTimeout(search);search=null}
  if(timer!==null){clearInterval(timer);timer=null}
  const old=ws;ws=null;
  if(old)try{old.close()}catch{}
  state=null;selfId='';room='';clearInput();current=false;
  setStatus(status);
 }
 function canAct(){return ws?.readyState===1&&state?.phase==='fighting'&&canRenderArena(state.arena)&&state.countdown===0&&state.transition===0&&!state.a?.[10]&&state.b!==null}
 function sendInput(action='none',pressed=false){
  if(!canAct()||ws.bufferedAmount>=8192)return false;
  const now=clock(), movement=keyAxis.some(Boolean)?keyAxis:now-axisAt<=350?axis:[0,0];
  ws.send(JSON.stringify({type:'input',seq:++seq,matchId:state.matchId,roundNumber:state.round,moveX:movement[0],moveZ:movement[1],action,pressed,blocking:now<blockUntil,strongGuard:false}));
  return true;
 }
 function join(){
  leave('Finding opponent…');current=true;seq=0;
  const u=new URL('/ws/arena',origin);u.protocol=u.protocol==='https:'?'wss:':'ws:';
  u.searchParams.set('action','random');u.searchParams.set('mode','1v1');u.searchParams.set('gamePack','hand_combat');u.searchParams.set('styleId','boxing');
  const socket=makeSocket(u.toString());ws=socket;
  search=setTimeout(()=>{if(ws===socket&&state?.phase!=='fighting')leave('No opponent found')},45000);
  socket.onopen=()=>{if(ws!==socket)return;timer=setInterval(()=>sendInput(),75)};
  socket.onclose=()=>{if(ws===socket)leave('Opponent disconnected')};
  socket.onerror=()=>{if(ws===socket)leave('Connection unavailable')};
  socket.onmessage=(e)=>{
   if(ws!==socket||typeof e.data!=='string'||e.data.length>65536)return;
   let m;try{m=JSON.parse(e.data)}catch{return}
   if(m.type==='error'){leave('Match unavailable');return}
   if(m.type==='joined'&&typeof m.selfId==='string'&&/^p_[a-z0-9]{12}$/i.test(m.selfId)&&/^[A-Z0-9]{6}$/.test(m.roomCode)){
    selfId=m.selfId;room=m.roomCode;return;
   }
   if(m.type!=='room_state'||!selfId||m.roomCode!==room||m.anonymous!==true||m.mode!=='1v1'||m.gamePack!=='hand_combat'||!ARENAS.has(m.arenaId)||!['lobby','fighting','ended'].includes(m.phase)||!Array.isArray(m.fighters)||m.fighters.length>2||!Number.isInteger(m.roundNumber)||!finite(m.roundNumber,1,100)||!finite(m.roundCountdown,0,3)||!finite(m.roundTransitionTimer,0,20)||typeof m.matchId!=='string'||m.matchId.length>64)return;
   const me=m.fighters.find(f=>f?.id===selfId),other=m.fighters.find(f=>f?.id!==selfId);
   const a=fighter(me),b=other?fighter(other):null;
   if(!a||(other&&!b))return;
   const prior=state;
   state={phase:m.phase,arena:m.arenaId,round:m.roundNumber,countdown:m.roundCountdown,transition:m.roundTransitionTimer,matchId:m.matchId,a,b,redScore:m.redScore,blueScore:m.blueScore};
   if(!prior||prior.matchId!==state.matchId||prior.round!==state.round||state.phase!=='fighting'||!b||state.countdown>0||state.transition>0)clearInput();
   if(state.phase==='fighting'&&search!==null){clearTimeout(search);search=null}
   emit({kind:'state',phase:state.phase,arena:state.arena,round:state.round,countdown:state.countdown,transition:state.transition,a,b,match:state.matchId,score:[m.redScore,m.blueScore],timer:m.roundTimer,...compactChi(m,me,other)});
   onStatus(!b?'Waiting for opponent':state.phase==='ended'?'Match ended':state.countdown>0?'Starting '+state.countdown:state.transition>0?'Next round':'Online duel');
  };
 }
 function acceptCamera(raw){
  let p;try{p=typeof raw==='string'?JSON.parse(raw):raw}catch{return}
  if(!current||!p||p.v!==1)return;
  if(p.kind==='pose'){if(p.left===null&&p.right===null){axis=[0,0];axisAt=-Infinity;blockUntil=-Infinity;sendInput()}return}
  if(!finite(p.age_ms,0,350))return;
  if(p.kind==='motion'&&finite(p.x,-1,1)&&finite(p.z,-1,1)){axis=[p.x,p.z];axisAt=clock()-p.age_ms;return}
  if(!Object.hasOwn(ACTION,p.action)||!canAct())return;
  if(p.action==='BLOCK'){blockUntil=clock()+240;sendInput('block',true)}
  else{blockUntil=-Infinity;sendInput(ACTION[p.action],true)}
 }
 function keyboardAction(name){if(!current||!Object.hasOwn(ACTION,name))return false;acceptCamera({v:1,action:name,age_ms:0});return true}
 function keyboardMove(x,z){if(finite(x,-1,1)&&finite(z,-1,1))keyAxis=[x,z]}
 return {join,leave,acceptCamera,keyboardAction,keyboardMove,get active(){return current},getSnapshot:()=>state};
}
