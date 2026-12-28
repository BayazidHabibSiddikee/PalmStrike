import { build } from 'vite';
import { mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { stageRelease } from './stage-release.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root);
process.env.PALMSTRIKE_BASE_PATH = '/';
process.env.VITE_ARENA_URL = 'same-origin';
await build();
const parent = join(root, '.cloudflare/free');
mkdirSync(parent, {recursive:true});
const temporary = mkdtempSync(join(parent, 'build-'));
const site = join(temporary, 'site');
try {
  const { excluded } = stageRelease(root, site);
  writeFileSync(join(site, '_headers'), [
    '/*',
    '  Permissions-Policy: camera=(self), microphone=(self), geolocation=()',
    '  X-Content-Type-Options: nosniff',
    '  Referrer-Policy: strict-origin-when-cross-origin',
    '/assets/*',
    '  Cache-Control: public, max-age=31536000, immutable',
    ''
  ].join('\n'));
  const files = readdirSync(site, {recursive:true, withFileTypes:true}).filter(f=>f.isFile());
  if (files.length > 20000) throw Error('Cloudflare Free asset count exceeded');
  for (const file of files) {
    if (statSync(join(file.parentPath,file.name)).size > 25*1024*1024)
      throw Error('Cloudflare file too large: '+file.name);
  }
  const target = join(parent, 'site');
  rmSync(target, {force:true, recursive:true});
  renameSync(site,target);
  console.log('Staged',files.length,'files for Cloudflare Free. Excluded',excluded,'pending assets.');
} finally {
  rmSync(temporary,{recursive:true,force:true});
}
