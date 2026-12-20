import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import {
  VRM,
  VRMHumanBoneName,
  VRMLoaderPlugin,
  VRMUtils,
} from '@pixiv/three-vrm';
import type { FighterAnimState } from './fighterRig.ts';
import type { TrackedHands } from './types.ts';
import type { GamePackId } from './platform/gamePack.ts';
import { createPresetVrmBuffer, VrmPresetId } from './vrmPresets.ts';
import {
  retargetAnimationClipToVrm,
  VrmRetargetStats,
  VrmSkeletalRetargeter,
} from './vrmRetargeter.ts';

export type VrmAnimState = FighterAnimState;

/** Uses the supplied blade animations for sword attacks, not the unarmed axe drills. */
export function swordAttackMotionForState(state: VrmAnimState): string | null {
  if (state === 'left_punch') return 'sword:sword_and_shield_slash';
  if (state === 'right_punch') return 'sword:sword_and_shield_slash_variant_2';
  if (state === 'heavy_strike') return 'sword:sword_and_shield_attack';
  if (state.startsWith('finisher') || state === 'special') return 'sword:sword_and_shield_attack_variant_3';
  return null;
}

/** Unarmed Mixamo footwork from the supplied melee pack fits the gauntlet brawler. */
export function wrestlingMotionForState(state: VrmAnimState, speed: number, moveZ: number): string | null {
  if (state === 'ko') return 'die';
  if (state === 'victory') return 'brawl:standing_taunt_chest_thump';
  if (state === 'special') return 'extra:fist_fight_a';
  if (state === 'walk') {
    if (moveZ < -0.16) return speed > 0.76 ? 'brawl:unarmed_run_back' : 'brawl:unarmed_walk_back';
    return speed > 0.76 ? 'brawl:unarmed_run_forward' : 'brawl:unarmed_walk_forward';
  }
  if (state === 'idle') return 'brawl:unarmed_idle';
  return null;
}

export interface VrmAvatarInfo {
  name: string;
  sourceLabel: string;
  presetId?: VrmPresetId;
  fileSizeMB: number;
  triangles: number;
  hasExpressions: boolean;
  version: string;
  mobileWarning: string;
  retargetStats: VrmRetargetStats;
}

export const MAX_VRM_BYTES = 40 * 1024 * 1024; // 40 MB safety cap
const MOBILE_WARN_BYTES = 12 * 1024 * 1024;
const MOBILE_WARN_TRIANGLES = 75_000;
const TARGET_AVATAR_HEIGHT = 1.72;

/**
 * Loads .vrm 0.x / 1.0 avatars via @pixiv/three-vrm's VRMLoaderPlugin (File,
 * ArrayBuffer, URL, or procedural VRM 1.0 Presets) and drives them through
 * VrmSkeletalRetargeter across every combat state, expression, and look-at target.
 */
export class VrmAvatarController {
  private static readonly motionLibraries = new Map<string, Promise<Awaited<ReturnType<GLTFLoader['loadAsync']>>>>();
  private static kickMotionPromise: Promise<THREE.Group> | null = null;
  public readonly group = new THREE.Group();
  public readonly vrm: VRM;
  public readonly info: VrmAvatarInfo;
  public readonly retargeter: VrmSkeletalRetargeter;

  private readonly lookAtAnchor = new THREE.Object3D();
  private readonly flashTargets: Array<{
    mat: THREE.MeshStandardMaterial;
    base: THREE.Color;
  }> = [];
  private motionMixer: THREE.AnimationMixer | null = null;
  private readonly motionActions = new Map<string, THREE.AnimationAction>();
  private readonly loadedPackMotions = new Set<GamePackId>();
  private readonly pendingPackMotions = new Map<GamePackId, Promise<void>>();
  private activeMotion = '';
  private activeMotionState: VrmAnimState | '' = '';
  private lastMotionProgress = 0;
  private disposed = false;

  private constructor(vrm: VRM, info: VrmAvatarInfo) {
    this.vrm = vrm;
    this.info = info;
    this.group.name = `VRM_${info.name}`;

    // Normalize VRM 0.x facing (-Z) into VRM 1.0 forward (+Z)
    VRMUtils.rotateVRM0(vrm);

    // Measure bounding height cleanly and ground feet at y = 0
    vrm.scene.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(vrm.scene);
    const size = box.getSize(new THREE.Vector3());
    const height = Math.max(0.25, size.y);
    const scale = TARGET_AVATAR_HEIGHT / height;
    vrm.scene.scale.setScalar(scale);

    vrm.scene.updateMatrixWorld(true);
    const scaledBox = new THREE.Box3().setFromObject(vrm.scene);
    vrm.scene.position.y -= scaledBox.min.y;

    vrm.scene.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        mesh.frustumCulled = false;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of mats) {
          const std = m as THREE.MeshStandardMaterial;
          if (std && std.emissive instanceof THREE.Color) {
            this.flashTargets.push({ mat: std, base: std.emissive.clone() });
          }
        }
      }
    });

    this.group.add(vrm.scene);
    this.retargeter = new VrmSkeletalRetargeter(vrm);

    if (vrm.lookAt) {
      this.lookAtAnchor.position.set(0, 1.5, 2.5);
      this.group.add(this.lookAtAnchor);
      vrm.lookAt.target = this.lookAtAnchor;
    }
  }

  public static async loadFromFile(file: File): Promise<{
    controller: VrmAvatarController;
    buffer: ArrayBuffer;
  }> {
    if (!file.name.toLowerCase().endsWith('.vrm')) {
      throw new Error('Please select a .vrm avatar file.');
    }
    if (file.size > MAX_VRM_BYTES) {
      throw new Error(
        `VRM file is ${(file.size / (1024 * 1024)).toFixed(1)} MB (max 40 MB).`,
      );
    }
    const buffer = await file.arrayBuffer();
    const controller = await VrmAvatarController.loadFromBuffer(
      buffer,
      file.name,
      file.size,
      'Custom .VRM',
    );
    return { controller, buffer };
  }

  public static async loadFromUrl(url: string): Promise<{
    controller: VrmAvatarController;
    buffer: ArrayBuffer;
  }> {
    const clean = url.trim();
    if (!clean) {
      throw new Error('Enter a valid .vrm URL.');
    }
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(clean);
    } catch {
      throw new Error('Invalid URL format.');
    }
    if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') {
      throw new Error('Only http/https .vrm URLs are supported.');
    }
    const res = await fetch(clean);
    if (!res.ok) {
      throw new Error(`Failed to fetch VRM (${res.status} ${res.statusText}).`);
    }
    const buffer = await res.arrayBuffer();
    if (buffer.byteLength > MAX_VRM_BYTES) {
      throw new Error('Remote VRM exceeds 40 MB size limit.');
    }
    const fileName = parsedUrl.pathname.split('/').pop() || 'remote_avatar.vrm';
    const controller = await VrmAvatarController.loadFromBuffer(
      buffer,
      fileName,
      buffer.byteLength,
      'URL Import',
    );
    return { controller, buffer };
  }

  public static async loadPreset(presetId: VrmPresetId): Promise<VrmAvatarController> {
    const buffer = await createPresetVrmBuffer(presetId);
    return VrmAvatarController.loadFromBuffer(
      buffer,
      `${presetId}.vrm`,
      buffer.byteLength,
      'Built-in Preset',
      presetId,
    );
  }

  public static async loadFromBuffer(
    buffer: ArrayBuffer,
    fileName: string,
    byteSize = buffer.byteLength,
    sourceLabel = 'Custom .VRM',
    presetId?: VrmPresetId,
  ): Promise<VrmAvatarController> {
    const blob = new Blob([buffer], { type: 'model/gltf-binary' });
    const url = URL.createObjectURL(blob);
    try {
      const loader = new GLTFLoader();
      loader.register(
        (parser) =>
          new VRMLoaderPlugin(parser, {
            autoUpdateHumanBones: true,
          }),
      );
      const gltf = await loader.loadAsync(url);
      const vrm = gltf.userData.vrm as VRM | undefined;
      if (!vrm) {
        throw new Error('File did not contain valid VRM humanoid data.');
      }

      // Apply @pixiv/three-vrm mesh & skeleton cleanup where supported
      try {
        VRMUtils.removeUnnecessaryVertices(gltf.scene);
        VRMUtils.removeUnnecessaryJoints(gltf.scene);
      } catch {
        // Skip optional optimization on non-standard community rigs
      }

      let triangles = 0;
      vrm.scene.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const geo = (obj as THREE.Mesh).geometry;
          if (geo) {
            triangles += geo.index
              ? Math.floor(geo.index.count / 3)
              : Math.floor((geo.attributes.position?.count ?? 0) / 3);
          }
        }
      });

      const meta = vrm.meta as { name?: string; title?: string; metaVersion?: string } | undefined;
      const cleanName =
        meta?.name?.trim() ||
        meta?.title?.trim() ||
        fileName.replace(/\.vrm$/i, '').slice(0, 28) ||
        'Custom VRM';

      const warnings: string[] = [];
      if (byteSize > MOBILE_WARN_BYTES) {
        warnings.push('Large file size — may load slowly on mobile');
      }
      if (triangles > MOBILE_WARN_TRIANGLES) {
        warnings.push('High polygon count — lower-poly avatars run smoother on phones');
      }

      const tempInfo: VrmAvatarInfo = {
        name: cleanName,
        sourceLabel,
        presetId,
        fileSizeMB: Number((byteSize / (1024 * 1024)).toFixed(2)),
        triangles,
        hasExpressions: !!vrm.expressionManager,
        version: meta?.metaVersion === '1' ? 'VRM 1.0' : 'VRM 0.x',
        mobileWarning: warnings.join(' · '),
        retargetStats: {
          mappedRequired: 0,
          totalRequired: 15,
          mappedTotal: 0,
          hasFingers: false,
          hasSpringBones: false,
          springBoneCount: 0,
          expressionCount: 0,
        },
      };

      const controller = new VrmAvatarController(vrm, tempInfo);
      await controller.loadIncludedMotion();
      tempInfo.retargetStats = controller.retargeter.getStats();
      if (tempInfo.retargetStats.mappedRequired < tempInfo.retargetStats.totalRequired) {
        const missing =
          tempInfo.retargetStats.totalRequired - tempInfo.retargetStats.mappedRequired;
        const msg = `${missing} required humanoid bone(s) missing — partial retargeting active`;
        tempInfo.mobileWarning = tempInfo.mobileWarning
          ? `${tempInfo.mobileWarning} · ${msg}`
          : msg;
      }

      return controller;
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  public getBoneNode(name: VRMHumanBoneName): THREE.Object3D | null {
    return this.retargeter.getBoneNode(name);
  }

  public getHandWorldPosition(
    side: 'left' | 'right',
    out: THREE.Vector3,
  ): THREE.Vector3 {
    const hand =
      this.retargeter.getBoneNode(side === 'left' ? 'leftHand' : 'rightHand') ??
      this.retargeter.getBoneNode(side === 'left' ? 'leftLowerArm' : 'rightLowerArm');
    if (hand) {
      hand.getWorldPosition(out);
      return out;
    }
    this.group.getWorldPosition(out);
    out.y += 1.25;
    out.x += side === 'left' ? 0.35 : -0.35;
    return out;
  }

  public getHeadWorldPosition(out: THREE.Vector3): THREE.Vector3 {
    const head = this.retargeter.getBoneNode('head');
    if (head) {
      head.getWorldPosition(out);
      out.y += 0.1;
      return out;
    }
    this.group.getWorldPosition(out);
    out.y += 1.55;
    return out;
  }

  public setLookTargetWorld(worldPos: THREE.Vector3 | null): void {
    if (!this.vrm.lookAt) return;
    if (worldPos) {
      this.lookAtAnchor.position.copy(worldPos);
      this.group.worldToLocal(this.lookAtAnchor.position);
    } else {
      this.lookAtAnchor.position.set(0, 1.5, 2.5);
    }
  }

  public setHitFlash(strength: number): void {
    const s = Math.max(0, Math.min(1, strength));
    for (let i = 0; i < this.flashTargets.length; i++) {
      const t = this.flashTargets[i];
      if (s > 0.01) {
        t.mat.emissive.setHex(0xffffff).multiplyScalar(s * 0.48);
      } else {
        t.mat.emissive.copy(t.base);
      }
    }
  }

  public update(
    dt: number,
    animState: VrmAnimState,
    progress: number,
    moveSpeed: number,
    trackedHands?: TrackedHands | null,
    packId: 'hand_combat' | 'sword_duel' | 'wrestling_brawl' | 'sorcery_clash' = 'hand_combat',
    moveX = 0,
    moveZ = 0,
  ): void {
    if (this.disposed) return;
    this.retargeter.update(dt, animState, progress, moveSpeed, null);
    this.updateIncludedMotion(dt, animState, progress, moveSpeed, packId, moveX, moveZ);
    if (trackedHands) {
      this.retargeter.applyTrackedHands(dt, animState, progress, moveSpeed, trackedHands);
      this.vrm.update(0);
    }
  }

  private async loadIncludedMotion(): Promise<void> {
    try {
      if (!VrmAvatarController.motionLibraries.has('humanoid')) {
        const loader = new GLTFLoader();
        VrmAvatarController.motionLibraries.set(
          'humanoid',
          loader.loadAsync(new URL('/animations/mixamo-humanoid.glb', window.location.href).toString()),
        );
      }
      const library = await VrmAvatarController.motionLibraries.get('humanoid')!;
      if (this.disposed) return;
      this.motionMixer = new THREE.AnimationMixer(this.vrm.scene);
      for (const source of library.animations) {
        const key = source.name.toLowerCase();
        if (!['idle', 'walk', 'run', 'punch', 'kick', 'slash', 'die'].includes(key)) continue;
        const clip = retargetAnimationClipToVrm(source, this.vrm, { sourceRig: library.scene });
        if (clip.tracks.length === 0) continue;
        const action = this.motionMixer.clipAction(clip);
        action.enabled = true;
        this.motionActions.set(key, action);
      }
      if (!VrmAvatarController.kickMotionPromise) {
        VrmAvatarController.kickMotionPromise = new FBXLoader().loadAsync(
          new URL('/animations/kick.fbx', window.location.href).toString(),
        );
      }
      const kickFbx = await VrmAvatarController.kickMotionPromise;
      if (this.disposed) return;
      const kickSource = kickFbx.animations[0];
      if (kickSource) {
        const kickClip = retargetAnimationClipToVrm(kickSource, this.vrm, { sourceRig: kickFbx });
        if (kickClip.tracks.length > 0) this.motionActions.set('kick', this.motionMixer.clipAction(kickClip));
      }
    } catch {
      // Procedural locomotion remains active when the optional clip cannot load.
    }
  }

  private updateIncludedMotion(
    dt: number,
    animState: VrmAnimState,
    progress: number,
    moveSpeed: number,
    packId: 'hand_combat' | 'sword_duel' | 'wrestling_brawl' | 'sorcery_clash',
    moveX: number,
    moveZ: number,
  ): void {
    if (this.disposed || !this.motionMixer) return;
    if ((packId === 'hand_combat' || packId === 'sword_duel' || packId === 'wrestling_brawl') && !this.loadedPackMotions.has(packId)) {
      if (!this.pendingPackMotions.has(packId)) {
        this.pendingPackMotions.set(packId, this.loadPackMotions(packId)
          .catch(() => { this.loadedPackMotions.add(packId); })
          .finally(() => this.pendingPackMotions.delete(packId)));
      }
    }
    const motion = this.motionForState(animState, moveSpeed, packId, moveX, moveZ);
    const action = motion ? this.motionActions.get(motion) : undefined;
    const loopedMotion = !!motion && (
      motion === 'idle' || motion === 'walk' || motion === 'run' ||
      motion.startsWith('capoeira:ginga_') ||
      motion.startsWith('brawl:unarmed_') && /_(idle|walk_forward|walk_back|run_forward|run_back)$/.test(motion) ||
      motion.startsWith('sword:') && /_(idle|walk|run|strafe)$/.test(motion)
    );
    const actionRestarted = !!action && animState === this.activeMotionState && progress + 0.05 < this.lastMotionProgress && !loopedMotion;
    if (action && (motion !== this.activeMotion || actionRestarted)) {
      const previous = this.motionActions.get(this.activeMotion);
      action.reset();
      action.enabled = true;
      action.setEffectiveTimeScale(1);
      action.setEffectiveWeight(previous?.enabled ? 0 : 1);
      action.setLoop(loopedMotion ? THREE.LoopRepeat : THREE.LoopOnce, loopedMotion ? Infinity : 1);
      action.clampWhenFinished = motion === 'die' || motion.endsWith(':dying') || motion.endsWith('_death');
      action.play();
      if (previous?.enabled && previous !== action) previous.crossFadeTo(action, 0.16, true);
      else action.fadeIn(0.16);
      this.activeMotion = motion;
    }
    const active = this.motionActions.get(this.activeMotion);
    if (!action && active?.enabled) {
      active.fadeOut(0.12);
      this.activeMotion = '';
    }
    const activeLooped = this.activeMotion === 'idle' || this.activeMotion === 'walk' || this.activeMotion === 'run' || this.activeMotion.startsWith('sword:') && /_(idle|walk|run|strafe)$/.test(this.activeMotion) || this.activeMotion.startsWith('capoeira:ginga_') || this.activeMotion.startsWith('brawl:unarmed_') && /_(idle|walk_forward|walk_back|run_forward|run_back)$/.test(this.activeMotion);
    if (active && !activeLooped && action === active) {
      active.time = Math.min(active.getClip().duration, Math.max(0, progress) * active.getClip().duration);
    } else if (active && activeLooped && action === active && moveSpeed > 0.05) {
      active.setEffectiveTimeScale(0.72 + Math.min(1.2, moveSpeed) * 0.32);
    } else if (active && activeLooped && action === active) {
      active.setEffectiveTimeScale(1);
    }
    this.activeMotionState = animState;
    this.lastMotionProgress = progress;
    this.motionMixer.update(dt);
  }

  private async loadPackMotions(packId: GamePackId): Promise<void> {
    if (this.loadedPackMotions.has(packId) || !this.motionMixer) return;
    const libraryKeys = packId === 'hand_combat'
      ? ['capoeira', 'extras']
      : packId === 'sword_duel'
        ? ['sword', 'axe']
        : packId === 'wrestling_brawl'
          ? ['axe', 'extras']
          : [];
    if (libraryKeys.length === 0) return;
    const loader = new GLTFLoader();
    const promises = libraryKeys.map((key) => {
      let promise = VrmAvatarController.motionLibraries.get(key);
      if (!promise) {
        const file = key === 'capoeira'
          ? 'capoeira-pack.glb'
          : key === 'sword'
            ? 'sword-shield-pack.glb'
            : key === 'axe'
              ? 'melee-axe-pack.glb'
              : key === 'shooter'
                ? 'shooter-pack.glb'
                : key === 'longbow'
                  ? 'longbow-pack.glb'
                  : 'combat-extras.glb';
        promise = loader.loadAsync(new URL(`/animations/${file}`, window.location.href).toString());
        VrmAvatarController.motionLibraries.set(key, promise);
      }
      return promise;
    });
    const libraries = await Promise.all(promises);
    if (this.disposed || !this.motionMixer) return;
    const allowed = packId === 'hand_combat'
      ? new Set(['ginga_forward', 'ginga_backward', 'ginga_sideways_1', 'ginga_sideways_2', 'armada', 'armada_to_esquiva', 'bencao', 'esquiva_1', 'meia_lua_de_compasso', 'martelo_2', 'rasteira_1', 'capoeira_standalone', 'dying', 'taunt', 'fist_fight_a'])
      : packId === 'wrestling_brawl'
        ? new Set(['unarmed_idle', 'unarmed_walk_forward', 'unarmed_walk_back', 'unarmed_run_forward', 'unarmed_run_back', 'standing_taunt_chest_thump', 'fist_fight_a'])
        : new Set(['sword_and_shield_idle', 'sword_and_shield_walk', 'sword_and_shield_walk_variant_2', 'sword_and_shield_run', 'sword_and_shield_run_variant_2', 'sword_and_shield_strafe', 'sword_and_shield_strafe_variant_2', 'sword_and_shield_slash', 'sword_and_shield_slash_variant_2', 'sword_and_shield_slash_variant_3', 'sword_and_shield_attack', 'sword_and_shield_block', 'sword_and_shield_block_idle', 'sword_and_shield_impact', 'sword_and_shield_kick', 'sword_and_shield_death', 'sword_and_shield_turn', 'standing_melee_attack_backhand', 'standing_melee_attack_downward', 'standing_melee_attack_horizontal', 'standing_melee_attack_360_high', 'standing_melee_attack_360_low', 'standing_melee_combo_attack_ver_1', 'standing_melee_combo_attack_ver_2', 'standing_melee_combo_attack_ver_3', 'standing_block_idle', 'standing_block_react_large', 'standing_react_large_from_left', 'standing_react_large_from_right', 'standing_react_large_gut', 'standing_idle', 'standing_walk_forward', 'standing_walk_back', 'standing_walk_left', 'standing_walk_right', 'standing_run_forward', 'standing_run_back']);
    for (let index = 0; index < libraries.length; index++) {
      const library = libraries[index];
      for (const source of library.animations) {
        const sourceKey = source.name.toLowerCase();
        if (!allowed.has(sourceKey)) continue;
        const prefix = packId === 'hand_combat'
          ? (index === 0 ? 'capoeira' : 'extra')
          : packId === 'wrestling_brawl' ? (index === 0 ? 'brawl' : 'extra') : index === 0 ? 'sword' : 'axe';
        const clip = retargetAnimationClipToVrm(source, this.vrm, { sourceRig: library.scene });
        if (clip.tracks.length === 0) continue;
        const action = this.motionMixer.clipAction(clip);
        action.enabled = true;
        this.motionActions.set(`${prefix}:${sourceKey}`, action);
      }
    }
    this.loadedPackMotions.add(packId);
  }

  private motionForState(
    state: VrmAnimState,
    speed: number,
    packId: 'hand_combat' | 'sword_duel' | 'wrestling_brawl' | 'sorcery_clash',
    moveX: number,
    moveZ: number,
  ): string {
    if (packId === 'sword_duel') {
      if (state === 'ko') return 'sword:sword_and_shield_death';
      if (state === 'hit' || state === 'guard_break') return 'sword:sword_and_shield_impact';
      if (state === 'block' || state === 'strong_guard' || state === 'telegraph') return 'sword:sword_and_shield_block_idle';
      if (state === 'parry') return 'sword:sword_and_shield_block';
      if (state === 'dodge_left' || state === 'dodge_right') return 'sword:sword_and_shield_strafe';
      if (state === 'walk') {
        if (Math.abs(moveX) > Math.abs(moveZ) && Math.abs(moveX) > 0.16) {
          return moveX < 0 ? 'sword:sword_and_shield_strafe_variant_2' : 'sword:sword_and_shield_strafe';
        }
        if (moveZ < -0.16) return 'sword:sword_and_shield_walk_variant_2';
        return speed > 0.76 ? 'sword:sword_and_shield_run' : 'sword:sword_and_shield_walk';
      }
      const swordAttack = swordAttackMotionForState(state);
      if (swordAttack) return swordAttack;
      if (state === 'victory') return 'sword:sword_and_shield_turn';
      return 'sword:sword_and_shield_idle';
    }
    if (packId === 'wrestling_brawl') {
      return wrestlingMotionForState(state, speed, moveZ) ?? (state === 'left_punch' || state === 'right_punch' ? 'punch' : state === 'heavy_strike' || state.startsWith('finisher') || state === 'special' ? 'kick' : '');
    }
    if (packId !== 'hand_combat') {
      if (state === 'ko') return 'die';
      if (state === 'walk') return speed > 0.76 ? 'run' : 'walk';
      if (state === 'left_punch' || state === 'right_punch') return 'punch';
      if (state === 'heavy_strike' || state.startsWith('finisher') || state === 'special') return packId === 'sorcery_clash' ? 'slash' : 'kick';
      if (state === 'idle') return 'idle';
      return '';
    }
    if (state === 'ko') return 'extra:dying';
    if (state === 'victory') return 'extra:taunt';
    if (state === 'walk') {
      if (Math.abs(moveX) > Math.abs(moveZ) && Math.abs(moveX) > 0.16) {
        return moveX < 0 ? 'capoeira:ginga_sideways_1' : 'capoeira:ginga_sideways_2';
      }
      if (moveZ < -0.16) return 'capoeira:ginga_backward';
      return 'capoeira:ginga_forward';
    }
    if (state === 'dodge_left' || state === 'dodge_right') return 'capoeira:esquiva_1';
    if (state === 'heavy_strike') return 'capoeira:martelo_2';
    if (state === 'special') return 'extra:fist_fight_a';
    if (state.startsWith('finisher')) return 'capoeira:meia_lua_de_compasso';
    if (state === 'left_punch' || state === 'right_punch') return 'punch';
    if (state === 'idle') return 'idle';
    return '';
  }

  public dispose(): void {
    this.disposed = true;
    this.motionMixer?.stopAllAction();
    this.motionMixer?.uncacheRoot(this.vrm.scene);
    this.motionMixer = null;
    this.motionActions.clear();
    this.activeMotion = '';
    this.retargeter.dispose();
    VRMUtils.deepDispose(this.vrm.scene);
    this.group.clear();
    this.flashTargets.length = 0;
  }
}
