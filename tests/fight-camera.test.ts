import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PerspectiveCamera, Vector3 } from 'three';
import { FIGHT_FOV, frameDuel } from '../src/game/fightCamera.ts';

test('duel framing keeps both fighters visible across orientations and screens', () => {
  const focus = new Vector3();
  for (const aspect of [0.48, 0.75, 1, 1.6, 2.2]) {
    const camera = new PerspectiveCamera(FIGHT_FOV, aspect, 0.1, 100);
    for (const span of [1, 2.4, 5, 9.6]) {
      for (let i = 0; i < 16; i++) {
        const player = new Vector3(1, 0, -2);
        const foe = new Vector3(Math.sin(i) * span, 0, Math.cos(i) * span).add(player);
        frameDuel(camera.position, focus, player, foe, aspect);
        camera.lookAt(focus);
        camera.updateMatrixWorld();
        const left = player.clone().project(camera);
        const right = foe.clone().project(camera);
        assert.ok(left.x < right.x);
        for (const fighter of [player, foe]) {
          for (const y of [0, 2.1]) {
            const point = fighter.clone().setY(y).project(camera);
            assert.ok(Math.abs(point.x) < 0.8 && Math.abs(point.y) < 0.7 && point.z < 1);
          }
        }
      }
    }
  }
});
