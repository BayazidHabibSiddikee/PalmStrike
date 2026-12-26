import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateWeaponDetections } from '../scripts/evaluate-weapon-detections.mjs';

const manifest = {
  version: 'fixture-v1',
  images: [
    { id: 'test-1', split: 'test', objects: [
      { classId: 'chevalier_sword', x: 0.1, y: 0.1, width: 0.4, height: 0.4 },
      { classId: 'soulsucker_sword', x: 0.55, y: 0.2, width: 0.3, height: 0.5 },
    ] },
    { id: 'test-negative', split: 'test', objects: [] },
    { id: 'train-1', split: 'train', objects: [] },
  ],
};
const sha = 'a'.repeat(64);

test('held-out evaluator matches detections once per object and reports class metrics', () => {
  const report = evaluateWeaponDetections(manifest, {
    datasetVersion: 'fixture-v1',
    modelSha256: sha,
    images: [
      { imageId: 'test-1', latencyMs: 16, detections: [
        { classId: 'chevalier_sword', score: 0.99, x: 0.7, y: 0.7, width: 0.2, height: 0.2 },
        { classId: 'chevalier_sword', score: 0.9, x: 0.1, y: 0.1, width: 0.4, height: 0.4 },
        { classId: 'chevalier_sword', score: 0.8, x: 0.1, y: 0.1, width: 0.4, height: 0.4 },
        { classId: 'soulsucker_sword', score: 0.85, x: 0.55, y: 0.2, width: 0.3, height: 0.5 },
      ] },
      { imageId: 'test-negative', latencyMs: 40, detections: [
        { classId: 'soulsucker_sword', score: 0.7, x: 0.2, y: 0.2, width: 0.3, height: 0.3 },
      ] },
    ],
  });
  assert.equal(report.split, 'test');
  assert.equal(report.testImageCount, 2);
  assert.equal(report.perClass.chevalier_sword.groundTruth, 1);
  assert.equal(report.perClass.chevalier_sword.truePositives, 1);
  assert.equal(report.perClass.chevalier_sword.falsePositives, 2);
  assert.equal(report.perClass.chevalier_sword.falseNegatives, 0);
  assert.equal(report.perClass.chevalier_sword.precision, 1 / 3);
  assert.equal(report.perClass.chevalier_sword.recall, 1);
  assert.ok(Math.abs(report.perClass.chevalier_sword.ap50! - 0.5) < 1e-12);
  assert.equal(report.perClass.soulsucker_sword.truePositives, 1);
  assert.equal(report.perClass.soulsucker_sword.falsePositives, 1);
  assert.equal(report.perClass.soulsucker_sword.falseNegatives, 0);
  assert.equal(report.meanAp50, (report.perClass.chevalier_sword.ap50 + report.perClass.soulsucker_sword.ap50) / 2);
  assert.equal(report.falsePositivesPerImage, 1.5);
  assert.deepEqual(report.inferenceLatencyMs, { samples: 2, median: 28, p95: 40 });
});

test('held-out evaluator rejects train-image predictions, incomplete results and mismatched artifacts', () => {
  const base = { datasetVersion: 'fixture-v1', modelSha256: sha, images: [
    { imageId: 'test-1', detections: [] }, { imageId: 'test-negative', detections: [] },
  ] };
  assert.throws(() => evaluateWeaponDetections(manifest, { ...base, images: [...base.images, { imageId: 'train-1', detections: [] }] }), /held-out test image IDs/);
  assert.throws(() => evaluateWeaponDetections(manifest, { ...base, images: base.images.slice(0, 1) }), /every held-out test image/);
  assert.throws(() => evaluateWeaponDetections(manifest, { ...base, datasetVersion: 'other' }), /dataset version/);
  assert.throws(() => evaluateWeaponDetections(manifest, { ...base, modelSha256: 'not-a-sha' }), /model SHA-256/);
});

test('held-out evaluator rejects malformed scores, boxes and latencies', () => {
  const image = { imageId: 'test-1', detections: [] };
  const negative = { imageId: 'test-negative', detections: [] };
  for (const detection of [
    { classId: 'other', score: 0.5, x: 0, y: 0, width: 0.2, height: 0.2 },
    { classId: 'chevalier_sword', score: 1.1, x: 0, y: 0, width: 0.2, height: 0.2 },
    { classId: 'chevalier_sword', score: 0.5, x: 0.9, y: 0, width: 0.2, height: 0.2 },
  ]) assert.throws(() => evaluateWeaponDetections(manifest, {
    datasetVersion: 'fixture-v1', modelSha256: sha,
    images: [{ ...image, detections: [detection] }, negative],
  }), /Invalid detection/);
  assert.throws(() => evaluateWeaponDetections(manifest, {
    datasetVersion: 'fixture-v1', modelSha256: sha,
    images: [{ ...image, latencyMs: -1 }, negative],
  }), /Invalid inference latency/);
});

test('held-out evaluator reports sword identity confusion separately from localization errors', () => {
  const report = evaluateWeaponDetections(manifest, {
    datasetVersion: 'fixture-v1', modelSha256: sha,
    images: [
      { imageId: 'test-1', detections: [
        { classId: 'soulsucker_sword', score: 0.8, x: 0.1, y: 0.1, width: 0.4, height: 0.4 },
        { classId: 'soulsucker_sword', score: 0.7, x: 0.55, y: 0.2, width: 0.3, height: 0.5 },
      ] },
      { imageId: 'test-negative', detections: [] },
    ],
  });
  assert.deepEqual(report.identityConfusions, { 'chevalier_sword -> soulsucker_sword': 1 });
  assert.equal(report.perClass.chevalier_sword.falseNegatives, 1);
  assert.equal(report.perClass.soulsucker_sword.falsePositives, 1);
});
