import {expect,test} from 'bun:test';
import {cleanDuelChatText,DuelChatHistory} from '../src/game/duelChat';
test('duel chat validates and bounds text',()=>{
  expect(cleanDuelChatText('  hi\u202e\x00 friend  ')).toBe('hi   friend');
  expect(cleanDuelChatText('x'.repeat(161))).toBeNull();
  expect(cleanDuelChatText({text:'hello'})).toBeNull();
});
test('chat stays scoped to a bout and independently limits each sender',()=>{
  const h=new DuelChatHistory();
  expect(h.append('you','hi',0)).toBeFalse();
  h.useBout('a');
  for(let i=0;i<4;i++)expect(h.append('you','hi',i)).toBeTrue();
  expect(h.append('you','again',4)).toBeFalse();
  expect(h.append('opponent','hello',4)).toBeTrue();
  expect(h.append('you','later',5001)).toBeTrue();
  expect(h.snapshot(false).lines).toEqual([]);
  h.useBout('b');
  expect(h.snapshot(true).lines).toEqual([]);
  expect(h.append('you','new',5002)).toBeTrue();
});
test('chat history is bounded',()=>{
  const h=new DuelChatHistory();h.useBout('a');
  for(let i=0;i<40;i++)expect(h.append('opponent',String(i),i*6000)).toBeTrue();
  expect(h.snapshot(true).lines.length).toBe(30);
  expect(h.snapshot(true).lines[0].text).toBe('10');
});

import {MultiplayerManager} from '../src/multiplayer';
import {ArenaId} from '../src/types';
test('direct chat goes only to the pinned opponent; forged or stale messages are ignored',()=>{
  const manager=new MultiplayerManager(()=>{},()=>{});
  manager.role='host';
  const id='a'.repeat(32);
  manager.bout.beginHost('opponent',Object.values(ArenaId)[0],'hand_combat',id);
  expect(manager.bout.acceptReady('opponent',{type:'bout_ready',boutId:id})).toBeTrue();
  manager.bout.setHostClock(1,'fighting');
  const mk=(peerId:string)=>{
    const sent:string[]=[];
    const dc:any={readyState:'open',bufferedAmount:0,send:(message:string)=>sent.push(message)};
    const link={id:peerId,dc};
    (manager as any).peers.set(peerId,link);
    (manager as any).bindChannelEvents(link,dc);
    return {dc,sent};
  };
  const pinned=mk('opponent'),other=mk('queued');
  expect(manager.sendDuelChat('Hello')).toBeTrue();
  expect(pinned.sent.length).toBe(1);
  expect(other.sent).toEqual([]);
  manager.send({type:'duel_chat',boutId:id,text:'broadcast'});
  expect(pinned.sent.length).toBe(1);
  function inbound(dc:any,boutId:string,text:string){dc.onmessage({data:JSON.stringify({type:'duel_chat',boutId,text})});}
  inbound(other.dc,id,'forged');
  inbound(pinned.dc,'b'.repeat(32),'stale');
  inbound(pinned.dc,id,'Hi!');
  expect(manager.getDuelChatSnapshot().lines).toEqual([{from:'you',text:'Hello'},{from:'opponent',text:'Hi!'}]);
  pinned.dc.readyState='closed';
  expect(manager.sendDuelChat('no')).toBeFalse();
  expect(manager.getDuelChatSnapshot().lines).toEqual([]);
});
