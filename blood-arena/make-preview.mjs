import {readFile,writeFile} from 'node:fs/promises';
const dir=new URL('./web/',import.meta.url);
const [page,css,host,wasm]=await Promise.all(['index.html','arena.css','arena.mjs','arena.wasm'].map((n,i)=>readFile(new URL(n,dir),i===3?undefined:'utf8')));
const from="const response=await fetch('./arena.wasm');if(!response.ok)throw Error('WASM unavailable');\n  const {instance}=await WebAssembly.instantiate(await response.arrayBuffer(),{});";
if(!host.includes(from))throw Error('Host loader changed');
const script=host.replace(from,`const bytes=Uint8Array.from(atob('${wasm.toString('base64')}'),c=>c.charCodeAt(0));\n  const {instance}=await WebAssembly.instantiate(bytes,{});`);
const output=page.replace('<link rel="stylesheet" href="arena.css">',`<style>\n${css}\n</style>`).replace('<script type="module" src="arena.mjs"></script>',`<script type="module">\n${script.replaceAll('</script','<\\/script')}\n</script>`);
await writeFile(new URL('PalmStrike-Crimson-Court.html',dir),output);
console.log('Standalone preview',Buffer.byteLength(output),'bytes');
