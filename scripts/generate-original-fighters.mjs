// Generate the project's own armored VRM assets using the locked Three.js exporter.
// No external images/models, no executable downloads. The cached bytes are audited.
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { ORIGINAL_FIGHTERS } from '../src/originalFighterCatalog.ts';
import { createPresetVrmBuffer, VRM_PRESETS } from '../src/vrmPresets.ts';

// GLTFExporter uses FileReader in browsers. Only the array-buffer operation
// needed by these texture-free procedural assets is adapted for Node.
globalThis.FileReader ??= class {
  readAsArrayBuffer(blob) {
    blob.arrayBuffer().then(result=>{
      this.result=result;
      this.onloadend?.();
    }).catch(error=>{this.error=error; this.onerror?.(error);});
  }
};
const root=fileURLToPath(new URL('..',import.meta.url));
const out=join(root,'.original-fighters-cache');
await mkdir(out,{recursive:true});
const entries=[];
for (const id of ['ronin_zero','arcane_shade']) {
  const buffer=Buffer.from(await createPresetVrmBuffer(id,true));
  const fileName=id.replaceAll('_','-')+'.vrm';
  const json=JSON.parse(buffer.subarray(20,20+buffer.readUInt32LE(12)).toString('utf8'));
  const meta=json.extensions.VRMC_vrm.meta;
  const triangles=json.meshes.flatMap(m=>m.primitives).reduce((n,p)=>n+json.accessors[p.indices].count/3,0);
  const model={id,name:VRM_PRESETS[id].name,creator:'PalmStrike Studio',fileName,bytes:buffer.length,triangles,
    meshDefinitions:json.meshes.length,primitives:json.meshes.flatMap(m=>m.primitives).length,url:'/original-fighters/'+fileName,
    accent:'#'+VRM_PRESETS[id].accentColor.toString(16).padStart(6,'0'),sha256:createHash('sha256').update(buffer).digest('hex')};
  if(meta.name!==model.name||meta.authors[0]!==model.creator||!meta.allowExcessivelyViolentUsage||meta.commercialUsage!=='corporation'||!meta.allowRedistribution) throw Error('Original VRM metadata invalid');
  if(triangles<3000||triangles>60000||buffer.length>8*1024*1024)throw Error('Original fighter exceeds expected budget');
  const pinned=ORIGINAL_FIGHTERS.find(m=>m.id===id);
  if(JSON.stringify(pinned)!==JSON.stringify(model)) throw Error('Generated original fighter differs from pinned catalog: '+id);
  await writeFile(join(out,fileName),buffer);
  entries.push(model);
}
await writeFile(join(out,'manifest.json'),JSON.stringify(entries,null,2)+'\n');
console.log(JSON.stringify(entries,null,2));
