import {test,expect} from 'bun:test';
import {RoomVoiceChat,type VoiceRequestScope,type VoiceRoomIdentity} from '../src/voiceChat.ts';
import {AuthoritativeRoomClient} from '../src/authoritativeClient.ts';

const oldRoom:VoiceRoomIdentity={roomCode:'ABC123',selfId:'p1',voiceToken:'test-token',matchId:'old-match'};
const nextRoom={...oldRoom,matchId:'new-match'};
const deferred=<T>()=>{let resolve!:(v:T)=>void,reject!:(e:unknown)=>void;const promise=new Promise<T>((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};};
class Track extends EventTarget {enabled=true;stopped=0;stop(){this.stopped++;}}
function stream(track:Track){return {getTracks:()=>[track],getAudioTracks:()=>[track]} as unknown as MediaStream;}
class Peer extends EventTarget{
  static created:Peer[]=[];
  iceGatheringState='complete';connectionState='connected';localDescription:any=null;closed=0;
  constructor(){super();Peer.created.push(this);}
  addTransceiver(){return {mid:'0'};}
  async createOffer(){return {type:'offer',sdp:'fake-sdp'};}
  async setLocalDescription(d:any){this.localDescription=d;}
  async setRemoteDescription(_d:any){}
  close(){this.closed++;this.connectionState='closed';this.dispatchEvent(new Event('connectionstatechange'));}
}
function fakeBrowser(capture:()=>Promise<MediaStream>){
  const values={navigator:{mediaDevices:{getUserMedia:capture}},window:globalThis,RTCPeerConnection:Peer};
  const previous=Object.entries(values).map(([k,v])=>{const d=Object.getOwnPropertyDescriptor(globalThis,k);Object.defineProperty(globalThis,k,{value:v,configurable:true,writable:true});return [k,d] as const;});
  Peer.created=[];
  return ()=>{for(const [k,d] of previous){if(d)Object.defineProperty(globalThis,k,d);else delete (globalThis as any)[k];}};
}
function response(scope:VoiceRequestScope,action:string):Record<string,unknown>{
  switch(action){
    case 'join':return {attemptId:scope.attemptId,publisherSessionId:'publisher',subscriberSessionId:'subscriber'};
    case 'ice-servers':return {iceServers:[]};
    case 'publish':return {sessionDescription:{type:'answer',sdp:'fake-answer'}};
    case 'participants':return {participants:[]};
    default:return {ok:true};
  }
}

test('permission cancelled before capture: late stream stops with no voice API traffic',async()=>{
  const permission=deferred<MediaStream>(),t=new Track();
  const restore=fakeBrowser(()=>permission.promise);
  try{
    const calls:string[]=[];
    const voice=new RoomVoiceChat(async(_s,a)=>{calls.push(a);return {};},()=>{});
    const attempt=voice.join(oldRoom);expect(voice.isActive).toBe(true);
    await voice.leave();expect(voice.getState().status).toBe('off');
    permission.resolve(stream(t));await attempt;
    expect(t.stopped).toBe(1);expect(calls).toEqual([]);expect(Peer.created.length).toBe(0);
    expect(voice.getState().status).toBe('off');
  }finally{restore();}
});

test('late join and leave responses cannot alter a new microphone attempt',async()=>{
  const oldTrack=new Track(),newTrack=new Track(),joinReply=deferred<Record<string,unknown>>(),leaveReply=deferred<Record<string,unknown>>();
  const restore=fakeBrowser((()=>{let i=0;return async()=>stream(i++===0?oldTrack:newTrack);})());
  try{
    const calls:{scope:VoiceRequestScope;action:string;signal?:AbortSignal}[]=[];
    const voice=new RoomVoiceChat(async(scope,action,_p,signal)=>{
      calls.push({scope,action,signal});
      if(scope.matchId===oldRoom.matchId&&action==='join')return joinReply.promise;
      if(scope.matchId===oldRoom.matchId&&action==='leave')return leaveReply.promise;
      return response(scope,action);
    },()=>{});
    const a=voice.join(oldRoom);await Bun.sleep(0);
    expect(oldTrack.enabled).toBe(false);
    const stopped=voice.leave();
    expect(oldTrack.stopped).toBe(1);expect(voice.getState().status).toBe('off');
    expect(calls.find(c=>c.action==='join')!.signal!.aborted).toBe(true);
    await voice.join(nextRoom);expect(voice.getState().status).toBe('live');expect(newTrack.enabled).toBe(true);
    joinReply.resolve(response(calls[0].scope,'join'));await a;
    leaveReply.resolve({ok:true});await stopped;
    expect(voice.matchesRoom(nextRoom)).toBe(true);expect(newTrack.stopped).toBe(0);
    expect(Peer.created.length).toBe(2);expect(voice.getState().status).toBe('live');
    expect(calls.filter(c=>c.scope.matchId===oldRoom.matchId).map(c=>c.action)).toEqual(['join','leave']);
    voice.toggleMute();expect(newTrack.enabled).toBe(false);
    await voice.leave();expect(newTrack.stopped).toBe(1);expect(Peer.created.every(p=>p.closed===1)).toBe(true);
  }finally{restore();}
});

test('cancel during publish stops both peers immediately and rejects late media and publish callback',async()=>{
  const track=new Track(),publish=deferred<Record<string,unknown>>(),entered=deferred<void>();
  const restore=fakeBrowser(async()=>stream(track));
  try{
    const calls:string[]=[];
    const voice=new RoomVoiceChat(async(s,a)=>{
      calls.push(a);if(a==='publish'){entered.resolve();return publish.promise;}
      return response(s,a);
    },()=>{});
    const attempt=voice.join(oldRoom);await entered.promise;
    expect(track.enabled).toBe(false);expect(Peer.created.length).toBe(2);
    await voice.leave();expect(track.stopped).toBe(1);expect(Peer.created.every(p=>p.closed===1)).toBe(true);
    const remote=new Track(),event=new Event('track');Object.defineProperty(event,'track',{value:remote});
    Peer.created[1].dispatchEvent(event);expect(remote.stopped).toBe(1);
    publish.resolve({sessionDescription:{type:'answer',sdp:'late'}});await attempt;
    expect(voice.getState().status).toBe('off');expect(calls).toEqual(['join','ice-servers','publish','leave']);
  }finally{restore();}
});

test('transport uses captured old credentials for cleanup and rejects stale non-leave work',async()=>{
  const previous=globalThis.fetch,calls:{url:string;body:any}[]=[];
  globalThis.fetch=(async(url:any,init:any)=>{calls.push({url:String(url),body:JSON.parse(init.body)});return Response.json({ok:true});}) as typeof fetch;
  try{
    const client=new AuthoritativeRoomClient(()=>{},undefined,'https://example.invalid');
    const scope={...oldRoom,attemptId:1};
    await expect(client.voiceRequest(scope,'join')).rejects.toThrow('match has changed');
    await client.voiceRequest(scope,'leave',{playerId:'wrong',voiceToken:'wrong',attemptId:999});
    expect(calls).toEqual([{url:'https://example.invalid/api/voice/ABC123/leave',body:{playerId:'p1',voiceToken:'test-token',attemptId:1,matchId:'old-match'}}]);
  }finally{globalThis.fetch=previous;}
});

// Execute actual Worker code with a completely mocked provider. No real SFU,
// microphone, Cloudflare deployment, or network request is used.
const source=await Bun.file(new URL('../cloudflare/worker.js',import.meta.url)).text();
const workerBody=source.slice(source.indexOf('const CODE_CHARS'),source.indexOf('function addCors')).replace('export class RoomHub','class RoomHub');
function workerHarness(){
  const calls:{path:string;method:string;body:any}[]=[];
  let hook:((path:string,method:string)=>Promise<void>)|null=null,seq=0;
  const fakeFetch=async(url:string,init:any)=>{
    const path=new URL(url).pathname.split('/apps/test-app')[1],method=init.method;
    calls.push({path,method,body:init.body?JSON.parse(init.body):null});
    if(hook)await hook(path,method);
    if(path==='/sessions/new')return Response.json({sessionId:'session-'+(++seq)});
    if(path.endsWith('/tracks/new'))return Response.json({sessionDescription:{type:'answer',sdp:'answer'},tracks:[{mid:'0'}]});
    if(path.endsWith('/tracks/close'))return Response.json({tracks:[{mid:'0'}]});
    throw Error('Unexpected fake provider request: '+path);
  };
  const {RoomHub,makeRoom,makeFighter}=new Function('DurableObject','fetch',workerBody+';return {RoomHub,makeRoom,makeFighter};')(class{},fakeFetch);
  const ctx={storage:{sql:{exec:()=>({toArray:()=>[]})}},blockConcurrencyWhile:(fn:any)=>Promise.resolve(fn()),getWebSockets:()=>[]};
  const env={REALTIME_SFU_APP_ID:'test-app',REALTIME_SFU_BEARER_TOKEN:'fake-secret'};
  const h=new RoomHub(ctx,env);
  h.room=makeRoom('ABC123','1v1','hand_combat','p1');h.room.phase='fighting';h.room.matchId='old-match';
  const p={id:'p1',playerId:'p1',voiceToken:'test-token',voiceEpoch:0,voice:null,spectator:false,ws:{readyState:1,send:()=>{},serializeAttachment:()=>{}},name:'One'};
  h.room.clients.set(p.id,p);h.room.fighters.set(p.id,makeFighter(p,'red'));
  const req=(action:string,attemptId:number,extra:Record<string,unknown>={})=>{
    const url=new URL('https://internal/_voice/'+action);
    return h.voiceFetch(new Request(url,{method:'POST',body:JSON.stringify({playerId:p.id,voiceToken:p.voiceToken,matchId:'old-match',attemptId,...extra})}),url);
  };
  return {h,p,req,calls,setHook:(fn:typeof hook)=>hook=fn};
}
test('Worker leave before join tombstones attempt; delayed allocation cannot attach after cancellation',async()=>{
  const {h,p,req,calls,setHook}=workerHarness();
  expect((await req('leave',1)).status).toBe(200);
  expect((await req('join',1)).status).toBe(409);expect(calls.length).toBe(0);
  const reached=deferred<void>(),release=deferred<void>();
  setHook(async path=>{if(path==='/sessions/new'){reached.resolve();await release.promise;}});
  const joining=req('join',2);await reached.promise;
  await req('leave',2);release.resolve();expect((await joining).ok).toBe(false);
  expect(p.voice).toBeNull();expect(h.voiceJoinPromises.size).toBe(0);
  expect(calls.map(c=>c.path)).toEqual(['/sessions/new']); // never allocate subscriber or publish
  setHook(null);
  const fresh=await req('join',3);expect(fresh.status).toBe(200);expect((await fresh.json()).attemptId).toBe(3);
  await req('leave',2);expect(p.voice?.attemptId).toBe(3); // old leave ignored
  h.room.phase='lobby';
  expect((await req('join',4)).ok).toBe(false);
  await h.closeRoomVoice(h.room);expect(p.voice).toBeNull();
});

test('Worker late publish cannot restore a revoked session; force closes confirmed mid, no DELETE',async()=>{
  const {p,req,calls,setHook}=workerHarness();
  expect((await req('join',1)).status).toBe(200);
  const reached=deferred<void>(),release=deferred<void>();
  setHook(async path=>{if(path.endsWith('/tracks/new')){reached.resolve();await release.promise;}});
  const publishing=req('publish',1,{mid:'0',sessionDescription:{type:'offer',sdp:'fake-offer'}});
  await reached.promise;await req('leave',1);expect(p.voice).toBeNull();
  release.resolve();expect((await publishing).ok).toBe(false);expect(p.voice).toBeNull();
  expect(calls.some(c=>c.path.endsWith('/tracks/close')&&c.method==='PUT'&&c.body.force===true)).toBe(true);
  expect(calls.every(c=>c.method!=='DELETE')).toBe(true);
});

test('late participant list cannot subscribe or restart polling after leave',async()=>{
  const track=new Track(),participants=deferred<Record<string,unknown>>(),entered=deferred<void>();
  const restore=fakeBrowser(async()=>stream(track));
  try {
    const calls:string[]=[];
    const voice=new RoomVoiceChat(async(s,a)=>{
      calls.push(a);
      if(a==='participants'){entered.resolve();return participants.promise;}
      return response(s,a);
    },()=>{});
    await voice.join(oldRoom);await entered.promise;
    await voice.leave();participants.resolve({participants:[{playerId:'other',name:'B',publisherSessionId:'late-remote'}]});
    await Bun.sleep(0);
    expect(calls).toEqual(['join','ice-servers','publish','participants','leave']);
    expect(voice.getState().status).toBe('off');expect(track.stopped).toBe(1);
  }finally{restore();}
});

test('Worker match ending revokes a pending join before second provider allocation',async()=>{
  const {h,p,req,calls,setHook}=workerHarness();
  const entered=deferred<void>(),gate=deferred<void>();
  setHook(async path=>{if(path==='/sessions/new'){entered.resolve();await gate.promise;}});
  const opening=req('join',1);await entered.promise;
  h.room.phase='ended';await h.closeRoomVoice(h.room);gate.resolve();
  expect((await opening).ok).toBe(false);expect(p.voice).toBeNull();
  expect(calls.map(c=>c.path)).toEqual(['/sessions/new']);
  expect((await req('join',2)).ok).toBe(false);
});
