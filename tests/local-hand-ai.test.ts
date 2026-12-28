import {test,expect} from 'bun:test';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash} from 'node:crypto';
import {manifest,verifyHandAsset,prepareHandModel,handAssetMime} from '../scripts/prepare-hand-ai.mjs';
import {HAND_MODEL_PATH,HAND_WASM_PATH,HAND_TRACKER_VERSION} from '../src/input/handTrackerAssets.ts';

test('model card pins exact public Google artifact and all three browser WASM variants; all files fit free static-asset limit',()=>{
 expect(manifest.model.sha256).toBe('fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1');
 expect(manifest.model.bytes).toBe(7819105);
 expect(manifest.model.license).toBe('Apache-2.0');
 expect(manifest.runtimeVersion).toBe(HAND_TRACKER_VERSION);
 expect(HAND_MODEL_PATH).toBe('/'+manifest.basePath+'/'+manifest.model.name);
 expect(HAND_WASM_PATH).toBe('/'+manifest.basePath+'/wasm');
 expect(manifest.wasm.filter((x:any)=>x.name.endsWith('.wasm'))).toHaveLength(3);
 expect(manifest.wasm.filter((x:any)=>x.name.endsWith('.js'))).toHaveLength(3);
 for(const e of [manifest.model,...manifest.wasm])expect(e.bytes).toBeLessThan(25*1024*1024);
 expect(handAssetMime('x.wasm')).toBe('application/wasm');
 expect(handAssetMime('x.task')).toBe('application/octet-stream');
});

test('build verification rejects truncated and tampered model bytes, and offline corrupt cache fails closed',async()=>{
 const original=Buffer.from('model fixture'),entry={name:'fixture',bytes:original.length,sha256:createHash('sha256').update(original).digest('hex')};
 expect(verifyHandAsset(original,entry)).toBe(original);
 expect(()=>verifyHandAsset(original.subarray(1),entry)).toThrow('bytes');
 expect(()=>verifyHandAsset(Buffer.alloc(original.length),entry)).toThrow('SHA-256');
 const cacheDir=await mkdtemp(join(tmpdir(),'ps-hand-ai-test-'));
 let downloads=0;
 try{
  const download=async()=>{downloads++;return Buffer.from('wrong');};
  await expect(prepareHandModel({cacheDir,offline:true,download})).rejects.toThrow('Offline build');
  expect(downloads).toBe(0);
  await expect(prepareHandModel({cacheDir,download})).rejects.toThrow('bytes');
  expect(downloads).toBe(1);
  await writeFile(join(cacheDir,manifest.model.name),'corrupt');
  await expect(prepareHandModel({cacheDir,download})).rejects.toThrow('failed verification');
  expect(downloads).toBe(1);
 }finally{await rm(cacheDir,{recursive:true,force:true});}
});

test('actual camera loader only references same-origin hand model and WASM directories',async()=>{
 const source=await Bun.file(new URL('../src/gestureEngine.ts',import.meta.url)).text();
 expect(source).toContain('FilesetResolver.forVisionTasks(HAND_WASM_PATH)');
 expect(source).toContain('modelAssetPath: HAND_MODEL_PATH');
 expect(source).not.toContain('cdn.jsdelivr.net');
 expect(source).not.toContain('storage.googleapis.com');
});
