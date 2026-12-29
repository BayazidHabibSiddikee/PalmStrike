import {test,expect} from 'bun:test';
import * as THREE from 'three';
import {ChiFingertips} from '../src/game/chiFingertips.ts';
test('charged fingertips render ten positions only at full Chi and clear instantly when spent',()=>{
 const glow=new ChiFingertips();
 const point=new THREE.Vector3();
 for(const ratio of [0,.25,.99,.999]){
  glow.setCharge(ratio);glow.begin();glow.add(point);glow.end();
  expect(glow.points.visible).toBeFalse();expect(glow.points.geometry.drawRange.count).toBe(0);
 }
 glow.setCharge(1);glow.begin();
 for(let i=0;i<12;i++)glow.add(point.set(i,2,3));
 glow.end();
 expect(glow.points.visible).toBeTrue();expect(glow.points.geometry.drawRange.count).toBe(10);
 expect(Array.from(glow.points.geometry.attributes.position.array.slice(0,3))).toEqual([0,2,3]);
 glow.setCharge(0);
 expect(glow.points.visible).toBeFalse();expect(glow.points.geometry.drawRange.count).toBe(0);
 glow.setCharge(1);glow.begin();glow.add(point.set(5,5,5));glow.end();
 expect(glow.points.geometry.drawRange.count).toBe(1);
 expect(Array.from(glow.points.geometry.attributes.position.array.slice(0,3))).toEqual([5,5,5]);
 glow.dispose();
});
