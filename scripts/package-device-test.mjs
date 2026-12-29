// Build a standalone private test host with only reviewed rehearsal assets.
// A pre-installed Bun runtime is required; no credentials or certs are bundled.
import { cp,mkdir,readFile,rm,writeFile,readdir,lstat } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { resolve,join,relative } from 'node:path';
const output=resolve('device-test-bundle');
const result=spawnSync('bun',['run','build:rehearsal'],{stdio:'inherit',env:{...process.env,VITE_ARENA_URL:'same-origin',VITE_DIRECT_P2P_BETA:'0'}});
if(result.status!==0)throw Error('Device test build failed');
await rm(output,{recursive:true,force:true});
await mkdir(output,{recursive:true});
const bundle=spawnSync('bun',['build','server.ts','--target=bun','--external','vite','--define','process.env.NODE_ENV="production"','--define','process.env.PALMSTRIKE_REHEARSAL="1"','--outfile',resolve(output,'device-host.mjs')],{stdio:'inherit'});
if(bundle.status!==0)throw Error('Device host bundle failed');
await cp('dist-rehearsal',resolve(output,'dist-rehearsal'),{recursive:true});
await writeFile(resolve(output,'README.md'),await readFile('docs/PRIVATE_DEVICE_TEST.md'));
const hashes=[];
async function walk(dir){
 for(const name of (await readdir(dir)).sort()){
   const file=join(dir,name),st=await lstat(file);
   if(st.isSymbolicLink())throw Error('Symlink forbidden in package');
   if(st.isDirectory())await walk(file);
   else if(st.isFile())hashes.push(createHash('sha256').update(await readFile(file)).digest('hex')+'  '+relative(output,file).replaceAll('\\','/'));
   else throw Error('Unexpected entry: '+file);
 }
}
await walk(output);
await writeFile(resolve(output,'SHA256SUMS.txt'),hashes.join('\n')+'\n');
console.log('Private device test ready: '+hashes.length+' checked files in device-test-bundle (requires Bun; not a public release).');
