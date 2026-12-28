// Everything affecting the outcome lives in Blood's WASM module.
// This host translates real-time input into fixed ticks and draws the snapshot.
const $ = (id) => document.getElementById(id);
const skillButtons = [...document.querySelectorAll('.skill')];
const overlay = $('overlay'), start = $('start');
const names = ['', 'EMBER PALM', 'SCARLET HALO', 'VEIL OF ASH', 'WRAITH BLOOM'];
const costs = [0,0,25,20,35];
let api, state, running=false, pending=0, remainder=0, last=0, messageUntil=0, lastPhase=-1;
function read(id){ return api.arena_read(state,id); }
function showEvent(event) {
  if (!event) return;
  const cast=event%8, rival=event>=8; const layer=$('effects');
  const patterns={
    1:'<path class="trail" d="M403 345 Q550 269 695 345" fill="none" stroke="#ff8bab" stroke-width="12" stroke-linecap="round"/><path class="trail" d="M403 345 Q550 269 695 345" fill="none" stroke="#ffdfdf" stroke-width="3"/><circle class="fx" cx="720" cy="347" r="40" fill="url(#redGlow)"/>',
    2:'<ellipse class="ripple" cx="770" cy="404" rx="103" ry="40" fill="#ec4381" fill-opacity=".14" stroke="#ff9ebe" stroke-width="6"/><path class="fx" d="M765 242L785 326 866 343 785 360 765 442 744 360 665 343 744 326Z" fill="#f981a9" fill-opacity=".4" stroke="#ffe0df" stroke-width="2"/>',
    3:'<ellipse class="ripple" cx="334" cy="329" rx="88" ry="100" stroke="#e8c2ff" stroke-width="7" fill="#bd75dc" fill-opacity=".16"/>',
    4:'<path class="trail" d="M403 345Q485 180 550 340T700 345M403 345Q550 450 700 345" fill="none" stroke="#ef6eaa" stroke-width="7"/><g class="fx" fill="#fbd3ed" stroke="#f166a4"><path d="M766 264L785 326 848 347 785 368 766 430 747 368 684 347 747 326Z"/><circle cx="766" cy="347" r="30" fill="#c32b64"/></g><ellipse class="ripple" cx="334" cy="418" rx="89" ry="25" stroke="#ffbecf" fill="none" stroke-width="5"/>'
  };
  let markup=cast?patterns[cast]:'';
  if (rival) markup+='<path class="trail" d="M700 345Q550 430 400 345" fill="none" stroke="#85cde9" stroke-width="8"/><circle class="fx" cx="334" cy="346" r="48" fill="url(#blueGlow)"/>';
  layer.innerHTML=markup;
  if(cast && cast!==3){$('sentinel').classList.remove('hit');requestAnimationFrame(()=>$('sentinel').classList.add('hit'))}
  if(rival){$('mage').classList.remove('hit');requestAnimationFrame(()=>$('mage').classList.add('hit'))}
  $('combatText').textContent=[cast?names[cast]:'',rival?(read(8)>0?'WARD ABSORBED IMPACT':'HOLLOW PULSE'):''].filter(Boolean).join(' · ');
  messageUntil=performance.now()+650;
}
function render(){
  const [hp,rival,ess]=[read(0),read(1),read(2)],phase=read(11);
  $('playerVal').textContent=hp+' HP';$('rivalVal').textContent=rival+' HP';$('essenceVal').textContent=ess+' / 100';
  $('playerBar').style.width=hp+'%';$('rivalBar').style.width=rival+'%';$('essenceBar').style.width=ess+'%';
  $('warning').setAttribute('opacity',phase===1&&read(7)>=15?'1':'0');$('ward').setAttribute('opacity',read(8)>0?'1':'0');
  skillButtons.forEach((button,i)=>{const cd=read(3+i);button.disabled=!running||phase!==1||cd>0||ess<costs[i+1];$('cd'+(i+1)).textContent=cd>0?(cd/10).toFixed(1)+'s':ess<costs[i+1]?'LOW ESSENCE':'READY'});
  $('tip').textContent=phase===1&&read(7)>=15?'Hollow pulse incoming — raise your veil.':phase===1?'Ember Palm restores essence. Spend it on powerful spells.':'Choose your moment.';
  if(!running){overlay.hidden=false;start.hidden=false;$('phaseTitle').textContent='Ready?';$('phaseCopy').textContent='Choose your moment.';return}
  if(phase===0){overlay.hidden=false;start.hidden=true;$('phaseTitle').textContent=String(Math.ceil(read(9)/10));$('phaseCopy').textContent='Prepare to duel.'}
  else if(phase===1){overlay.hidden=true;if(lastPhase===0){$('combatText').textContent='DUEL';messageUntil=performance.now()+650}}
  else{overlay.hidden=false;start.hidden=false;start.textContent='Duel again ↻';$('phaseTitle').textContent=phase===2?'Victory':'Defeat';$('phaseCopy').textContent=phase===2?'Crimson Court is yours.':'Rebuild essence and protect your vitality.';running=false;}
  lastPhase=phase;
}
function reset(autostart=false){state=api.arena_start();pending=0;running=autostart;remainder=0;last=performance.now();lastPhase=-1;$('effects').replaceChildren();$('combatText').textContent='';start.textContent='Enter arena ↗';render()}
function choose(id){if(running&&read(11)===1&&!skillButtons[id-1].disabled&&!pending)pending=id}
function frame(now){
 if(!last)last=now;
 // Backgrounding pauses time rather than allowing a burst of stale attacks.
 if(running){remainder+=Math.min(100,Math.max(0,now-last));if(remainder>=100){remainder-=100;state=api.arena_tick(state,pending);pending=0;showEvent(read(10));render()}}
 if(messageUntil&&now>messageUntil){$('combatText').textContent='';messageUntil=0;$('effects').replaceChildren()}
 last=now;requestAnimationFrame(frame)
}
async function boot(){
 try {
  const response=await fetch('./arena.wasm');if(!response.ok)throw Error('WASM unavailable');
  const {instance}=await WebAssembly.instantiate(await response.arrayBuffer(),{});
  api=instance.exports;if(api.__wasm_call_ctors)api.__wasm_call_ctors();
  if(!api.arena_start||!api.arena_tick||!api.arena_read)throw Error('Invalid engine');
  state=api.arena_start();$('engine').textContent='BLOOD 0.0.25 · WASM';
  start.addEventListener('click',()=>reset(true));$('reset').addEventListener('click',()=>reset(false));
  skillButtons.forEach(b=>b.addEventListener('click',()=>choose(Number(b.dataset.action))));
  window.addEventListener('keydown',e=>{if(!e.repeat&&/^[1-4]$/.test(e.key))choose(Number(e.key))});
  document.addEventListener('visibilitychange',()=>{last=performance.now();remainder=0;pending=0});
  render();requestAnimationFrame(frame);
 }catch(e){$('engine').textContent='ENGINE UNAVAILABLE';$('phaseTitle').textContent='Engine unavailable';$('phaseCopy').textContent='Open this preview through a local web server.';start.disabled=true;for(const b of skillButtons)b.disabled=true;console.error(e)}
}
boot();
