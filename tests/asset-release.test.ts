import { test, expect } from 'bun:test';
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, rmSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { auditAssets, readVrmMeta, validateVrmMeta, renderCredits } from '../scripts/check-assets.mjs';
import { BUNDLED_REPLAY_CAST } from '../src/game/replayCast.ts';
import { BUNDLED_VRM_MODELS } from '../src/vrmLibrary.ts';
const root=fileURLToPath(new URL('..',import.meta.url));
const manifest=JSON.parse(readFileSync(join(root,'scripts/asset-manifest.json'),'utf8'));

test('shipped files, VRM conditions, credits and replay digests agree',()=>{
  const report=auditAssets(root,manifest.assets);
  expect(report.failures).toEqual([]);
  expect(report.checked).toBe(12);
  const vrms=manifest.assets.filter((e:any)=>e.path.endsWith('.vrm'));
  expect(vrms).toHaveLength(BUNDLED_VRM_MODELS.length);
  for(const e of vrms) {
    expect(BUNDLED_REPLAY_CAST[e.sha256]).toBe(e.path.replace('public',''));
    expect(BUNDLED_VRM_MODELS.find(m=>m.url===BUNDLED_REPLAY_CAST[e.sha256])?.creator).toBe(e.creator);
  }
});
test('release check fails on documented outstanding reviews, not a false clearance',()=>{
  const report=auditAssets(root,manifest.assets,{strict:true});
  expect(report.pending).toHaveLength(4);
  expect(report.failures).toHaveLength(4);
  expect(report.failures.every((f:string)=>f.startsWith('RELEASE HOLD'))).toBe(true);
});
test('model metadata rejects contradictory permissions, spoof origin, duplicate params, wrong author',()=>{
  const entry=manifest.assets.find((e:any)=>e.path.endsWith('.vrm'));
  const meta=readVrmMeta(readFileSync(join(root,entry.path)));
  expect(validateVrmMeta(meta,entry)).toBe(true);
  for(const patch of [
    {violentUssageName:'Disallow'}, {author:'Other'}, {commercialUssageName:'Disallow'},
    {otherLicenseUrl:meta.otherLicenseUrl.replace('redistribution=allow','redistribution=disallow')},
    {otherPermissionUrl:meta.otherPermissionUrl+'&redistribution=disallow'},
    {otherLicenseUrl:meta.otherLicenseUrl.replace('hub.vroid.com','hub.vroid.com.example.org')},
    {otherPermissionUrl:''},
  ]) expect(validateVrmMeta({...meta,...patch},entry)).toBe(false);
  expect(()=>readVrmMeta(Buffer.alloc(20))).toThrow();
});
test('audit catches changed bytes, unreviewed file, stale credits and symlink',()=>{
  const dir=mkdtempSync(join(tmpdir(),'palmstrike-audit-'));
  try {
    mkdirSync(join(dir,'public'));
    const file=join(dir,'public/test.png');
    const data=Buffer.from('test fixture');
    const entries=[{path:'public/test.png',sha256:createHash('sha256').update(data).digest('hex'),
      name:'<example>',creator:'Original',license:'Project-original',sources:['test fixture'],status:'documented'}];
    writeFileSync(file,data);
    const credits=renderCredits(entries);
    expect(credits).toContain('&lt;example&gt;');
    writeFileSync(join(dir,'public/asset-credits.html'),credits);
    expect(auditAssets(dir,entries,{strict:true}).failures).toEqual([]);
    writeFileSync(file,'changed');
    writeFileSync(join(dir,'public/new.mp3'),'unreviewed');
    writeFileSync(join(dir,'public/asset-credits.html'),'stale');
    const failures=auditAssets(dir,entries).failures.join('\n');
    expect(failures).toContain('SHA-256 mismatch');
    expect(failures).toContain('unreviewed public file: public/new.mp3');
    expect(failures).toContain('credits page is stale');
    rmSync(file);
    symlinkSync('new.mp3',file);
    expect(auditAssets(dir,entries).failures.join('\n')).toContain('symlink not allowed');
  } finally {rmSync(dir,{recursive:true,force:true});}
});
