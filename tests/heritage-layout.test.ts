import {test} from 'node:test';
import assert from 'node:assert/strict';
import {heritageLayout} from '../src/game/heritageLayout.ts';
import {silhouette} from '../src/game/heritageProfiles.ts';

for(const site of ['aqueduct','monastery'] as const) {
  test(site+' has a deterministic, bounded layout clear of the playable space',()=>{
    const parts=heritageLayout(site);
    assert.deepEqual(parts,heritageLayout(site));
    assert.ok(parts.length>500 && parts.length<1800);
    assert.ok(new Set(parts.map(p=>p.form)).size<=8);
    assert.ok(parts.some(p=>p.form===(site==='aqueduct'?'shaft':'roof')));
    for(const p of parts) {
      assert.ok(p.w>0 && p.d>0 && p.h>0);
      const c=Math.cos(p.yaw),s=Math.sin(p.yaw);
      const u=Math.abs(c*p.x-s*p.z),v=Math.abs(s*p.x+c*p.z);
      const halfWidth=(Math.abs(Math.cos(p.roll))*p.w+Math.abs(Math.sin(p.roll))*p.h)/2;
      const radius=Math.hypot(Math.max(0,u-halfWidth),Math.max(0,v-p.d/2));
      assert.ok(radius>10.5,JSON.stringify(p));
    }
  });
}
test('terrain profiles have valid indexed triangles and continuous seams',()=>{
  for(const peak of [true,false]){
    const {vertices,indices,uv}=silhouette(peak);
    assert.equal(vertices.length/3,uv.length/2);
    assert.ok(vertices.every(Number.isFinite));
    assert.ok(indices.every(i=>Number.isInteger(i)&&i>=0&&i<vertices.length/3));
    const sides=peak?13:12;
    for(let j=0;j<vertices.length;j+=(sides+1)*3)
      assert.deepEqual(vertices.slice(j,j+3),vertices.slice(j+sides*3,j+sides*3+3));
  }
});
