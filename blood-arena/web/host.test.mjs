import { test } from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
const html=await readFile(new URL('PalmStrike-Crimson-Court.html',import.meta.url),'utf8');
const source=html.match(/<script type="module">([\s\S]+)<\/script>/)[1];
function element() {
 const events=new Map();
 return {textContent:'',style:{},hidden:false,disabled:false,dataset:{},innerHTML:'',
 setAttribute(k,v){this[k]=v},replaceChildren(){this.innerHTML=''},
 classList:{remove(){},add(){}},addEventListener(k,v){events.set(k,v)},
 click(){if(!this.disabled)events.get('click')?.({})},events};
}
async function launch(){
 let now=1000,q=[];
 const ids=new Map([...html.matchAll(/\bid="([^"]+)"/g)].map(m=>[m[1],element()]));
 const skills=Array.from({length:4},(_,i)=>({...element(),dataset:{action:String(i+1)}}));
 // Object spreading methods close over the same event map.
 const doc=element(),win=element();
 doc.getElementById=id=>{assert.ok(ids.has(id),'missing '+id);return ids.get(id)};
 doc.querySelectorAll=()=>skills;
 const errors=[];
 const ctx=vm.createContext({document:doc,window:win,WebAssembly,Uint8Array,atob,
 performance:{now:()=>now},requestAnimationFrame:fn=>{q.push(fn)},
 console:{error:e=>errors.push(String(e))}});
 vm.runInContext(source,ctx);
 for(let n=0;n<40&&!ids.get('engine').textContent.includes('WASM');n++)await new Promise(resolve=>setTimeout(resolve,5));
 assert.equal(ids.get('engine').textContent,'BLOOD 0.0.25 · WASM');
 const frame=(ms=100)=>{now+=ms;const callbacks=q;q=[];for(const fn of callbacks)fn(now)};
 return {ids,skills,frame,errors,doc,win};
}
test('standalone actual embedded engine, countdown, casting, reset',async()=>{
 const {ids,skills,frame,errors,win}=await launch();
 assert.equal(ids.get('phaseTitle').textContent,'Ready?');
 assert.ok(skills.every(b=>b.disabled));
 ids.get('start').click();
 assert.equal(ids.get('phaseTitle').textContent,'3');
 for(let i=0;i<29;i++)frame();
 assert.equal(ids.get('phaseTitle').textContent,'1');
 assert.ok(skills.every(b=>b.disabled));
 frame();assert.equal(ids.get('overlay').hidden,true);
 skills[0].click();frame();assert.equal(ids.get('rivalVal').textContent,'92 HP');
 assert.equal(ids.get('essenceVal').textContent,'55 / 100');
 assert.equal(ids.get('combatText').textContent,'EMBER PALM');
 win.events.get('keydown')({key:'2',repeat:false});frame();
 assert.equal(ids.get('rivalVal').textContent,'72 HP');
 assert.equal(ids.get('essenceVal').textContent,'30 / 100');
 assert.equal(ids.get('combatText').textContent,'SCARLET HALO');
 ids.get('reset').click();
 assert.equal(ids.get('playerVal').textContent,'100 HP');
 assert.equal(ids.get('rivalVal').textContent,'100 HP');
 assert.equal(ids.get('overlay').hidden,false);
 assert.deepEqual(errors,[]);
});
test('no queued cast after page visibility changes, idle defeat and rematch',async()=>{
 const {ids,skills,frame,doc,errors}=await launch();
 ids.get('start').click();for(let i=0;i<30;i++)frame();
 skills[0].click();doc.events.get('visibilitychange')();frame();
 assert.equal(ids.get('rivalVal').textContent,'100 HP');
 for(let i=0;i<160;i++)frame();
 assert.equal(ids.get('phaseTitle').textContent,'Defeat');
 assert.equal(ids.get('playerVal').textContent,'0 HP');
 assert.equal(ids.get('overlay').hidden,false);
 ids.get('start').click();assert.equal(ids.get('phaseTitle').textContent,'3');
 assert.equal(ids.get('playerVal').textContent,'100 HP');
 assert.deepEqual(errors,[]);
});
