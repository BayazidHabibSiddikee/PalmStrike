import assert from 'node:assert/strict';
import test from 'node:test';
import { withVoiceRequestDeadline } from '../src/input/voiceRequestDeadline.ts';

test('voice request deadline returns completed responses without aborting them',async()=>{
  let signal:AbortSignal|undefined;
  const response=await withVoiceRequestDeadline(async requestSignal=>{
    signal=requestSignal;
    return {status:'joined'};
  },100);
  assert.deepEqual(response,{status:'joined'});
  assert.equal(signal?.aborted,false);
});

test('voice request deadline aborts a stalled request and returns recovery guidance',async()=>{
  let signal:AbortSignal|undefined;
  await assert.rejects(withVoiceRequestDeadline(requestSignal=>{
    signal=requestSignal;
    return new Promise((_resolve,reject)=>requestSignal.addEventListener('abort',()=>reject(new Error('request aborted')),{once:true}));
  },10),/voice service did not respond/i);
  assert.equal(signal?.aborted,true);
});

test('voice request deadline rejects invalid timeout settings',async()=>{
  await assert.rejects(withVoiceRequestDeadline(async()=>1,0),/positive and finite/);
  await assert.rejects(withVoiceRequestDeadline(async()=>1,Number.NaN),/positive and finite/);
});
