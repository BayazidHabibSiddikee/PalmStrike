import {test,expect} from 'bun:test';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {ORIGINAL_FIGHTERS} from '../src/originalFighterCatalog.ts';
const REQUIRED_VRM_BONES=['hips','spine','head','leftUpperLeg','leftLowerLeg','leftFoot','rightUpperLeg','rightLowerLeg','rightFoot','leftUpperArm','leftLowerArm','leftHand','rightUpperArm','rightLowerArm','rightHand'];
const root=fileURLToPath(new URL('..',import.meta.url));
test('original champion generation is reproducible and each real VRM has a complete, compact humanoid rig',()=>{
  const run=Bun.spawnSync(['node','scripts/generate-original-fighters.mjs'],{cwd:root});
  expect(run.exitCode).toBe(0);
  for(const m of ORIGINAL_FIGHTERS){
    const bytes=readFileSync(root+'/.original-fighters-cache/'+m.fileName);
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(m.sha256);
    expect(bytes.length).toBe(m.bytes);
    const n=bytes.readUInt32LE(12), json=JSON.parse(bytes.subarray(20,20+n).toString());
    const vrm=json.extensions.VRMC_vrm;
    expect(vrm.specVersion).toBe('1.0');
    expect(vrm.meta.authors).toEqual(['PalmStrike Studio']);
    expect(vrm.meta.allowExcessivelyViolentUsage).toBe(true);
    expect(vrm.meta.commercialUsage).toBe('corporation');
    expect(vrm.meta.allowRedistribution).toBe(true);
    for(const bone of REQUIRED_VRM_BONES)expect(vrm.humanoid.humanBones[bone]).toBeDefined();
    expect(json.meshes).toHaveLength(1);
    expect(json.meshes[0].primitives).toHaveLength(1);
    const primitive=json.meshes[0].primitives[0];
    expect(json.accessors[primitive.indices].count/3).toBe(m.triangles);
    expect(m.triangles).toBeGreaterThan(10000);
    expect(m.triangles).toBeLessThan(20000);
    expect(json.skins).toHaveLength(1);
    expect(json.skins[0].joints.length).toBe(19);
    expect(json.accessors[primitive.attributes.JOINTS_0].count).toBe(json.accessors[primitive.attributes.WEIGHTS_0].count);
    expect(json.images??[]).toHaveLength(0);
    expect(json.buffers.every((b:any)=>!b.uri)).toBe(true);
  }
});
