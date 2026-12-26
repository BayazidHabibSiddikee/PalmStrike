// Only rebuild the motion-only GLBs from our Blender export. Keep node rest
// transforms, source sample times and quaternion bytes exactly as supplied.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';

const sets = {
  'capoeira-pack': ['ginga_forward', 'ginga_backward', 'ginga_sideways_1', 'ginga_sideways_2',
    'esquiva_1', 'martelo_2', 'meia_lua_de_compasso', 'bencao', 'rasteira_1', 'chapa_2',
    'pontera', 'chapa_giratoria', 'armada', 'martelo_3'],
  'combat-extras': ['dying', 'taunt', 'fist_fight_a'],
  'melee-axe-pack': ['unarmed_idle', 'unarmed_walk_forward', 'unarmed_walk_back', 'unarmed_run_forward',
    'unarmed_run_back', 'standing_taunt_chest_thump', 'standing_taunt_battlecry', 'standing_react_large_gut',
    'standing_block_react_large', 'standing_block_idle', 'crouch_to_standing_idle'],
  'sword-shield-pack': ['idle', 'walk', 'walk_variant_2', 'run', 'strafe', 'strafe_variant_2',
    'slash', 'slash_variant_2', 'attack', 'attack_variant_3', 'block', 'block_idle', 'impact',
    'death', 'death_variant_2', 'power_up', 'turn', 'attack_variant_4', 'slash_variant_3']
    .map(name => 'sword_and_shield_' + name),
};
const core = /^mixamorig:(Hips|Spine[12]?|Neck|Head|(Left|Right)(Shoulder|Arm|ForeArm|Hand|UpLeg|Leg|Foot))$/;
function compact(source, names) {
  const length = source.readUInt32LE(12);
  const json = JSON.parse(source.toString('utf8', 20, 20 + length));
  assert.equal(json.buffers.length, 1);
  assert.ok(!json.meshes && !json.images && !json.skins);
  const data = source.subarray(28 + length);
  const accessors = [], views = [], parts = [];
  const copied = new Map();
  let offset = 0;
  function copy(index) {
    if (copied.has(index)) return copied.get(index);
    const accessor = json.accessors[index];
    const view = json.bufferViews[accessor.bufferView];
    assert.ok(!accessor.sparse && view.buffer === 0 && view.byteLength % 4 === 0);
    const start = view.byteOffset ?? 0;
    const bytes = data.subarray(start, start + view.byteLength);
    assert.equal(bytes.length, view.byteLength);
    const next = accessors.length;
    accessors.push({ ...accessor, bufferView: views.length });
    views.push({ ...view, byteOffset: offset });
    parts.push(bytes);
    offset += bytes.length;
    copied.set(index, next);
    return next;
  }
  json.animations = names.map(name => {
    const anim = json.animations.find(item => item.name === name);
    assert.ok(anim, name);
    const channels = [], samplers = [];
    for (const { target, sampler } of anim.channels) {
      if (target.path !== 'rotation' || !core.test(json.nodes[target.node].name)) continue;
      const curve = anim.samplers[sampler];
      channels.push({ target, sampler: samplers.length });
      samplers.push({ ...curve, input: copy(curve.input), output: copy(curve.output) });
    }
    assert.equal(new Set(channels.map(c => c.target.node)).size, 20, name);
    return { name, channels, samplers };
  });
  Object.assign(json, { accessors, bufferViews: views, buffers: [{ byteLength: offset }] });
  const text = Buffer.from(JSON.stringify(json));
  const padding = Buffer.alloc((4 - text.length % 4) % 4, 32);
  const size = text.length + padding.length;
  const header = Buffer.from(source.subarray(0, 20));
  header.writeUInt32LE(28 + size + offset, 8);
  header.writeUInt32LE(size, 12);
  const bin = Buffer.from(source.subarray(20 + length, 28 + length));
  bin.writeUInt32LE(offset, 0);
  return Buffer.concat([header, text, padding, bin, ...parts]);
}
for (const [id, names] of Object.entries(sets)) {
  const path = new URL('../public/animations/' + id + '.glb', import.meta.url);
  const source = new URL('../.local-assets/motions/' + id + '.glb', import.meta.url);
  if (process.argv.includes('--check') && (process.argv.includes('--packed-only') || !existsSync(source))) {
    const bytes = readFileSync(path);
    const manifest = JSON.parse(readFileSync(new URL('../docs/release-assets.json', import.meta.url), 'utf8'));
    const hash = createHash('sha256').update(bytes).digest('hex');
    assert.equal(hash, manifest.assets['animations/' + id + '.glb']?.sha256, 'Packed asset changed: ' + id);
    const json = JSON.parse(bytes.toString('utf8', 20, 20 + bytes.readUInt32LE(12)));
    assert.deepEqual(json.animations.map(clip => clip.name), names);
    for (const clip of json.animations) assert.equal(clip.channels.length, 20, clip.name);
    console.log(id, 'verified against release inventory (source unavailable)');
    continue;
  }
  const src = readFileSync(source);
  const packed = compact(src, names);
  assert.ok(packed.length < src.length / 2, id);
  if (process.argv.includes('--check')) {
    assert.ok(readFileSync(path).equals(packed), 'Regenerate ' + id + ' with node scripts/pack-motions.mjs');
  } else writeFileSync(path, packed);
  console.log(id, src.length, '→', packed.length);
}
