// Compare an independently acquired creator download with a pinned game file.
// This produces a byte-identity report only; it cannot establish where a file
// came from, and it never edits the manifest or clears a release hold.
import { createHash } from 'node:crypto';
import { readFileSync, lstatSync, realpathSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readVrmMeta, validateVrmMeta } from './check-assets.mjs';
const root=fileURLToPath(new URL('..',import.meta.url));
const manifest=JSON.parse(readFileSync(join(root,'scripts/asset-manifest.json'),'utf8'));
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
export function compareSource(entry, candidate) {
  const hash=sha(candidate);
  let meta;
  try{meta=readVrmMeta(candidate);}catch{}
  return {asset:entry.path,expected:entry.sha256,actual:hash,match:hash===entry.sha256,
    permissionsMatch:validateVrmMeta(meta,entry),sourceListings:entry.sources,
    notice:'Byte comparison only; source authenticity and current permissions require evidence. Release status unchanged.'};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const [asset,filename]=process.argv.slice(2);
  const e=manifest.assets.find(e=>e.path==='public/vrm/'+asset&&e.status==='review');
  if(!e||!filename)throw Error('Usage: node scripts/compare-vrm-source.mjs <held-file.vrm> <independent-download.vrm>');
  const st=lstatSync(filename);
  if(!st.isFile()||st.isSymbolicLink()||st.size>40*1024*1024)throw Error('Source must be a regular VRM file <=40 MiB');
  if(realpathSync(filename)===realpathSync(join(root,e.path)))throw Error('Use a separately obtained original download, not the repository copy.');
  const result=compareSource(e,readFileSync(filename));
  console.log(JSON.stringify(result,null,2));
  if(!result.match||!result.permissionsMatch)process.exitCode=1;
}
