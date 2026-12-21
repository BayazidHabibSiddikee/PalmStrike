import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

test('optional OpenCV calibration tooling recovers synthetic intrinsics',t=>{
  const probe=spawnSync('python3',['-c','import cv2, numpy'],{encoding:'utf8'});
  if(probe.error || probe.status!==0){t.skip('Optional Python OpenCV and NumPy are unavailable');return;}
  const result=spawnSync('python3',['tests/camera-calibration-offline.py'],{encoding:'utf8',timeout:60000});
  assert.equal(result.status,0,result.stderr || result.stdout);
});
