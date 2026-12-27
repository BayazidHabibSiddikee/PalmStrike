// Two isolated Chromium clients against the actual local Durable Object.
const { spawn } = require('node:child_process');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { stripTypeScriptTypes } = require('node:module');
const { chromium } = require('playwright');
module.exports = async function checkVideo() {
  const source = stripTypeScriptTypes(readFileSync('src/duelVideo.ts','utf8'), {mode:'transform'})
    .replace('export class DuelVideo', 'exports.DuelVideo = class DuelVideo');
  const server = spawn('npm',['--prefix','cloudflare','run','dev','--','--host','127.0.0.1','--port','4198'],{detached:true,stdio:'inherit'});
  let browser;
  try {
    for(let i=0;i<60;i++) {
      if(await fetch('http://127.0.0.1:4198/api/health').then(r=>r.ok).catch(()=>false)) break;
      await new Promise(resolve=>setTimeout(resolve,1000));
    }
    browser = await chromium.launch({args:['--no-sandbox','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--autoplay-policy=no-user-gesture-required']});
    for(const anonymous of [true,false]) {
      async function client(room) {
        const p = await browser.newPage();
        p.on('pageerror',e=>console.error(e.message));
        await p.route('http://127.0.0.1:4198/test',r=>r.fulfill({contentType:'text/html',body:'<body></body>'}));
        await p.goto('http://127.0.0.1:4198/test');
        await p.addScriptTag({content:'var exports={};'+source});
        const {WebSocket}=require('ws');
        const url=new URL('ws://127.0.0.1:4198/ws/arena');
        url.search=new URLSearchParams({action:room?'join':'create',mode:'1v1',gamePack:'hand_combat',name:'Tester',styleId:'boxing',anonymous:anonymous?'1':'0'});
        if(room) url.searchParams.set('room',room);
        let ws;
        await p.exposeFunction('send',m=>ws.send(JSON.stringify(m)));
        await p.evaluate(()=>{
          window.framesSent=window.audioReceived=window.captures=0;
          const gum=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
          navigator.mediaDevices.getUserMedia=opts=>{window.captures++;return gum(opts)};
          const ui=window.ui=new exports.DuelVideo(document.body,m=>{
            if(m.op==='frame')window.framesSent++;
            send({...m,type:'duel_video'});
          },()=>undefined);
          window.delivery=m=>{
            if(m.type==='room_state'){window.room=m;ui.enable(m.phase==='fighting')}
            if(m.type==='duel_video'){if(m.op==='audio')window.audioReceived++;ui.receive(m)}
          };
        });
        ws=new WebSocket(url);
        ws.on('message',data=>{
          const msg=JSON.parse(data.toString());
          if(msg.type==='error') console.error('Worker:',msg.message);
          if(['room_state','duel_video'].includes(msg.type)) p.evaluate(m=>window.delivery(m),msg).catch(()=>{});
        });
        p.on('close',()=>ws.close());
        await new Promise((resolve,reject)=>{ws.once('open',resolve);ws.once('error',reject)});

        await p.waitForFunction(()=>window.room?.roomCode);
        return p;
      }
      let a,b;
      if (anonymous) {
        [a,b]=await Promise.all([client(''),client('')]);
        await Promise.all([a,b].map(p=>p.waitForFunction(()=>room.phase==='fighting' && room.fighters.length===2)));
        assert.equal(await a.evaluate(()=>room.roomCode),await b.evaluate(()=>room.roomCode));
      } else {
        a=await client('');
        b=await client(await a.evaluate(()=>room.roomCode));
        await b.evaluate(()=>send({type:'ready',ready:true}));
        await a.waitForFunction(()=>room.fighters.some(f=>f.ready && f.id!==room.hostId));
        await a.evaluate(()=>send({type:'start_match'}));
      }
      const click=(p,name)=>p.getByRole('button',{name,exact:true}).click({timeout:15000});
      await click(a,'Video call');
      await click(a,'Invite & share');
      await b.getByText('Accept & share',{exact:true}).waitFor();
      for(const p of [a,b]) assert.equal(await p.evaluate(()=>captures),0);
      await click(b,'Accept & share');
      for(const p of [a,b]) {
        await p.waitForFunction(()=>document.querySelector('img').naturalWidth===160 && framesSent>=2);
        assert.equal(await p.evaluate(()=>captures),1);
      }
      await click(a,'Enable mic');
      await b.waitForFunction(()=>audioReceived>=2);
      await click(a,'Mute mic');
      await click(b,'Stop video');
      for(const p of [a,b]) {
        await p.waitForFunction(()=>!document.querySelector('video').srcObject && !document.querySelector('img').hasAttribute('src'));
        assert.equal(await p.evaluate(()=>ui.state),'idle');
      }
      // Wait for the existing invitation rate limit, then verify a separate
      // voice-only call never opens or forwards either camera.
      await new Promise(r=>setTimeout(r,15000));
      const beforeFrames = await Promise.all([a,b].map(p=>p.evaluate(()=>framesSent)));
      const beforeAudio = await b.evaluate(()=>audioReceived);
      await click(a,'Voice call');
      await click(a,'Invite voice');
      await click(b,'Accept voice');
      await click(a,'Enable mic');
      await b.waitForFunction(count=>audioReceived>=count+2,beforeAudio);
      for(const [index,p] of [a,b].entries()) {
        assert.equal(await p.evaluate(()=>framesSent),beforeFrames[index]);
        assert.equal(await p.evaluate(()=>document.querySelector('video').srcObject),null);
      }
      await click(b,'End voice');
      for(const p of [a,b]) await p.waitForFunction(()=>ui.state==='idle');
      await a.close();await b.close();
      console.log('Two Chromium fighters passed consent, bidirectional camera, voice-only audio and remote stop:',anonymous?'anonymous':'custom');
    }
  } finally {
    await browser?.close();
    try { process.kill(-server.pid,'SIGTERM'); } catch {}
  }
};
