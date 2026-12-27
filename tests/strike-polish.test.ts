import test from 'node:test';
import assert from 'node:assert/strict';
import { advanceFootwork, turnTowards } from '../src/game/footwork.ts';
import { PalmSteering } from '../src/input/palmSteering.ts';
import { surfaceFinish } from '../src/game/surfaceFinish.ts';

test('acceleration, reversal, and braking integrate independently of tick rate', () => {
  const run = (fps:number) => {
    const v={x:0,z:0}, p={x:0,z:0};
    for (const target of [3,-3,0]) {
      for(let n=0;n<fps;n++) advanceFootwork(v,p,target,0,1/fps);
    }
    assert.ok(Math.abs(v.x)<0.001);
    return p.x;
  };
  for (const rate of [30,60,120]) assert.ok(Math.abs(run(rate)-run(20))<1e-8);
  const p={x:0,z:0}, v={x:0,z:0};
  advanceFootwork(v,p,3,0,1/60);
  assert.ok(v.x>0 && v.x<3 && p.x<0.05);
  advanceFootwork(v,p,0,0,1/60,true);
  assert.equal(v.x,0);
});
test('turning uses the short arc and converges at consistent rates',()=>{
  const run=(fps:number)=>{let angle=3;for(let i=0;i<fps;i++) angle=turnTowards(angle,-3,1/fps);return angle;};
  assert.ok(run(30)>3);
  assert.ok(Math.abs(run(30)-run(120))<1e-9);
});
test('palm dead zone has hysteresis and loses all movement on invalid tracking',()=>{
  const s=new PalmSteering();
  s.update(true,0.08,0);assert.equal(s.x,0);
  s.update(true,0.12,-0.16);assert.ok(s.x>0 && s.z<0);
  s.update(true,0.08,0);assert.ok(s.x>0);
  s.update(false,0.3,0.3);assert.equal(s.x,0);assert.equal(s.z,0);
  s.update(true,0.08,0);assert.equal(s.x,0);
});
test('surface maps have sparse cracks, metallic flakes and varied relief',()=>{
  const a=surfaceFinish(64), b=surfaceFinish(64);
  assert.deepEqual(a,b);
  assert.ok(a.crack.some(v=>v>0) && a.crack.some(v=>v===0));
  assert.ok(a.metal.some(v=>v>120));
  assert.ok(a.relief.some(v=>v<90));
  assert.ok(a.rough.some(v=>v<180));
});
