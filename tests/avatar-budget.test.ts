import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BUNDLED_VRM_MODELS } from '../src/vrmLibrary.ts';

function model(path: string) {
  const raw = readFileSync(new URL(path, import.meta.url));
  assert.equal(raw.readUInt32LE(8), raw.length);
  const length = raw.readUInt32LE(12);
  const json = JSON.parse(raw.toString('utf8', 20, 20 + length));
  function view(i: number) {
    const { byteOffset = 0, byteLength } = json.bufferViews[i];
    const start = 28 + length + byteOffset;
    const bytes = raw.subarray(start, start + byteLength);
    assert.equal(bytes.length, byteLength);
    return bytes;
  }
  return { json, view };
}

for (const avatar of BUNDLED_VRM_MODELS) {
  test(avatar.name + ' preserves every non-texture buffer and humanoid extension within texture budget', () => {
    const original = model('../assets/vrm/' + avatar.fileName);
    const packed = model('../public' + avatar.url);
    for (const key of ['nodes', 'meshes', 'extensions', 'skins', 'materials', 'images', 'accessors', 'textures']) {
      assert.deepEqual(packed.json[key], original.json[key], key);
    }
    const images = new Set(packed.json.images.map((image: {bufferView: number}) => image.bufferView));
    let rgbaBytes = 0;
    assert.equal(packed.json.bufferViews.length, original.json.bufferViews.length);
    for (let i = 0; i < packed.json.bufferViews.length; i++) {
      const output = packed.view(i);
      const input = original.view(i);
      if (!images.has(i)) {
        assert.ok(output.equals(input), 'changed mesh or animation data at view ' + i);
        continue;
      }
      assert.equal(output.readUInt32BE(0), 0x89504e47);
      assert.equal(output[25], input[25], 'preserve PNG color and alpha channels');
      const w = output.readUInt32BE(16), h = output.readUInt32BE(20);
      assert.ok(w > 0 && h > 0 && w <= 512 && h <= 512);
      rgbaBytes += w * h * 4;
    }
    assert.ok(rgbaBytes < 56 * 1024 * 1024);
  });
}
