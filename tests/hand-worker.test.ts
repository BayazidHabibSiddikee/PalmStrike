import { expect, test } from 'bun:test';
import { HandWorkerClient } from '../src/input/handWorkerClient.ts';
import type { HandWorkerReply, HandWorkerRequest } from '../src/input/handWorkerProtocol.ts';
class Port {
  onmessage:((e:MessageEvent<HandWorkerReply>)=>void)|null=null;
  onerror:((e:ErrorEvent)=>void)|null=null;
  onmessageerror:((e:MessageEvent)=>void)|null=null;
  sent:HandWorkerRequest[]=[];
  terminated=0;
  transfers:Transferable[][]=[];
  postMessage(message:HandWorkerRequest, transfer:Transferable[]=[]){this.sent.push(message);this.transfers.push(transfer);}
  terminate(){this.terminated++;}
  reply(data:HandWorkerReply){this.onmessage?.({data} as MessageEvent<HandWorkerReply>);}
}
function bitmap(){let closed=0;return {image:{close:()=>closed++} as unknown as ImageBitmap,closed:()=>closed};}
async function start(port:Port, timeout=1000){const client=new HandWorkerClient(port,timeout,1000);const pending=client.start(true);port.reply({kind:'ready'});await pending;return client;}
const empty={landmarks:[],handedness:[]};
test('transfers the bitmap exactly once; drops extra frames; accepts only the matching result',async()=>{
 const port=new Port(),client=await start(port);
 const a=bitmap(),b=bitmap(),waiting=client.detect(a.image,1234);
 expect(port.sent[1]).toEqual({kind:'frame',id:1,bitmap:a.image,timestamp:1234});
 expect(port.transfers[1]).toEqual([a.image]);
 await expect(client.detect(b.image,1235)).rejects.toThrow();
 expect(b.closed()).toBe(1);expect(port.sent.length).toBe(2);
 port.reply({kind:'result',id:99,...empty});
 port.reply({kind:'result',id:1,...empty});
 expect(await waiting).toEqual(empty);
 const c=bitmap(),next=client.detect(c.image,1280);
 port.reply({kind:'result',id:1,...empty});port.reply({kind:'result',id:2,...empty});
 expect(await next).toEqual(empty);
 client.close();expect(port.terminated).toBe(1);
});
test('stop rejects pending startup and frame and terminates only once',async()=>{
 const p=new Port(),c=new HandWorkerClient(p);
 const pending=c.start(false);const late=p.onmessage;
 c.close();c.close();late?.({data:{kind:'ready'}} as MessageEvent<HandWorkerReply>);
 await expect(pending).rejects.toThrow();expect(p.terminated).toBe(1);
 const p2=new Port(),c2=await start(p2),b=bitmap(),waiting=c2.detect(b.image,10);
 c2.close();await expect(waiting).rejects.toThrow();
 const additional=bitmap();await expect(c2.detect(additional.image,11)).rejects.toThrow();
 expect(additional.closed()).toBe(1);
});
test('worker stall, explicit failure, and transfer failure are bounded and terminate the worker',async()=>{
 const p=new Port(),c=await start(p,10),b=bitmap();
 await expect(c.detect(b.image,10)).rejects.toThrow();expect(p.terminated).toBe(1);
 const p2=new Port(),c2=await start(p2),b2=bitmap(),waiting=c2.detect(b2.image,20);
 p2.reply({kind:'failure',id:1});await expect(waiting).rejects.toThrow();expect(p2.terminated).toBe(1);
 const p3=new Port(),c3=await start(p3),b3=bitmap();p3.postMessage=()=>{throw Error('clone failure')};
 await expect(c3.detect(b3.image,30)).rejects.toThrow();expect(b3.closed()).toBe(1);expect(p3.terminated).toBe(1);
});

test('high resolution input is bounded without cropping or stretching the image',async()=>{
 const {handBitmapSize}=await import('../src/input/handWorkerClient.ts');
 expect(handBitmapSize(320,240)).toEqual({width:320,height:240});
 expect(handBitmapSize(3840,2160)).toEqual({width:640,height:360});
 expect(handBitmapSize(1080,1920)).toEqual({width:360,height:640});
});

test('capture timeout releases a bitmap that arrives late',async()=>{
 const {captureHandBitmap}=await import('../src/input/handWorkerClient.ts');
 const descriptor=Object.getOwnPropertyDescriptor(globalThis,'createImageBitmap');
 let resolve!:(image:ImageBitmap)=>void;
 const delayed=new Promise<ImageBitmap>(r=>resolve=r),b=bitmap();
 Object.defineProperty(globalThis,'createImageBitmap',{configurable:true,value:()=>delayed});
 try{
   await expect(captureHandBitmap({videoWidth:320,videoHeight:240} as HTMLVideoElement,10)).rejects.toThrow();
   resolve(b.image);await delayed;await Promise.resolve();
   expect(b.closed()).toBe(1);
 }finally{
   if(descriptor)Object.defineProperty(globalThis,'createImageBitmap',descriptor);
   else Reflect.deleteProperty(globalThis,'createImageBitmap');
 }
});

test('capture quality reduces quickly on slow frames and recovers only after a stable fast run',async()=>{
 const {HandCaptureBudget}=await import('../src/input/handCaptureBudget.ts');
 const {handBitmapSize}=await import('../src/input/handWorkerClient.ts');
 const b=new HandCaptureBudget();expect(b.maxEdge).toBe(640);
 b.observe(260);expect(b.maxEdge).toBe(640);
 b.observe(270);expect(b.maxEdge).toBe(480);
 expect(handBitmapSize(1280,720,b.maxEdge)).toEqual({width:480,height:270});
 b.observe(401);expect(b.maxEdge).toBe(320);
 b.observe(600);expect(b.maxEdge).toBe(320);
 for(let i=0;i<44;i++)b.observe(90);
 expect(b.maxEdge).toBe(320);
 b.observe(150);for(let i=0;i<44;i++)b.observe(90);
 expect(b.maxEdge).toBe(320);
 b.observe(90);expect(b.maxEdge).toBe(480);
 for(let i=0;i<45;i++)b.observe(90);
 expect(b.maxEdge).toBe(640);
 b.observe(1000);b.reset();expect(b.maxEdge).toBe(640);
});

test('adaptive capture cannot stay at full resolution with repeated 210ms frame gaps',async()=>{
 const {HandCaptureBudget}=await import('../src/input/handCaptureBudget.ts');
 const b=new HandCaptureBudget();
 for(let n=0;n<4;n++)b.observe(210);
 expect(b.maxEdge).toBe(320);
});
