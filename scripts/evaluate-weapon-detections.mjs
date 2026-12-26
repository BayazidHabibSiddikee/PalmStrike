import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { validateDataset } from './validate-weapon-dataset.mjs';

const CLASS_IDS = ['chevalier_sword', 'soulsucker_sword'];
const finite = value => typeof value === 'number' && Number.isFinite(value);
const boxValid = box => box && finite(box.x) && finite(box.y) && finite(box.width) && finite(box.height) &&
  box.x >= 0 && box.y >= 0 && box.width > 0 && box.height > 0 && box.x + box.width <= 1 && box.y + box.height <= 1;

function iou(a, b) {
  const width = Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x));
  const height = Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
  const intersection = width * height;
  return intersection / (a.width * a.height + b.width * b.height - intersection);
}

function interpolatedAp(points, positiveCount) {
  if (!positiveCount) return null;
  let area = 0;
  for (let step = 0; step <= 100; step++) {
    const recall = step / 100;
    let precision = 0;
    for (const point of points) if (point.recall >= recall) precision = Math.max(precision, point.precision);
    area += precision / 101;
  }
  return area;
}

function nearestRankPercentile(values, fraction) {
  if (!values.length) return null;
  const ordered = [...values].sort((a, b) => a - b);
  return ordered[Math.min(ordered.length - 1, Math.ceil(fraction * ordered.length) - 1)];
}

function median(values) {
  if (!values.length) return null;
  const ordered = [...values].sort((a, b) => a - b);
  const middle = Math.floor(ordered.length / 2);
  return ordered.length % 2 ? ordered[middle] : (ordered[middle - 1] + ordered[middle]) / 2;
}

/** Evaluate candidate detections against the manifest's held-out test split only. */
export function evaluateWeaponDetections(manifest, artifact, { iouThreshold = 0.5 } = {}) {
  if (!manifest || typeof manifest !== 'object' || !Array.isArray(manifest.images) || typeof manifest.version !== 'string') {
    throw new Error('A versioned dataset manifest is required.');
  }
  if (!artifact || typeof artifact !== 'object' || artifact.datasetVersion !== manifest.version ||
      typeof artifact.modelSha256 !== 'string' || !/^[a-f\d]{64}$/i.test(artifact.modelSha256) || !Array.isArray(artifact.images)) {
    throw new Error('Prediction artifact must identify the dataset version, model SHA-256 and image results.');
  }
  if (!finite(iouThreshold) || iouThreshold <= 0 || iouThreshold > 1) throw new Error('IoU threshold must be in (0, 1].');
  const testImages = manifest.images.filter(image => image?.split === 'test');
  if (!testImages.length) throw new Error('The dataset has no held-out test images.');
  const testIds = new Set();
  for (const image of testImages) {
    if (typeof image.id !== 'string' || !image.id || testIds.has(image.id) || !Array.isArray(image.objects)) {
      throw new Error('Held-out test images need unique IDs and object annotations.');
    }
    testIds.add(image.id);
    for (const object of image.objects) {
      if (!CLASS_IDS.includes(object?.classId) || !boxValid(object)) throw new Error(`Invalid held-out annotation for ${image.id}.`);
    }
  }
  const groundTruth = new Map(testImages.map(image => [image.id, image.objects]));
  const predictions = new Map();
  const latencies = [];
  for (const image of artifact.images) {
    if (!image || typeof image.imageId !== 'string' || !groundTruth.has(image.imageId)) {
      throw new Error('Prediction results may reference held-out test image IDs only.');
    }
    if (predictions.has(image.imageId) || !Array.isArray(image.detections)) throw new Error(`Duplicate or malformed results for ${image.imageId}.`);
    if (image.latencyMs !== undefined) {
      if (!finite(image.latencyMs) || image.latencyMs < 0) throw new Error(`Invalid inference latency for ${image.imageId}.`);
      latencies.push(image.latencyMs);
    }
    for (const detection of image.detections) {
      if (!CLASS_IDS.includes(detection?.classId) || !finite(detection.score) || detection.score < 0 || detection.score > 1 || !boxValid(detection)) {
        throw new Error(`Invalid detection for ${image.imageId}.`);
      }
    }
    predictions.set(image.imageId, image.detections);
  }
  if (predictions.size !== testImages.length) throw new Error('Prediction artifact must contain a result for every held-out test image.');

  const perClass = {};
  const aps = [];
  let totalFalsePositives = 0;
  const identityConfusions = {};
  for (const image of testImages) {
    const unmatched = new Set(image.objects.map((_, index) => index));
    const ordered = [...(predictions.get(image.id) ?? [])].sort((a, b) => b.score - a.score);
    for (const detection of ordered) {
      let bestIndex = -1;
      let bestIou = 0;
      for (const index of unmatched) {
        const overlap = iou(detection, image.objects[index]);
        if (overlap > bestIou) { bestIndex = index; bestIou = overlap; }
      }
      if (bestIndex < 0 || bestIou < iouThreshold) continue;
      unmatched.delete(bestIndex);
      const expected = image.objects[bestIndex].classId;
      if (detection.classId !== expected) {
        const key = `${expected} -> ${detection.classId}`;
        identityConfusions[key] = (identityConfusions[key] ?? 0) + 1;
      }
    }
  }
  for (const classId of CLASS_IDS) {
    const positives = [];
    let groundTruthCount = 0;
    for (const image of testImages) {
      const expected = image.objects.filter(object => object.classId === classId);
      groundTruthCount += expected.length;
      for (const detection of predictions.get(image.id) ?? []) {
        if (detection.classId === classId) positives.push({ imageId: image.id, detection });
      }
    }
    positives.sort((a, b) => b.detection.score - a.detection.score);
    let truePositives = 0;
    let falsePositives = 0;
    const curve = [];
    const matchedByImage = new Map();
    for (const candidate of positives) {
      const matched = matchedByImage.get(candidate.imageId) ?? new Set();
      const expected = groundTruth.get(candidate.imageId).filter(object => object.classId === classId);
      let bestIndex = -1;
      let bestIou = 0;
      for (let index = 0; index < expected.length; index++) {
        if (matched.has(index)) continue;
        const overlap = iou(candidate.detection, expected[index]);
        if (overlap > bestIou) { bestIndex = index; bestIou = overlap; }
      }
      if (bestIndex >= 0 && bestIou >= iouThreshold) {
        matched.add(bestIndex);
        matchedByImage.set(candidate.imageId, matched);
        truePositives++;
      } else falsePositives++;
      curve.push({ precision: truePositives / (truePositives + falsePositives), recall: groundTruthCount ? truePositives / groundTruthCount : 0 });
    }
    const falseNegatives = groundTruthCount - truePositives;
    const ap50 = interpolatedAp(curve, groundTruthCount);
    if (ap50 !== null) aps.push(ap50);
    totalFalsePositives += falsePositives;
    perClass[classId] = {
      groundTruth: groundTruthCount,
      truePositives,
      falsePositives,
      falseNegatives,
      precision: truePositives + falsePositives ? truePositives / (truePositives + falsePositives) : 0,
      recall: groundTruthCount ? truePositives / groundTruthCount : 0,
      ap50,
    };
  }
  return {
    datasetVersion: manifest.version,
    modelSha256: artifact.modelSha256,
    split: 'test',
    testImageCount: testImages.length,
    iouThreshold,
    perClass,
    identityConfusions,
    meanAp50: aps.length ? aps.reduce((sum, value) => sum + value, 0) / aps.length : null,
    falsePositivesPerImage: totalFalsePositives / testImages.length,
    inferenceLatencyMs: {
      samples: latencies.length,
      median: median(latencies),
      p95: nearestRankPercentile(latencies, 0.95),
    },
    scope: 'Offline held-out detection metrics only; latency is supplied model inference time, not capture-to-render latency.',
  };
}

async function main(manifestPath, predictionsPath) {
  const validation = await validateDataset(manifestPath);
  if (!validation.ok) throw new Error('Dataset manifest failed validation: ' + validation.errors.join(' '));
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  const artifact = JSON.parse(await readFile(predictionsPath, 'utf8'));
  console.log(JSON.stringify(evaluateWeaponDetections(manifest, artifact), null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  if (process.argv.length !== 4) {
    console.error('Usage: node scripts/evaluate-weapon-detections.mjs <manifest.json> <held-out-predictions.json>');
    process.exitCode = 2;
  } else {
    try { await main(process.argv[2], process.argv[3]); }
    catch (error) { console.error(error.message); process.exitCode = 1; }
  }
}
