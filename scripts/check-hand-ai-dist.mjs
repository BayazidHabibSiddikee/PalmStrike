import {readFile,readdir,lstat} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {manifest,verifyHandAsset} from './prepare-hand-ai.mjs';
const root=fileURLToPath(new URL('..',import.meta.url));
const base=join(root,process.argv.includes('--static-beta')?'dist-static-beta':process.argv.includes('--rehearsal')?'dist-rehearsal':'dist',manifest.basePath);
const expected=new Set([manifest.model.name,...manifest.wasm.map(e=>e.name),'LICENSE.txt','NOTICE.txt']);
const actual=new Set();
async function walk(dir,prefix=''){
  for(const entry of await readdir(dir,{withFileTypes:true})){
    const file=join(dir,entry.name),name=prefix+entry.name;
    if(entry.isSymbolicLink())throw Error('Unexpected symlink: '+name);
    if(entry.isDirectory())await walk(file,name+'/');
    else if(entry.isFile())actual.add(name);
    else throw Error('Unexpected entry: '+name);
  }
}
await walk(base);
if(actual.size!==expected.size||[...expected].some(name=>!actual.has(name)))throw Error('Unexpected hand-tracker build inventory');
let max=0,total=0;
for(const entry of [manifest.model,...manifest.wasm]){
  const bytes=verifyHandAsset(await readFile(join(base,entry.name)),entry);
  max=Math.max(max,bytes.length);total+=bytes.length;
}
for(const name of ['LICENSE.txt','NOTICE.txt']){
  const size=(await lstat(join(base,name))).size;
  if(!size)throw Error('Missing MediaPipe attribution');
  total+=size;
}
if(!(await readFile(join(base,'LICENSE.txt'))).equals(await readFile(join(root,'licenses/mediapipe-apache-2.0.txt'))))throw Error('License bytes changed');
if(max>25*1024*1024)throw Error('Hand-tracker asset exceeds Cloudflare single-file limit');
console.log(`Local AI output verified: ${actual.size} files, ${total} bytes, largest ${max} bytes (< 25 MiB).`);
