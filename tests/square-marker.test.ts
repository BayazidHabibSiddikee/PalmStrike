import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SquareMarkerDetector } from '../src/input/squareMarker.ts';
import { estimatePlanarPose } from '../src/input/planarPose.ts';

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
test('square identities and ordered corners survive diagonal image rotations',()=>{
  const detector=new SquareMarkerDetector();
  for(const id of ['chevalier_sword','soulsucker_sword'] as const)for(const angle of [Math.PI/12,Math.PI/6,Math.PI/4,Math.PI/3,Math.PI*3/4]){
    const rgba=new Uint8ClampedArray(320*240*4),bits=id==='chevalier_sword'?[0,1,7,9,14]:[0,2,5,11,13,15];
    for(let y=0;y<240;y++)for(let x=0;x<320;x++){
      const dx=x-160,dy=y-120,u=(dx*Math.cos(angle)+dy*Math.sin(angle))/120+0.5,v=(-dx*Math.sin(angle)+dy*Math.cos(angle))/120+0.5;
      const cx=Math.floor(u*6),cy=Math.floor(v*6),dark=cx>=0 && cx<6 && cy>=0 && cy<6 && (cx===0||cx===5||cy===0||cy===5||bits.includes((cy-1)*4+cx-1));
      const i=(y*320+x)*4;rgba[i]=rgba[i+1]=rgba[i+2]=dark?20:235;rgba[i+3]=255;
    }
    const result=detector.detect(rgba);assert.equal(result?.weaponId,id,`${id} angle ${angle}`);
    const expectedX=160-60*Math.cos(angle)+60*Math.sin(angle),expectedY=120-60*Math.sin(angle)-60*Math.cos(angle);
    assert.ok(Math.hypot(result!.corners[0].x-expectedX,result!.corners[0].y-expectedY)<4,`${id} corner at ${angle}`);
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

test('square corners recover a synthetic tilted metric plane',()=>{
  const calibration={width:320,height:240,fx:600,fy:600,cx:160,cy:120,k1:0,k2:0,p1:0,p2:0,k3:0};
  const ay=0.35,ax=0.2, cy=Math.cos(ay),sy=Math.sin(ay),cx=Math.cos(ax),sx=Math.sin(ax);
  const r1=[cy,0,-sy],r2=[sy*sx,cx,cy*sx],normal=[sy*cx,-sx,cy*cx];
  const rgba=new Uint8ClampedArray(320*240*4),bits=[0,2,5,11,13,15];
  for(let y=0;y<240;y++)for(let x=0;x<320;x++){
    const ray=[(x-160)/600,(y-120)/600,1],distance=normal[2]*0.45/(normal[0]*ray[0]+normal[1]*ray[1]+normal[2]);
    const p=[ray[0]*distance,ray[1]*distance,distance-0.45];
    const u=(p[0]*r1[0]+p[1]*r1[1]+p[2]*r1[2])/0.072+0.5,v=(p[0]*r2[0]+p[1]*r2[1]+p[2]*r2[2])/0.072+0.5;
    const col=Math.floor(u*6),row=Math.floor(v*6),dark=col>=0&&col<6&&row>=0&&row<6&&(col===0||col===5||row===0||row===5||bits.includes((row-1)*4+col-1));
    const i=(y*320+x)*4;rgba[i]=rgba[i+1]=rgba[i+2]=dark?20:235;rgba[i+3]=255;
  }
  const marker=new SquareMarkerDetector().detect(rgba);assert.equal(marker?.weaponId,'soulsucker_sword');
  const coords=[[-0.036,-0.036],[0.036,-0.036],[0.036,0.036],[-0.036,0.036]];
  const pose=estimatePlanarPose(calibration,marker!.corners.map((p,i)=>({objectX:coords[i][0],objectY:coords[i][1],pixelX:p.x,pixelY:p.y})));
  assert.ok(pose);assert.ok(Math.abs(pose.translation[2]-0.45)<0.025);
  assert.ok(pose.rotationColumns[0][0]*r1[0]+pose.rotationColumns[0][2]*r1[2]>0.97);
});
