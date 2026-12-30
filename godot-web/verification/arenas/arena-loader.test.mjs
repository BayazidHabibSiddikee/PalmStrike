import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
const root=process.env.ARENA_DIR;if(!root)throw new Error('ARENA_DIR required');
let count=0,last=null;
globalThis.window={palmstrikeArenaBytes:(id,gen,value)=>last={id,gen,value}};
globalThis.fetch=async url=>{
 count++;
 const name=String(url).split('/').at(-1);
 if(!/^(mountain_dojo|sky_shrine|dark_arena|amber_aqueduct|frostbell_monastery)\.glb$/.test(name))return new Response(null,{status:404});
 return new Response(await fs.readFile(path.join(root,name)));
};
await import('../../web/arena-loader.mjs');
await window.palmstrikePrepareArenas();assert.equal(count,5);
await window.palmstrikePrepareArenas();assert.equal(count,5);
await window.palmstrikeArenaRequest('amber_aqueduct',2);assert.equal(count,5);assert.equal(last.value.byteLength,13458472);assert.equal(last.gen,2);
await window.palmstrikeArenaRequest('../unauthorized',3);assert.equal(count,5);assert.equal(typeof last.value,'string');
console.log('Arena prefetch, integrity, cache and invalid-ID checks: PASS');
