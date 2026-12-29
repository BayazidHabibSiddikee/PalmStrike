// Offline integrity and release-evidence checks. A hash pins bytes; it is not a license.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, lstatSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const manifest = JSON.parse(readFileSync(join(root, 'scripts/asset-manifest.json'), 'utf8'));
const creditsPath = 'public/asset-credits.html';
const authoredPages = new Set([creditsPath,'public/privacy-policy.html']);
const required = Object.freeze({
  allowed_to_use_user: 'everyone', characterization_allowed_user: 'everyone',
  corporate_commercial_use: 'allow', personal_commercial_use: 'profit',
  modification: 'allow', redistribution: 'allow', violent_expression: 'allow',
  credit: 'unnecessary', version: '1',
});

export function validateVrmMeta(meta, entry) {
  if (!meta || meta.author !== entry.creator || meta.title !== entry.vrmTitle ||
      meta.allowedUserName !== 'Everyone' || meta.commercialUssageName !== 'Allow' ||
      meta.violentUssageName !== 'Allow' || meta.licenseName !== 'Other') return false;
  // VRM 0.x carries permissions in both URLs. Require HTTPS, the exact
  // authority/path and unambiguous advertised conditions in both.
  try {
    return [meta.otherPermissionUrl, meta.otherLicenseUrl].every(raw => {
      const u = new URL(raw);
      return u.origin === 'https://hub.vroid.com' && u.pathname === '/license' &&
        !u.username && !u.password && !u.hash &&
        Object.entries(required).every(([k,v]) => {
          const values = u.searchParams.getAll(k);
          return values.length === 1 && values[0] === v;
        });
    });
  } catch { return false; }
}

export function readVrmMeta(bytes) {
  if (bytes.length < 20 || bytes.subarray(0,4).toString() !== 'glTF' ||
      bytes.readUInt32LE(4) !== 2 || bytes.readUInt32LE(8) !== bytes.length ||
      bytes.readUInt32LE(16) !== 0x4e4f534a) throw new Error('invalid GLB header');
  const n = bytes.readUInt32LE(12);
  if (n === 0 || n > bytes.length - 20) throw new Error('invalid GLB JSON length');
  return JSON.parse(bytes.subarray(20,20+n).toString('utf8')).extensions?.VRM?.meta;
}

const escapeHtml = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function renderCredits(entries) {
  const entriesHtml = entries.filter(e => (e.path.startsWith('public/') || ['src/game/locomotionData.ts','src/game/directionalData.ts'].includes(e.path))).map(e => {
    const links = e.sources.filter(s => s.startsWith('https://')).map(s =>
      '<a href="' + escapeHtml(s) + '" rel="noreferrer">Source</a>').join(' · ');
    return '<li><strong>' + escapeHtml(e.name) + '</strong><br>' +
      escapeHtml(e.creator) + ' · ' + escapeHtml(e.license) +
      (links ? ' · ' + links : '') +
      (e.status === 'review' ? '<br><small>Provenance review pending.</small>' : '') + '</li>';
  }).join('\n');
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>PalmStrike — Asset credits</title><style>body{margin:0;background:#0f0d0c;color:#fff0d4;font:16px/1.6 system-ui,sans-serif}main{max-width:760px;margin:auto;padding:2rem 1.25rem}a{color:#f7ce84}li{margin:0 0 1rem}small{color:#dac7aa}h1{line-height:1.1}</style></head>
<body><main><h1>Asset credits</h1><p>Thank you to the creators who made these assets available. Included VRM files retain their embedded usage conditions. Custom models require their own permissions.</p>
<ul>${entriesHtml}</ul>
<p>See <a href="https://vroid.pixiv.help/hc/en-us/articles/360016417013-About-VRoid-Hub-s-conditions-of-use-and-VRM-license" rel="noreferrer">VRoid licensing guidance</a> and <a href="https://polyhaven.com/en/license" rel="noreferrer">Poly Haven CC0</a>. Attribution does not replace verification of provenance.</p>
<p>Hand tracking: Google MediaPipe Tasks Vision and Hand Landmarker (Full FP16), Apache License 2.0.
<a href="https://huggingface.co/litert-community/MediaPipe-HandLandmarker-Full" rel="noreferrer">Verified model card</a> ·
<a href="/hand-ai/0.10.35/LICENSE.txt">License</a> · <a href="/hand-ai/0.10.35/NOTICE.txt">Notice</a>.
The build pins the exact model and runtime artifacts separately; webcam inference is local.</p>
<p>PalmStrike's combat effects, arena geometry, procedural props and game sound code are maintained in the project. No external soundtrack is included by this asset manifest.</p></main></body></html>
`;
}

export function auditAssets(base, entries, {strict=false}={}) {
  const failures=[], pending=[], seen=new Set();
  for (const e of entries) {
    if (typeof e.path !== 'string' || !/^(public\/[^\\]+|src\/game\/(?:render-quality\.wasm|(?:locomotionData|directionalData)\.ts))$/.test(e.path) ||
        e.path.split('/').some(p=>p==='..'||p==='.'||!p) || authoredPages.has(e.path) || seen.has(e.path)) {
      failures.push('duplicate or invalid manifest path: '+e.path); continue;
    }
    seen.add(e.path);
    if (!/^[a-f0-9]{64}$/.test(e.sha256) || !['documented','review'].includes(e.status) ||
        !e.name || !e.creator || !e.license || !Array.isArray(e.sources) ||
        (e.status==='documented' && !e.sources.length) ||
        (e.status==='review' && !e.remaining)) {
      failures.push('incomplete manifest: '+e.path); continue;
    }
    try {
      // Public paths must resolve to actual regular files, not symlinked content.
      let p=base;
      for (const part of e.path.split('/')) {
        p=join(p,part);
        if(lstatSync(p).isSymbolicLink()) throw new Error('symlink not allowed');
      }
      if(!lstatSync(p).isFile()) throw new Error('not a file');
      const bytes=readFileSync(p);
      if (createHash('sha256').update(bytes).digest('hex')!==e.sha256) throw new Error('SHA-256 mismatch');
      if(e.path.endsWith('.vrm') && !validateVrmMeta(readVrmMeta(bytes),e)) throw new Error('VRM metadata conditions changed or missing');
      if(e.status==='review') pending.push(e.path+': '+e.remaining);
    } catch(err) { failures.push(e.path+': '+err.message); }
  }
  function walk(dir) {
    for(const item of readdirSync(dir,{withFileTypes:true})) {
      const full=join(dir,item.name), rel=relative(base,full).replaceAll('\\','/');
      if(item.isSymbolicLink()) failures.push('unreviewed symlink: '+rel);
      else if(item.isDirectory()) walk(full);
      else if(!item.isFile() || (!seen.has(rel)&&!authoredPages.has(rel))) failures.push('unreviewed public file: '+rel);
    }
  }
  try {
    walk(join(base,'public'));
    if (readFileSync(join(base,creditsPath),'utf8') !== renderCredits(entries)) failures.push('credits page is stale');
  } catch(err) { failures.push('public inventory: '+err.message); }
  if(strict) failures.push(...pending.map(p=>'RELEASE HOLD — '+p));
  return {failures,pending,checked:seen.size};
}

if (process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  if(process.argv.includes('--write-credits')) writeFileSync(join(root,creditsPath),renderCredits(manifest.assets));
  const result=auditAssets(root,manifest.assets,{strict:process.argv.includes('--strict')});
  console.log(`Checked ${result.checked} pinned assets; ${result.pending.length} provenance reviews open.`);
  for(const p of result.pending) console.log('Review: '+p);
  for(const f of result.failures) console.error(f);
  if(result.failures.length) process.exitCode=1;
}
