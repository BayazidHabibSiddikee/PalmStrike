import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const mod=await WebAssembly.compile(await readFile(new URL('./arena.wasm',import.meta.url)));
const {exports:e}=await WebAssembly.instantiate(mod,{});
e.__wasm_call_ctors?.();
const get=(s,i)=>e.arena_read(s,i);
function ready(){let s=e.arena_start();for(let n=0;n<30;n++)s=e.arena_tick(s,1);return s}
test('no imports, initial state and countdown lock',()=>{
 assert.deepEqual(WebAssembly.Module.imports(mod),[]);
 let s=e.arena_start();assert.equal(get(s,9),30);
 for(let n=0;n<29;n++)s=e.arena_tick(s,1);
 assert.equal(get(s,11),0);assert.equal(get(s,9),1);assert.equal(get(s,1),100);
 s=e.arena_tick(s,1);assert.equal(get(s,11),1);assert.equal(get(s,1),100);
});
test('all spells and resource/cooldown rules',()=>{
 let s=ready();s=e.arena_tick(s,1);assert.deepEqual([get(s,1),get(s,2),get(s,3),get(s,10)],[92,55,5,1]);
 s=e.arena_tick(s,1);assert.equal(get(s,1),92);
 s=e.arena_tick(s,2);assert.deepEqual([get(s,1),get(s,2),get(s,4)],[72,30,12]);
 s=e.arena_tick(s,4);assert.equal(get(s,1),72);
 s=e.arena_tick(s,3);assert.equal(get(s,8),15);assert.equal(get(s,2),10);
 s=e.arena_tick(ready(),4);assert.deepEqual([get(s,0),get(s,1),get(s,2)],[100,74,10]);
});
test('telegraphed ward impact and idle defeat',()=>{
 let s=ready();for(let i=0;i<18;i++)s=e.arena_tick(s,0);
 assert.equal(get(s,7),18);
 s=e.arena_tick(s,3);s=e.arena_tick(s,0);assert.equal(get(s,0),96);assert.equal(get(s,10),8);
 s=ready();for(let i=0;i<160;i++)s=e.arena_tick(s,0);
 assert.equal(get(s,11),3);assert.equal(get(s,0),0);
 assert.equal(get(e.arena_tick(s,4),0),0);
});
test('winning stops combat and deterministic restart',()=>{
 let s=ready();for(let i=0;i<200&&get(s,11)===1;i++){
  const a=get(s,2)>=35&&get(s,6)<=1?4:get(s,2)>=25&&get(s,4)<=1?2:get(s,3)<=1?1:0;
  s=e.arena_tick(s,a);
 }
 assert.equal(get(s,11),2);assert.equal(get(s,1),0);
 assert.equal(get(e.arena_tick(s,1),0),get(s,0));
 assert.equal(e.arena_start(),e.arena_start());
});
test('invalid packed snapshot and deterministic long replay',()=>{
 assert.equal(e.arena_tick(144115188075855872n,1),e.arena_start());
 let a=ready(),b=ready();for(let i=0;i<1000;i++){
  const action=(i*19)%5;a=e.arena_tick(a,action);b=e.arena_tick(b,action);
  assert.equal(a,b);for(let n=0;n<3;n++)assert.ok(get(a,n)<=100);
 }
});
