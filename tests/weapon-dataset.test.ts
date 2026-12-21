import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { validateDataset } from '../scripts/validate-weapon-dataset.mjs';

test('dataset validator rejects leakage, invalid annotations and unsafe paths',async()=>{
  const parent=await mkdtemp(join(tmpdir(),'palm-dataset-'));const dir=join(parent,'dataset');
  try {
    await mkdir(dir);
    const header=Buffer.from([137,80,78,71,13,10,26,10]);
    const images=[];
    for(const [index,split] of ['train','validation','test'].entries()){
      const path=`${split}.png`;await writeFile(join(dir,path),Buffer.concat([header,Buffer.from([index])]));
      images.push({id:split,path,split,sessionId:`session-${split}`,environmentId:`site-${split}`,
        rights:{license:'permission documented',evidence:'local record',consent:true},
        objects:[{classId:'chevalier_sword',x:0.1,y:0.2,width:0.3,height:0.4},{classId:'soulsucker_sword',x:0.5,y:0.2,width:0.3,height:0.4}]});
    }
    const path=join(dir,'manifest.json');const write=()=>writeFile(path,JSON.stringify({version:'fixture-1',images}));
    await write();let report=await validateDataset(path);assert.equal(report.ok,true);assert.equal(report.counts.test,1);
    images[2].objects=[];await write();report=await validateDataset(path);
    assert.ok(report.errors.some((e:string)=>e.includes('test has no chevalier_sword')));
    images[2].objects=[{classId:'chevalier_sword',x:0.1,y:0.2,width:0.3,height:0.4},{classId:'soulsucker_sword',x:0.5,y:0.2,width:0.3,height:0.4}];
    images[1].sessionId=images[0].sessionId;images[1].environmentId=images[0].environmentId;
    images[0].objects[0].width=1;images[2].rights.consent=false;
    await writeFile(join(dir,'validation.png'),Buffer.concat([header,Buffer.from([0])]));
    await write();report=await validateDataset(path);
    assert.equal(report.ok,false);
    for(const expected of ['sessionId appears','environmentId appears','normalized image bounds','consent attestation','identical image bytes'])assert.ok(report.errors.some((e:string)=>e.includes(expected)),expected);
    const duplicate={...images[0],id:'train-duplicate',path:'train-duplicate.png',sessionId:'session-train-copy',environmentId:'site-train-copy'};
    await writeFile(join(dir,duplicate.path),await readFile(join(dir,'train.png')));
    images.push(duplicate);await write();report=await validateDataset(path);
    assert.ok(report.errors.some((e:string)=>e.includes('duplicated within the train split')));
    await writeFile(join(parent,'outside.png'),header);await symlink(join(parent,'outside.png'),join(dir,'escape.png'));
    images[2].path='escape.png';await write();report=await validateDataset(path);
    assert.ok(report.errors.some((e:string)=>e.includes('escapes the dataset directory')));
    images[2].path='../outside.png';await write();report=await validateDataset(path);
    assert.ok(report.errors.some((e:string)=>e.includes('escapes the dataset directory')));
  } finally {await rm(parent,{recursive:true,force:true});}
});
