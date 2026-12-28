// A separate local-only review-free rehearsal. Never relax the normal release gate.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, lstatSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { auditAssets, renderCredits } from './check-assets.mjs';
const root = fileURLToPath(new URL('..', import.meta.url));
const manifest = JSON.parse(readFileSync(join(root,'scripts/asset-manifest.json'),'utf8'));
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
export function reviewedPublicAssets(entries) {
  return entries.filter(e => e.status === 'documented' && e.path.startsWith('public/') && !e.path.endsWith('.vrm'));
}
export function rehearsalAssetsPlugin() {
  return {
    name:'palmstrike-review-free-rehearsal',
    buildStart() {
      const audit = auditAssets(root,manifest.assets);
      if (audit.failures.length) throw Error(audit.failures.join('\n'));
      for (const e of reviewedPublicAssets(manifest.assets)) {
        this.emitFile({type:'asset',fileName:e.path.slice(7),source:readFileSync(join(root,e.path))});
      }
      this.emitFile({type:'asset',fileName:'asset-credits.html',source:renderCredits(manifest.assets.filter(e=>e.status==='documented'&&!e.path.endsWith('.vrm')))});
      this.emitFile({type:'asset',fileName:'REHEARSAL.txt',source:'Local rehearsal only. Third-party VRM files under review are excluded. Not the final visual release.\n'});
    }
  };
}
export function checkRehearsal(base, entries=manifest.assets) {
  const expected = new Map(reviewedPublicAssets(entries).map(e=>[e.path.slice(7),e.sha256]));
  const blocked = new Set(entries.filter(e=>e.status==='review').map(e=>e.sha256));
  const seen = new Set();
  function walk(dir) {
    for(const name of readdirSync(dir)) {
      const path=join(dir,name), rel=relative(base,path).replaceAll('\\','/'), st=lstatSync(path);
      if(st.isSymbolicLink()) throw Error('Unexpected symlink: '+rel);
      if(st.isDirectory()) {walk(path);continue;}
      if(!st.isFile()) throw Error('Unexpected entry: '+rel);
      const bytes=readFileSync(path), hash=digest(bytes);
      if(blocked.has(hash)||/\.vrm$/i.test(rel)||rel.startsWith('vrm/')) throw Error('Held avatar present: '+rel);
      if(expected.has(rel)) {
        if(hash!==expected.get(rel)) throw Error('Asset bytes changed: '+rel);
        seen.add(rel);
      } else if(!/^(?:assets\/[^/]+|hand-ai\/[^/]+\/(?:wasm\/)?[^/]+|index\.html|asset-credits\.html|REHEARSAL\.txt)$/.test(rel)) {
        throw Error('Unexpected public file: '+rel);
      }
    }
  }
  walk(base);
  if(seen.size!==expected.size) throw Error('Documented public assets missing');
  const credits=renderCredits(entries.filter(e=>e.status==='documented'&&!e.path.endsWith('.vrm')));
  if(readFileSync(join(base,'asset-credits.html'),'utf8')!==credits) throw Error('Rehearsal credits stale');
  if(!lstatSync(join(base,'REHEARSAL.txt')).isFile()) throw Error('Missing rehearsal marker');
  return seen.size;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)&&process.argv.includes('--check')){
  console.log('Rehearsal output verified: '+checkRehearsal(join(root,'dist-rehearsal'))+' documented public assets; zero held VRMs.');
}
