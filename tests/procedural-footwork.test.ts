import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { FighterRig } from '../src/fighterRig.ts';
import { PLAYER_BASE_PALETTE } from '../src/constants.ts';

test('fallback knees articulate and the lowest sole stays near the floor during footwork', () => {
  const texture = new THREE.Texture();
  const rig = new FighterRig(PLAYER_BASE_PALETTE, { fabricBump: texture, contactShadow: texture } as any);
  rig.root.position.set(2, 0.4, -3);
  rig.root.rotation.y = 0.9;
  let bendDifference = 0;
  let maxFloorError = 0;
  try {
    rig.setMoveState('walk', 0, 0.8, 0.4, 0.9);
    for (let frame = 0; frame < 120; frame++) {
      rig.update(1 / 60);
      bendDifference = Math.max(bendDifference, Math.abs(rig['leftKnee'].rotation.x - rig['rightKnee'].rotation.x));
      if (frame < 20) continue;
      const soles = [rig['leftAnkle'], rig['rightAnkle']].map(ankle =>
        rig.root.worldToLocal(ankle.localToWorld(new THREE.Vector3(0, -0.1, 0.06))).y);
      maxFloorError = Math.max(maxFloorError, Math.abs(Math.min(...soles)));
    }
    assert.ok(bendDifference > 0.25, `alternating knee bend ${bendDifference}`);
    assert.ok(maxFloorError < 0.07, `lowest sole floor error ${maxFloorError}`);
  } finally { rig.dispose(); texture.dispose(); }
});
