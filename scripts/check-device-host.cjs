// Local private-package HTTP/S and socket checks. For trusted HTTPS, provide
// LAN_TLS_CERT and a cert containing localhost + loopback IP SANs. This
// explicitly trusts the test certificate; it never disables TLS validation.
const assert=require('node:assert/strict');
const fs=require('node:fs'),http=require('node:http'),https=require('node:https');
const WebSocket=require('ws');
const base=new URL(process.env.PALMSTRIKE_BROWSER_URL||'http://127.0.0.1:4173/');
assert.equal(base.hostname,'127.0.0.1','Loopback test only');
const tls=base.protocol==='https:';
const ca=tls?fs.readFileSync(process.env.LAN_TLS_CERT):undefined;
const options=tls?{ca,servername:'localhost'}:{};
function get(url,headers={}){
 return new Promise((resolve,reject)=>(tls?https:http).get(new URL(url,base),{...options,headers},res=>{
   const chunks=[];res.on('data',buf=>chunks.push(buf));res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,body:Buffer.concat(chunks)}));
 }).on('error',reject));
}
function socket(origin,host){
 return new Promise((resolve,reject)=>{
   const url=new URL('/ws/arena',base);url.protocol=tls?'wss:':'ws:';
   const s=new WebSocket(url,{...options,origin,headers:host?{Host:host}:undefined});
   s.on('open',()=>{s.close();resolve(101);});
   s.on('unexpected-response',(_req,res)=>{res.resume();resolve(res.statusCode);});
   s.on('error',reject);
 });
}
async function check(){
 const healthy=await get('/api/health');
 assert.equal(healthy.status,200);
 assert.ok(healthy.headers['content-security-policy'].includes("connect-src 'self' "+base.origin+' '+(tls?'wss:':'ws:')+'//'+base.host));
 assert.equal(healthy.headers['permissions-policy'],'camera=(self), microphone=()');
 assert.equal((await get('/api/health',{Host:'foreign.example'})).status,403);
 assert.equal((await get('/vrm/dress-style.vrm')).status,404);
 const avatar=await get('/original-fighters/ronin-zero.vrm');assert.equal(avatar.status,200);
 assert.equal(require('node:crypto').createHash('sha256').update(avatar.body).digest('hex'),'9cad99408e2a7d8489c647ef5ea61f913f73dc4d10a5cda35723be0690f58b34');
 const html=await get('/');assert.equal(html.status,200);
 assert.ok(!/pagead2\.googlesyndication|google-adsense-account|fonts\.(?:googleapis|gstatic)\.com/.test(html.body.toString()));
 assert.equal(await socket(base.origin),101);
 assert.equal(await socket('https://evil.example'),401);
 assert.equal(await socket(base.origin,'foreign.example'),401);
 console.log('Private host: trusted transport, CSP, Host/Origin checks, original avatar bytes, no held model or ad/font markup.');
}
check().catch(e=>{console.error(e.message);process.exitCode=1;});
