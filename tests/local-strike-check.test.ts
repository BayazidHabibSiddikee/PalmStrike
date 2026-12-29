import { describe, expect, test } from 'bun:test';
import * as THREE from 'three';
import { canLocalStrikeConnect, yawFromForward } from '../src/game/localStrikeCheck.ts';

describe('local strike contact gate', () => {
  test('requires range and a forward facing attack like authoritative rooms', () => {
    expect(canLocalStrikeConnect(0, 0, 0, 0, 1.8, 2.2)).toBe(true);
    expect(canLocalStrikeConnect(0, 0, 0, 0, 2.3, 2.2)).toBe(false);
    expect(canLocalStrikeConnect(0, 0, 0, 1, 0, 2.2)).toBe(false);
    expect(canLocalStrikeConnect(0, 0, Math.PI / 2, 1, 0, 2.2)).toBe(true);
  });

  test('keeps close contact and explicit special facing bypass behavior', () => {
    expect(canLocalStrikeConnect(0, 0, 0, 0.1, 0, 1)).toBe(true);
    expect(canLocalStrikeConnect(0, 0, 0, 1, 0, 1, true)).toBe(true);
    expect(canLocalStrikeConnect(0, 0, 0, 1.01, 0, 1, true)).toBe(false);
    expect(canLocalStrikeConnect(0, 0, 0, 1, 0, -1)).toBe(false);
    expect(canLocalStrikeConnect(0, 0, Number.NaN, 0, 1, 2)).toBe(false);
  });
});


test('rendered Three.js fight orientation really hits the opposing fighter in every direction',()=>{
  const rig=new THREE.Group(),origin=new THREE.Vector3(0,0,1.35);
  rig.position.copy(origin);
  for(const target of [new THREE.Vector3(0,0,-1.05),new THREE.Vector3(0,0,3.75),new THREE.Vector3(2.4,0,1.35),new THREE.Vector3(-2.4,0,1.35)]){
    rig.lookAt(target);
    const yaw=yawFromForward(rig.getWorldDirection(new THREE.Vector3()));
    expect(canLocalStrikeConnect(origin.x,origin.z,yaw,target.x,target.z,2.75)).toBeTrue();
    const behind=origin.clone().multiplyScalar(2).sub(target);
    expect(canLocalStrikeConnect(origin.x,origin.z,yaw,behind.x,behind.z,2.75)).toBeFalse();
  }
});
