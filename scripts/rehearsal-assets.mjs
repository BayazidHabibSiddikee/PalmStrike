import { ORIGINAL_FIGHTERS } from '../src/originalFighterCatalog.ts';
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
const rehearsalCredits=(entries,originals)=>renderCredits(entries.filter(e=>e.status==='documented'&&!e.path.endsWith('.vrm')))
  .replace('</main>', originals.length?'<p>Original armored fighters Ronin Zero and Arcane Shade: PalmStrike Studio, generated from project source. No third-party character models included.</p></main>':'</main>');
export function rehearsalAssetsPlugin({staticBeta=false}={}) {
  return {
    name:'palmstrike-review-free-rehearsal',
    transformIndexHtml(html) {
      // Only the separate rehearsal removes external ad/font requests.
      if(staticBeta)html=html.replace('challenge friends online, and master five combat arenas.', 'train against local opponents and explore five combat arenas.').replace('gesture combat, online rooms, and adaptive local opponents.', 'gesture combat and adaptive local opponents. Multiplayer is paused in this solo beta.');
      return html.replace(/\s*<meta name="google-adsense-account"[^>]*>/g,'')
        .replace(/\s*<script[^>]*src="https:\/\/pagead2\.googlesyndication\.com[^"]*"[^>]*><\/script>/g,'')
        .replace(/\s*<link[^>]*href="https:\/\/fonts\.(?:googleapis|gstatic)\.com[^"]*"[^>]*>/g,'')
        .replace('<title>PalmStrike – The Gesture Arena</title>',staticBeta?`<title>PalmStrike | Solo Camera Beta</title><meta name="robots" content="noindex, nofollow"><meta http-equiv="Content-Security-Policy" content="default-src 'self' data: blob:; script-src 'self' 'wasm-unsafe-eval' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; worker-src 'self' blob:; media-src 'self' blob: data:; connect-src 'self' blob: data:; frame-src 'none'; object-src 'none'; base-uri 'self'">`:'<title>PalmStrike Private Device Test</title>');
    },
    buildStart() {
      const audit = auditAssets(root,manifest.assets);
      if (audit.failures.length) throw Error(audit.failures.join('\n'));
      for (const e of reviewedPublicAssets(manifest.assets)) {
        this.emitFile({type:'asset',fileName:e.path.slice(7),source:readFileSync(join(root,e.path))});
      }
      for(const m of ORIGINAL_FIGHTERS){
        const bytes=readFileSync(join(root,'.original-fighters-cache',m.fileName));
        if(digest(bytes)!==m.sha256) throw Error('Original fighter hash mismatch: '+m.fileName);
        this.emitFile({type:'asset',fileName:m.url.slice(1),source:bytes});
      }
      this.emitFile({type:'asset',fileName:'asset-credits.html',source:rehearsalCredits(manifest.assets,ORIGINAL_FIGHTERS)});
      this.emitFile({type:'asset',fileName:'REHEARSAL.txt',source:'Local rehearsal only. Third-party VRM files under review are excluded. Not the final visual release.\n'});
    }
  };
}
export function checkRehearsal(base, entries=manifest.assets, originals=entries===manifest.assets?ORIGINAL_FIGHTERS:[]) {
  const expected = new Map(reviewedPublicAssets(entries).map(e=>[e.path.slice(7),e.sha256]));
  for(const m of originals) expected.set(m.url.slice(1),m.sha256);
  const blocked = new Set(entries.filter(e=>e.status==='review').map(e=>e.sha256));
  const seen = new Set();
  function walk(dir) {
    for(const name of readdirSync(dir)) {
      const path=join(dir,name), rel=relative(base,path).replaceAll('\\','/'), st=lstatSync(path);
      if(st.isSymbolicLink()) throw Error('Unexpected symlink: '+rel);
      if(st.isDirectory()) {walk(path);continue;}
      if(!st.isFile()) throw Error('Unexpected entry: '+rel);
      const bytes=readFileSync(path), hash=digest(bytes);
      if(blocked.has(hash)||(/\.vrm$/i.test(rel)&&!expected.has(rel))||rel.startsWith('vrm/')) throw Error('Held avatar present: '+rel);
      if(expected.has(rel)) {
        if(hash!==expected.get(rel)) throw Error('Asset bytes changed: '+rel);
        seen.add(rel);
      } else if(!/^(?:assets\/[^/]+|hand-ai\/[^/]+\/(?:wasm\/)?[^/]+|index\.html|asset-credits\.html|REHEARSAL\.txt)$/.test(rel)) {
        throw Error('Unexpected public file: '+rel);
      }
    }
  }
  walk(base);
  if(base===join(root,'dist-rehearsal')||base===join(root,'dist-static-beta')){
    const html=readFileSync(join(base,'index.html'),'utf8');
    if(/pagead2\.googlesyndication|google-adsense-account|fonts\.(?:googleapis|gstatic)\.com/.test(html))throw Error('Unexpected remote ad/font request in rehearsal HTML');
  }
  if(seen.size!==expected.size) throw Error('Documented public assets missing');
  const credits=rehearsalCredits(entries,originals);
  if(readFileSync(join(base,'asset-credits.html'),'utf8')!==credits) throw Error('Rehearsal credits stale');
  if(!lstatSync(join(base,'REHEARSAL.txt')).isFile()) throw Error('Missing rehearsal marker');
  return seen.size;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)&&process.argv.includes('--check')){
  console.log('Rehearsal output verified: '+checkRehearsal(join(root,process.argv.includes('--static-beta')?'dist-static-beta':'dist-rehearsal'))+' verified assets including original fighters; zero held VRMs.');
}
