import { expect,test } from 'bun:test';
import { CameraRenderPacer } from '../src/game/cameraRenderPacer.ts';
test('normal frames and non-camera modes never throttle drawing',()=>{
 const p=new CameraRenderPacer();
 for(let now=0;now<2000;now+=16){expect(p.allow(now,16,true)).toBe(true);p.rendered(now+2,now);}
 expect(p.allow(2000,500,false)).toBe(true);
});
test('severe measured rendering yields bounded time, then restores normal cadence',()=>{
 const p=new CameraRenderPacer();
 expect(p.allow(1000,16,true)).toBe(true);p.rendered(1100,1000);
 expect(p.allow(1101,101,true,true)).toBe(false);
 expect(p.getTiming(1101).mode).toBe('render');
 expect(p.allow(1219,16,true,false)).toBe(false);
 expect(p.allow(1220,16,true,false)).toBe(true);p.rendered(1225,1220);
 expect(p.allow(1344,16,true,true)).toBe(false);
 expect(p.allow(1444,16,true,true)).toBe(false);
 expect(p.allow(1445,16,true,true)).toBe(true);p.rendered(1450,1445);
 expect(p.allow(2800,16,true,false)).toBe(true);
 expect(p.getTiming(2800).mode).toBe('normal');
});
test('tracker-only pressure does not impose the severe-render 220–400ms cadence',()=>{
 const p=new CameraRenderPacer();p.allow(1000,16,true);p.rendered(1002,1000);
 expect(p.allow(1020,16,true,true,220)).toBe(false);
 expect(p.getTiming(1020).mode).toBe('tracker');
 expect(p.allow(1052,16,true,true,220)).toBe(false);
 expect(p.allow(1102,16,true,true,220)).toBe(true);p.rendered(1104,1102);
 expect(p.allow(1154,16,true,false,220)).toBe(true);p.rendered(1156,1154);
 expect(p.allow(1455,16,true,false,0)).toBe(true);
 expect(p.getTiming(1455).mode).toBe('normal');
});
test('slow event-loop gap without costly draw does not falsely label renderer slow',()=>{
 const p=new CameraRenderPacer();p.allow(1000,16,true);p.rendered(1004,1000);
 expect(p.allow(1300,296,true,false,300)).toBe(true);
 expect(p.getTiming(1300).mode).toBe('tracker');
});
test('persistent worker pending never slides deadline ahead and allows at least 10 draws/sec at a 200Hz loop',()=>{
 const p=new CameraRenderPacer(),draws:number[]=[];
 for(let t=0;t<=5000;t+=5){
   if(p.allow(t,5,true,true,250)){draws.push(t);p.rendered(t,t);}
 }
 expect(draws.length).toBeGreaterThanOrEqual(50);
 expect(Math.max(...draws.slice(1).map((v,i)=>v-draws[i]))).toBeLessThanOrEqual(100);
 expect(p.getTiming(5000).drawsPerSecond).toBeCloseTo(10,1);
 expect(p.getTiming(6500).drawsPerSecond).toBe(0);
});
test('submitted draw timing is measured from completed draws, not RAF callbacks',()=>{
 const p=new CameraRenderPacer();
 p.allow(100,16,true);p.rendered(104,100);p.allow(200,16,true);p.rendered(206,200);
 const timing=p.getTiming(206);
 expect(timing.submissionMs).toBe(6);expect(timing.drawGapMs).toBe(102);
 expect(timing.drawsPerSecond).toBeCloseTo(1000/102,4);
});

test('combined overload yields to pending inference, then permits a bounded watchdog draw',()=>{
 const p=new CameraRenderPacer();p.allow(1000,16,true);p.rendered(1010,1000);
 expect(p.allow(1110,110,true,true,650)).toBe(false);
 expect(p.getTiming(1110).mode).toBe('contention');
 expect(p.allow(1230,16,true,true,650)).toBe(false);
 expect(p.allow(1709,16,true,true,650)).toBe(false);
 expect(p.allow(1710,16,true,true,650)).toBe(true);
 p.rendered(1720,1710);
 // A healthy callback and fresh tracking eventually leave the severe tier.
 expect(p.allow(2700,16,true,false,50)).toBe(true);
 expect(p.getTiming(2700).mode).toBe('normal');
});

test('a newly-started combat animation or twin orb gets one draw immediately even in contention',()=>{
  const p=new CameraRenderPacer();p.allow(1000,16,true);p.rendered(1010,1000);
  expect(p.allow(1110,110,true,true,650)).toBeFalse();
  expect(p.allow(1120,10,true,true,650,true)).toBeTrue();p.rendered(1125,1120);
  expect(p.allow(1130,10,true,true,650)).toBeFalse();
  expect(p.getTiming(1130).mode).toBe('contention');
});

test('severe contention can render immediately between inference jobs rather than waiting for watchdog',()=>{
 const p=new CameraRenderPacer();p.allow(1000,16,true);p.rendered(1010,1000);
 expect(p.allow(1110,110,true,true,650)).toBeFalse();
 expect(p.allow(1120,10,true,false,650)).toBeTrue();
});
