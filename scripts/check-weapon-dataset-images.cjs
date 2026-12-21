// Uses the same isolated Chromium installed for production browser checks.
const { chromium } = require('playwright');
const { mkdtemp, readFile, rm, writeFile } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');
let validateDataset;

const MAX_COMPRESSED_BYTES = 32 * 1024 * 1024;
const MAX_DECODED_PIXELS = 64_000_000;
const MAX_PERCEPTUAL_COMPARISONS_PER_IMAGE = 4096;

async function createDecoder() {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
    args: ['--no-sandbox', '--disable-background-networking'],
  });
  const page = await browser.newPage();
  await page.route('**/*', route => route.abort());
  return { browser, page };
}

async function decodeImage(page, bytes) {
  if (bytes.length > MAX_COMPRESSED_BYTES) return { ok: false, reason: 'compressed image exceeds 32 MiB.' };
  const base64 = bytes.toString('base64');
  return page.evaluate(async ({ encoded, maxPixels }) => {
    let bitmap;
    try {
      const binary = atob(encoded);
      const data = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) data[i] = binary.charCodeAt(i);
      bitmap = await createImageBitmap(new Blob([data]));
      if (!bitmap.width || !bitmap.height || bitmap.width * bitmap.height > maxPixels) {
        return { ok: false, reason: 'decoded image dimensions are empty or exceed 64 million pixels.' };
      }
      const canvas = document.createElement('canvas'); canvas.width = 9; canvas.height = 8;
      const context = canvas.getContext('2d', { willReadFrequently: true });
      if (!context) return { ok: false, reason: 'browser could not allocate a small fingerprint canvas.' };
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
      const gray = [];
      for (let i = 0; i < pixels.length; i += 4) gray.push(0.2126 * pixels[i] + 0.7152 * pixels[i + 1] + 0.0722 * pixels[i + 2]);
      const mean = gray.reduce((sum, value) => sum + value, 0) / gray.length;
      const variance = gray.reduce((sum, value) => sum + (value - mean) ** 2, 0) / gray.length;
      let fingerprint = '';
      for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
        fingerprint += gray[y * 9 + x] > gray[y * 9 + x + 1] ? '1' : '0';
      }
      return { ok: true, width: bitmap.width, height: bitmap.height,
        fingerprint: variance >= 64 ? fingerprint : null };
    } catch (error) {
      return { ok: false, reason: `browser image decode failed (${error instanceof Error ? error.name : 'unknown error'}).` };
    } finally {
      bitmap?.close();
    }
  }, { encoded: base64, maxPixels: MAX_DECODED_PIXELS });
}

async function decodeManifest(manifestPath, page) {
  const validation = await validateDataset(manifestPath);
  if (!validation.ok) return { ok: false, decodedImages: 0, errors: validation.errors.map(error => `manifest: ${error}`) };
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  const root = require('node:path').dirname(resolve(manifestPath));
  const errors = [];
  const ids = new Set(manifest.images.map(image => image.id));
  const reviews = new Map();
  const matchedReviews = new Set();
  if (manifest.perceptualReviews !== undefined && !Array.isArray(manifest.perceptualReviews)) {
    errors.push('manifest: perceptualReviews must be an array.');
  } else for (const [index, review] of (manifest.perceptualReviews ?? []).entries()) {
    const valid = review && typeof review === 'object' && typeof review.firstImageId === 'string' &&
      typeof review.secondImageId === 'string' && review.firstImageId !== review.secondImageId &&
      ids.has(review.firstImageId) && ids.has(review.secondImageId) &&
      (review.outcome === 'distinct' || review.outcome === 'duplicate') &&
      typeof review.reviewedBy === 'string' && review.reviewedBy.trim().length > 0 && review.reviewedBy.length <= 100 &&
      typeof review.evidence === 'string' && review.evidence.trim().length > 0 && review.evidence.length <= 500;
    if (!valid) { errors.push(`manifest.perceptualReviews[${index}]: invalid pair, outcome or evidence.`); continue; }
    const key = [review.firstImageId, review.secondImageId].sort().join('\0');
    if (reviews.has(key)) errors.push(`manifest.perceptualReviews[${index}]: duplicate reviewed pair.`);
    else reviews.set(key, review.outcome);
  }
  const perceptualCandidates = [];
  const buckets = Array.from({ length: 4 }, () => new Map());
  let decodedImages = 0, perceptualFingerprintSkipped = 0, perceptualScanTruncated = false;
  for (const [index, image] of manifest.images.entries()) {
    try {
      const result = await decodeImage(page, await readFile(join(root, image.path)));
      if (!result.ok) errors.push(`images[${index}] (${image.id}): ${result.reason}`);
      else {
        decodedImages++;
        if (result.fingerprint) {
          const possible = new Set();
          for (let band = 0; band < 4; band++) {
            for (const previous of buckets[band].get(result.fingerprint.slice(band * 16, band * 16 + 16)) ?? []) {
              possible.add(previous);
              if (possible.size >= MAX_PERCEPTUAL_COMPARISONS_PER_IMAGE) {
                perceptualScanTruncated = true;
                break;
              }
            }
            if (perceptualScanTruncated) break;
          }
          let comparisons = 0;
          for (const previous of possible) {
            if (comparisons++ >= MAX_PERCEPTUAL_COMPARISONS_PER_IMAGE) {
              perceptualScanTruncated = true;
              break;
            }
            const earlier = previous.fingerprint;
            let distance = 0;
            for (let bit = 0; bit < 64; bit++) if (earlier[bit] !== result.fingerprint[bit]) distance++;
            if (distance <= 3) {
              const pair = [previous.id, image.id].sort();
              const pairKey = pair.join('\0');
              const outcome = reviews.get(pairKey) ?? null;
              if (outcome) matchedReviews.add(pairKey);
              perceptualCandidates.push({ first: previous.id, second: image.id, firstSplit: previous.split,
                secondSplit: image.split, hammingDistance: distance, review: outcome });
            }
          }
          const record = { id: image.id, split: image.split, fingerprint: result.fingerprint };
          for (let band = 0; band < 4; band++) {
            const key = result.fingerprint.slice(band * 16, band * 16 + 16);
            const values = buckets[band].get(key) ?? [];
            if (values.length < MAX_PERCEPTUAL_COMPARISONS_PER_IMAGE) values.push(record);
            else perceptualScanTruncated = true;
            buckets[band].set(key, values);
          }
        } else perceptualFingerprintSkipped++;
      }
    } catch (error) {
      errors.push(`images[${index}] (${image.id}): cannot read image (${error.code ?? 'error'}).`);
    }
  }
  for (const pair of reviews.keys()) if (!perceptualScanTruncated && !matchedReviews.has(pair)) {
    errors.push('manifest: perceptual review refers to a pair that is no longer a review candidate.');
  }
  const reviewedDistinctCount = perceptualCandidates.filter(candidate => candidate.review === 'distinct').length;
  const confirmedDuplicateCount = perceptualCandidates.filter(candidate => candidate.review === 'duplicate').length;
  const unreviewedCandidateCount = perceptualCandidates.length - reviewedDistinctCount - confirmedDuplicateCount;
  if (confirmedDuplicateCount) errors.push(`${confirmedDuplicateCount} perceptual candidate pair(s) were confirmed as duplicates.`);
  return { ok: errors.length === 0, decodedImages, errors, perceptualCandidateCount: perceptualCandidates.length,
    perceptualCandidates: perceptualCandidates.slice(0, 100), perceptualFingerprintSkipped,
    perceptualScanTruncated, reviewedDistinctCount, confirmedDuplicateCount, unreviewedCandidateCount,
    reviewRequired: unreviewedCandidateCount > 0 || perceptualScanTruncated };
}

async function makeFixture(directory, page) {
  const types = ['image/png', 'image/jpeg', 'image/webp'];
  const images = [];
  for (const [splitIndex, split] of ['train', 'validation', 'test'].entries()) {
    for (const [classIndex, classId] of ['chevalier_sword', 'soulsucker_sword'].entries()) {
      const type = types[(splitIndex + classIndex) % types.length];
      const seed = splitIndex * 2 + classIndex + 1;
      const encoded = await page.evaluate(async ({ type, seed }) => {
        const canvas = document.createElement('canvas'); canvas.width = 240; canvas.height = 240;
        const context = canvas.getContext('2d');
        let state = (seed * 1234567 + 890123) >>> 0;
        for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
          state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
          const bit = state >>> 31;
          context.fillStyle = bit ? '#f8f8f8' : '#101010'; context.fillRect(x * 30, y * 30, 30, 30);
        }
        const blob = await new Promise(resolve => canvas.toBlob(resolve, type));
        if (!blob || blob.type !== type) throw new Error(`Browser cannot encode ${type}.`);
        const bytes = new Uint8Array(await blob.arrayBuffer());
        let binary = ''; for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
        return btoa(binary);
      }, { type, seed });
      const file = `fixture-${split}-${classIndex}.${type === 'image/png' ? 'png' : type === 'image/jpeg' ? 'jpg' : 'webp'}`;
      await writeFile(join(directory, file), Buffer.from(encoded, 'base64'));
      images.push({ id: `${split}-${classIndex}`, path: file, split, sessionId: `session-${split}-${classIndex}`,
        environmentId: `environment-${split}-${classIndex}`, rights: { license: 'fixture', evidence: 'fixture', consent: true },
        objects: [{ classId, x: 0.1, y: 0.1, width: 0.5, height: 0.5 }] });
    }
  }
  const similar = await page.evaluate(async () => {
    const canvas = document.createElement('canvas'); canvas.width = 240; canvas.height = 240;
    const context = canvas.getContext('2d');
    let state = (1 * 1234567 + 890123) >>> 0;
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      let bit = state >>> 31;
      if (x === 7 && y === 7) bit ^= 1;
      context.fillStyle = bit ? '#f8f8f8' : '#101010'; context.fillRect(x * 30, y * 30, 30, 30);
    }
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.86));
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let binary = ''; for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
    return btoa(binary);
  });
  const similarPath = 'reencoded-near-duplicate.jpg';
  await writeFile(join(directory, similarPath), Buffer.from(similar, 'base64'));
  images.push({ id: 'reencoded-near-duplicate', path: similarPath, split: 'test', sessionId: 'session-near-duplicate',
    environmentId: 'environment-near-duplicate', rights: { license: 'fixture', evidence: 'fixture', consent: true }, objects: [] });
  const corruptPath = 'truncated.png';
  await writeFile(join(directory, corruptPath), Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0]));
  images.push({ id: 'corrupt-negative', path: corruptPath, split: 'train', sessionId: 'session-corrupt',
    environmentId: 'environment-corrupt', rights: { license: 'fixture', evidence: 'fixture', consent: true }, objects: [] });
  const manifestPath = join(directory, 'manifest.json');
  await writeFile(manifestPath, JSON.stringify({ version: 'browser-decode-fixture', images }));
  return manifestPath;
}

async function selfTest(page) {
  const directory = await mkdtemp(join(tmpdir(), 'palmstrike-image-decode-'));
  try {
    const manifestPath = await makeFixture(directory, page);
    const report = await decodeManifest(manifestPath, page);
    if (report.ok || report.decodedImages !== 7 || report.errors.length !== 1 || !report.errors[0].includes('browser image decode failed') ||
        !report.reviewRequired ||
        !report.perceptualCandidates.some(candidate => candidate.first === 'train-0' && candidate.second === 'reencoded-near-duplicate')) {
      throw new Error(`Browser image decode regression failed: ${JSON.stringify(report)}`);
    }
    const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
    manifest.perceptualReviews = [{ firstImageId: 'train-0', secondImageId: 'reencoded-near-duplicate',
      outcome: 'duplicate', reviewedBy: 'fixture-reviewer', evidence: 'Temporary fixture outcome exercises confirmed leakage.' }];
    await writeFile(manifestPath, JSON.stringify(manifest));
    const confirmed = await decodeManifest(manifestPath, page);
    if (confirmed.ok || confirmed.confirmedDuplicateCount !== 1) {
      throw new Error(`Confirmed perceptual duplicate did not fail: ${JSON.stringify(confirmed)}`);
    }
    manifest.perceptualReviews[0].outcome = 'distinct';
    manifest.perceptualReviews[0].evidence = 'Fixture changes one visible checker tile; reviewed as a separate image.';
    await writeFile(manifestPath, JSON.stringify(manifest));
    const reviewed = await decodeManifest(manifestPath, page);
    if (reviewed.errors.length !== 1 || reviewed.reviewRequired || reviewed.reviewedDistinctCount !== 1) {
      throw new Error(`Reviewed perceptual candidate was not recorded: ${JSON.stringify(reviewed)}`);
    }
    return { ok: true, decodedImages: report.decodedImages, corruptedImagesRejected: 1, perceptualCandidateCount: report.perceptualCandidateCount,
      reviewedDistinctCount: reviewed.reviewedDistinctCount, formats: ['PNG', 'JPEG', 'WebP'] };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

async function main() {
  ({ validateDataset } = await import('./validate-weapon-dataset.mjs'));
  const selfTestRequested = process.argv[2] === '--self-test' && process.argv.length === 3;
  const manifestPath = process.argv[2];
  if (!selfTestRequested && (!manifestPath || process.argv.length !== 3)) {
    console.error('Usage: node scripts/check-weapon-dataset-images.cjs <manifest.json> | --self-test');
    process.exitCode = 2;
    return;
  }
  let browser;
  try {
    const decoder = await createDecoder(); browser = decoder.browser;
    const result = selfTestRequested ? await selfTest(decoder.page) : await decodeManifest(resolve(manifestPath), decoder.page);
    console.log(JSON.stringify(result, null, 2));
    if (!result.ok) process.exitCode = 1;
    else if (result.reviewRequired) process.exitCode = 2;
  } finally {
    await browser?.close();
  }
}

main().catch(error => {
  console.error(error instanceof Error ? error.stack : String(error));
  process.exitCode = 1;
});
