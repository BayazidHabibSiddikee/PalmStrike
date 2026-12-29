import { VrmOutlineBudget } from './game/vrmOutlineBudget.ts';
import {VrmEmergencyBudget} from './game/vrmEmergencyBudget.ts';
import { PREFERRED_FIGHTERS } from './preferredFighterCatalog.ts';
import type { Footwork } from './game/footwork.ts';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import {
  VRM,
  VRMHumanBoneName,
  VRMLoaderPlugin,
  VRMUtils,
} from '@pixiv/three-vrm';
import { avatarDigest, assertBundledAvatarDigest } from './game/replayCast.ts';
import type { FighterAnimState } from './fighterRig.ts';
import { createPresetVrmBuffer, VrmPresetId } from './vrmPresets.ts';
import { VrmRetargetStats, VrmSkeletalRetargeter } from './vrmRetargeter.ts';
import { enhanceVrmColorSampling, measureVrmGeometry, type VrmGeometryStats, type VrmTextureQualityPolicy, type VrmTextureQualityStats } from './vrmRenderQuality.ts';

export type VrmAnimState = FighterAnimState;

export interface VrmAvatarInfo {
  name: string;
  sourceLabel: string;
  digest?: string;
  presetId?: VrmPresetId;
  fileSizeMB: number;
  triangles: number;
  geometry: VrmGeometryStats;
  textureQuality: VrmTextureQualityStats;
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
  public readonly group = new THREE.Group();
  public readonly vrm: VRM;
  public readonly info: VrmAvatarInfo;
  public readonly retargeter: VrmSkeletalRetargeter;

  private textureQualityApplied = false;
  private readonly fpvHidden=new Map<THREE.Object3D,boolean>();
  private readonly outlineBudget: VrmOutlineBudget;
  private readonly emergencyBudget:VrmEmergencyBudget;
  private readonly lookAtAnchor = new THREE.Object3D();
  private readonly flashTargets: Array<{
    mat: THREE.MeshStandardMaterial;
    base: THREE.Color;
  }> = [];

  private constructor(vrm: VRM, info: VrmAvatarInfo) {
    this.vrm = vrm;
    this.info = info;
    this.outlineBudget = new VrmOutlineBudget(vrm.scene);
    this.emergencyBudget=new VrmEmergencyBudget(vrm.scene);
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
    // The first attached frame is already close to the real idle combat pose.
    this.retargeter.primeIdlePose();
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

  public static async loadFromUrl(url: string, expectedDigest?: string): Promise<{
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
    await assertBundledAvatarDigest(buffer, expectedDigest);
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

      const digest = await avatarDigest(buffer);
      const pinnedAo = PREFERRED_FIGHTERS.some(model => model.sha256 === digest);
      // The pinned original Ao cast has 52 separate skinned primitives.
      // Share equivalent skeletons using the library's supported optimizer
      // instead of duplicating per-mesh bone-matrix calculations. The source
      // VRM, clothing, textures and humanoid skeleton are not replaced.
      if (pinnedAo) {
        VRMUtils.removeUnnecessaryVertices(gltf.scene);
        VRMUtils.combineSkeletons(gltf.scene);
      } else {
        try {
          VRMUtils.removeUnnecessaryVertices(gltf.scene);
          VRMUtils.removeUnnecessaryJoints(gltf.scene);
        } catch {
          // Skip optional optimization on non-standard community rigs
        }
      }

      const geometry = measureVrmGeometry(vrm.scene);
      const triangles = geometry.triangles;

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
        digest,
        name: cleanName,
        sourceLabel,
        presetId,
        fileSizeMB: Number((byteSize / (1024 * 1024)).toFixed(2)),
        triangles,
        geometry,
        textureQuality: { enhancedMaps: 0, estimatedExtraMipBytes: 0 },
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

  public setCameraPriority(active: boolean): void {
    // Hide original tagged outlines before swapping base materials. Restore base before restoring outlines.
    if(active){this.outlineBudget.setActive(true);this.emergencyBudget.setActive(true);}
    else{this.emergencyBudget.setActive(false);this.outlineBudget.setActive(false);}
  }

  public applyTextureQuality(policy: VrmTextureQualityPolicy): void {
    // Once per loaded avatar; changing arena or reattaching it must not re-upload
    // or expand its mip budget. A non-WebGL renderer keeps the authored sampler.
    if (this.textureQualityApplied || policy.extraMipBytes <= 0) return;
    this.info.textureQuality = enhanceVrmColorSampling(this.vrm.scene, policy);
    this.textureQualityApplied = true;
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

  /** The two shipped VRoid avatars contain separate Face/Hair and Body
   * meshes. Hide only local head surfaces; retain the animated body/hands.
   * Restore the exact previous visibility when leaving FPV or detaching. */
  public setFirstPersonView(active:boolean):void {
    if(!active){for(const [mesh,visible] of this.fpvHidden)mesh.visible=visible;this.fpvHidden.clear();return;}
    if(this.fpvHidden.size)return;
    this.vrm.scene.traverse(obj=>{
      if((obj as THREE.Mesh).isMesh&&/(?:face|hair|head|eyebrow|eyelash)/i.test(obj.name)){
        this.fpvHidden.set(obj,obj.visible);obj.visible=false;
      }
    });
  }

  /** Locate the actual rendered distal joint plus a short extension toward
   * the end of the finger. No inference coordinates leak into the 3D world. */
  public getFingertipWorldPosition(side:'left'|'right',finger:'Thumb'|'Index'|'Middle'|'Ring'|'Little',out:THREE.Vector3,previous:THREE.Vector3):boolean {
    const distal=this.vrm.humanoid.getRawBoneNode((side+finger+'Distal') as VRMHumanBoneName);
    const prev=this.vrm.humanoid.getRawBoneNode((side+finger+(finger==='Thumb'?'Proximal':'Intermediate')) as VRMHumanBoneName);
    if(!distal)return false;
    distal.getWorldPosition(out);
    if(prev){prev.getWorldPosition(previous);previous.subVectors(out,previous);out.addScaledVector(previous,.70);}
    return true;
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
    replayTime?: number,
    footwork?: Readonly<Footwork>,
  ): void {
    this.retargeter.update(dt, animState, progress, moveSpeed, replayTime, footwork);
  }

  public dispose(): void {
    this.emergencyBudget.dispose();
    this.outlineBudget.setActive(false);
    this.retargeter.dispose();
    VRMUtils.deepDispose(this.vrm.scene);
    this.group.clear();
    this.flashTargets.length = 0;
  }
}
