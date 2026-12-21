import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { Tracker, estimate, project } from '../public/pose-lab/pose.mjs';

const camera={fx:810,fy:790,cx:315,cy:241,k1:-0.16,k2:0.03};
const corners=[[-40,-40,0],[40,-40,0],[40,40,0],[-40,40,0]];

test('metric pose under roll, pitch, yaw, offset and radial distortion',()=>{
  for (const angle of [-1.2,0,0.8,2.8]) {
    const c=Math.cos(angle),s=Math.sin(angle);
    // Rz(angle) Ry(asin(.6)) Rx(asin(.8))
    const R=[[.8*c,.8*s,-.6],[.48*c-.6*s,.48*s+.6*c,.64],[.36*c+.8*s,.36*s-.8*c,.48]];
    const t=[55,-24,450];
    const points=corners.map(p=>project({R,t},p,camera));
    const pose=estimate(points,camera,80);
    assert.ok(pose);
    assert.ok(pose.rms<1e-5);
    for (let i=0;i<3;i++) {
      assert.ok(Math.abs(pose.t[i]-t[i])<1e-5);
      for(let j=0;j<3;j++) assert.ok(Math.abs(pose.R[i][j]-R[i][j])<1e-5);
    }
  }
});

test('reject invalid intrinsics, mirrored, degenerate and inconsistent corners',()=>{
  const square=[[10,10],[90,10],[90,90],[10,90]];
  assert.equal(estimate(square,{...camera,fx:0},80),null);
  assert.equal(estimate([...square].reverse(),camera,80),null);
  assert.equal(estimate(square.map(()=>[1,1]),camera,80),null);
  assert.equal(estimate([...square.slice(0,3),[45,90]],camera,80),null);
});

const K={fx:160,fy:160,cx:80,cy:80};
function frame(offset=0,hide=false) {
  const data=Buffer.alloc(160*160*4);
  const colors=[[230,0,0],[0,230,0],[0,0,230],[230,0,230]];
  corners.forEach(([x,y],i)=>{
    if (hide && i===2) return;
    for(let a=-3;a<=3;a++) for(let b=-3;b<=3;b++)
      data.set([...colors[i],255],4*((80+y+b)*160+80+x+a+offset));
  });
  return {width:160,data};
}

test('smooth motion, drop an occluded frame and reacquire without stale position',()=>{
  const tracker=new Tracker();
  const first=tracker.update(frame(),0,K,80);
  assert.deepEqual(first.t,[0,0,160]);
  const next=tracker.update(frame(10),20,K,80);
  assert.ok(next.t[0]>0 && next.t[0]<10);
  assert.equal(tracker.update(frame(10,true),40,K,80),null);
  assert.equal(tracker.update(frame(-15),60,K,80).t[0],-15);
  assert.equal(tracker.update(frame(),0,K,80).t[0],0);
});

test('CLI replay is repeatable across runs, reports misses and rejects truncation',()=>{
  const input=Buffer.concat([frame().data,frame(0,true).data,frame(5).data]);
  const replay=(bytes:Buffer)=>spawnSync(process.execPath,
    ['scripts/replay-pose.mjs','160','160','25','80','160','160','80','80'],
    {input:bytes,encoding:'utf8'});
  const result=replay(input);
  assert.equal(result.status,0,result.stderr);
  assert.equal(result.stdout,replay(input).stdout);
  assert.deepEqual(JSON.parse(result.stderr),{frames:3,hits:2,misses:1});
  const rows=result.stdout.trim().split('\n').map(line=>JSON.parse(line));
  assert.equal(rows[1].pose,null);
  assert.equal(rows[2].ms,80);
  assert.notEqual(replay(input.subarray(1)).status,0);
});
