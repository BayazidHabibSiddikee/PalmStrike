// Pack only unarmed clips from the pinned KinemIQ CC0 archive.
// Usage: node scripts/pack-cc0-unarmed.mjs /path/to/KinemIQ_Free_Animations_CC0_GLB.zip [--check]
import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { Matrix4, Quaternion, Vector3 } from 'three';
import assert from 'node:assert/strict';

const archive = process.argv[2];
assert.ok(archive, 'Pass the source ZIP path');
assert.equal(createHash('sha256').update(readFileSync(archive)).digest('hex'),
  '64ca5ab4a92c9da079c5e88ca509391b0a58a24ccf2a1307b16e2f0fc6b23ffc');
function readGlb(name) {
  const bytes = execFileSync('unzip', ['-p', archive, name], { maxBuffer: 8 * 1024 * 1024 });
  assert.equal(bytes.toString('ascii', 0, 4), 'glTF');
  const length = bytes.readUInt32LE(12);
  return { json: JSON.parse(bytes.toString('utf8', 20, 20 + length)), bin: bytes.subarray(28 + length) };
}
const mannequin = readGlb('KinemIQ_Mannequin.glb');
const skin = mannequin.json.skins[0];
const bindAccessor = mannequin.json.accessors[skin.inverseBindMatrices];
const bindView = mannequin.json.bufferViews[bindAccessor.bufferView];
assert.equal(bindAccessor.componentType, 5126);
assert.equal(bindAccessor.type, 'MAT4');
assert.ok(!bindView.byteStride || bindView.byteStride === 64);
const bindWorld = new Map();
skin.joints.forEach((node, i) => {
  const offset = (bindView.byteOffset ?? 0) + (bindAccessor.byteOffset ?? 0) + 64 * i;
  const values = Array.from({ length: 16 }, (_, n) => mannequin.bin.readFloatLE(offset + n * 4));
  bindWorld.set(node, new Matrix4().fromArray(values).invert());
});
const sourceNames = {
  idle: 'Idle_relaxed', walk: 'Walk_forwards', run: 'Run_jog_forwards',
  left_punch: 'Punch_jab_left_2', right_punch: 'Punch_cross_right_2',
  hit: 'Hit_to_the_head', ko: 'Death_fall_backwards',
  get_up: 'Move_get_up_from_the_ground',
  right_hook: 'Punch_hook_right_2', knockback: 'Hit_knockback',
};
const base = readGlb('GLB/Idle_relaxed.glb');
const nodes = structuredClone(base.json.nodes);
assert.equal(nodes.length, 69);
const parents = new Map();
nodes.forEach((node, parent) => (node.children ?? []).forEach(child => parents.set(child, parent)));
// Exported animation nodes contain the first frame, which is not the bind pose.
// Reconstruct the source rest rotations from the mannequin's inverse binds.
for (const [index, world] of bindWorld) {
  assert.equal(nodes[index].name, mannequin.json.nodes[index].name);
  const parent = bindWorld.get(parents.get(index));
  const local = parent ? parent.clone().invert().multiply(world) : world;
  const position = new Vector3(), rotation = new Quaternion(), scale = new Vector3();
  local.decompose(position, rotation, scale);
  nodes[index].rotation = rotation.normalize().toArray();
  nodes[index].translation = position.toArray();
  nodes[index].scale = scale.toArray();
}
nodes[68].name = 'UnarmedMotionRig';
const core = /^(pelvis|spine_0[123]|neck_01|Head|(?:clavicle|upperarm|lowerarm|hand|thigh|calf|foot|ball)_[lr])$/;
const accessors = [], bufferViews = [], chunks = [];
let offset = 0;
const animations = [];
for (const [name, sourceName] of Object.entries(sourceNames)) {
  const source = readGlb('GLB/' + sourceName + '.glb');
  assert.deepEqual(source.json.nodes.slice(0, 68).map(n => n.name), nodes.slice(0, 68).map(n => n.name));
  const original = source.json.animations[0];
  const channels = [], samplers = [], copied = new Map();
  function copyAccessor(index) {
    if (copied.has(index)) return copied.get(index);
    const accessor = source.json.accessors[index];
    const view = source.json.bufferViews[accessor.bufferView];
    assert.ok(!accessor.sparse && view.buffer === 0 && view.byteLength % 4 === 0);
    const start = view.byteOffset ?? 0;
    const bytes = source.bin.subarray(start, start + view.byteLength);
    assert.equal(bytes.length, view.byteLength);
    const result = accessors.length;
    accessors.push({ ...accessor, bufferView: bufferViews.length });
    bufferViews.push({ ...view, byteOffset: offset });
    chunks.push(bytes);
    offset += bytes.length;
    copied.set(index, result);
    return result;
  }
  for (const { target, sampler } of original.channels) {
    if (target.path !== 'rotation' || !core.test(nodes[target.node].name)) continue;
    const curve = original.samplers[sampler];
    channels.push({ target, sampler: samplers.length });
    samplers.push({ ...curve, input: copyAccessor(curve.input), output: copyAccessor(curve.output) });
  }
  assert.equal(channels.length, 22, name);
  animations.push({ name, channels, samplers });
}
const json = { asset: { version: '2.0', generator: 'PalmStrike CC0 motion pack' },
  scene: 0, scenes: [{ nodes: [68] }], nodes, animations, accessors, bufferViews, buffers: [{ byteLength: offset }] };
const text = Buffer.from(JSON.stringify(json));
const padding = Buffer.alloc((4 - text.length % 4) % 4, 32);
const header = Buffer.alloc(20);
header.write('glTF'); header.writeUInt32LE(2, 4);
header.writeUInt32LE(28 + text.length + padding.length + offset, 8);
header.writeUInt32LE(text.length + padding.length, 12); header.write('JSON', 16);
const binHeader = Buffer.alloc(8); binHeader.writeUInt32LE(offset); binHeader.write('BIN\0', 4);
const packed = Buffer.concat([header, text, padding, binHeader, ...chunks]);
const output = new URL('../public/animations/unarmed-cc0.glb', import.meta.url);
if (process.argv.includes('--check')) assert.ok(readFileSync(output).equals(packed), 'Regenerate CC0 pack');
else writeFileSync(output, packed);
console.log('Unarmed CC0 pack', packed.length, 'bytes');
