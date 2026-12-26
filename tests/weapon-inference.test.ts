import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OptionalWeaponInference, type WeaponInferenceModel, type WeaponInferenceProvider } from '../src/input/weaponInference.ts';
import { createMediaPipeWeaponProvider, mapMediaPipeWeaponDetections, resolveSameOriginModelAsset } from '../src/input/mediaPipeWeaponProvider.ts';

const valid = { classId: 'chevalier_sword', score: 0.91, x: 0.2, y: 0.25, width: 0.3, height: 0.4 };
function model(detect: WeaponInferenceModel<object>['detect'] = async () => [valid], onDispose = () => {}): WeaponInferenceModel<object> {
  return { modelId: 'fixture-model', detect, dispose: onDispose };
}
const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

test('weapon inference loads lazily, validates candidates and keeps printed-marker fallback separate', async () => {
  let loads = 0;
  const provider: WeaponInferenceProvider<object> = { load: async () => {
    loads++;
    return model(async () => [valid, { ...valid, classId: 'unknown' }, { ...valid, x: 0.9 }, { ...valid, score: 0.2 }]);
  } };
  const inference = new OptionalWeaponInference(provider, { minimumScore: 0.5, maximumDetections: 2 });
  assert.equal(inference.state, 'idle');
  const marker = { weaponId: 'printed-sword' };
  const first = await inference.detect({}, [marker]);
  const second = await inference.detect({});
  assert.equal(loads, 1);
  assert.equal(first.state, 'ready');
  assert.equal(first.source, 'markerless-candidates');
  assert.deepEqual(first.detections, [valid]);
  assert.deepEqual(first.markerFallback, [marker]);
  assert.equal(typeof first.latencyMs, 'number');
  assert.equal(second.source, 'markerless-candidates');
  await inference.dispose();
  assert.equal(inference.state, 'disposed');
});

test('failed model loading and inference return the marker fallback', async () => {
  const unavailable = new OptionalWeaponInference<object, string>({ load: async () => { throw new Error('missing model'); } });
  const failedLoad = await unavailable.detect({}, ['left-marker']);
  assert.equal(failedLoad.source, 'printed-marker-fallback');
  assert.equal(failedLoad.state, 'unavailable');
  assert.deepEqual(failedLoad.markerFallback, ['left-marker']);

  let disposed = 0;
  const failing = new OptionalWeaponInference<object, string>({ load: async () => model(async () => { throw new Error('runtime failure'); }, () => disposed++) });
  const failedInference = await failing.detect({}, ['right-marker']);
  assert.equal(failedInference.source, 'printed-marker-fallback');
  assert.match(failedInference.reason!, /runtime failure/);
  assert.equal(failedInference.state, 'unavailable');
  assert.equal(disposed, 1);
});

test('a timed-out load disposes a model that resolves late', async () => {
  let disposed = 0;
  const inference = new OptionalWeaponInference<object>({ load: async () => {
    await pause(15);
    return model(undefined, () => disposed++);
  } }, { loadTimeoutMs: 2 });
  const result = await inference.detect({});
  assert.equal(result.source, 'printed-marker-fallback');
  assert.equal(result.state, 'unavailable');
  await pause(20);
  assert.equal(disposed, 1);
});

test('concurrent frames do not overlap model inference', async () => {
  let release!: () => void, calls = 0;
  const inference = new OptionalWeaponInference<object, string>({ load: async () => model(async () => {
    calls++;
    await new Promise<void>(resolve => { release = resolve; });
    return [valid];
  }) }, { inferenceTimeoutMs: 500 });
  const firstPromise = inference.detect({});
  while (!release) await pause(0);
  const second = await inference.detect({}, ['marker']);
  assert.equal(second.source, 'printed-marker-fallback');
  assert.match(second.reason!, /previous weapon inference frame/);
  release();
  const first = await firstPromise;
  assert.equal(first.source, 'markerless-candidates');
  assert.equal(calls, 1);
  await inference.dispose();
});

test('frames arriving together during lazy load still serialize inference', async () => {
  let calls = 0;
  const inference = new OptionalWeaponInference<object, string>({ load: async () => {
    await pause(2);
    return model(async () => { calls++; await pause(8); return [valid]; });
  } });
  const results = await Promise.all([inference.detect({}), inference.detect({}, ['marker'])]);
  assert.equal(calls, 1);
  assert.equal(results.filter(result => result.source === 'markerless-candidates').length, 1);
  assert.equal(results.filter(result => result.source === 'printed-marker-fallback').length, 1);
  await inference.dispose();
});

test('disposing during model load prevents late installation and releases the late model', async () => {
  let finish!: (value: WeaponInferenceModel<object>) => void, disposed = 0;
  const inference = new OptionalWeaponInference<object>({ load: () => new Promise(resolve => { finish = resolve; }) });
  const pending = inference.detect({});
  while (!finish) await pause(0);
  await inference.dispose();
  finish(model(undefined, () => disposed++));
  const result = await pending;
  assert.equal(result.state, 'disposed');
  await pause(0);
  assert.equal(disposed, 1);
  assert.equal(inference.state, 'disposed');
});

test('disposing aborts a stalled model load immediately', async () => {
  const inference = new OptionalWeaponInference<object>({ load: () => new Promise(() => {}) }, { loadTimeoutMs: 5000 });
  const started = performance.now();
  const pending = inference.detect({});
  while (inference.state !== 'loading') await pause(0);
  await inference.dispose();
  const result = await pending;
  assert.equal(result.state, 'disposed');
  assert.ok(performance.now() - started < 250, 'dispose should not wait for the configured load timeout');
});

test('invalid inference limits are rejected instead of silently changing policy', () => {
  const provider: WeaponInferenceProvider<object> = { load: async () => model() };
  assert.throws(() => new OptionalWeaponInference(provider, { minimumScore: NaN }), /score threshold/);
  assert.throws(() => new OptionalWeaponInference(provider, { maximumDetections: 1.5 }), /count limit/);
  assert.throws(() => new OptionalWeaponInference(provider, { inferenceTimeoutMs: 0 }), /timeout/);
});

test('MediaPipe boxes map pixel coordinates to normalized known classes and clip image edges', () => {
  const mapped = mapMediaPipeWeaponDetections([
    { categories: [{ categoryName: 'chevalier_sword', score: 0.8 }], boundingBox: { originX: -10, originY: 20, width: 50, height: 40 } },
    { categories: [{ categoryName: 'soulsucker_sword', score: 0.7 }], boundingBox: { originX: 80, originY: 70, width: 40, height: 40 } },
    { categories: [{ categoryName: 'knife', score: 1 }], boundingBox: { originX: 1, originY: 1, width: 10, height: 10 } },
    { categories: [{ categoryName: 'soulsucker_sword', score: 0.6 }], boundingBox: { originX: 120, originY: 5, width: 20, height: 20 } },
    { categories: [{ categoryName: 'chevalier_sword', score: Infinity }], boundingBox: { originX: 1, originY: 1, width: 10, height: 10 } },
  ], 100, 100);
  assert.deepEqual(mapped, [
    { classId: 'chevalier_sword', score: 0.8, x: 0, y: 0.2, width: 0.4, height: 0.4 },
    { classId: 'soulsucker_sword', score: 0.7, x: 0.8, y: 0.7, width: 0.2, height: 0.3 },
  ]);
  assert.deepEqual(mapMediaPipeWeaponDetections([{ categories: [{ categoryName: 'chevalier_sword', score: 1 }] }], 100, 100), []);
  assert.deepEqual(mapMediaPipeWeaponDetections([{ categories: [{ categoryName: 'chevalier_sword', score: 1 }],
    boundingBox: { originX: 0, originY: 0, width: 1, height: 1 } }], 0, 100), []);
});

test('MediaPipe provider rejects invalid configuration and canceled loads before runtime initialization', async () => {
  const validOptions = { modelId: 'review-pending', modelAssetPath: '/models/not-bundled.tflite', wasmAssetPath: '/mediapipe/wasm' };
  assert.throws(() => createMediaPipeWeaponProvider({ ...validOptions, scoreThreshold: 2 }), /configuration/);
  assert.throws(() => createMediaPipeWeaponProvider({ ...validOptions, maximumResults: 0 }), /configuration/);
  const provider = createMediaPipeWeaponProvider(validOptions);
  const controller = new AbortController();
  controller.abort(new Error('cancel test'));
  await assert.rejects(provider.load(controller.signal), /cancel test/);
});

test('MediaPipe model and WASM asset resolver rejects external origins, credentials and URL suffixes', () => {
  const page = 'https://game.example.test/deploy/camera-workbench.html';
  assert.equal(resolveSameOriginModelAsset('./models/sword.tflite', page), 'https://game.example.test/deploy/models/sword.tflite');
  for (const path of ['https://evil.example/model.tflite', '//evil.example/model.tflite', 'https://user@game.example.test/model.tflite',
    '/model.tflite?redirect=https://evil.example', '/model.tflite#external', '']) {
    assert.throws(() => resolveSameOriginModelAsset(path, page));
  }
});
