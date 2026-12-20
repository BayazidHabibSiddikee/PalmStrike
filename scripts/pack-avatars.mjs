// Offline export for the four supplied VRoid files. Requires ffmpeg only
// when regenerating. Preserve all non-image views and extension references.
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';

const source = new URL('../assets/vrm/', import.meta.url);
for (const file of readdirSync(source).filter(f => f.endsWith('.vrm'))) {
  const raw = readFileSync(new URL(file, source));
  const length = raw.readUInt32LE(12);
  const doc = JSON.parse(raw.toString('utf8', 20, length + 20));
  const bin = raw.subarray(28 + length);
  assert.equal(doc.buffers.length, 1);
  const images = new Set(doc.images.map(image => {
    assert.equal(image.mimeType, 'image/png');
    return image.bufferView;
  }));
  const chunks = [];
  let offset = 0;
  for (const [index, view] of doc.bufferViews.entries()) {
    const start = view.byteOffset ?? 0;
    let bytes = bin.subarray(start, start + view.byteLength);
    assert.equal(bytes.length, view.byteLength);
    if (images.has(index)) {
      const w = bytes.readUInt32BE(16), h = bytes.readUInt32BE(20);
      if (Math.max(w, h) > 512) {
        assert.ok([2, 6].includes(bytes[25]));
        const format = bytes[25] === 6 ? 'rgba' : 'rgb24';
        bytes = execFileSync('ffmpeg', ['-v', 'error', '-threads', '1', '-i', 'pipe:0', '-frames:v', '1',
          '-vf', 'scale=512:512:force_original_aspect_ratio=decrease:flags=lanczos', '-pix_fmt', format,
          '-threads', '1', '-c:v', 'png', '-f', 'image2pipe', 'pipe:1'], { input: bytes, maxBuffer: 4 << 20 });
      }
    }
    view.byteOffset = offset;
    view.byteLength = bytes.length;
    const pad = Buffer.alloc((4 - bytes.length % 4) % 4);
    chunks.push(bytes, pad);
    offset += bytes.length + pad.length;
  }
  doc.buffers[0].byteLength = offset;
  const json = Buffer.from(JSON.stringify(doc));
  const padding = Buffer.alloc((4 - json.length % 4) % 4, 32);
  const size = json.length + padding.length;
  const header = Buffer.from(raw.subarray(0, 20));
  header.writeUInt32LE(28 + size + offset, 8);
  header.writeUInt32LE(size, 12);
  const binary = Buffer.from(raw.subarray(20 + length, 28 + length));
  binary.writeUInt32LE(offset, 0);
  const output = Buffer.concat([header, json, padding, binary, ...chunks]);
  writeFileSync(new URL('../public/vrm/' + file, import.meta.url), output);
  console.log(file, raw.length, '→', output.length);
}
