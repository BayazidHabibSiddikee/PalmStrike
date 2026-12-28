// Build a host directory for private testing, without node_modules.
// A pre-installed Bun runtime is required; the model/assets are embedded in dist.
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
const output=resolve('lan-bundle');
const args=['run','build'];
const result=spawnSync('bun',args,{stdio:'inherit',env:process.env});
if(result.status!==0)throw Error('LAN build failed');
await rm(output,{recursive:true,force:true});
await mkdir(output,{recursive:true});
const bundle=spawnSync('bun',['build','server.ts','--target=bun','--external','vite','--define','process.env.NODE_ENV="production"','--outfile',resolve(output,'lan-host.mjs')],{stdio:'inherit'});
if(bundle.status!==0)throw Error('LAN host bundle failed');
await cp('dist',resolve(output,'dist'),{recursive:true});
await writeFile(resolve(output,'README.md'),await readFile('docs/LAN_EDITION.md'));
console.log('Private LAN host bundle ready: lan-bundle (requires Bun; not cleared for redistribution).');
