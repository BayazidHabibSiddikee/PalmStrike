import { createHash } from 'node:crypto';
import { readFile, realpath } from 'node:fs/promises';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

const splits=new Set(['train','validation','test']);
const classes=new Set(['chevalier_sword','soulsucker_sword']);
const text=x=>typeof x==='string' && x.trim().length>0;

/** Validate metadata, normalized boxes, local files and cross-split leakage.
 * Rights metadata is an attestation, not proof of permission. */
export async function validateDataset(manifestPath) {
  const errors=[], counts={train:0,validation:0,test:0}, objectCounts={chevalier_sword:0,soulsucker_sword:0};
  const classCountsBySplit=Object.fromEntries([...splits].map(split=>[split,{chevalier_sword:0,soulsucker_sword:0}]));
  let manifest, root;
  try { const absolute=await realpath(manifestPath);root=dirname(absolute);manifest=JSON.parse(await readFile(absolute,'utf8')); }
  catch(error){return {ok:false,errors:[`Cannot read manifest: ${error.message}`],counts,objectCounts};}
  if(!text(manifest?.version))errors.push('Dataset version is required.');
  if(!Array.isArray(manifest?.images) || manifest.images.length===0)return {ok:false,errors:[...errors,'At least one image is required.'],counts,objectCounts};
  const ids=new Set(), sessions=new Map(), environments=new Map(), hashes=new Map();
  for(const [index,image] of manifest.images.entries()){
    const label=`images[${index}]`;
    if(!image || typeof image!=='object'){errors.push(`${label}: expected an object.`);continue;}
    if(!text(image.id) || ids.has(image.id))errors.push(`${label}: missing or duplicate image ID.`);else ids.add(image.id);
    if(!splits.has(image.split))errors.push(`${label}: invalid split.`);else counts[image.split]++;
    for(const [field,map] of [['sessionId',sessions],['environmentId',environments]]){
      const value=image[field];
      if(!text(value)){errors.push(`${label}: ${field} is required.`);continue;}
      if(splits.has(image.split)){
        if(map.has(value) && map.get(value)!==image.split)errors.push(`${label}: ${field} appears in multiple splits.`);
        else map.set(value,image.split);
      }
    }
    if(!text(image.rights?.license) || !text(image.rights?.evidence) || image.rights?.consent!==true)
      errors.push(`${label}: license, permission evidence and consent attestation are required.`);
    if(!Array.isArray(image.objects))errors.push(`${label}: objects must be an array (empty for a negative image).`);
    else for(const [n,box] of image.objects.entries()){
      if(!box || !classes.has(box.classId)){errors.push(`${label}.objects[${n}]: invalid class.`);continue;}
      objectCounts[box.classId]++;
      if(splits.has(image.split))classCountsBySplit[image.split][box.classId]++;
      const {x,y,width,height}=box;
      if(![x,y,width,height].every(Number.isFinite) || x<0 || y<0 || width<=0 || height<=0 || x+width>1 || y+height>1)
        errors.push(`${label}.objects[${n}]: box must fit within normalized image bounds.`);
    }
    if(!text(image.path) || isAbsolute(image.path)){errors.push(`${label}: a relative image path is required.`);continue;}
    try {
      const path=await realpath(resolve(root,image.path)), rel=relative(root,path);
      if(!rel || rel==='..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)){errors.push(`${label}: image escapes the dataset directory.`);continue;}
      const bytes=await readFile(path);
      const png=bytes.length>=8 && bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
      const jpeg=bytes.length>=3 && bytes[0]===255 && bytes[1]===216 && bytes[2]===255;
      const webp=bytes.length>=12 && bytes.toString('ascii',0,4)==='RIFF' && bytes.toString('ascii',8,12)==='WEBP';
      if(!png && !jpeg && !webp){errors.push(`${label}: image must be PNG, JPEG or WebP.`);continue;}
      const digest=createHash('sha256').update(bytes).digest('hex');
      if(hashes.has(digest)){
        const previousSplit=hashes.get(digest);
        errors.push(previousSplit===image.split
          ?`${label}: identical image bytes are duplicated within the ${image.split} split.`
          :`${label}: identical image bytes appear in multiple splits.`);
      }else if(splits.has(image.split))hashes.set(digest,image.split);
    } catch(error){errors.push(`${label}: image cannot be read (${error.code??'error'}).`);}
  }
  for(const split of splits)if(counts[split]===0)errors.push(`Split ${split} has no images.`);
  for(const split of splits)for(const classId of classes)if(classCountsBySplit[split][classId]===0)errors.push(`Split ${split} has no ${classId} annotations.`);
  return {ok:errors.length===0,version:manifest.version,errors,counts,objectCounts,classCountsBySplit};
}

if(process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  const path=process.argv[2];
  if(!path || process.argv.length!==3){console.error('Usage: node scripts/validate-weapon-dataset.mjs <manifest.json>');process.exitCode=2;}
  else {const report=await validateDataset(path);console.log(JSON.stringify(report,null,2));if(!report.ok)process.exitCode=1;}
}
