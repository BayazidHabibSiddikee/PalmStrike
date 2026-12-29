import {expect,test} from 'bun:test';
import * as THREE from 'three';
import {projectPlayerMarker} from '../src/game/playerMarker';
test('player marker projects the head and hides offscreen or behind camera',()=>{
  const c=new THREE.PerspectiveCamera(60,2,.1,100);
  c.position.set(0,2,6);c.lookAt(0,1,0);c.updateMatrixWorld();
  const p=projectPlayerMarker(new THREE.Vector3(0,1,0),c);
  expect(p?.x).toBeCloseTo(50);
  expect(p?.y).toBeCloseTo(50);
  expect(projectPlayerMarker(new THREE.Vector3(100,1,0),c)).toBeNull();
  expect(projectPlayerMarker(new THREE.Vector3(0,2,7),c)).toBeNull();
});
