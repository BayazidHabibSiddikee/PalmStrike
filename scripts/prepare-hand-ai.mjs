// Build-time only. Model is fetched from its official Google URL once and
// accepted only when exact size/hash match the Apache-2.0 model card.
import { createHash, randomUUID } from 'node:crypto';
import { readFile,writeFile,mkdir,rename,rm,lstat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { dirname,join,resolve } from 'node:path';

const root=fileURLToPath(new URL('..',import.meta.url));
export const manifest=JSON.parse(await readFile(join(root,'scripts/hand-ai-manifest.json'),'utf8'));
const require=createRequire(import.meta.url);
const exec=promisify(execFile);
export function verifyHandAsset(bytes,entry){
  if(bytes.length!==entry.bytes)throw new Error(`${entry.name}: expected ${entry.bytes} bytes, got ${bytes.length}`);
  if(createHash('sha256').update(bytes).digest('hex')!==entry.sha256)throw new Error(`${entry.name}: SHA-256 mismatch`);
  return bytes;
}
async function readRegular(path,entry){
  const info=await lstat(path);
  if(!info.isFile()||info.isSymbolicLink()||info.size!==entry.bytes)throw new Error(`${entry.name}: not a pinned regular file`);
  return verifyHandAsset(await readFile(path),entry);
}
async function downloadModel(path,entry){
  // Fetch is portable. The curl fallback supports proxy-configured build
  // sandboxes. Both use only the one official public artifact URL.
  let bytes;
  try{
    const response=await fetch(entry.url,{redirect:'error',signal:AbortSignal.timeout(25000)});
    if(!response.ok||!response.body)throw new Error(`HTTP ${response.status}`);
    const reader=response.body.getReader(),chunks=[];let total=0;
    while(true){
      const {value,done}=await reader.read();if(done)break;
      total+=value.length;
      if(total>entry.bytes){await reader.cancel();throw new Error('Model response exceeds pinned length');}
      chunks.push(Buffer.from(value));
    }
    bytes=Buffer.concat(chunks,total);
  }catch(error){
    try{
      await exec('curl',['--fail','--silent','--show-error','--max-time','40','--max-filesize',String(entry.bytes),'--proto','=https','--output',path,entry.url],{timeout:45000});
      bytes=await readFile(path);
    }catch(curlError){
      throw new Error('Cannot fetch the pinned hand model at build time. Restore a verified cache or retry with network access.',{cause:curlError});
    }
  }
  verifyHandAsset(bytes,entry);
  return bytes;
}

export async function prepareHandModel({cacheDir=join(root,'.hand-ai-cache'),offline=false,download=downloadModel}={}){
  await mkdir(cacheDir,{recursive:true});
  const entry=manifest.model,cache=join(cacheDir,entry.name);
  // Existing corrupt cache fails loudly rather than silently using it.
  try{return await readRegular(cache,entry);}catch(error){
    if(error.code!=='ENOENT')throw new Error(`${entry.name}: cached artifact failed verification; remove it and rebuild.`,{cause:error});
  }
  if(offline)throw new Error('Offline build needs a previously verified hand model in .hand-ai-cache.');
  const temp=join(cacheDir,`model-${randomUUID()}.tmp`);
  try{
    const bytes=verifyHandAsset(await download(temp,entry),entry);
    await writeFile(temp,bytes);
    await rename(temp,cache);
    return bytes;
  }finally{await rm(temp,{force:true});}
}

/** The npm lockfile and the explicit hashes must agree. No browser CDN fallback. */
export async function prepareHandTracker(options={}){
  const pkgDir=dirname(require.resolve('@mediapipe/tasks-vision'));
  const pkg=JSON.parse(await readFile(join(pkgDir,'package.json'),'utf8'));
  if(pkg.version!==manifest.runtimeVersion||pkg.license!=='Apache-2.0')throw new Error('MediaPipe runtime version/license changed; review manifest before building.');
  const assets=new Map();
  for(const e of manifest.wasm)assets.set(`${manifest.basePath}/${e.name}`,await readRegular(join(pkgDir,e.name),e));
  assets.set(`${manifest.basePath}/${manifest.model.name}`,await prepareHandModel(options));
  assets.set(`${manifest.basePath}/LICENSE.txt`,await readFile(join(root,'licenses/mediapipe-apache-2.0.txt')));
  assets.set(`${manifest.basePath}/NOTICE.txt`,Buffer.from(
    'MediaPipe Tasks Vision and Hand Landmarker (Full FP16) — Google LLC / MediaPipe contributors.\n'+
    'Apache License 2.0. Unmodified model and runtime binaries.\n'+
    `Runtime: @mediapipe/tasks-vision@${manifest.runtimeVersion}\nModel source: ${manifest.model.url}\nModel card: ${manifest.model.modelCard}\nSHA-256: ${manifest.model.sha256}\n`));
  return assets;
}
export function handAssetMime(name){
  return name.endsWith('.wasm')?'application/wasm':name.endsWith('.js')?'text/javascript; charset=utf-8':
    name.endsWith('.txt')?'text/plain; charset=utf-8':'application/octet-stream';
}

/** Vite emits the audited files only into dist; source stays small. Dev serves
 * only exact known filenames, not the cache directory or arbitrary paths. */
export function handTrackerPlugin(){
  let pending;
  const getAssets=()=>pending??=prepareHandTracker({offline:process.env.PALMSTRIKE_HAND_AI_OFFLINE==='1'});
  let command;
  return {
    name:'palmstrike-hand-tracker-assets',
    configResolved(config){command=config.command;},
    async buildStart(){
      if(command!=='build')return;
      for(const [fileName,source] of await getAssets())this.emitFile({type:'asset',fileName,source});
    },
    async configureServer(server){
      const assets=await getAssets();
      server.middlewares.use((req,res,next)=>{
        const name=(req.url||'').split('?')[0].replace(/^\//,'');
        const bytes=assets.get(name);
        if(!bytes)return next();
        res.setHeader('Content-Type',handAssetMime(name));
        res.setHeader('Content-Length',String(bytes.length));
        res.setHeader('Cache-Control','no-cache');
        res.end(bytes);
      });
    },
  };
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const assets=await prepareHandTracker({offline:process.argv.includes('--offline')});
  console.log('Verified local hand-tracker artifacts:',assets.size,[...assets.values()].reduce((n,b)=>n+b.length,0),'bytes');
}
