import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SquareMarkerDetector } from '../src/input/squareMarker.ts';

function frame(id:'chevalier_sword'|'soulsucker_sword',turn=0,trapezoid=false) {
  const rgba=new Uint8ClampedArray(320*240*4);const bits=id==='chevalier_sword'?[0,1,7,9,14]:[0,2,5,11,13,15];
  for(let y=0;y<240;y++)for(let x=0;x<320;x++){
    const v=(y-60)/120, left=100+(trapezoid?15*v:0),right=220-(trapezoid?10*v:0);
    let u=(x-left)/(right-left), q=v;
    for(let k=0;k<turn;k++)[u,q]=[q,1-u];
    const cx=Math.floor(u*6),cy=Math.floor(q*6);
    const dark=cx>=0 && cx<6 && cy>=0 && cy<6 && (cx===0 || cx===5 || cy===0 || cy===5 || bits.includes((cy-1)*4+cx-1));
    const i=(y*320+x)*4;rgba[i]=rgba[i+1]=rgba[i+2]=dark?20:235;rgba[i+3]=255;
  }return rgba;
}
test('experimental square detector decodes both weapons and ordered corners under quarter turns',()=>{
  const detector=new SquareMarkerDetector();
  for(const id of ['chevalier_sword','soulsucker_sword'] as const)for(let turn=0;turn<4;turn++){
    const result=detector.detect(frame(id,turn));assert.equal(result?.weaponId,id,`${id} ${turn}`);
    assert.equal(result?.errors,0);
    const expected=[[100,60],[220,60],[220,180],[100,180]][turn];
    assert.ok(Math.hypot(result!.corners[0].x-expected[0],result!.corners[0].y-expected[1])<3);
  }
});
test('square detector accepts a moderate trapezoid and rejects blank frames',()=>{
  const detector=new SquareMarkerDetector();
  assert.equal(detector.detect(frame('soulsucker_sword',0,true))?.weaponId,'soulsucker_sword');
  assert.equal(detector.detect(new Uint8ClampedArray(320*240*4)),null);
  const emptyCode=frame('chevalier_sword');
  for(let y=80;y<160;y++)for(let x=120;x<200;x++){const i=(y*320+x)*4;emptyCode[i]=emptyCode[i+1]=emptyCode[i+2]=235;}
  assert.equal(detector.detect(emptyCode),null,'a plain border must not acquire a weapon identity');
});
