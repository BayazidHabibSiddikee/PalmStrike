import { publicAssetUrl } from './game/publicAssetUrl.ts';
import { downloadVrm, validateVrmContainer } from './vrmDownload.ts';
import { bundledVrmIdForUrl } from './vrmLibrary.ts';
import * as THREE from 'three';
import { AnimatedPoseCache } from './game/animatedPoseCache.ts';
import { MotionBlend } from './game/motionBlend.ts';
import { VrmGrounding } from './game/vrmGrounding.ts';
import { releaseAssetAvailable, ReleaseAssetExcludedError } from './game/releaseAssets.ts';
import { STRIKE_CONTACT_PHASE } from './game/strikeTiming.ts';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import {
  VRM,
  VRMHumanBoneName,
  VRMLoaderPlugin,
  VRMUtils,
} from '@pixiv/three-vrm';
import type { FighterAnimState } from './fighterRig.ts';
import { STYLE_MOTIONS, type StrikePath } from './input/handIntent.ts';
import { FighterStyleId } from './types.ts';
import type { TrackedHands } from './types.ts';
import type { GamePackId } from './platform/gamePack.ts';
import { withMotionLoadDeadline } from './game/motionLoadDeadline.ts';
import { createPresetVrmBuffer, VrmPresetId } from './vrmPresets.ts';
import {
  retargetAnimationClipToVrm,
  hasCompleteLimbTracks,
  VrmRetargetStats,
  VrmSkeletalRetargeter,
} from './vrmRetargeter.ts';

export type VrmAnimState = FighterAnimState;

/** Release-cleared unarmed motions used when a preferred motion is unavailable. */
export function unarmedFallbackMotion(state: VrmAnimState, speed: number, moveX: number, moveZ: number): string {
  if (state === 'idle') return 'cc0:idle';
  if (state === 'walk' && moveZ > 0.16 && Math.abs(moveZ) >= Math.abs(moveX)) {
    return speed > 0.76 ? 'cc0:run' : 'cc0:walk';
  }
  if (state === 'walk' && moveZ < -0.16 && Math.abs(moveZ) >= Math.abs(moveX)) return 'cc0:backward';
  if (state === 'left_punch' || state === 'right_punch' || state === 'hit' ||
      state === 'ko' || state === 'get_up') return 'cc0:' + state;
  if (state === 'heavy_strike') return 'cc0:right_hook';
  if (state === 'guard_break') return 'cc0:knockback';
  return '';
}

/** Map the hook's peak extension to the simulation's contact window. */
export function hookPlaybackPhase(progress: number): number {
  const p = Math.max(0, Math.min(1, progress));
  const peak = 0.6;
  return p <= STRIKE_CONTACT_PHASE
    ? p / STRIKE_CONTACT_PHASE * peak
    : peak + (p - STRIKE_CONTACT_PHASE) / (1 - STRIKE_CONTACT_PHASE) * (1 - peak);
}

/** Isolate one extension and align its peak with the simulation's contact window. */
export function createUnarmedPunchSegment(source: THREE.AnimationClip): THREE.AnimationClip {
  const segment = THREE.AnimationUtils.subclip(source, 'unarmed_left_punch', 33, 58, 30);
  if (segment.duration <= 0) return segment;
  for (const track of segment.tracks) {
    for (let i = 0; i < track.times.length; i++) {
      const phase = track.times[i] / segment.duration;
      const contactPhase = phase <= 0.68
        ? phase / 0.68 * STRIKE_CONTACT_PHASE
        : STRIKE_CONTACT_PHASE + (phase - 0.68) / 0.32 * (1 - STRIKE_CONTACT_PHASE);
      track.times[i] = contactPhase * segment.duration;
    }
  }
  return segment;
}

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
  if (state === 'ko') return 'extra:dying';
  if (state === 'victory') return 'brawl:standing_taunt_chest_thump';
  if (state === 'hit') return 'brawl:standing_react_large_gut';
  if (state === 'guard_break') return 'brawl:standing_block_react_large';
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
  bundledModelId?: string;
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
  private poseCache?: AnimatedPoseCache;
  private motionBlend?: MotionBlend;
  private readonly grounding: VrmGrounding;
  private readonly motionActions = new Map<string, THREE.AnimationAction>();
  private readonly loadedPackMotions = new Set<GamePackId>();
  private readonly pendingPackMotions = new Map<GamePackId, Promise<void>>();
  private readonly packRetries = new Map<GamePackId, { attempts: number; delay: number }>();
  public style = FighterStyleId.BOXING;
  private requestedKick = false;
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
    this.grounding = new VrmGrounding(vrm.scene, this.group, [
      this.retargeter.getBoneNode('leftFoot'), this.retargeter.getBoneNode('rightFoot'),
    ]);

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

  public static async loadFromUrl(url: string, signal?: AbortSignal): Promise<{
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
    const buffer = await downloadVrm(clean, MAX_VRM_BYTES, 60_000, fetch, signal);
    signal?.throwIfAborted();
    const fileName = parsedUrl.pathname.split('/').pop() || 'remote_avatar.vrm';
    const controller = await VrmAvatarController.loadFromBuffer(
      buffer,
      fileName,
      buffer.byteLength,
      'URL Import',
    );
    if (signal?.aborted) {
      controller.dispose();
      signal.throwIfAborted();
    }
    controller.info.bundledModelId = bundledVrmIdForUrl(parsedUrl.href, window.location.origin);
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
    validateVrmContainer(buffer, MAX_VRM_BYTES);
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
      controller.motionMixer = new THREE.AnimationMixer(vrm.scene);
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
    boss = false,
    strikePath?: StrikePath,
  ): void {
    if (this.disposed) return;
    this.grounding.resetScene();
    this.retargeter.update(dt, animState, progress, moveSpeed, moveX, moveZ, boss);
    this.updateIncludedMotion(dt, animState, progress, moveSpeed, packId, moveX, moveZ, boss);
    const idle = ['brawl:unarmed_idle', 'cc0:idle', 'cc0:walk', 'cc0:run', 'cc0:backward'].includes(this.activeMotion)
      ? this.motionActions.get(this.activeMotion) : undefined;
    if (idle?.isRunning()) this.retargeter.applyIdleGuard(idle.getEffectiveWeight());
    const cinematic = animState === 'ko' || animState === 'get_up' || animState === 'victory';
    this.retargeter.applyTrackedHands(dt, animState, progress, moveSpeed, cinematic ? null : trackedHands);
    if (strikePath && (animState === 'left_punch' || animState === 'right_punch')) {
      this.retargeter.applyStrikePath(animState === 'left_punch' ? 'left' : 'right', strikePath, progress);
    }
    this.grounding.apply(dt, !cinematic && animState !== 'dodge_left' && animState !== 'dodge_right');
    // Transfer the final normalized pose to the skin and advance springs once.
    this.vrm.update(dt);
  }

  private static motionLibrary(key: string, file: string) {
    const existing = this.motionLibraries.get(key);
    if (existing) return existing;
    const manager = new THREE.LoadingManager();
    const path = `animations/${file}`;
    const load = releaseAssetAvailable.status(path).then(availability => {
      if (availability === 'excluded') throw new ReleaseAssetExcludedError(path);
      if (availability === 'unknown') throw new Error('Release asset availability is unknown.');
      return new GLTFLoader(manager).loadAsync(new URL(publicAssetUrl(path), window.location.origin).toString());
    });
    const request = withMotionLoadDeadline(load, () => manager.abort());
    this.motionLibraries.set(key, request);
    void request.catch(() => {
      if (this.motionLibraries.get(key) === request) this.motionLibraries.delete(key);
    });
    return request;
  }

  private async loadKick(): Promise<void> {
    this.requestedKick = true;
    try {
      if (!VrmAvatarController.kickMotionPromise) {
        const manager = new THREE.LoadingManager();
        const load = releaseAssetAvailable('animations/melee-kick.fbx').then(available => {
          if (!available) throw new Error('Motion is excluded from this release.');
          return new FBXLoader(manager).loadAsync(new URL('/animations/melee-kick.fbx', window.location.href).toString());
        });
        const request = withMotionLoadDeadline(load, () => manager.abort());
        VrmAvatarController.kickMotionPromise = request;
        void request.catch(() => {
          if (VrmAvatarController.kickMotionPromise === request) VrmAvatarController.kickMotionPromise = null;
        });
      }
      const kickFbx = await VrmAvatarController.kickMotionPromise;
      if (this.disposed || !this.motionMixer) return;
      const kickSource = kickFbx.animations.find(clip =>
        clip.duration > 0 && ['LeftUpLeg', 'RightUpLeg', 'LeftArm', 'RightArm'].every(bone =>
          clip.tracks.some(track => track.name.endsWith(bone + '.quaternion') && track.times.length > 1),
        ),
      );
      if (kickSource) {
        const kickClip = retargetAnimationClipToVrm(kickSource, this.vrm, { sourceRig: kickFbx });
        if (hasCompleteLimbTracks(kickClip, this.vrm)) this.motionActions.set('kick', this.motionMixer.clipAction(kickClip));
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
    boss = false,
  ): void {
    if (this.disposed || !this.motionMixer) return;
    this.motionBlend ??= new MotionBlend();
    this.queuePackMotions(packId, dt);
    if (!this.requestedKick && packId === 'wrestling_brawl') {
      void this.loadKick();
    }
    const preferred = this.motionForState(animState, moveSpeed, packId, moveX, moveZ, boss);
    const fallback = packId === 'hand_combat' || packId === 'wrestling_brawl'
      ? unarmedFallbackMotion(animState, moveSpeed, moveX, moveZ) : '';
    const motion = this.motionActions.has(preferred) ? preferred : fallback || preferred;
    const action = motion ? this.motionActions.get(motion) : undefined;
    const loopedMotion = !!motion && (
      ['idle', 'walk', 'run', 'brawl:standing_block_idle'].includes(motion) ||
      ['cc0:idle', 'cc0:walk', 'cc0:run', 'cc0:backward'].includes(motion) ||
      motion.startsWith('capoeira:ginga_') ||
      motion.startsWith('brawl:unarmed_') && /_(idle|walk_forward|walk_back|run_forward|run_back)$/.test(motion) ||
      motion.startsWith('sword:') && /_(idle|walk|run|strafe)(_variant_\d+)?$/.test(motion)
    );
    const actionRestarted = !!action && animState === this.activeMotionState && progress + 0.05 < this.lastMotionProgress && !loopedMotion;
    if (action && (motion !== this.activeMotion || actionRestarted)) {
      // A returning loop may still contribute to the current pose. Preserve
      // its phase while it fades back in after an interrupted transition.
      if (loopedMotion && action.isScheduled() && action.getEffectiveWeight() > 0) action.paused = false;
      else {
        action.reset();
        if (motion === 'cc0:backward') action.time = action.getClip().duration;
      }
      action.enabled = true;
      action.setEffectiveTimeScale(1);
      action.setLoop(loopedMotion ? THREE.LoopRepeat : THREE.LoopOnce, loopedMotion ? Infinity : 1);
      action.clampWhenFinished = animState === 'victory' || motion === 'die' || motion.endsWith(':dying') || motion.endsWith('_death');
      action.play();
      const fade = animState === 'left_punch' || animState === 'right_punch' ? 0.07 : 0.16;
      this.motionBlend.setTarget(action, fade);
      this.activeMotion = motion;
    }
    if (!action && this.activeMotion) {
      this.motionBlend.setTarget(null, 0.12);
      this.activeMotion = '';
    }
    if (action && animState === 'victory') {
      // Celebrations run on their own clip clock. The match clock has stopped.
      action.setEffectiveTimeScale(1);
    } else if (action && !loopedMotion) {
      // Simulation progress owns the strike clock. Advancing it again in
      // mixer.update would finish the action early at low frame rates.
      action.paused = true;
      const phase = motion === 'cc0:right_hook' ? hookPlaybackPhase(progress) : Math.min(1, Math.max(0, progress));
      action.time = phase * action.getClip().duration;
    } else if (action) {
      const rate = moveSpeed > 0.05 ? 0.72 + Math.min(1.2, moveSpeed) * 0.32 : 1;
      action.setEffectiveTimeScale(motion === 'cc0:backward' ? -rate : rate);
    }
    this.activeMotionState = animState;
    this.lastMotionProgress = progress;
    // Procedural poses have already been applied this frame. Restore the
    // previous mixer-only pose before advancing its tracks and adding IK.
    this.poseCache ??= new AnimatedPoseCache(this.motionMixer.getRoot() as THREE.Object3D);
    this.poseCache.restore();
    this.motionBlend.update(dt);
    this.motionMixer.update(dt);
    this.poseCache.capture(this.motionActions.values());
  }

  private queuePackMotions(packId: GamePackId, dt: number): void {
    if (this.loadedPackMotions.has(packId) || this.pendingPackMotions.has(packId)) return;
    const retry = this.packRetries.get(packId) ?? { attempts: 0, delay: 0 };
    this.packRetries.set(packId, retry);
    retry.delay = Math.max(0, retry.delay - Math.max(0, dt));
    if (retry.delay > 0 || retry.attempts >= 3) return;
    retry.attempts++;
    const pending = this.loadPackMotions(packId)
      .catch(() => false)
      .then(complete => {
        if (this.disposed) return;
        if (complete) this.packRetries.delete(packId);
        else retry.delay = 2 ** (retry.attempts - 1);
      })
      .finally(() => this.pendingPackMotions.delete(packId));
    this.pendingPackMotions.set(packId, pending);
  }

  private async loadPackMotions(packId: GamePackId): Promise<boolean> {
    if (this.loadedPackMotions.has(packId)) return true;
    if (!this.motionMixer) return false;
    // Share reaction and recovery actions across packs. Each file is already
    // stripped to the required rotation curves by scripts/pack-motions.mjs.
    const libraries: [string, string, string][] = [['axe', 'melee-axe-pack.glb', 'brawl']];
    if (packId === 'hand_combat' || packId === 'wrestling_brawl') {
      libraries.push(['unarmed-cc0', 'unarmed-cc0.glb', 'cc0']);
    }
    if (packId === 'hand_combat') libraries.push(['capoeira', 'capoeira-pack.glb', 'capoeira']);
    if (packId === 'sword_duel') libraries.push(['sword', 'sword-shield-pack.glb', 'sword']);
    if (packId !== 'sword_duel') libraries.push(['extras', 'combat-extras.glb', 'extra']);
    // Each library becomes playable as soon as it arrives, even when a
    // sibling request stalls or fails. A new avatar may retry failed URLs.
    const results = await Promise.allSettled(libraries.map(async ([key, file, prefix]) => {
      const library = await VrmAvatarController.motionLibrary(key, file);
      if (this.disposed || !this.motionMixer) return;
      for (const source of library.animations) {
        const sourceKey = source.name.toLowerCase();
        if (this.motionActions.has(`${prefix}:${sourceKey}`)) continue;
        // Both supplied slash takes lead with the right hand.
        const mirror = prefix === 'sword' && sourceKey === 'sword_and_shield_slash';
        const clip = retargetAnimationClipToVrm(source, this.vrm, { sourceRig: library.scene, mirror });
        if (!hasCompleteLimbTracks(clip, this.vrm)) continue;
        const action = this.motionMixer.clipAction(clip);
        action.enabled = true;
        this.motionActions.set(`${prefix}:${sourceKey}`, action);
        if (prefix === 'cc0' && sourceKey === 'walk') {
          // A separate action permits crossfading forward and reverse phases.
          const reverse = this.motionMixer.clipAction(clip.clone());
          reverse.enabled = true;
          this.motionActions.set('cc0:backward', reverse);
        }
        if (prefix === 'extra' && sourceKey === 'fist_fight_a') {
          // Isolate the second left-hand extension from the supplied combo.
          const segment = createUnarmedPunchSegment(source);
          for (const side of ['left', 'right'] as const) {
            const key = 'extra:unarmed_' + side + '_punch';
            if (this.motionActions.has(key)) continue;
            const punch = retargetAnimationClipToVrm(segment, this.vrm, {
              sourceRig: library.scene, mirror: side === 'right',
            });
            if (hasCompleteLimbTracks(punch, this.vrm)) this.motionActions.set(key, this.motionMixer.clipAction(punch));
          }
        }
      }
    }));
    // An intentional exclusion is permanent for this build. Network and
    // manifest failures still retry through the normal backoff.
    const complete = results.every(result => result.status === 'fulfilled' ||
      result.reason instanceof ReleaseAssetExcludedError);
    if (!this.disposed && complete) this.loadedPackMotions.add(packId);
    return complete;
  }

  private motionForState(
    state: VrmAnimState,
    speed: number,
    packId: 'hand_combat' | 'sword_duel' | 'wrestling_brawl' | 'sorcery_clash',
    moveX: number,
    moveZ: number,
    boss = false,
  ): string {
    if (state === 'get_up') return 'brawl:crouch_to_standing_idle';
    if (packId === 'sword_duel') {
      if (boss && state === 'special') return 'sword:sword_and_shield_attack_variant_4';
      if (boss && state === 'heavy_strike') return 'sword:sword_and_shield_slash_variant_3';
      if (boss && state === 'victory') return 'sword:sword_and_shield_power_up';
      if (boss && state === 'ko') return 'sword:sword_and_shield_death_variant_2';
      if (state === 'ko') return 'sword:sword_and_shield_death';
      if (state === 'hit' || state === 'guard_break') return 'sword:sword_and_shield_impact';
      if (state === 'block' || state === 'strong_guard' || state === 'telegraph') return 'sword:sword_and_shield_block_idle';
      if (state === 'parry') return 'sword:sword_and_shield_block';
      if (state === 'dodge_left') return 'sword:sword_and_shield_strafe_variant_2';
      if (state === 'dodge_right') return 'sword:sword_and_shield_strafe';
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
    if (state === 'hit') return 'brawl:standing_react_large_gut';
    if (state === 'guard_break') return 'brawl:standing_block_react_large';
    if (state === 'strong_guard') return 'brawl:standing_block_idle';
    // The procedural pose remains available until the supplied motion loads.
    if (state === 'left_punch') return 'extra:unarmed_left_punch';
    if (state === 'right_punch') return 'extra:unarmed_right_punch';
    if (state === 'kick') return 'kick';
    if (packId === 'wrestling_brawl') {
      if (boss && state === 'victory') return 'brawl:standing_taunt_battlecry';
      if (boss && state === 'ko') return 'extra:dying';
      return wrestlingMotionForState(state, speed, moveZ) ?? (state === 'heavy_strike' || state.startsWith('finisher') || state === 'special' ? 'kick' : '');
    }
    if (packId !== 'hand_combat') {
      if (state === 'victory') return 'extra:taunt';
      if (state === 'ko') return 'extra:dying';
      if (state === 'walk') return speed > 0.76 ? 'brawl:unarmed_run_forward' : 'brawl:unarmed_walk_forward';
      if (state === 'heavy_strike' || state.startsWith('finisher') || state === 'special') return packId === 'sorcery_clash' ? 'slash' : 'kick';
      if (state === 'idle') return 'brawl:unarmed_idle';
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
    const techniques = STYLE_MOTIONS[this.style] ?? STYLE_MOTIONS.boxing;
    if (state === 'heavy_strike') return techniques[0];
    if (state === 'special') return techniques[1];
    if (state.startsWith('finisher')) return 'capoeira:meia_lua_de_compasso';
    if (state === 'idle') return 'brawl:unarmed_idle';
    return '';
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.pendingPackMotions.clear();
    this.packRetries.clear();
    this.loadedPackMotions.clear();
    this.motionBlend?.clear();
    this.motionMixer?.stopAllAction();
    this.motionMixer?.uncacheRoot(this.vrm.scene);
    this.motionMixer = null;
    this.poseCache?.clear();
    this.poseCache = undefined;
    this.motionActions.clear();
    this.activeMotion = '';
    this.retargeter.dispose();
    VRMUtils.deepDispose(this.vrm.scene);
    this.group.clear();
    this.flashTargets.length = 0;
  }
}
