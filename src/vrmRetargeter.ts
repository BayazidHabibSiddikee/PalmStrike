import { LocomotionCycle } from './game/locomotionCycle.ts';
import { strikePoseAmount } from './game/strikeTiming.ts';
import * as THREE from 'three';
import {
  VRM,
  VRMExpressionPresetName,
  VRMHumanBoneName,
  VRMRequiredHumanBoneName,
} from '@pixiv/three-vrm';
import type { FighterAnimState } from './fighterRig.ts';
import type { TrackedHands } from './types.ts';
import { trackedHandToVrmTarget } from './input/handMapping.ts';
import { MarkerHandControl } from './input/markerHandControl.ts';

export interface VrmRetargetStats {
  mappedRequired: number;
  totalRequired: number;
  mappedTotal: number;
  hasFingers: boolean;
  hasSpringBones: boolean;
  springBoneCount: number;
  expressionCount: number;
}

const CORE_BONES: VRMHumanBoneName[] = [
  'hips',
  'spine',
  'chest',
  'upperChest',
  'neck',
  'head',
  'leftShoulder',
  'leftUpperArm',
  'leftLowerArm',
  'leftHand',
  'rightShoulder',
  'rightUpperArm',
  'rightLowerArm',
  'rightHand',
  'leftUpperLeg',
  'leftLowerLeg',
  'leftFoot',
  'leftToes',
  'rightUpperLeg',
  'rightLowerLeg',
  'rightFoot',
  'rightToes',
];

const LEFT_FINGER_BONES: VRMHumanBoneName[] = [
  'leftThumbProximal',
  'leftThumbDistal',
  'leftIndexProximal',
  'leftIndexIntermediate',
  'leftMiddleProximal',
  'leftMiddleIntermediate',
  'leftRingProximal',
  'leftRingIntermediate',
  'leftLittleProximal',
  'leftLittleIntermediate',
];

const RIGHT_FINGER_BONES: VRMHumanBoneName[] = [
  'rightThumbProximal',
  'rightThumbDistal',
  'rightIndexProximal',
  'rightIndexIntermediate',
  'rightMiddleProximal',
  'rightMiddleIntermediate',
  'rightRingProximal',
  'rightRingIntermediate',
  'rightLittleProximal',
  'rightLittleIntermediate',
];

const REQUIRED_BONES: VRMRequiredHumanBoneName[] = [
  'hips',
  'spine',
  'head',
  'leftUpperLeg',
  'leftLowerLeg',
  'leftFoot',
  'rightUpperLeg',
  'rightLowerLeg',
  'rightFoot',
  'leftUpperArm',
  'leftLowerArm',
  'leftHand',
  'rightUpperArm',
  'rightLowerArm',
  'rightHand',
];

interface CombatPoseSpec {
  hipsOffset: [number, number, number];
  hipsRot: [number, number, number];
  spineRot: [number, number, number];
  chestRot: [number, number, number];
  headRot: [number, number, number];
  leftTarget: [number, number, number];
  rightTarget: [number, number, number];
  leftPole: [number, number, number];
  rightPole: [number, number, number];
  leftWristRoll: number;
  rightWristRoll: number;
  leftFistCurl: number;
  rightFistCurl: number;
  leftLegRot: [number, number, number];
  leftKneeBend: number;
  rightLegRot: [number, number, number];
  rightKneeBend: number;
  exprHappy: number;
  exprAngry: number;
  exprSurprised: number;
}

/**
 * Retargets PalmStrike combat locomotion, strikes, guards, slips, KOs, facial
 * expressions, finger curls, and look-at gaze onto any VRM 0.x / 1.0 humanoid rig
 * using normalized bone coordinates and a zero-GC 2-bone analytical limb solver.
 */
export class VrmSkeletalRetargeter {
  private readonly vrm: VRM;
  private readonly facing: 1 | -1;
  private readonly bones = new Map<VRMHumanBoneName, THREE.Object3D>();
  private readonly restHipsPos = new THREE.Vector3();
  private readonly upperArmLen = { left: 0.27, right: 0.27 };
  private readonly lowerArmLen = { left: 0.24, right: 0.24 };
  private readonly baseShoulderOffset = {
    left: new THREE.Vector3(0.18, 0.44, 0.02),
    right: new THREE.Vector3(-0.18, 0.44, 0.02),
  };
  private hipsHeight = 0.92;

  private readonly gait = new LocomotionCycle(Math.random() * Math.PI * 2);
  private time = Math.random() * 10;
  private blinkCooldown = 2.4 + Math.random() * 2.5;
  private blinkTimer = 0;

  // Reusable zero-GC math scratch objects
  private readonly _euler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly _qTarget = new THREE.Quaternion();
  private readonly _qParentWorld = new THREE.Quaternion();
  private readonly _qParentInv = new THREE.Quaternion();
  private readonly _qUpperWorld = new THREE.Quaternion();
  private readonly _qLowerLocal = new THREE.Quaternion();
  private readonly _qHandLocal = new THREE.Quaternion();
  private readonly _basisMat = new THREE.Matrix4();
  private readonly _axisX = new THREE.Vector3();
  private readonly _axisY = new THREE.Vector3();
  private readonly _axisZ = new THREE.Vector3();
  private readonly _shoulderPos = new THREE.Vector3();
  private readonly _wristTarget = new THREE.Vector3();
  private readonly _poleDir = new THREE.Vector3();
  private readonly _elbowPos = new THREE.Vector3();
  private readonly _upperDir = new THREE.Vector3();
  private readonly _lowerDir = new THREE.Vector3();
  private readonly _bendNormal = new THREE.Vector3();
  private readonly _hipsPos = new THREE.Vector3();
  private readonly _vTmpA = new THREE.Vector3();
  private readonly _vTmpB = new THREE.Vector3();
  private readonly _leftTarget = new THREE.Vector3();
  private readonly _rightTarget = new THREE.Vector3();
  private readonly _filteredLeftTarget = new THREE.Vector3(0.16, 0.44, 0.44);
  private readonly _filteredRightTarget = new THREE.Vector3(-0.17, 0.42, 0.34);

  private readonly stats: VrmRetargetStats;

  constructor(vrm: VRM) {
    this.vrm = vrm;
    this.facing = vrm.meta?.metaVersion === '0' ? -1 : 1;
    vrm.humanoid.autoUpdateHumanBones = true;
    vrm.humanoid.resetNormalizedPose();
    vrm.scene.updateMatrixWorld(true);

    const allTracked = [...CORE_BONES, ...LEFT_FINGER_BONES, ...RIGHT_FINGER_BONES];
    for (const name of allTracked) {
      const node = vrm.humanoid.getNormalizedBoneNode(name);
      if (node) {
        this.bones.set(name, node);
      }
    }

    let mappedRequired = 0;
    for (const req of REQUIRED_BONES) {
      if (this.bones.has(req)) mappedRequired++;
    }

    const fingerCount = [...LEFT_FINGER_BONES, ...RIGHT_FINGER_BONES].filter((b) =>
      this.bones.has(b),
    ).length;

    const springCount = vrm.springBoneManager?.joints.size ?? 0;
    const exprCount = vrm.expressionManager?.expressions.length ?? 0;

    this.stats = {
      mappedRequired,
      totalRequired: REQUIRED_BONES.length,
      mappedTotal: this.bones.size,
      hasFingers: fingerCount >= 4,
      hasSpringBones: springCount > 0,
      springBoneCount: springCount,
      expressionCount: exprCount,
    };

    const hips = this.bones.get('hips');
    if (hips) {
      this.restHipsPos.copy(hips.position);
      hips.getWorldPosition(this._vTmpA);
      this.vrm.scene.worldToLocal(this._vTmpA);
      if (this._vTmpA.y > 0.25) {
        this.hipsHeight = this._vTmpA.y;
      }
    }

    // Measure actual normalized segment lengths in vrm.scene local coordinates
    this.measureArmMetrics('left');
    this.measureArmMetrics('right');
  }

  public getStats(): VrmRetargetStats {
    return this.stats;
  }

  public getBoneNode(name: VRMHumanBoneName): THREE.Object3D | null {
    return this.bones.get(name) ?? null;
  }

  private measureArmMetrics(side: 'left' | 'right'): void {
    const ua = this.bones.get(side === 'left' ? 'leftUpperArm' : 'rightUpperArm');
    const la = this.bones.get(side === 'left' ? 'leftLowerArm' : 'rightLowerArm');
    const hand = this.bones.get(side === 'left' ? 'leftHand' : 'rightHand');
    const hips = this.bones.get('hips');
    if (!ua || !la || !hand) return;

    ua.getWorldPosition(this._vTmpA);
    la.getWorldPosition(this._vTmpB);
    this.vrm.scene.worldToLocal(this._vTmpA);
    this.vrm.scene.worldToLocal(this._vTmpB);
    const uLen = this._vTmpA.distanceTo(this._vTmpB);
    if (uLen > 0.05) this.upperArmLen[side] = uLen;

    if (hips) {
      hips.getWorldPosition(this._shoulderPos);
      this.vrm.scene.worldToLocal(this._shoulderPos);
      this.baseShoulderOffset[side].copy(this._vTmpA).sub(this._shoulderPos);
    }

    hand.getWorldPosition(this._vTmpA);
    this.vrm.scene.worldToLocal(this._vTmpA);
    const lLen = this._vTmpB.distanceTo(this._vTmpA);
    if (lLen > 0.05) this.lowerArmLen[side] = lLen;
  }

  public update(
    dt: number,
    animState: FighterAnimState,
    progress: number,
    moveSpeed: number,
    moveX = 0,
    moveZ = 1,
    boss = false,
  ): void {
    this.time += dt;
    this.gait.update(dt, moveSpeed, moveX, moveZ, animState === 'walk' || animState === 'idle' || animState === 'telegraph');
    const t = this.time;
    const p = Math.max(0, Math.min(1, progress));
    // Keep a little more lead-in on pose changes. The previous near-instant
    // response made fists snap between targets and exposed small IK differences
    // between VRM rigs as visible elbow pops.
    const blend = 1 - Math.exp(-10.5 * Math.min(dt, 1 / 30));

    const spec = this.evaluatePose(animState, p, t, boss);
    // 1. Hips & Spine chain
    const hips = this.bones.get('hips');
    if (hips) {
      this._hipsPos.set(
        this.restHipsPos.x + this.facing * spec.hipsOffset[0],
        this.restHipsPos.y + spec.hipsOffset[1],
        this.restHipsPos.z + this.facing * spec.hipsOffset[2],
      );
      hips.position.lerp(this._hipsPos, blend);
    }

    this.slerpBone('hips', spec.hipsRot[0], spec.hipsRot[1], spec.hipsRot[2], blend);
    this.slerpBone('spine', spec.spineRot[0], spec.spineRot[1], spec.spineRot[2], blend);

    const hasUpperChest = this.bones.has('upperChest');
    if (hasUpperChest) {
      this.slerpBone(
        'chest',
        spec.chestRot[0] * 0.55,
        spec.chestRot[1] * 0.55,
        spec.chestRot[2] * 0.55,
        blend,
      );
      this.slerpBone(
        'upperChest',
        spec.chestRot[0] * 0.45,
        spec.chestRot[1] * 0.45,
        spec.chestRot[2] * 0.45,
        blend,
      );
    } else {
      this.slerpBone('chest', spec.chestRot[0], spec.chestRot[1], spec.chestRot[2], blend);
    }

    this.slerpBone('neck', spec.headRot[0] * 0.35, spec.headRot[1] * 0.35, spec.headRot[2] * 0.35, blend);
    this.slerpBone('head', spec.headRot[0] * 0.65, spec.headRot[1] * 0.65, spec.headRot[2] * 0.65, blend);

    // Subtle shoulder shrug along combat thrust
    this.slerpBone('leftShoulder', 0, -spec.leftTarget[2] * 0.14, 0.04, blend);
    this.slerpBone('rightShoulder', 0, spec.rightTarget[2] * 0.14, -0.04, blend);

    // 2. Legs + ankle grounding
    this.slerpBone('leftUpperLeg', spec.leftLegRot[0], spec.leftLegRot[1], spec.leftLegRot[2], blend);
    this.slerpBone('leftLowerLeg', spec.leftKneeBend, 0, 0, blend);
    this.slerpBone('leftFoot', -(spec.leftLegRot[0] + spec.leftKneeBend) * 0.68, 0, 0, blend);

    this.slerpBone('rightUpperLeg', spec.rightLegRot[0], spec.rightLegRot[1], spec.rightLegRot[2], blend);
    this.slerpBone('rightLowerLeg', spec.rightKneeBend, 0, 0, blend);
    this.slerpBone('rightFoot', -(spec.rightLegRot[0] + spec.rightKneeBend) * 0.68, 0, 0, blend);

    // Update matrices so shoulder world positions match the new spine pose before solving arm IK
    this.vrm.scene.updateMatrixWorld(true);

    // 3. Analytical 2-Bone Arm IK in VRM Normalized Space
    this._leftTarget.set(...spec.leftTarget);
    this._rightTarget.set(...spec.rightTarget);
    this._filteredLeftTarget.lerp(this._leftTarget, blend);
    this._filteredRightTarget.lerp(this._rightTarget, blend);
    this.solveArmIK(
      'left',
      this._filteredLeftTarget,
      spec.leftPole,
      spec.leftWristRoll,
      blend,
    );
    this.solveArmIK(
      'right',
      this._filteredRightTarget,
      spec.rightPole,
      spec.rightWristRoll,
      blend,
    );

    // 4. Finger curls (combat fist vs open palm sorcery/parry)
    this.applyFingers('left', spec.leftFistCurl, blend);
    this.applyFingers('right', spec.rightFistCurl, blend);

    // 5. Facial expressions & auto-blink
    if (this.vrm.expressionManager) {
      this.blinkCooldown -= dt;
      if (this.blinkCooldown <= 0) {
        this.blinkTimer = 0.14;
        this.blinkCooldown = 2.6 + Math.random() * 2.8;
      }
      let blinkVal = 0;
      if (this.blinkTimer > 0) {
        this.blinkTimer = Math.max(0, this.blinkTimer - dt);
        blinkVal = Math.sin((this.blinkTimer / 0.14) * Math.PI);
      }
      this.vrm.expressionManager.setValue(VRMExpressionPresetName.Blink, blinkVal);
      this.vrm.expressionManager.setValue(VRMExpressionPresetName.Happy, spec.exprHappy);
      this.vrm.expressionManager.setValue(VRMExpressionPresetName.Angry, spec.exprAngry);
      this.vrm.expressionManager.setValue(
        VRMExpressionPresetName.Surprised,
        spec.exprSurprised,
      );
    }


  }

  private evaluatePose(
    animState: FighterAnimState,
    p: number,
    t: number,
    boss = false,
  ): CombatPoseSpec {
    const breath = Math.sin(t * 3.8);
    const bob = breath * 0.018;

    // Normalized combat coordinates relative to character root (facing +Z, +X left, -X right)
    const spec: CombatPoseSpec = {
      hipsOffset: [0, bob, 0],
      hipsRot: [0.04, -0.22, 0],
      spineRot: [0.08, 0.06, 0],
      chestRot: [0.06, 0.08, 0],
      headRot: [-0.08, 0.1, 0],
      // Orthodox boxing guard: lead left hand higher & forward, rear right guarding chin
      leftTarget: [0.14, 0.51 + breath * 0.02, 0.34],
      rightTarget: [-0.15, 0.49 - breath * 0.02, 0.25],
      leftPole: [0.46, -0.45, 0.18],
      rightPole: [-0.46, -0.48, 0.12],
      leftWristRoll: 0.15,
      rightWristRoll: -0.15,
      leftFistCurl: 0.92,
      rightFistCurl: 0.92,
      leftLegRot: [-0.2, 0.06, 0.06],
      leftKneeBend: 0.32,
      rightLegRot: [0.22, -0.06, -0.06],
      rightKneeBend: 0.24,
      exprHappy: 0,
      exprAngry: 0.12,
      exprSurprised: 0,
    };

    switch (animState) {
      case 'idle':
      case 'walk': {
        const w = this.gait.swing;
        const forward = w * this.gait.forward;
        const lateral = w * this.gait.lateral;
        const weight = this.gait.weight;
        const stance = 1 - weight;
        spec.leftLegRot = [-0.2 * stance + forward * 0.54, 0.06 * stance + 0.04 * weight,
          0.06 * stance + 0.05 * weight + lateral * 0.48];
        spec.rightLegRot = [0.22 * stance - forward * 0.54, -0.06 * stance - 0.04 * weight,
          -0.06 * stance - 0.05 * weight - lateral * 0.48];
        spec.leftKneeBend = 0.32 * stance + 0.16 * weight + this.gait.liftLeft * 0.38;
        spec.rightKneeBend = 0.24 * stance + 0.16 * weight + this.gait.liftRight * 0.38;
        spec.hipsOffset[0] = lateral * 0.035;
        spec.hipsOffset[1] += Math.abs(w) * 0.04;
        spec.spineRot = [0.08 * stance + 0.16 * weight, 0.06 * stance + forward * 0.16, -lateral * 0.1];
        spec.leftTarget[2] += -forward * 0.08;
        spec.rightTarget[2] += forward * 0.08;
        break;
      }
      case 'left_punch': {
        const ext = strikePoseAmount(p);
        spec.hipsRot = [0.06, -0.35 * ext - 0.1 * (1 - ext), 0];
        spec.hipsOffset[2] = 0.22 * ext;
        spec.spineRot = [0.16 * ext, -0.28 * ext, 0];
        spec.chestRot = [0.12 * ext, -0.22 * ext, 0];
        spec.headRot = [-0.14 * ext, 0.38 * ext, 0];
        // Snap lead left punch straight forward toward opponent chin (+Z)
        spec.leftTarget = [
          0.16 * (1 - ext) + 0.04 * ext,
          0.44 + 0.1 * ext,
          0.44 + 0.52 * ext,
        ];
        spec.leftPole = [0.55, -0.28, 0.15];
        spec.leftWristRoll = 0.55 * ext;
        spec.rightTarget = [-0.16, 0.45, 0.28];
        spec.leftLegRot = [-0.32 * ext - 0.18 * (1 - ext), 0.05, 0.07];
        spec.rightLegRot = [0.34 * ext + 0.18 * (1 - ext), -0.05, -0.07];
        spec.exprAngry = 0.72 * ext;
        break;
      }
      case 'right_punch': {
        const ext = strikePoseAmount(p);
        spec.hipsRot = [0.08, 0.42 * ext - 0.1 * (1 - ext), 0];
        spec.hipsOffset[2] = 0.28 * ext;
        spec.spineRot = [0.2 * ext, 0.34 * ext, 0];
        spec.chestRot = [0.15 * ext, 0.26 * ext, 0];
        spec.headRot = [-0.16 * ext, -0.45 * ext, 0];
        // Cross punch drives right fist all the way across centerline
        spec.rightTarget = [
          -0.17 * (1 - ext) - 0.02 * ext,
          0.44 + 0.12 * ext,
          0.34 + 0.64 * ext,
        ];
        spec.rightPole = [-0.58, -0.26, 0.16];
        spec.rightWristRoll = -0.62 * ext;
        spec.leftTarget = [0.19, 0.45, 0.3];
        spec.leftLegRot = [-0.28 * ext - 0.18 * (1 - ext), 0.05, 0.07];
        spec.rightLegRot = [0.38 * ext + 0.18 * (1 - ext), -0.05, -0.07];
        spec.exprAngry = 0.85 * ext;
        break;
      }
      case 'heavy_strike': {
        const ext = strikePoseAmount(p);
        spec.hipsRot = [0.1, 0.56 * ext, 0];
        spec.hipsOffset[2] = 0.36 * ext;
        spec.spineRot = [0.24 * ext, 0.44 * ext, 0];
        spec.chestRot = [0.18 * ext, 0.35 * ext, 0];
        spec.headRot = [-0.18 * ext, -0.58 * ext, 0];
        spec.rightTarget = [
          -0.25 * (1 - ext) + 0.05 * ext,
          0.42 + 0.16 * ext,
          0.26 + 0.72 * ext,
        ];
        spec.rightPole = [-0.72, -0.08, 0.25];
        spec.rightWristRoll = -0.75 * ext;
        spec.leftTarget = [0.22, 0.44, 0.26];
        spec.exprAngry = 0.95 * ext;
        break;
      }
      case 'finisher': {
        const ext = Math.sin(p * Math.PI);
        spec.hipsOffset = [0, 0.12 * ext, 0.44 * ext];
        spec.hipsRot = [0.14 * ext, 0.12 * ext, 0];
        spec.spineRot = [0.28 * ext, 0, 0];
        spec.chestRot = [0.2 * ext, 0, 0];
        spec.headRot = [-0.26 * ext, 0, 0];
        spec.leftTarget = [0.1, 0.54 + 0.1 * ext, 0.42 + 0.56 * ext];
        spec.rightTarget = [-0.1, 0.54 + 0.1 * ext, 0.42 + 0.58 * ext];
        spec.leftPole = [0.55, -0.32, 0.15];
        spec.rightPole = [-0.55, -0.32, 0.15];
        spec.exprAngry = 1.0 * ext;
        break;
      }
      case 'finisher_tempest': {
        const ext = Math.sin(p * Math.PI);
        spec.hipsOffset = [0, 0.16 * ext, 0.36 * ext];
        spec.hipsRot = [0.08 * ext, p * Math.PI * 2, 0];
        spec.spineRot = [0.18 * ext, 0, 0];
        spec.leftTarget = [0.48 * ext + 0.14 * (1 - ext), 0.52, 0.46 * ext + 0.25];
        spec.rightTarget = [-0.48 * ext - 0.14 * (1 - ext), 0.52, 0.46 * ext + 0.25];
        spec.leftFistCurl = 0.2;
        spec.rightFistCurl = 0.2;
        spec.exprAngry = 1.0 * ext;
        break;
      }
      case 'finisher_solar': {
        const ext = Math.sin(p * Math.PI);
        spec.hipsOffset = [0, 0.18 * ext, 0.52 * ext];
        spec.hipsRot = [0.16 * ext, 0.65 * ext, 0];
        spec.spineRot = [0.32 * ext, 0.45 * ext, 0];
        spec.headRot = [-0.26 * ext, -0.75 * ext, 0];
        spec.rightTarget = [0.04 * ext - 0.17 * (1 - ext), 0.54 + 0.18 * ext, 0.44 + 0.62 * ext];
        spec.rightPole = [-0.68, 0.05, 0.24];
        spec.leftTarget = [0.22, 0.44, 0.28];
        spec.exprAngry = 1.0 * ext;
        break;
      }
      case 'finisher_seismic': {
        const slam = Math.max(0, (p - 0.35) / 0.65);
        const arc = Math.sin(slam * Math.PI);
        spec.hipsOffset = [0, 0.28 * (1 - slam) - 0.14 * arc, 0.42 * slam];
        spec.spineRot = [-0.28 * (1 - slam) + 0.52 * arc, 0, 0];
        spec.headRot = [0.2 * (1 - slam) - 0.35 * arc, 0, 0];
        spec.leftTarget = [0.12, 0.92 * (1 - slam) - 0.12 * arc + 0.22, 0.28 + 0.46 * slam];
        spec.rightTarget = [-0.12, 0.92 * (1 - slam) - 0.12 * arc + 0.22, 0.28 + 0.46 * slam];
        spec.leftPole = [0.55, 0.25, 0.1];
        spec.rightPole = [-0.55, 0.25, 0.1];
        spec.exprAngry = 1.0;
        break;
      }
      case 'parry': {
        const pop = Math.sin(p * Math.PI);
        spec.hipsOffset[2] = 0.12 * pop;
        spec.spineRot = [0.1 * pop, 0, 0];
        spec.leftTarget = [0.14 + 0.22 * pop, 0.5, 0.52];
        spec.rightTarget = [-0.14 - 0.22 * pop, 0.5, 0.52];
        spec.leftFistCurl = 0.22;
        spec.rightFistCurl = 0.22;
        spec.exprAngry = 0.72 * pop;
        break;
      }
      case 'dodge_left': {
        const dip = Math.sin(p * Math.PI);
        spec.hipsOffset = [0.46 * dip, -0.14 * dip, 0.04 * dip];
        spec.spineRot = [0.18 * dip, -0.16 * dip, -0.36 * dip];
        spec.headRot = [-0.12 * dip, 0.16 * dip, 0.24 * dip];
        spec.leftTarget = [0.2, 0.46, 0.36];
        spec.rightTarget = [-0.14, 0.46, 0.36];
        spec.leftKneeBend = 0.52 * dip + 0.28 * (1 - dip);
        spec.rightKneeBend = 0.44 * dip + 0.24 * (1 - dip);
        break;
      }
      case 'dodge_right': {
        const dip = Math.sin(p * Math.PI);
        spec.hipsOffset = [-0.46 * dip, -0.14 * dip, 0.04 * dip];
        spec.spineRot = [0.18 * dip, 0.16 * dip, 0.36 * dip];
        spec.headRot = [-0.12 * dip, -0.16 * dip, -0.24 * dip];
        spec.leftTarget = [0.14, 0.46, 0.36];
        spec.rightTarget = [-0.2, 0.46, 0.36];
        spec.leftKneeBend = 0.44 * dip + 0.28 * (1 - dip);
        spec.rightKneeBend = 0.52 * dip + 0.24 * (1 - dip);
        break;
      }
      case 'telegraph': {
        const drive = this.gait.swing * this.gait.forward;
        spec.leftLegRot[0] += drive * 0.45;
        spec.rightLegRot[0] -= drive * 0.45;
        spec.leftKneeBend += this.gait.liftLeft * 0.38;
        spec.rightKneeBend += this.gait.liftRight * 0.38;
        const pull = Math.sin(Math.min(1, p * 1.4) * (Math.PI / 2));
        spec.hipsOffset[2] = -0.14 * pull;
        spec.hipsRot = [-0.06 * pull, -0.45 * pull, 0];
        spec.spineRot = [-0.1 * pull, -0.36 * pull, 0];
        spec.headRot = [0.12 * pull, 0.65 * pull, 0];
        spec.rightTarget = [-0.36 * pull - 0.17 * (1 - pull), 0.46, -0.12 * pull + 0.34 * (1 - pull)];
        spec.rightPole = [-0.55, -0.25, -0.3];
        spec.leftTarget = [0.22, 0.48, 0.42];
        spec.exprAngry = 0.9 * pull;
        break;
      }
      case 'block': {
        spec.hipsOffset[2] = -0.06;
        spec.spineRot = [-0.08, 0, 0];
        spec.headRot = [0.1, 0, 0];
        spec.leftTarget = [0.11, 0.54, 0.42];
        spec.rightTarget = [-0.11, 0.54, 0.42];
        spec.leftPole = [0.42, -0.5, 0.26];
        spec.rightPole = [-0.42, -0.5, 0.26];
        spec.leftWristRoll = -0.35;
        spec.rightWristRoll = 0.35;
        break;
      }
      case 'strong_guard': {
        spec.hipsOffset = [0, -0.1, -0.08];
        spec.spineRot = [-0.12, 0, 0];
        spec.headRot = [0.14, 0, 0];
        spec.leftTarget = [0.06, 0.56, 0.44];
        spec.rightTarget = [-0.06, 0.56, 0.44];
        spec.leftPole = [0.46, -0.4, 0.35];
        spec.rightPole = [-0.46, -0.4, 0.35];
        spec.leftFistCurl = 0.35;
        spec.rightFistCurl = 0.35;
        spec.leftKneeBend = 0.54;
        spec.rightKneeBend = 0.5;
        spec.exprAngry = 0.55;
        break;
      }
      case 'special': {
        const surge = Math.sin(p * Math.PI);
        spec.hipsOffset = [0, 0.14 * surge, 0.42 * surge];
        spec.spineRot = [0.24 * surge, 0, 0];
        spec.chestRot = [0.16 * surge, 0, 0];
        spec.headRot = [-0.24 * surge, 0, 0];
        spec.leftTarget = [0.14, 0.48 + 0.08 * surge, 0.42 + 0.56 * surge];
        spec.rightTarget = [-0.14, 0.48 + 0.08 * surge, 0.42 + 0.56 * surge];
        spec.leftFistCurl = 0.18;
        spec.rightFistCurl = 0.18;
        spec.exprAngry = 1.0 * surge;
        break;
      }
      case 'hit': {
        const recoil = Math.sin(p * Math.PI);
        spec.hipsOffset = [0, -0.03 * recoil, -0.18 * recoil];
        spec.spineRot = [-0.34 * recoil, 0, (t % 2 > 1 ? 0.14 : -0.14) * recoil];
        spec.headRot = [-0.24 * recoil, 0, 0];
        spec.leftTarget = [0.34, 0.32, 0.22];
        spec.rightTarget = [-0.34, 0.32, 0.22];
        spec.leftFistCurl = 0.35;
        spec.rightFistCurl = 0.35;
        spec.exprSurprised = 1.0 * recoil;
        spec.exprAngry = 0;
        break;
      }
      case 'guard_break': {
        const stun = Math.sin(p * Math.PI);
        spec.hipsOffset[2] = -0.16 * stun;
        spec.spineRot = [-0.28 * stun, 0, Math.sin(t * 18) * 0.16 * stun];
        spec.leftTarget = [0.46, 0.28, 0.16];
        spec.rightTarget = [-0.46, 0.28, 0.16];
        spec.leftFistCurl = 0.2;
        spec.rightFistCurl = 0.2;
        spec.exprSurprised = 1.0 * stun;
        spec.exprAngry = 0;
        break;
      }
      case 'get_up': {
        // Root translation stays local to the skeleton, including the
        // floor-to-crouch phase before the standing motion takes over.
        const rise = p * p * (3 - 2 * p);
        const tuck = Math.sin(p * Math.PI);
        spec.hipsOffset = [0, -0.72 * (1 - rise), -0.35 * (1 - rise)];
        spec.hipsRot = [-1.45 * (1 - rise) + 0.52 * tuck, 0, 0];
        spec.spineRot = [0.36 * tuck, 0, 0];
        spec.leftLegRot[0] -= 1.04 * tuck;
        spec.rightLegRot[0] -= 0.94 * tuck;
        spec.leftKneeBend += 1.46 * tuck;
        spec.rightKneeBend += 1.28 * tuck;
        spec.leftTarget[1] -= 0.38 * tuck;
        spec.rightTarget[1] -= 0.38 * tuck;
        break;
      }
      case 'ko': {
        const fall = Math.min(1, p * 1.5);
        spec.hipsOffset = [0, -0.72 * fall, -0.35 * fall];
        spec.hipsRot = [-Math.PI * 0.46 * fall, 0, 0];
        spec.spineRot = [-0.15 * fall, 0, 0];
        spec.leftTarget = [0.42, 0.15, 0.1];
        spec.rightTarget = [-0.42, 0.15, 0.1];
        spec.leftLegRot = [0.1, 0, 0.12];
        spec.rightLegRot = [0.1, 0, -0.12];
        spec.leftKneeBend = 0.12;
        spec.rightKneeBend = 0.12;
        spec.leftFistCurl = 0.15;
        spec.rightFistCurl = 0.15;
        spec.exprSurprised = fall;
        spec.exprAngry = 0;
        if (boss) {
          const recoil = Math.sin(Math.PI * Math.min(1, p * 1.35));
          spec.hipsRot[2] = -0.48 * fall;
          spec.spineRot = [-0.15 * fall - 0.35 * recoil, 0.34 * recoil, -0.2 * recoil];
          spec.leftTarget = [0.47, 0.38 + 0.35 * recoil, 0.25];
          spec.rightTarget = [-0.4, 0.2, 0.13];
        }
        break;
      }
      case 'victory': {
        const cheer = Math.sin(t * 4.5);
        spec.hipsOffset = [0, Math.abs(cheer) * 0.045, 0];
        spec.hipsRot = [0, 0, 0];
        spec.spineRot = [-0.08, 0, 0];
        spec.chestRot = [-0.05, 0, 0];
        spec.headRot = [-0.1, 0, 0];
        spec.rightTarget = [-0.26, 0.96 + cheer * 0.04, 0.18];
        spec.rightPole = [-0.52, 0.15, 0.12];
        spec.leftTarget = [0.3, 0.36, 0.24];
        spec.leftLegRot = [-0.08, 0, 0.08];
        spec.rightLegRot = [0.08, 0, -0.08];
        spec.leftKneeBend = 0.1;
        spec.rightKneeBend = 0.1;
        spec.exprHappy = 1.0;
        spec.exprAngry = 0;
        if (boss) {
          // A restrained salute with a slow turn toward the challenger.
          const turn = Math.sin(t * 1.8) * 0.12;
          spec.hipsRot = [0, -0.12, 0];
          spec.chestRot = [-0.1, turn, 0];
          spec.headRot = [-0.08, turn * 1.6, 0];
          spec.leftTarget = [0.06, 0.58, 0.38];
          spec.rightTarget = [-0.06, 0.54, 0.4];
          spec.leftPole = [0.55, -0.35, 0.1];
          spec.rightPole = [-0.55, -0.35, 0.1];
          spec.exprHappy = 0.25;
        }
        break;
      }
    }

    return spec;
  }

  private slerpBone(
    name: VRMHumanBoneName,
    rx: number,
    ry: number,
    rz: number,
    blend: number,
  ): void {
    const node = this.bones.get(name);
    if (!node) return;
    this._euler.set(this.facing * rx, ry, this.facing * rz, 'YXZ');
    this._qTarget.setFromEuler(this._euler);
    node.quaternion.slerp(this._qTarget, blend);
  }

  /**
   * 2-bone analytical limb solver mapping character-space target wrist position
   * and elbow pole hint directly onto VRM normalized +X (left) / -X (right) arm bones.
   */
  private solveArmIK(
    side: 'left' | 'right',
    targetFromHips: THREE.Vector3,
    poleHint: [number, number, number],
    wristRoll: number,
    blend: number,
  ): void {
    const upper = this.bones.get(side === 'left' ? 'leftUpperArm' : 'rightUpperArm');
    const lower = this.bones.get(side === 'left' ? 'leftLowerArm' : 'rightLowerArm');
    const hand = this.bones.get(side === 'left' ? 'leftHand' : 'rightHand');
    const hips = this.bones.get('hips');
    if (!upper || !lower || !upper.parent) return;

    // 1. Convert current shoulder position and target wrist into vrm.scene local space
    upper.getWorldPosition(this._shoulderPos);
    this.vrm.scene.worldToLocal(this._shoulderPos);

    if (hips) {
      hips.getWorldPosition(this._vTmpA);
      this.vrm.scene.worldToLocal(this._vTmpA);
    } else {
      this._vTmpA.set(0, this.hipsHeight, 0);
    }

    // rotateVRM0 turns the scene root, but worldToLocal removes that turn.
    // Solve in forward-facing coordinates for both skeleton conventions.
    const legacy = this.facing === -1;
    if (legacy) {
      this._shoulderPos.x *= -1;
      this._shoulderPos.z *= -1;
      this._vTmpA.x *= -1;
      this._vTmpA.z *= -1;
    }
    this._wristTarget.set(
      this._vTmpA.x + targetFromHips.x,
      this._vTmpA.y + targetFromHips.y,
      this._vTmpA.z + targetFromHips.z,
    );

    const a = this.upperArmLen[side];
    const b = this.lowerArmLen[side];
    // Leave a small bend in the elbow at full extension. A nearly straight
    // chain is ill-conditioned and can flip its bend plane when the target
    // moves across the shoulder line.
    const reachMax = (a + b) * 0.9;
    const reachMin = Math.max(0.08, Math.abs(a - b) + 0.04);

    this._vTmpB.subVectors(this._wristTarget, this._shoulderPos);
    let dist = this._vTmpB.length();
    if (dist < 1e-4) {
      this._vTmpB.set(side === 'left' ? 0.1 : -0.1, -0.2, 0.3);
      dist = this._vTmpB.length();
    }
    const clampedDist = Math.max(reachMin, Math.min(reachMax, dist));
    this._vTmpB.divideScalar(dist); // unit direction shoulder -> wrist

    // Law of cosines for shoulder angle alpha from shoulder->wrist vector
    const cosAlpha = Math.max(
      -0.999,
      Math.min(0.999, (a * a + clampedDist * clampedDist - b * b) / (2 * a * clampedDist)),
    );
    const sinAlpha = Math.sqrt(Math.max(0, 1 - cosAlpha * cosAlpha));

    // Orthogonalize pole direction perpendicular to shoulder->wrist
    this._poleDir.set(poleHint[0], poleHint[1], poleHint[2]).normalize();
    const dotPole = this._poleDir.dot(this._vTmpB);
    this._poleDir.addScaledVector(this._vTmpB, -dotPole);
    if (this._poleDir.lengthSq() < 1e-5) {
      this._poleDir.set(side === 'left' ? 0.6 : -0.6, -0.8, 0).normalize();
    } else {
      this._poleDir.normalize();
    }

    // Elbow world position in vrm.scene space
    this._elbowPos
      .copy(this._shoulderPos)
      .addScaledVector(this._vTmpB, a * cosAlpha)
      .addScaledVector(this._poleDir, a * sinAlpha);

    // Exact upper & lower arm directions
    this._upperDir.subVectors(this._elbowPos, this._shoulderPos).normalize();
    this._wristTarget
      .copy(this._shoulderPos)
      .addScaledVector(this._vTmpB, clampedDist);
    this._lowerDir.subVectors(this._wristTarget, this._elbowPos).normalize();

    // Hinge plane normal (cross(upper, lower)) defines forearm bend axis without axial twisting
    this._bendNormal.crossVectors(this._upperDir, this._lowerDir);
    if (this._bendNormal.lengthSq() < 1e-6) {
      this._bendNormal.crossVectors(this._upperDir, this._poleDir);
    }
    this._bendNormal.normalize();

    // Construct VRM normalized local frame in vrm.scene space:
    // Left arm rest = +X, hinge = -Y (elbow bends around -Y toward +Z).
    // Right arm rest = -X, hinge = +Y (elbow bends around +Y toward +Z).
    if (side === 'left') {
      this._axisX.copy(this._upperDir);
      this._axisY.copy(this._bendNormal).negate();
      this._axisZ.crossVectors(this._axisX, this._axisY).normalize();
      this._axisY.crossVectors(this._axisZ, this._axisX).normalize();
    } else {
      this._axisX.copy(this._upperDir).negate();
      this._axisY.copy(this._bendNormal);
      this._axisZ.crossVectors(this._axisX, this._axisY).normalize();
      this._axisY.crossVectors(this._axisZ, this._axisX).normalize();
    }

    this._basisMat.makeBasis(this._axisX, this._axisY, this._axisZ);
    this._qUpperWorld.setFromRotationMatrix(this._basisMat);
    if (legacy) {
      this._qUpperWorld.x *= -1;
      this._qUpperWorld.z *= -1;
    }

    // Convert scene-space target orientation to local normalized upper-arm quaternion
    // parentWorld = vrm.scene.matrixWorld * parentInScene -> normalize via scene inverse
    upper.parent.getWorldQuaternion(this._qParentWorld);
    this.vrm.scene.getWorldQuaternion(this._qParentInv);
    this._qParentWorld.premultiply(this._qParentInv.invert()); // parent quat in vrm.scene space
    this._qParentInv.copy(this._qParentWorld).invert();
    this._qTarget.copy(this._qParentInv).multiply(this._qUpperWorld);
    upper.quaternion.slerp(this._qTarget, blend);

    // Elbow bend angle around local Y axis
    const elbowDot = Math.max(-1, Math.min(1, this._upperDir.dot(this._lowerDir)));
    const elbowAngle = Math.acos(elbowDot);
    const signedElbowY = side === 'left' ? -elbowAngle : elbowAngle;
    this._euler.set(0, signedElbowY, 0, 'YXZ');
    this._qLowerLocal.setFromEuler(this._euler);
    lower.quaternion.slerp(this._qLowerLocal, blend);

    if (hand) {
      this._euler.set(legacy ? -wristRoll : wristRoll, 0, 0, 'YXZ');
      this._qHandLocal.setFromEuler(this._euler);
      hand.quaternion.slerp(this._qHandLocal, blend);
    }
  }

  private applyFingers(side: 'left' | 'right', curl: number, blend: number, extended = 0): void {
    const c = Math.max(0, Math.min(1, curl));
    const sign = side === 'left' ? 1 : -1;
    // In VRM normalized T-pose (+X left, -X right), fingers curl downward (-Y) via Z rotation!
    const proxZ = -sign * c * 1.12;
    const midZ = -sign * c * 1.24;
    const list = side === 'left' ? LEFT_FINGER_BONES : RIGHT_FINGER_BONES;
    for (const bone of list) {
      const node = this.bones.get(bone);
      if (!node) continue;
      if ((extended >= 1 && bone.includes('Index')) || (extended === 2 && bone.includes('Middle'))) {
        this._euler.set(0, 0, 0, 'YXZ');
      } else if (bone.includes('Thumb')) {
        this._euler.set(0.35 * c * sign, -0.45 * c * sign, -sign * c * 0.45, 'YXZ');
      } else if (bone.includes('Proximal')) {
        this._euler.set(0, 0, proxZ, 'YXZ');
      } else {
        this._euler.set(0, 0, midZ, 'YXZ');
      }
      this._qTarget.setFromEuler(this._euler);
      this._qTarget.x *= this.facing;
      this._qTarget.z *= this.facing;
      node.quaternion.slerp(this._qTarget, blend);
    }
  }

  // The clip and the camera need independent filters. Mixing guard into
  // the camera target every frame prevents the hand reaching its target.
  private readonly cameraTargets = {
    left: new THREE.Vector3(0.16, 0.44, 0.44),
    right: new THREE.Vector3(-0.17, 0.42, 0.34),
  };
  /** Keep a boxing guard over the relaxed base clip without suppressing its footwork. */
  public applyIdleGuard(weight: number): void {
    if (weight <= 0) return;
    this.solveArmIK('left', this._filteredLeftTarget, [0.28, -0.6, 0.08], 0.15, weight);
    this.solveArmIK('right', this._filteredRightTarget, [-0.28, -0.6, 0.08], -0.15, weight);
  }

  private readonly cameraWeights = { left: 0, right: 0 };
  private readonly markerHandControls = { left:new MarkerHandControl(), right:new MarkerHandControl() };
  private readonly markerWristOffsets = { left:new THREE.Quaternion(), right:new THREE.Quaternion() };
  private readonly markerWristIds: {left:string|undefined;right:string|undefined} = {left:undefined,right:undefined};
  private readonly markerWristAligned = {left:false,right:false};
  private readonly markerWorldQuaternion = new THREE.Quaternion();
  private readonly markerParentWorldQuaternion = new THREE.Quaternion();
  private readonly markerLocalQuaternion = new THREE.Quaternion();
  private readonly markerCurrentHandWorldQuaternion = new THREE.Quaternion();
  private readonly markerBaseTarget:[number,number,number]=[0,0,0];

  private readonly techniqueTarget = new THREE.Vector3();
  private readonly techniquePole: [number, number, number] = [0, 0, 0];

  public applyStrikePath(side: 'left' | 'right', path: import('./input/handIntent.ts').StrikePath, progress: number): void {
    // Preserve the clip's shoulder and torso timing. Bias only the committed
    // arm toward the measured gesture arc, peaking at the simulation contact.
    const sign = side === 'left' ? 1 : -1;
    const t = Math.min(1, Math.max(0, progress));
    const weight = Math.min(1, t / 0.26, (1 - t) / 0.48);
    const arc = Math.tanh((t - 0.33) * 6);
    const hook = path === 'hook';
    const rise = path === 'uppercut' ? 1 : path === 'chop' || path === 'hammer' ? -1 : 0;
    this.techniqueTarget.set(sign * (hook ? 0.16 - 0.24 * arc : 0.1), 0.5 + rise * 0.24 * arc, hook ? 0.49 : 0.7);
    this.techniquePole[0] = sign * (hook ? 0.85 : 0.36);
    this.techniquePole[1] = hook ? 0.08 : -0.48;
    this.techniquePole[2] = 0.16;
    this.solveArmIK(side, this.techniqueTarget, this.techniquePole, sign * (hook ? 0.78 : 0.12), weight);
    this.applyFingers(side, path === 'chop' ? 0.07 : 0.93, weight, path === 'fang' ? 2 : 0);
  }

  public applyTrackedHands(
    dt: number,
    animState: FighterAnimState,
    progress: number,
    moveSpeed: number,
    trackedHands?: TrackedHands | null,
  ): void {
    if (!trackedHands?.left?.valid && !trackedHands?.right?.valid &&
        !this.cameraWeights.left && !this.cameraWeights.right) return;
    const spec = this.evaluatePose(animState, Math.max(0, Math.min(1, progress)), this.time);
    const blend = 1 - Math.exp(-18 * Math.min(dt, 0.05));
    for (const side of ['left', 'right'] as const) {
      const hand = trackedHands?.[side];
      const target = this.cameraTargets[side];
      const confidence = hand?.valid ? Math.max(0, Math.min(1, hand.confidence)) : 0;
      const weight = this.cameraWeights[side] += (confidence - this.cameraWeights[side]) * blend;
      const left = side === 'left';
      const fallback = left ? spec.leftTarget : spec.rightTarget;
      const markerPose=hand?.marker?.pose;
      const markerId=hand?.marker?.weaponId;
      const mapped=hand?.valid?trackedHandToVrmTarget(side,hand):null;
      const baseTarget=mapped??{x:fallback[0],y:fallback[1],z:fallback[2]};
      this.markerBaseTarget[0]=baseTarget.x;this.markerBaseTarget[1]=baseTarget.y;this.markerBaseTarget[2]=baseTarget.z;
      if(this.markerWristIds[side]!==markerId){this.markerHandControls[side].reset();this.markerWristAligned[side]=false;this.markerWristIds[side]=markerId;}
      if (weight < 0.001) {
        this.cameraWeights[side] = 0;
        this.markerHandControls[side].reset();this.markerWristAligned[side]=false;
        target.set(...fallback);
        continue;
      }
      let markerTarget:readonly number[]|null=null;
      let markerReady=false;
      if(hand?.valid && markerPose?.rigPosition && markerPose.reprojectionErrorPx<=3 && markerPose.ageMs<=260){
        const predictionUsable=markerPose.held && (markerPose.predictionMs??0)>0;
        const markerControl=this.markerHandControls[side].update(!markerPose.held||predictionUsable?markerPose.rigPosition:null,this.markerBaseTarget,this.time*1000);
        markerTarget=markerControl.target;markerReady=markerControl.ready;
      }else{
        const markerControl=this.markerHandControls[side].update(null,this.markerBaseTarget,this.time*1000);
        markerTarget=markerControl.target;markerReady=markerControl.ready;
        if(!markerControl.ready)this.markerWristAligned[side]=false;
      }
      if (hand?.valid) {
        target.lerp(markerTarget?this._vTmpA.set(markerTarget[0],markerTarget[1],markerTarget[2]):this._vTmpA.set(mapped!.x,mapped!.y,mapped!.z), blend);
      } else {
        target.lerp(this._vTmpA.set(...fallback), blend);
      }
      // A committed strike owns its striking limb around contact. The
      // opposite hand can still track a guard or a follow-up in real time.
      const committed = animState === (left ? 'left_punch' : 'right_punch') ||
        animState === 'heavy_strike' || animState.startsWith('finisher') || animState === 'special';
      const influence = committed ? weight * Math.max(0, 1 - Math.sin(Math.PI * progress) * 1.55) : weight;
      this.solveArmIK(side, target, left ? spec.leftPole : spec.rightPole,
        left ? spec.leftWristRoll : spec.rightWristRoll, influence);
      if(hand?.valid && markerReady && markerPose?.worldQuaternion && markerPose.rigPosition && markerPose.reprojectionErrorPx<=3 && markerPose.ageMs<=260){
        const wrist=this.bones.get(left?'leftHand':'rightHand');
        if(wrist?.parent){
          this.markerWorldQuaternion.set(...markerPose.worldQuaternion);
          if(!this.markerWristAligned[side] && !markerPose.held){
            wrist.getWorldQuaternion(this.markerCurrentHandWorldQuaternion);
            this.markerWristOffsets[side].copy(this.markerWorldQuaternion).invert().multiply(this.markerCurrentHandWorldQuaternion);
            this.markerWristAligned[side]=true;
          }
          if(this.markerWristAligned[side]){
            wrist.parent.getWorldQuaternion(this.markerParentWorldQuaternion);
            this.markerLocalQuaternion.copy(this.markerParentWorldQuaternion).invert().multiply(this.markerWorldQuaternion).multiply(this.markerWristOffsets[side]);
            wrist.quaternion.slerp(this.markerLocalQuaternion,weight*blend);
          }
        }
      }
      if (hand?.valid) {
        this.applyFingers(side, hand.pose === 'palm' ? 0.08 : hand.pose === 'neutral' ? 0.45 : 0.92, weight,
          hand.pose === 'point' ? 1 : hand.pose === 'two_fingers' ? 2 : 0);
      }
    }
  }

  public dispose(): void {
    this.markerHandControls.left.reset();this.markerHandControls.right.reset();
    this.bones.clear();
  }
}

/**
 * Retargets an external glTF/Three.js skeletal AnimationClip onto a loaded VRM's
 * normalized humanoid rig by matching standard Mixamo / glTF / VRM bone naming patterns.
 */
/** Reject partial full-body clips so the procedural pose can take over. */
export function hasCompleteLimbTracks(clip: THREE.AnimationClip, vrm: VRM): boolean {
  if (!Number.isFinite(clip.duration) || clip.duration <= 0) return false;
  const tracks = new Map(clip.tracks.map(track => [track.name, track]));
  for (const side of ['left', 'right'] as const) {
    for (const joint of ['UpperArm', 'LowerArm', 'UpperLeg', 'LowerLeg'] as const) {
      const node = vrm.humanoid.getNormalizedBoneNode(`${side}${joint}`);
      const track = node && tracks.get(node.name + '.quaternion');
      if (!(track instanceof THREE.QuaternionKeyframeTrack) || track.times.length < 2 ||
          !track.times.every(Number.isFinite) || !track.values.every(Number.isFinite)) return false;
    }
  }
  return true;
}

export function retargetAnimationClipToVrm(
  clip: THREE.AnimationClip,
  vrm: VRM,
  options: {
    sourceRig?: THREE.Object3D;
    mirror?: boolean;
    sourceRestQuaternions?: ReadonlyMap<string, THREE.Quaternion>;
    includeBones?: ReadonlySet<VRMHumanBoneName>;
  } = {},
): THREE.AnimationClip {
  const tracks: THREE.KeyframeTrack[] = [];
  const aliases = new Map<string, VRMHumanBoneName>();
  for (const bone of CORE_BONES) aliases.set(bone.toLowerCase(), bone);
  aliases.set('pelvis', 'hips');
  aliases.set('spine1', 'chest');
  aliases.set('spine2', 'upperChest');
  for (const side of ['left', 'right'] as const) {
    aliases.set(side + 'arm', `${side}UpperArm`);
    aliases.set(side + 'forearm', `${side}LowerArm`);
    aliases.set(side + 'upleg', `${side}UpperLeg`);
    aliases.set(side + 'leg', `${side}LowerLeg`);
    aliases.set(side + 'thigh', `${side}UpperLeg`);
    aliases.set(side + 'calf', `${side}LowerLeg`);
    aliases.set(side + 'shin', `${side}LowerLeg`);
    aliases.set(side + 'clavicle', `${side}Shoulder`);
  }
  const bound = new Set<VRMHumanBoneName>();

  for (const track of clip.tracks) {
    const dot = track.name.indexOf('.');
    if (dot < 0) continue;
    const rawBone = track.name.slice(0, dot);
    const prop = track.name.slice(dot + 1);
    // Root translation is deliberately omitted: authoritative game movement
    // owns root motion, while the imported clip supplies skeletal locomotion.
    if (prop !== 'quaternion') continue;

    // Match complete joint names. Control bones, fingers and end sites
    // must never compete for the wrist, elbow or head binding.
    const numberedSpine = /^spine_0([123])$/i.exec(rawBone);
    let key = rawBone.toLowerCase().replace(/^mixamorig\d*:?/, '')
      .replace(/_\d+$/, '').replace(/^(.*)[_-](left|right|l|r)$/, (_, bone, side) =>
        (side.startsWith('l') ? 'left' : 'right') + bone).replace(/[_-]/g, '');
    if (options.mirror) key = key.replace(/^(left|right)/, side => side === 'left' ? 'right' : 'left');
    const mapped = numberedSpine
      ? (['spine', 'chest', 'upperChest'] as const)[Number(numberedSpine[1]) - 1]
      : aliases.get(key);
    if (!mapped || bound.has(mapped)) continue;
    bound.add(mapped);

    const normNode = vrm.humanoid.getNormalizedBoneNode(mapped);
    if (!normNode) continue;
    if (options.includeBones && !options.includeBones.has(mapped)) continue;

    const sourceNode = options.sourceRig?.getObjectByName(rawBone);
    const sourceRest = options.sourceRestQuaternions?.get(rawBone) ?? sourceNode?.quaternion;
    if (track instanceof THREE.QuaternionKeyframeTrack && sourceRest) {
      // Express the local rotation change in the source rest-world basis.
      // Normalized VRM bones rest at identity, even if the avatar is already
      // moving when this asynchronous clip finishes loading.
      const parentRest = new THREE.Quaternion();
      sourceNode?.parent?.getWorldQuaternion(parentRest);
      const inverseWorldRest = parentRest.clone().multiply(sourceRest).invert();
      // Shoulders are optional in VRM. Fold a source clavicle's motion into
      // the upper arm when the destination has no corresponding bone.
      const shoulderName = mapped === 'leftUpperArm' ? 'leftShoulder' :
        mapped === 'rightUpperArm' ? 'rightShoulder' : null;
      const sourceShoulder = shoulderName && !vrm.humanoid.getNormalizedBoneNode(shoulderName)
        && sourceNode?.parent && /shoulder|clavicle/i.test(sourceNode.parent.name) ? sourceNode.parent : null;
      const shoulderTrack = sourceShoulder
        ? clip.tracks.find(t => t.name === sourceShoulder.name + '.quaternion') : null;
      const shoulderParentRest = new THREE.Quaternion();
      sourceShoulder?.parent?.getWorldQuaternion(shoulderParentRest);
      const shoulderInverseRest = sourceShoulder
        ? shoulderParentRest.clone().multiply(sourceShoulder.quaternion).invert() : null;
      const shoulderInterpolant = shoulderTrack instanceof THREE.QuaternionKeyframeTrack
        ? shoulderTrack.InterpolantFactoryMethodLinear() : null;
      const shoulderSample = new THREE.Quaternion();
      const values = new Float32Array(track.values.length);
      const sample = new THREE.Quaternion();
      for (let offset = 0; offset < track.values.length; offset += 4) {
        sample.fromArray(track.values, offset);
        sample.premultiply(parentRest).multiply(inverseWorldRest).normalize();
        if (shoulderInterpolant && shoulderInverseRest) {
          const time = track.times[offset / 4];
          shoulderSample.fromArray(shoulderInterpolant.evaluate(time))
            .premultiply(shoulderParentRest).multiply(shoulderInverseRest).normalize();
          sample.premultiply(shoulderSample);
        }
        if (vrm.meta?.metaVersion === '0') {
          sample.x = -sample.x;
          sample.z = -sample.z;
        }
        if (options.mirror) {
          sample.y = -sample.y;
          sample.z = -sample.z;
        }
        sample.toArray(values, offset);
      }
      tracks.push(new THREE.QuaternionKeyframeTrack(`${normNode.name}.${prop}`, track.times, values));
    } else {
      const cloned = track.clone();
      cloned.name = `${normNode.name}.${prop}`;
      tracks.push(cloned);
    }
  }

  return new THREE.AnimationClip(`${clip.name}_vrm`, clip.duration, tracks);
}
