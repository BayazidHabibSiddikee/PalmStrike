import {createBrowserRigCamera} from './camera-bridge.ts';
const out:any={packets:[],mode:'blank',x:0,status:'waiting',active:false};(window as any).cameraFixture=out;
const rig=createBrowserRigCamera(packet=>{
 out.packets.push(JSON.parse(packet));(window as any).palmstrikeRigAction(packet);
},(status,label)=>{out.status=status+' '+label});
out.start=async()=>{
 const canvas=document.createElement('canvas');canvas.width=320;canvas.height=240;
 const ctx=canvas.getContext('2d')!;
 const v=new Image();v.src='/victory.jpg';await v.decode();
 const thumb=new Image();thumb.src='/thumb_up.jpg';await thumb.decode();
 const palms=new Image();palms.src='/left_hands.jpg';await palms.decode();
 let n=0;
 function draw(){
  ctx.fillStyle='#888';ctx.fillRect(0,0,320,240);
  const im=out.mode==='victory'?v:out.mode==='thumb'?thumb:null;
  if(im){const h=205,w=h*im.width/im.height;ctx.drawImage(im,(320-w)/2+out.x,15,w,h);}
  if(out.mode==='palms'){
   ctx.drawImage(palms,0,0,360,382,40+out.x,115,105,111);
   ctx.save();ctx.translate(280+out.x,115);ctx.scale(-1,1);ctx.drawImage(palms,0,0,360,382,0,0,105,111);ctx.restore();
  }
  ctx.fillStyle=n++%2?'#888':'#999';ctx.fillRect(0,0,2,2);
 }
 draw();const stream=canvas.captureStream(24);const timer=setInterval(draw,42);
 out.active=await rig.start(stream);
 out.snapshot=()=>rig.getSnapshot();
 out.stop=()=>{clearInterval(timer);rig.dispose();out.active=false};
};
