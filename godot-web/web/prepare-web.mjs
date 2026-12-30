import fs from 'node:fs/promises';
import path from 'node:path';
import {gzipSync,gunzipSync} from 'node:zlib';
import assert from 'node:assert/strict';
// Run only on a private staging directory with exported Godot output and
// bundled camera module. No writing to the user's live deployment.
const dir=process.argv[2];if(!dir)throw new Error('Pass a staging output directory');
const wasm=await fs.readFile(path.join(dir,'index.wasm'));
const gzip=gzipSync(wasm,{level:9});
assert.deepEqual(gunzipSync(gzip),wasm);
if(gzip.length>25*1024*1024)throw new Error('Compressed engine exceeds static asset limit');
await fs.writeFile(path.join(dir,'index.wasm.gz'),gzip);
const htmlPath=path.join(dir,'index.html');let html=await fs.readFile(htmlPath,'utf8');
if(!html.includes('src="/camera/camera.js"'))html=html.replace('</body>','<script type="module" src="/camera/camera.js"></script>\n</body>');
if(!html.includes('src="/camera/online.js"'))html=html.replace("</body>",'<script type="module" src="/camera/online.js"></script>\n</body>');
if(!html.includes('src="/camera/arena-loader.mjs"'))html=html.replace('</head>','<script type="module" src="/camera/arena-loader.mjs"></script>\n</head>');
await fs.writeFile(htmlPath,html);
await fs.unlink(path.join(dir,'index.wasm'));
console.log(JSON.stringify({rawWasm:wasm.length,gzipWasm:gzip.length}));
