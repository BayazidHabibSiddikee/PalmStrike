import {expect,test} from 'bun:test';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {PREFERRED_FIGHTERS} from '../src/preferredFighterCatalog.ts';
import {HUMAN_FIGHTERS} from '../src/humanFighterCatalog.ts';
import {ORIGINAL_FIGHTERS} from '../src/originalFighterCatalog.ts';
import {preferredStaticEntries,reviewedPublicAssets,rehearsalAssetsPlugin} from '../scripts/rehearsal-assets.mjs';
import {readVrmMeta,validateVrmMeta} from '../scripts/check-assets.mjs';

const entries=JSON.parse(readFileSync(new URL('../scripts/asset-manifest.json',import.meta.url),'utf8')).assets;
test('same-character preferred cast selects exactly the two user-confirmed original source bytes',()=>{
  expect(PREFERRED_FIGHTERS.map(m=>m.id)).toEqual(['dress-style','space-suit']);
  expect(PREFERRED_FIGHTERS.every(m=>m.sourceUrl.includes('/characters/1245908975744054638/'))).toBe(true);
  expect(PREFERRED_FIGHTERS.reduce((sum,m)=>sum+m.triangles,0)).toBe(79819);
  for(const {model,entry} of preferredStaticEntries(entries)){
    expect(entry.status).toBe('documented');
    expect(entry.provenance).toContain('User confirmed');
    expect(entry.provenance).toContain('No independent');
    const bytes=readFileSync(new URL('../'+entry.path,import.meta.url));
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(model.sha256);
    expect(bytes.length).toBe(model.bytes);
    expect(bytes.length).toBeLessThan(25*1024*1024);
    expect(validateVrmMeta(readVrmMeta(bytes),entry)).toBe(true);
    const j=JSON.parse(bytes.subarray(20,20+bytes.readUInt32LE(12)).toString());
    expect(j.images.length).toBeGreaterThan(40);
    expect(j.images.every((i:any)=>Number.isInteger(i.bufferView)&&!i.uri)).toBe(true);
    expect(j.meshes.flatMap((m:any)=>m.primitives).reduce((sum:number,p:any)=>sum+j.accessors[p.indices].count/3,0)).toBe(model.triangles);
  }
  expect(HUMAN_FIGHTERS.map(m=>m.id)).toEqual(['atlas','nyra']);
  expect(ORIGINAL_FIGHTERS.map(m=>m.id)).toEqual(['ronin_zero','arcane_shade']);
  expect(entries.filter((e:any)=>e.status==='review').map((e:any)=>e.path)).toEqual(['public/vrm/long-hair.vrm','public/vrm/retro-26.vrm']);
  expect(reviewedPublicAssets(entries).every((e:any)=>!e.path.endsWith('.vrm'))).toBe(true);
});
test('preferred public cast refuses missing or changed source evidence even if assets otherwise exist',()=>{
  for(const patch of [{status:'review'},{sha256:'changed'},{creator:'unknown'},{provenance:undefined},{sources:[]}]){
    expect(()=>preferredStaticEntries(entries.map((e:any)=>e.path.endsWith('dress-style.vrm')?{...e,...patch}:e))).toThrow('source evidence or pin missing');
  }
});
test('actual static packaging emits the exact pair and creator links without unselected models',()=>{
  const emitted=new Map<string,Buffer|string>();
  rehearsalAssetsPlugin({staticBeta:true}).buildStart.call({emitFile:(file:any)=>emitted.set(file.fileName,file.source)});
  expect([...emitted.keys()].filter(p=>p.endsWith('.vrm')).sort()).toEqual(['preferred-fighters/dress-style.vrm','preferred-fighters/space-suit.vrm']);
  for(const m of PREFERRED_FIGHTERS){
    expect(createHash('sha256').update(emitted.get(m.url.slice(1))!).digest('hex')).toBe(m.sha256);
    expect(emitted.get('asset-credits.html')).toContain(m.sourceUrl);
  }
  expect(emitted.get('asset-credits.html')).not.toContain('Long Hair');
  expect(emitted.get('asset-credits.html')).not.toContain('Retro 26');
});
