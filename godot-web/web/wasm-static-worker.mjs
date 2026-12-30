// Candidate Cloudflare static asset route. Do not deploy this lab automatically.
export default {
 async fetch(request, env) {
  const url=new URL(request.url);
  if(url.pathname!=="/index.wasm")return env.ASSETS.fetch(request);
  if(request.method!=="GET"&&request.method!=="HEAD")return new Response(null,{status:405,headers:{Allow:"GET, HEAD"}});
  url.pathname="/index.wasm.gz";url.search="";
  const compressed=await env.ASSETS.fetch(new Request(url,{method:request.method}));
  if(!compressed.ok)return new Response("Engine unavailable",{status:503});
  const headers=new Headers({"Content-Type":"application/wasm","Content-Encoding":"gzip","Cache-Control":"no-cache","Vary":"Accept-Encoding","X-Content-Type-Options":"nosniff"});
  return new Response(request.method==="HEAD"?null:compressed.body,{headers,encodeBody:"manual"});
 }
};
