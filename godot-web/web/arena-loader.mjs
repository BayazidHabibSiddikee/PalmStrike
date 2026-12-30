// Fixed original arena assets: same-origin, bounded length, digest-checked, one decoded map.
const META={"mountain_dojo":[4602884,"73ed1c7dfed6d9923050f8975b5cbf1e02840af6a821b8a025e755719a6a49c9"],"sky_shrine":[2949448,"beddfb23dfb21266d2916949b6549cb9bc32f750354713d5bd1fcb9c10399301"],"dark_arena":[6812688,"ea672f3a5c4fc59ccd5009ffb687809ac05da0e0345b736cd02db487011cf04b"],"amber_aqueduct":[13458472,"376f8df0a8a7bc4889ebbf28b67d4ef54efa198430c109a326348b0fc12623b8"],"frostbell_monastery":[10116628,"43e61d9b6c001156198a3b8f45a90a4d1df6cfd46705c7b4f3a5d96abbd925d9"]};
const bytes=new Map(),pending=new Map();
async function fetchArena(id){
 if(!Object.hasOwn(META,id))throw new Error('Unknown arena');
 if(bytes.has(id))return bytes.get(id);
 if(pending.has(id))return pending.get(id);
 const task=(async()=>{
  const [size,digest]=META[id], controller=new AbortController();
  const timeout=setTimeout(()=>controller.abort(),20000);
  try {
   const r=await fetch('/arenas/'+id+'.glb',{signal:controller.signal,cache:'force-cache'});
   if(!r.ok||!r.body)throw new Error('Arena unavailable');
   const reader=r.body.getReader(),out=new Uint8Array(size);let offset=0;
   for(;;){const {done,value}=await reader.read();if(done)break;if(offset+value.length>size){await reader.cancel();throw new Error('Arena oversized')}out.set(value,offset);offset+=value.length}
   if(offset!==size)throw new Error('Arena length mismatch');
   const actual=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',out)),x=>x.toString(16).padStart(2,'0')).join('');
   if(actual!==digest)throw new Error('Arena integrity failure');
   bytes.set(id,out);return out
  }finally{clearTimeout(timeout)}
 })();
 pending.set(id,task);
 try{return await task}finally{pending.delete(id)}
}
window.palmstrikeArenaRequest=async(id,generation)=>{
 try{const data=await fetchArena(id);window.palmstrikeArenaBytes?.(id,generation,data)}
 catch(e){window.palmstrikeArenaBytes?.(id,generation,String(e))}
};
// Do not join an online queue until all alternative map bytes are available;
// only one map is ever decoded/rendered by Godot.
window.palmstrikePrepareArenas=async()=>{for(const id of Object.keys(META))await fetchArena(id);return true};
