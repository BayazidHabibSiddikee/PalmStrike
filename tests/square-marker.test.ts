import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cameraRay } from '../src/input/cameraCalibration.ts';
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
    const rgba=frame(id,turn),result=detector.detect(rgba);assert.equal(result?.weaponId,id,`${id} ${turn}`);
    assert.equal(result?.errors,0);
    assert.equal(result?.posePoints?.length,8,`${id} ${turn} redundant pose points`);
    assert.ok(result?.posePoints?.every(point=>[point.objectX,point.objectY,point.pixelX,point.pixelY].every(Number.isFinite)));
    for(const point of result!.posePoints!){
      const px=Math.round(point.pixelX),py=Math.round(point.pixelY),neighborhood:number[]=[];
      for(let y=py-1;y<=py+1;y++)for(let x=px-1;x<=px+1;x++)neighborhood.push(rgba[(y*320+x)*4]);
      assert.ok(Math.min(...neighborhood)<80&&Math.max(...neighborhood)>160,'pose landmark lies on an observed code-cell edge');
    }
    const calibration={width:320,height:240,fx:600,fy:600,cx:160,cy:120,k1:0,k2:0,p1:0,p2:0,k3:0};
    const corners=result!.corners.map((p,index)=>({objectX:[-0.036,0.036,0.036,-0.036][index],objectY:[-0.036,-0.036,0.036,0.036][index],pixelX:p.x,pixelY:p.y}));
    const pose=estimatePlanarPose(calibration,[...corners,...result!.posePoints!]);
    assert.ok(pose,`${id} ${turn} pose`);assert.ok(pose.reprojectionErrorPx<1,`${id} ${turn} RMS ${pose.reprojectionErrorPx}`);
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

test('square marker thresholds are configurable, bounded and preserve pose correspondence control',()=>{
  const source=frame('chevalier_sword');
  const defaults=new SquareMarkerDetector();
  assert.equal(defaults.detect(source)?.weaponId,'chevalier_sword','defaults retain existing acceptance');
  assert.equal(Object.isFrozen(defaults.options),true,'validated detector thresholds stay immutable after construction');
  assert.equal(new SquareMarkerDetector(320,240,{minContrast:216}).detect(source),null,'contrast threshold is applied');
  assert.equal(new SquareMarkerDetector(320,240,{minBoundsArea:15_000}).detect(source),null,'minimum marker size is applied');
  assert.equal(new SquareMarkerDetector(320,240,{maxBoundsAreaFraction:0.1}).detect(source),null,'maximum marker size is applied');
  assert.equal(new SquareMarkerDetector(320,240,{minComponentPixels:20_000}).detect(source),null,'minimum component area is applied');
  assert.equal(new SquareMarkerDetector(320,240,{minBorderCellVotes:20}).detect(source)?.weaponId,'chevalier_sword','border-cell threshold can be tuned');
  assert.equal(new SquareMarkerDetector(320,240,{minPayloadMargin:16}).detect(source),null,'identity ambiguity margin is applied');
  const fourLandmarks=new SquareMarkerDetector(320,240,{poseLandmarkCount:4}).detect(source);
  assert.equal(fourLandmarks?.posePoints?.length,4);
  const noLandmarks=new SquareMarkerDetector(320,240,{poseLandmarkCount:0}).detect(source);
  assert.equal(noLandmarks?.weaponId,'chevalier_sword');
  assert.equal(noLandmarks?.posePoints?.length,0);
  assert.throws(()=>new SquareMarkerDetector(320,240,{minBorderCellVotes:21}),/thresholds/);
  assert.throws(()=>new SquareMarkerDetector(320,240,{minContrast:-1}),/thresholds/);
  assert.throws(()=>new SquareMarkerDetector(320,240,{minBoundsArea:320*240+1}),/thresholds/);
  assert.throws(()=>new SquareMarkerDetector(320,240,{maxBoundsAreaFraction:0}),/thresholds/);
  assert.throws(()=>new SquareMarkerDetector(320,240,{maxPayloadErrors:4}),/thresholds/);
  assert.throws(()=>new SquareMarkerDetector(320,240,{poseLandmarkCount:9}),/thresholds/);
});

test('strict square payload settings reject a partially obscured identity while tolerant settings keep explicit bounds',()=>{
  const occluded=frame('soulsucker_sword');
  for(let y=80;y<100;y++)for(let x=120;x<140;x++){const i=(y*320+x)*4;occluded[i]=occluded[i+1]=occluded[i+2]=235;}
  assert.equal(new SquareMarkerDetector().detect(occluded)?.weaponId,'soulsucker_sword');
  assert.equal(new SquareMarkerDetector(320,240,{maxPayloadErrors:0}).detect(occluded),null);
});

test('square detector retains marker identity under a strong smooth illumination gradient',()=>{
  const detector=new SquareMarkerDetector();
  for(const id of ['chevalier_sword','soulsucker_sword'] as const){
    const rgba=frame(id);
    for(let y=0;y<240;y++)for(let x=0;x<320;x++){
      const i=(y*320+x)*4,light=0.4+0.6*x/319,value=Math.min(255,Math.round(rgba[i]*light));
      rgba[i]=rgba[i+1]=rgba[i+2]=value;
    }
    const detected=detector.detect(rgba);
    assert.equal(detected?.weaponId,id,`${id} should survive smooth vignetting`);
    assert.equal(detected?.posePoints?.length,8);
    assert.ok(Math.hypot(detected!.corners[0].x-100,detected!.corners[0].y-60)<5,'vignette must not truncate the marker corners');
    assert.ok(Math.hypot(detected!.corners[2].x-220,detected!.corners[2].y-180)<5,'vignette must preserve the far marker corners');
  }
});

test('square detector retains code identity through mild blur and one covered code cell',()=>{
  const detector=new SquareMarkerDetector(),source=frame('chevalier_sword'),blurred=new Uint8ClampedArray(source.length);
  for(let y=0;y<240;y++)for(let x=0;x<320;x++){
    let sum=0,count=0;
    for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
      const sx=Math.max(0,Math.min(319,x+dx)),sy=Math.max(0,Math.min(239,y+dy));sum+=source[(sy*320+sx)*4];count++;
    }
    const i=(y*320+x)*4;blurred[i]=blurred[i+1]=blurred[i+2]=sum/count;blurred[i+3]=255;
  }
  assert.equal(detector.detect(blurred)?.weaponId,'chevalier_sword','mild optical blur');
  const occluded=source.slice();
  for(let y=80;y<100;y++)for(let x=120;x<140;x++){const i=(y*320+x)*4;occluded[i]=occluded[i+1]=occluded[i+2]=235;}
  const result=detector.detect(occluded);
  assert.equal(result?.weaponId,'chevalier_sword','one obscured interior code cell');
  assert.ok((result?.posePoints?.length??0)>=6,'enough independent code edges remain for consensus');
});

test('detectAll returns two separated markers without modifying the frame',()=>{
  const images=[frame('chevalier_sword'),frame('soulsucker_sword',1)];
  const rgba=new Uint8ClampedArray(320*240*4);
  for(let i=0;i<rgba.length;i+=4)rgba[i]=rgba[i+1]=rgba[i+2]=235,rgba[i+3]=255;
  for(let n=0;n<2;n++)for(let y=0;y<90;y++)for(let x=0;x<90;x++){
    const sx=100+Math.floor(x*120/90),sy=60+Math.floor(y*120/90),dest=((75+y)*320+35+n*155+x)*4,src=(sy*320+sx)*4;
    rgba.set(images[n].subarray(src,src+4),dest);
  }
  const before=rgba.slice(),detector=new SquareMarkerDetector();
  const markers=detector.detectAll(rgba);
  assert.equal(markers.length,2);
  assert.deepEqual(new Set(markers.map(m=>m.weaponId)),new Set(['chevalier_sword','soulsucker_sword']));
  assert.equal(detector.detectAll(rgba,1).length,1);
  assert.equal(detector.detectAll(rgba,0).length,0);
  assert.ok(detector.detect(rgba));
  assert.deepEqual(rgba,before);
});

test('limited marker results prefer an exact payload over a larger one-bit-error decode',()=>{
  const rgba=new Uint8ClampedArray(320*240*4);
  for(let i=0;i<rgba.length;i+=4)rgba[i]=rgba[i+1]=rgba[i+2]=235,rgba[i+3]=255;
  const uncertain=frame('chevalier_sword');
  // Flip the top-left payload cell so the larger marker remains accepted with one error.
  for(let y=80;y<100;y++)for(let x=120;x<140;x++){const i=(y*320+x)*4;uncertain[i]=uncertain[i+1]=uncertain[i+2]=235;}
  const exact=frame('soulsucker_sword');
  const place=(source:Uint8ClampedArray,left:number,top:number,size:number)=>{
    for(let y=0;y<size;y++)for(let x=0;x<size;x++){
      const sx=100+Math.min(119,Math.floor(x*120/size)),sy=60+Math.min(119,Math.floor(y*120/size));
      const from=(sy*320+sx)*4,to=((top+y)*320+left+x)*4;
      rgba[to]=source[from];rgba[to+1]=source[from+1];rgba[to+2]=source[from+2];rgba[to+3]=255;
    }
  };
  place(uncertain,20,50,140);place(exact,220,90,80);
  const results=new SquareMarkerDetector().detectAll(rgba,2);
  assert.equal(results.length,2,JSON.stringify(results.map(marker=>({id:marker.weaponId,errors:marker.errors,corners:marker.corners}))));
  assert.ok(results.some(marker=>marker.weaponId==='chevalier_sword'&&marker.errors===1),'larger marker should remain an accepted lower-certainty candidate: '+JSON.stringify(results.map(marker=>({id:marker.weaponId,errors:marker.errors}))));
  assert.equal(new SquareMarkerDetector().detectAll(rgba,1)[0]?.weaponId,'soulsucker_sword','result limit should retain the exact identity');
});

test('square landmarks recover a tilted metric plane through radial and tangential lens distortion',()=>{
  const calibration={width:320,height:240,fx:600,fy:605,cx:160,cy:120,k1:-0.12,k2:0.03,p1:0.001,p2:-0.002,k3:0.004};
  const ay=0.35,ax=0.2, cy=Math.cos(ay),sy=Math.sin(ay),cx=Math.cos(ax),sx=Math.sin(ax);
  const r1=[cy,0,-sy],r2=[sy*sx,cx,cy*sx],normal=[sy*cx,-sx,cy*cx];
  const rgba=new Uint8ClampedArray(320*240*4),bits=[0,2,5,11,13,15];
  for(let y=0;y<240;y++)for(let x=0;x<320;x++){
    const ray=cameraRay(calibration,x,y)!;
    const distance=normal[2]*0.45/(normal[0]*ray.x+normal[1]*ray.y+normal[2]);
    const p=[ray.x*distance,ray.y*distance,distance-0.45];
    const u=(p[0]*r1[0]+p[1]*r1[1]+p[2]*r1[2])/0.072+0.5,v=(p[0]*r2[0]+p[1]*r2[1]+p[2]*r2[2])/0.072+0.5;
    const col=Math.floor(u*6),row=Math.floor(v*6),dark=col>=0&&col<6&&row>=0&&row<6&&(col===0||col===5||row===0||row===5||bits.includes((row-1)*4+col-1));
    const i=(y*320+x)*4;rgba[i]=rgba[i+1]=rgba[i+2]=dark?20:235;rgba[i+3]=255;
  }
  const marker=new SquareMarkerDetector().detect(rgba);assert.equal(marker?.weaponId,'soulsucker_sword');
  const coords=[[-0.036,-0.036],[0.036,-0.036],[0.036,0.036],[-0.036,0.036]];
  const points=[...marker!.corners.map((p,i)=>({objectX:coords[i][0],objectY:coords[i][1],pixelX:p.x,pixelY:p.y})),...marker!.posePoints!];
  const pose=estimatePlanarPose(calibration,points);
  assert.ok(pose);assert.ok(Math.abs(pose.translation[2]-0.45)<0.025);
  assert.ok(Math.abs(pose.translation[0])<0.02&&Math.abs(pose.translation[1])<0.02);
  assert.equal(pose.totalCount,12);assert.equal(pose.inlierCount,12);
  assert.ok(pose.rotationColumns[0][0]*r1[0]+pose.rotationColumns[0][2]*r1[2]>0.97);
  assert.ok(pose.rotationColumns[1].reduce((sum,value,index)=>sum+value*r2[index],0)>0.97);
  assert.ok(pose.reprojectionErrorPx<1);
  const corrupted=points.map(point=>({...point}));corrupted[8].pixelX+=30;
  const robust=estimatePlanarPose(calibration,corrupted);
  assert.ok(robust);assert.equal(robust.inlierCount,11);assert.equal(robust.totalCount,12);
  assert.ok(Math.abs(robust.translation[2]-0.45)<0.025);
  const twoCorrupted=corrupted.map(point=>({...point}));twoCorrupted[9].pixelY-=30;
  const robustTwo=estimatePlanarPose(calibration,twoCorrupted);
  assert.ok(robustTwo);assert.equal(robustTwo.inlierCount,10);assert.equal(robustTwo.totalCount,12);
  assert.ok(Math.abs(robustTwo.translation[2]-0.45)<0.025);
});
