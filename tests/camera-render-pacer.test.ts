import { expect,test } from 'bun:test';
import { CameraRenderPacer } from '../src/game/cameraRenderPacer.ts';
test('normal frames and non-camera modes never throttle drawing',()=>{
 const p=new CameraRenderPacer();
 for(let now=0;now<2000;now+=16){expect(p.allow(now,16,true)).toBe(true);p.rendered(now);}
 expect(p.allow(2000,500,false)).toBe(true);
});
test('a severe render stall yields to inference, resumes drawing, and restores normal cadence',()=>{
 const p=new CameraRenderPacer();
 expect(p.allow(1000,150,true)).toBe(false);
 expect(p.allow(1100,16,true)).toBe(false);
 expect(p.allow(1220,16,true)).toBe(true);p.rendered(1230);
 expect(p.allow(1300,16,true)).toBe(false);
 expect(p.allow(1450,16,true)).toBe(true);p.rendered(1460);
 expect(p.allow(2600,16,true)).toBe(true);p.rendered(2600);
 expect(p.allow(2616,16,true)).toBe(true);
 expect(p.allow(2632,500,true)).toBe(false);
 expect(p.allow(2633,500,false)).toBe(true);
});

test('repeated severe stalls still force camera gaps but do not starve scene rendering',()=>{
 const p=new CameraRenderPacer();
 expect(p.allow(1000,300,true)).toBe(false);
 expect(p.allow(1220,300,true)).toBe(true);p.rendered(1400);
 expect(p.allow(1900,500,true)).toBe(false);
 expect(p.allow(2120,220,true)).toBe(true);p.rendered(2300);
});
test('pending camera capture gets a bounded extra gap; renderer cannot starve',()=>{
 const p=new CameraRenderPacer();
 expect(p.allow(1000,300,true,true)).toBe(false);
 expect(p.allow(1220,16,true,true)).toBe(false);
 expect(p.allow(1399,16,true,true)).toBe(false);
 expect(p.allow(1400,16,true,true)).toBe(true);
 p.rendered(1400);
 expect(p.allow(1620,16,true,false)).toBe(true);
});

test('slow hand inference gets rendering gaps even if RAF reports a fast frame',()=>{
 const p=new CameraRenderPacer();
 expect(p.allow(1000,16,true,true,220)).toBe(false);
 expect(p.allow(1220,16,true,true,220)).toBe(false);
 expect(p.allow(1400,16,true,true,220)).toBe(true);p.rendered(1400);
 expect(p.allow(1401,16,false,true,420)).toBe(true);
});
