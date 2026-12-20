import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { CombatAI } from '../src/combatAI.ts';
import { describeStartupFailure } from '../src/startupError.ts';
import { swordAttackMotionForState, wrestlingMotionForState } from '../src/vrmAvatar.ts';
import { AIState, MoveType } from '../src/types.ts';
import { GAME_PACKS } from '../src/platform/gamePack.ts';
import { BUNDLED_VRM_MODELS } from '../src/vrmLibrary.ts';
import { anatomicalSideFromMediaPipe, assignAnatomicalHandSides, trackedHandToVrmTarget } from '../src/input/handMapping.ts';
import { chooseStageWeapon, nextWeaponId, stableRunSeed, weaponStatAdjustment, WEAPONS } from '../src/platform/weaponRegistry.ts';

test('unmirrored webcam labels map to stable anatomical sides', () => {
  assert.equal(anatomicalSideFromMediaPipe('Left'), 'right');
  assert.equal(anatomicalSideFromMediaPipe('Right'), 'left');
  assert.deepEqual(assignAnatomicalHandSides(['Left', 'Right'], [0.2, 0.8]), ['right', 'left']);
  assert.deepEqual(assignAnatomicalHandSides(['Right', 'Right'], [0.2, 0.8]), [], 'no anatomical evidence at startup');
  assert.deepEqual(
    assignAnatomicalHandSides(['Right', 'Right'], [0.2, 0.8], { left: 0.8, right: 0.2 }),
    ['right', 'left'],
    'a temporary duplicate handedness result should preserve identities across crossed hands',
  );
});

test('startup failures explain WebGL recovery and provide a generic load fallback', () => {
  assert.match(describeStartupFailure(new Error('THREE.WebGLRenderer: Error creating WebGL context.')).body, /WebGL 2/);
  assert.match(describeStartupFailure(new Error('asset request failed')).body, /reload the page/);
});

test('VRM hand targets stay on the correct side and within safe reach', () => {
  const hand = { position: { x: 0.5, y: 0.5, z: 0 }, velocity: { x: 0, y: 0, z: 0 }, pose: 'fist' as const, power: 1, confidence: 1, valid: true };
  const left = trackedHandToVrmTarget('left', hand);
  const right = trackedHandToVrmTarget('right', hand);
  assert.ok(left.x > 0 && left.x <= 0.48);
  assert.ok(right.x < 0 && right.x >= -0.48);
  for (const target of [left, right]) {
    assert.ok(target.y >= 0.12 && target.y <= 0.84);
    assert.ok(target.z >= 0.18 && target.z <= 0.72);
  }
});

test('bundled VRMs include complete humanoids and explicit game redistribution permissions', () => {
  const requiredBones = [
    'hips', 'spine', 'head', 'leftUpperArm', 'leftLowerArm', 'leftHand',
    'rightUpperArm', 'rightLowerArm', 'rightHand', 'leftUpperLeg',
    'leftLowerLeg', 'leftFoot', 'rightUpperLeg', 'rightLowerLeg', 'rightFoot',
  ];
  for (const model of BUNDLED_VRM_MODELS) {
    const bytes = readFileSync(new URL(`../public${model.url}`, import.meta.url));
    assert.equal(bytes.toString('ascii', 0, 4), 'glTF', `${model.fileName} should be a GLB based VRM`);
    const json = JSON.parse(bytes.toString('utf8', 20, 20 + bytes.readUInt32LE(12))) as {
      extensionsUsed?: string[];
      extensions?: { VRM?: {
        humanoid?: { humanBones?: Array<{ bone: string; node: number }> };
        meta?: {
          allowedUserName?: string;
          commercialUssageName?: string;
          violentUssageName?: string;
          otherPermissionUrl?: string;
        };
      } };
      nodes?: unknown[];
    };
    assert.ok(json.extensionsUsed?.includes('VRM'), `${model.fileName} should declare the VRM 0.x extension`);
    const vrm = json.extensions?.VRM;
    assert.ok(vrm);
    const bones = vrm.humanoid?.humanBones ?? [];
    const boneNames = new Set(bones.map((entry) => entry.bone));
    assert.ok(bones.length >= 54, `${model.fileName} should retain the full humanoid bone map`);
    for (const bone of requiredBones) assert.ok(boneNames.has(bone), `${model.fileName} is missing ${bone}`);
    for (const bone of bones) assert.ok(bone.node >= 0 && bone.node < (json.nodes?.length ?? 0), `${model.fileName} has an invalid ${bone.bone} node`);
    assert.equal(vrm.meta?.allowedUserName, 'Everyone');
    assert.equal(vrm.meta?.commercialUssageName, 'Allow');
    assert.equal(vrm.meta?.violentUssageName, 'Allow');
    assert.match(vrm.meta?.otherPermissionUrl ?? '', /redistribution=allow.*violent_expression=allow/);
  }
});

test('bundled humanoid library contains all runtime motion clips with bone tracks', () => {
  const glb = readFileSync(new URL('../public/animations/mixamo-humanoid.glb', import.meta.url));
  assert.equal(glb.toString('ascii', 0, 4), 'glTF');
  const jsonLength = glb.readUInt32LE(12);
  const json = JSON.parse(glb.toString('utf8', 20, 20 + jsonLength)) as {
    animations: Array<{ name: string; channels: unknown[] }>;
  };
  const names = new Map(json.animations.map((clip) => [clip.name.toLowerCase(), clip]));
  for (const name of ['idle', 'walk', 'run', 'punch', 'slash', 'die']) {
    const clip = names.get(name);
    assert.ok(clip, `missing ${name} clip`);
    assert.ok(clip.channels.length >= 20, `${name} should animate the humanoid skeleton`);
  }
  assert.ok(readFileSync(new URL('../public/animations/melee-kick.fbx', import.meta.url)).byteLength < 500_000);
});

test('deployed hand tracking uses the pinned, self-hosted MediaPipe runtime and model', () => {
  const mediapipePackage = JSON.parse(readFileSync(new URL('../node_modules/@mediapipe/tasks-vision/package.json', import.meta.url), 'utf8')) as { version: string };
  assert.equal(mediapipePackage.version, '0.10.35');
  for (const file of [
    'vision_wasm_internal.js',
    'vision_wasm_internal.wasm',
    'vision_wasm_nosimd_internal.js',
    'vision_wasm_nosimd_internal.wasm',
  ]) {
    const installed = readFileSync(new URL(`../node_modules/@mediapipe/tasks-vision/wasm/${file}`, import.meta.url));
    const deployed = readFileSync(new URL(`../public/mediapipe/wasm/${file}`, import.meta.url));
    assert.deepEqual(deployed, installed, `${file} must match the pinned MediaPipe package`);
  }
  const model = readFileSync(new URL('../public/mediapipe/hand_landmarker.task', import.meta.url));
  assert.equal(createHash('sha256').update(model).digest('hex'), 'fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1');
});

test('supplied Capoeira and Sword/Shield packs keep their compatible full-body clips', () => {
  const readGlbJson = (path: string) => {
    const bytes = readFileSync(new URL(path, import.meta.url));
    assert.equal(bytes.toString('ascii', 0, 4), 'glTF');
    return JSON.parse(bytes.toString('utf8', 20, 20 + bytes.readUInt32LE(12))) as {
      nodes: Array<{ name?: string }>;
      animations: Array<{ name: string; channels: Array<{ target: { node: number; path: string } }> }>;
    };
  };
  const capoeira = readGlbJson('../assets/motions/capoeira-pack.glb');
  const sword = readGlbJson('../assets/motions/sword-shield-pack.glb');
  const axe = readGlbJson('../assets/motions/melee-axe-pack.glb');
  const shooter = readGlbJson('../assets/motions/shooter-pack.glb');
  const longbow = readGlbJson('../assets/motions/longbow-pack.glb');
  const extras = readGlbJson('../assets/motions/combat-extras.glb');
  const capoeiraNames = new Set(capoeira.animations.map((clip) => clip.name));
  const swordNames = new Set(sword.animations.map((clip) => clip.name));
  const axeNames = new Set(axe.animations.map((clip) => clip.name));
  const shooterNames = new Set(shooter.animations.map((clip) => clip.name));
  const longbowNames = new Set(longbow.animations.map((clip) => clip.name));
  const extraNames = new Set(extras.animations.map((clip) => clip.name));
  assert.ok(capoeiraNames.has('ginga_forward'));
  assert.ok(capoeiraNames.has('ginga_backward'));
  assert.ok(capoeiraNames.has('ginga_sideways_1'));
  assert.ok(capoeiraNames.has('martelo_2'));
  assert.ok(swordNames.has('sword_and_shield_slash'));
  assert.ok(swordNames.has('sword_and_shield_block_idle'));
  assert.ok(swordNames.has('sword_and_shield_impact'));
  assert.ok(swordNames.has('sword_and_shield_death'));
  assert.equal(axe.animations.length, 47);
  assert.ok(axeNames.has('standing_melee_attack_downward') && axeNames.has('standing_melee_combo_attack_ver_1'));
  assert.equal(shooter.animations.length, 16);
  assert.ok(shooterNames.has('firing_rifle') && shooterNames.has('reloading'));
  assert.equal(longbow.animations.length, 12);
  assert.ok(longbowNames.has('standing_walk_forward') && longbowNames.has('standing_run_back'));
  assert.ok(extraNames.has('dying') && extraNames.has('taunt') && extraNames.has('capoeira_standalone') && extraNames.has('fist_fight_a'));
  for (const clip of [...capoeira.animations, ...sword.animations, ...axe.animations, ...shooter.animations, ...longbow.animations, ...extras.animations]) {
    assert.ok(clip.channels.length >= 180, `${clip.name} should cover a full humanoid rig`);
  }
  const names = new Set(capoeira.animations[0]!.channels
    .filter((channel) => channel.target.path === 'rotation')
    .map((channel) => capoeira.nodes[channel.target.node]?.name?.replace(/^mixamorig:/i, '').toLowerCase()));
  for (const required of ['hips', 'spine', 'spine1', 'spine2', 'leftshoulder', 'leftarm', 'leftforearm', 'lefthand', 'rightshoulder', 'rightarm', 'rightforearm', 'righthand', 'leftupleg', 'leftleg', 'leftfoot', 'rightupleg', 'rightleg', 'rightfoot']) {
    assert.ok(names.has(required), `Mixamo clip is missing the mapped ${required} rotation track`);
  }
});

test('stage weapon selection is reproducible and supplied models retain CC-BY metadata', () => {
  const seed = stableRunSeed('PalmStrike campaign user');
  assert.equal(chooseStageWeapon('training_village', seed, 0), chooseStageWeapon('training_village', seed, 0));
  assert.notEqual(chooseStageWeapon('training_village', seed, 0), chooseStageWeapon('training_village', seed, 1));
  assert.notEqual(nextWeaponId('chevalier_sword'), 'chevalier_sword');
  assert.equal(nextWeaponId(nextWeaponId('chevalier_sword')), 'chevalier_sword');
  assert.equal(weaponStatAdjustment('chevalier_sword', 'damageMultiplier'), 1);
  assert.ok(weaponStatAdjustment('soulsucker_sword', 'damageMultiplier') > 1);
  assert.ok(weaponStatAdjustment('soulsucker_sword', 'reachMultiplier') > 1);
  assert.ok(weaponStatAdjustment('soulsucker_sword', 'attackSpeedMultiplier') < 1);
  assert.equal(GAME_PACKS.sword_duel.weaponLabel, 'Stage-selected swords');
  for (const weapon of Object.values(WEAPONS)) {
    const glb = readFileSync(new URL(`../public${weapon.modelPath}`, import.meta.url));
    const json = JSON.parse(glb.toString('utf8', 20, 20 + glb.readUInt32LE(12))) as { asset?: { extras?: { license?: string } } };
    assert.match(json.asset?.extras?.license ?? '', /CC-BY-4\.0/);
  }
});

test('sword duel strikes select the supplied sword animation clips', () => {
  assert.equal(swordAttackMotionForState('left_punch'), 'sword:sword_and_shield_slash');
  assert.equal(swordAttackMotionForState('right_punch'), 'sword:sword_and_shield_slash_variant_2');
  assert.equal(swordAttackMotionForState('heavy_strike'), 'sword:sword_and_shield_attack');
  assert.equal(swordAttackMotionForState('finisher'), 'sword:sword_and_shield_attack_variant_3');
  assert.equal(swordAttackMotionForState('special'), 'sword:sword_and_shield_attack_variant_3');
  assert.equal(swordAttackMotionForState('block'), null);
});

test('wrestling brawl uses the supplied unarmed melee locomotion clips', () => {
  assert.equal(wrestlingMotionForState('idle', 0, 0), 'brawl:unarmed_idle');
  assert.equal(wrestlingMotionForState('walk', 0.4, 0), 'brawl:unarmed_walk_forward');
  assert.equal(wrestlingMotionForState('walk', 0.4, -0.5), 'brawl:unarmed_walk_back');
  assert.equal(wrestlingMotionForState('walk', 1.1, 0), 'brawl:unarmed_run_forward');
  assert.equal(wrestlingMotionForState('victory', 0, 0), 'brawl:standing_taunt_chest_thump');
  assert.equal(wrestlingMotionForState('special', 0, 0), 'extra:fist_fight_a');
  assert.equal(wrestlingMotionForState('left_punch', 0, 0), null);
  const bytes = readFileSync(new URL('../public/animations/melee-axe-pack.glb', import.meta.url));
  const json = JSON.parse(bytes.toString('utf8', 20, 20 + bytes.readUInt32LE(12))) as { animations: Array<{ name: string }> };
  const names = new Set(json.animations.map((clip) => clip.name));
  for (const clip of ['unarmed_idle', 'unarmed_walk_forward', 'unarmed_walk_back', 'unarmed_run_forward', 'standing_taunt_chest_thump']) {
    assert.ok(names.has(clip), `missing brawl clip ${clip}`);
  }
});

test('high difficulty AI enters its second boss phase below half health', () => {
  const ai = new CombatAI();
  ai.reset(3);
  const decision = ai.update(1 / 60, 2, 0.49, false, false);
  assert.equal(decision.bossPhase2Triggered, true);
  assert.equal(ai.getPhase(), 2);
  assert.equal(decision.stateDuration > 0, true);
});

test('seeded AI decisions are replayable for the same observed player pattern', () => {
  const first = new CombatAI();
  const replay = new CombatAI();
  for (const ai of [first, replay]) {
    ai.reset(3);
    ai.setSeed(0x1a2b3c4d);
    for (let index = 0; index < 5; index++) ai.recordPlayerMove(index % 2 ? MoveType.LEFT_PUNCH : MoveType.RIGHT_PUNCH);
  }
  for (let frame = 0; frame < 600; frame++) {
    const a = first.update(1 / 60, 2.1, 0.72, frame < 90, false);
    const b = replay.update(1 / 60, 2.1, 0.72, frame < 90, false);
    assert.deepEqual(a, b);
  }
});

test('high-stage AI uses deterministic combos capped at three readable strikes', () => {
  const longestCombo = (training: boolean) => {
    const ai = new CombatAI();
    ai.reset(3, false, 'pressure');
    ai.setSeed(1);
    let currentCombo = 0;
    let maximumCombo = 0;
    let previousAttack = MoveType.NONE;
    for (let frame = 0; frame < 2400; frame++) {
      const decision = ai.update(1 / 60, 2, 0.8, false, training);
      if (decision.executeAttack === MoveType.LEFT_PUNCH || decision.executeAttack === MoveType.RIGHT_PUNCH) {
        currentCombo++;
        maximumCombo = Math.max(maximumCombo, currentCombo);
        if (currentCombo > 1) assert.notEqual(decision.executeAttack, previousAttack, 'AI combos should alternate hands');
        previousAttack = decision.executeAttack;
      } else if (decision.state === AIState.RECOVER || decision.executeAttack) {
        currentCombo = 0;
        previousAttack = MoveType.NONE;
      }
    }
    return maximumCombo;
  };

  assert.equal(longestCombo(false), 3);
  assert.equal(longestCombo(true), 1, 'training AI should keep its gentle single-strike cadence');
});

test('arena personalities create distinct but deterministic combat choices', () => {
  const defendFrames = (personality: 'measured' | 'counter' | 'pressure' | 'adaptive') => {
    const ai = new CombatAI();
    ai.reset(3, false, personality);
    ai.setSeed(0x1a2b3c4d);
    for (let index = 0; index < 8; index++) ai.recordPlayerMove(MoveType.LEFT_PUNCH);
    let count = 0;
    for (let frame = 0; frame < 1200; frame++) {
      if (ai.update(1 / 60, 2.1, 0.72, false, false).state === AIState.DEFEND) count++;
    }
    return count;
  };

  const counterFrames = defendFrames('counter');
  const pressureFrames = defendFrames('pressure');
  assert.ok(counterFrames > pressureFrames, `counter defended ${counterFrames} frames; pressure defended ${pressureFrames}`);
});

test('AI reacts to an active strike with a dodge and a telegraphed counter', () => {
  const ai = new CombatAI();
  ai.reset(3, false, 'counter');
  ai.setSeed(0x1a2b3c4d);
  const early = ai.update(1 / 60, 2, 0.8, false, false, 1, 1, 0.2);
  assert.notEqual(early.state, AIState.DODGE, 'AI must wait for a readable strike cue');
  const reaction = ai.update(1 / 60, 2, 0.8, false, false, 1, 1, 0.31);
  assert.equal(reaction.state, AIState.DODGE);
  assert.ok(reaction.triggerDodge === MoveType.DODGE_LEFT || reaction.triggerDodge === MoveType.DODGE_RIGHT);

  let counterTelegraphed = false;
  let counterAttack: MoveType | undefined;
  for (let frame = 0; frame < 100; frame++) {
    const decision = ai.update(1 / 60, 2, 0.8, false, false);
    if (decision.state === AIState.TELEGRAPH) counterTelegraphed = true;
    if (decision.executeAttack) {
      counterAttack = decision.executeAttack;
      break;
    }
  }
  assert.equal(counterTelegraphed, true);
  assert.ok(counterAttack === MoveType.LEFT_PUNCH || counterAttack === MoveType.RIGHT_PUNCH);
});

test('AI adapts defense to repeated punch sides and breaks sustained blocking', () => {
  const guardChoice = (moves: MoveType[]) => {
    const ai = new CombatAI();
    ai.reset(3);
    ai.setSeed(1);
    for (const move of moves) ai.recordPlayerMove(move);
    for (let frame = 0; frame < 500; frame++) {
      const decision = ai.update(1 / 60, 2, 0.8, false, false);
      if (decision.state === AIState.DEFEND) return decision.move;
    }
    return MoveType.NONE;
  };
  assert.equal(
    guardChoice([MoveType.LEFT_PUNCH, MoveType.LEFT_PUNCH, MoveType.LEFT_PUNCH, MoveType.LEFT_PUNCH]),
    MoveType.STRONG_GUARD,
  );
  assert.equal(
    guardChoice([MoveType.LEFT_PUNCH, MoveType.RIGHT_PUNCH, MoveType.LEFT_PUNCH, MoveType.RIGHT_PUNCH]),
    MoveType.BLOCK,
  );

  const antiTurtle = new CombatAI();
  antiTurtle.reset(3);
  antiTurtle.setSeed(1);
  let guardBreakTelegraphed = false;
  for (let frame = 0; frame < 180; frame++) {
    const decision = antiTurtle.update(1 / 60, 2, 0.8, true, false);
    if (decision.state === AIState.TELEGRAPH && decision.move === MoveType.HEAVY_STRIKE) {
      guardBreakTelegraphed = true;
      break;
    }
  }
  assert.equal(guardBreakTelegraphed, true);
});
