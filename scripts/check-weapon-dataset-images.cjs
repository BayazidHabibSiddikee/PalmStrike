// Uses the same isolated Chromium installed for production browser checks.
const { chromium } = require('playwright');
const { mkdtemp, readFile, rm, writeFile } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');
let validateDataset;

const MAX_COMPRESSED_BYTES = 32 * 1024 * 1024;
const MAX_DECODED_PIXELS = 64_000_000;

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
      return { ok: true, width: bitmap.width, height: bitmap.height };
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
  let decodedImages = 0;
  for (const [index, image] of manifest.images.entries()) {
    try {
      const result = await decodeImage(page, await readFile(join(root, image.path)));
      if (!result.ok) errors.push(`images[${index}] (${image.id}): ${result.reason}`);
      else decodedImages++;
    } catch (error) {
      errors.push(`images[${index}] (${image.id}): cannot read image (${error.code ?? 'error'}).`);
    }
  }
  return { ok: errors.length === 0, decodedImages, errors };
}

async function makeFixture(directory, page) {
  const types = ['image/png', 'image/jpeg', 'image/webp'];
  const images = [];
  for (const [splitIndex, split] of ['train', 'validation', 'test'].entries()) {
    for (const [classIndex, classId] of ['chevalier_sword', 'soulsucker_sword'].entries()) {
      const type = types[(splitIndex + classIndex) % types.length];
      const encoded = await page.evaluate(async ({ type, color }) => {
        const canvas = document.createElement('canvas'); canvas.width = 24; canvas.height = 24;
        const context = canvas.getContext('2d');
        context.fillStyle = color; context.fillRect(0, 0, 24, 24);
        context.fillStyle = '#fff'; context.fillRect(2, 2, 7, 7);
        const blob = await new Promise(resolve => canvas.toBlob(resolve, type));
        if (!blob || blob.type !== type) throw new Error(`Browser cannot encode ${type}.`);
        const bytes = new Uint8Array(await blob.arrayBuffer());
        let binary = ''; for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
        return btoa(binary);
      }, { type, color: `rgb(${40 + splitIndex * 50},${50 + classIndex * 120},90)` });
      const file = `fixture-${split}-${classIndex}.${type === 'image/png' ? 'png' : type === 'image/jpeg' ? 'jpg' : 'webp'}`;
      await writeFile(join(directory, file), Buffer.from(encoded, 'base64'));
      images.push({ id: `${split}-${classIndex}`, path: file, split, sessionId: `session-${split}-${classIndex}`,
        environmentId: `environment-${split}-${classIndex}`, rights: { license: 'fixture', evidence: 'fixture', consent: true },
        objects: [{ classId, x: 0.1, y: 0.1, width: 0.5, height: 0.5 }] });
    }
  }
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
    if (report.ok || report.decodedImages !== 6 || report.errors.length !== 1 || !report.errors[0].includes('browser image decode failed')) {
      throw new Error(`Browser image decode regression failed: ${JSON.stringify(report)}`);
    }
    return { ok: true, decodedImages: report.decodedImages, corruptedImagesRejected: 1,
      formats: ['PNG', 'JPEG', 'WebP'] };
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
  } finally {
    await browser?.close();
  }
}

main().catch(error => {
  console.error(error instanceof Error ? error.stack : String(error));
  process.exitCode = 1;
});
