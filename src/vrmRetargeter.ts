import type { Footwork } from './game/footwork.ts';
import { LicensedLegMotion, LICENSED_MOTION_BETA, MOTION_LEGS, allowsLegMotion, motionSpeed } from './game/locomotion.ts';
import { sampleKickPose } from './game/kickPose.ts';
import * as THREE from 'three';
import {
  VRM,
  VRMExpressionPresetName,
  VRMHumanBoneName,
  VRMRequiredHumanBoneName,
} from '@pixiv/three-vrm';
import type { FighterAnimState } from './fighterRig.ts';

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
  'rightUpperLeg',
  'rightLowerLeg',
  'rightFoot',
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
  private readonly bones = new Map<VRMHumanBoneName, THREE.Object3D>();
  private readonly restHipsPos = new THREE.Vector3();
  private readonly upperArmLen = { left: 0.27, right: 0.27 };
  private readonly lowerArmLen = { left: 0.24, right: 0.24 };
  // Normalized bones retain the source model's rest axes. Rotating a VRM 0
  // scene to face forward does not flip its local bone axes.
  private readonly armAxisSign = { left: 1, right: -1 };
  private readonly authoredToScene = new THREE.Quaternion();
  private readonly baseShoulderOffset = {
    left: new THREE.Vector3(0.18, 0.44, 0.02),
    right: new THREE.Vector3(-0.18, 0.44, 0.02),
  };
  private hipsHeight = 0.92;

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
  private readonly licensedMotion = new LicensedLegMotion();
  private readonly motionTarget = new THREE.Quaternion();
  private readonly motionEnabled: boolean;
  private motionWeight = 0;

  constructor(vrm: VRM, motionEnabled = LICENSED_MOTION_BETA) {
    this.motionEnabled = motionEnabled;
    this.vrm = vrm;
    vrm.humanoid.autoUpdateHumanBones = true;
    vrm.humanoid.resetNormalizedPose();
    vrm.scene.updateMatrixWorld(true);
    // VRM0 is rotated at the scene root to face +Z; authored targets
    // and elbow poles must be converted back to the model's local space.
    if (vrm.meta.metaVersion === '0') {
      this.authoredToScene.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);
    }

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

  /** Prepare the authored guard before the avatar becomes visible. Use the
   * same bounded update path as normal animation, not an invented rest pose. */
  public primeIdlePose(): void {
    for (let i = 0; i < 12; i++) this.update(1 / 30, 'idle', 0, 0);
    this.vrm.scene.updateMatrixWorld(true);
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
    if (Math.abs(la.position.x) > 0.02) this.armAxisSign[side] = Math.sign(la.position.x);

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
    replayTime?: number,
    footwork?: Readonly<Footwork>,
  ): void {
    this.time += dt;
    const t = this.time;
    const p = Math.max(0, Math.min(1, progress));
    // Keep a little more lead-in on pose changes. The previous near-instant
    // response made fists snap between targets and exposed small IK differences
    // between VRM rigs as visible elbow pops.
    // Authored strikes already have continuous acceleration/recovery curves.
    // Filtering their target AND the IK bones made brief strikes lag behind
    // their combat timing, particularly on low frame-rate devices.
    const striking = animState === 'left_punch' || animState === 'right_punch' ||
      animState === 'heavy_kick' || animState === 'heavy_strike' || animState.startsWith('finisher');
    const blend = 1 - Math.exp(-(striking ? 25 : 10.5) * Math.min(dt, striking ? .05 : 1 / 30));

    const spec = this.evaluatePose(animState, p, t, moveSpeed);

    // 1. Hips & Spine chain
    const hips = this.bones.get('hips');
    if (hips) {
      this._hipsPos.set(
        this.restHipsPos.x + spec.hipsOffset[0],
        this.restHipsPos.y + spec.hipsOffset[1],
        this.restHipsPos.z + spec.hipsOffset[2],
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

    // 2. Presentation-only legs. The beta cannot touch hips, arms,
    // attached spell origins, collision, root motion or game timing.
    const motionRigReady = this.motionEnabled && MOTION_LEGS.every(bone => this.bones.has(bone));
    const directionAware = motionRigReady && footwork !== undefined &&
      (allowsLegMotion(animState) || animState === 'idle');
    const useMotion = motionRigReady && (directionAware
      ? Number.isFinite(footwork!.strength) && footwork!.strength>0
      : allowsLegMotion(animState));
    const replaySample = replayTime !== undefined && Number.isFinite(replayTime);
    const weightTarget = useMotion ? .60 + .18 * motionSpeed(directionAware?footwork!.strength:moveSpeed) : 0;
    this.motionWeight = useMotion
      ? replaySample ? weightTarget : THREE.MathUtils.lerp(this.motionWeight, weightTarget, blend)
      : 0; // attacks/guards/KO immediately target the original authored pose
    const motionTime = replaySample ? replayTime! : t;
    this.slerpLeg(0, spec.leftLegRot[0], spec.leftLegRot[1], spec.leftLegRot[2], blend, motionTime, directionAware?footwork!.strength:moveSpeed, replaySample, directionAware?footwork:undefined);
    this.slerpLeg(1, spec.leftKneeBend, 0, 0, blend, motionTime, directionAware?footwork!.strength:moveSpeed, replaySample, directionAware?footwork:undefined);
    this.slerpLeg(2, -(spec.leftLegRot[0] + spec.leftKneeBend) * .68, 0, 0, blend, motionTime, directionAware?footwork!.strength:moveSpeed, replaySample, directionAware?footwork:undefined);
    this.slerpLeg(3, spec.rightLegRot[0], spec.rightLegRot[1], spec.rightLegRot[2], blend, motionTime, directionAware?footwork!.strength:moveSpeed, replaySample, directionAware?footwork:undefined);
    this.slerpLeg(4, spec.rightKneeBend, 0, 0, blend, motionTime, directionAware?footwork!.strength:moveSpeed, replaySample, directionAware?footwork:undefined);
    this.slerpLeg(5, -(spec.rightLegRot[0] + spec.rightKneeBend) * .68, 0, 0, blend, motionTime, directionAware?footwork!.strength:moveSpeed, replaySample, directionAware?footwork:undefined);

    // Update the normalized humanoid hierarchy for IK without traversing
    // all skinned meshes and accessories. VRM's raw-bone transfer, spring
    // manager and renderer still update their own required transforms.
    this.vrm.humanoid.normalizedHumanBonesRoot.updateWorldMatrix(true, true);

    // 3. Analytical 2-Bone Arm IK in VRM Normalized Space
    this._leftTarget.set(...spec.leftTarget);
    this._rightTarget.set(...spec.rightTarget);
    // Smooth strike targets once, in the bone solver, not twice.
    if (striking) {
      this._filteredLeftTarget.copy(this._leftTarget);
      this._filteredRightTarget.copy(this._rightTarget);
    } else {
      this._filteredLeftTarget.lerp(this._leftTarget, blend);
      this._filteredRightTarget.lerp(this._rightTarget, blend);
    }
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

    this.vrm.update(dt);
  }

  private evaluatePose(
    animState: FighterAnimState,
    p: number,
    t: number,
    moveSpeed: number,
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
      leftTarget: [0.16, 0.44 + breath * 0.02, 0.44],
      rightTarget: [-0.17, 0.42 - breath * 0.02, 0.34],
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
      case 'idle': {
        if (moveSpeed > 0.2) {
          const w = Math.sin(t * 10);
          spec.leftLegRot = [w * 0.44, 0.04, 0.05];
          spec.rightLegRot = [-w * 0.44, -0.04, -0.05];
          spec.leftKneeBend = Math.max(0.14, -w * 0.38);
          spec.rightKneeBend = Math.max(0.14, w * 0.38);
          spec.hipsOffset[1] += Math.abs(w) * 0.032;
          spec.spineRot[1] = w * 0.14;
        }
        break;
      }
      case 'walk': {
        const w = Math.sin(t * 11);
        spec.leftLegRot = [w * 0.54, 0.04, 0.05];
        spec.rightLegRot = [-w * 0.54, -0.04, -0.05];
        spec.leftKneeBend = Math.max(0.16, -w * 0.44);
        spec.rightKneeBend = Math.max(0.16, w * 0.44);
        spec.hipsOffset[1] = Math.abs(w) * 0.04;
        spec.spineRot = [0.16, w * 0.16, 0];
        spec.leftTarget[2] += -w * 0.08;
        spec.rightTarget[2] += w * 0.08;
        break;
      }
      case 'left_punch': {
        const ext = Math.sin(p * Math.PI);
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
        const ext = Math.sin(p * Math.PI);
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
      case 'heavy_kick': {
        const { lift, accent } = sampleKickPose(p);
        spec.hipsOffset = [0, bob + 0.04 * lift, 0.1 * accent];
        spec.hipsRot = [0.04 - 0.22 * lift, -0.22 + 0.48 * accent, 0];
        spec.spineRot = [-0.18 * lift, 0.16 * accent, 0];
        spec.chestRot = [-0.1 * lift, 0.1 * accent, 0];
        spec.headRot = [0.04 * lift, -0.12 * accent, 0];
        // VRM0 scene roots turn 180° into the game’s +Z facing convention.
        // The authored forward leg swing must be transformed correspondingly.
        const forwardSign = this.vrm.meta.metaVersion === '0' ? -1 : 1;
        spec.rightLegRot = [(0.22 - 1.46 * lift - 0.24 * accent)*forwardSign, -0.06, -0.06];
        spec.rightKneeBend = (0.24 + 1.06 * lift * (1 - accent))*forwardSign;
        spec.leftLegRot = [-0.2 + 0.1 * lift, 0.06, 0.06];
        spec.leftKneeBend = 0.32 + 0.16 * lift;
        spec.exprAngry = 0.12 + 0.7 * accent;
        break;
      }
      case 'heavy_strike': {
        const ext = Math.sin(p * Math.PI);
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
        break;
      }
    }

    return spec;
  }

  private slerpLeg(
    index: number, rx: number, ry: number, rz: number, blend: number,
    time: number, speed: number, replaySample: boolean, footwork?:Readonly<Footwork>,
  ): void {
    const bone = MOTION_LEGS[index];
    if (this.motionWeight <= 0 && footwork === undefined) {
      this.slerpBone(bone, rx, ry, rz, blend);
      return;
    }
    const node = this.bones.get(bone);
    if (!node) return;
    // Direction-aware walking blends from a stable combat stance instead
    // of the forward sine-wave baseline. A blocked or stationary fighter
    // keeps these guard legs even if walk input is held.
    if (footwork !== undefined) {
      const left=index<3,part=index%3;
      const hip=left?-.2:.22,knee=left?.32:.24;
      rx=part===0?hip:part===1?knee:-(hip+knee)*.68;
      ry=part===0?(left?.06:-.06):0;
      rz=part===0?(left?.06:-.06):0;
    }
    // For replay seeks, derive this leg's procedural baseline from the same
    // requested timestamp, not the free-running render clock.
    if (replaySample && footwork === undefined) {
      const w = Math.sin(time * 11);
      const left = index < 3;
      const stride = (left ? w : -w) * .54;
      const knee = Math.max(.16, (left ? -w : w) * .44);
      const part = index % 3;
      rx = part === 0 ? stride : part === 1 ? knee : -(stride + knee) * .68;
      ry = part === 0 ? (left ? .04 : -.04) : 0;
      rz = part === 0 ? (left ? .05 : -.05) : 0;
    }
    this._qTarget.setFromEuler(this._euler.set(rx, ry, rz, 'YXZ'));
    if (this.motionWeight>0 && this.licensedMotion.sample(index,time,speed,this.motionTarget,footwork)) {
      this._qTarget.slerp(this.motionTarget,this.motionWeight);
    }
    if (replaySample) node.quaternion.copy(this._qTarget);
    else node.quaternion.slerp(this._qTarget, blend);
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
    this._euler.set(rx, ry, rz, 'YXZ');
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

    this._wristTarget.copy(targetFromHips).applyQuaternion(this.authoredToScene).add(this._vTmpA);
    const axisSign = this.armAxisSign[side];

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
    this._poleDir.set(poleHint[0], poleHint[1], poleHint[2]).applyQuaternion(this.authoredToScene).normalize();
    const dotPole = this._poleDir.dot(this._vTmpB);
    this._poleDir.addScaledVector(this._vTmpB, -dotPole);
    if (this._poleDir.lengthSq() < 1e-5) {
      this._poleDir.set(side === 'left' ? 0.6 : -0.6, -0.8, 0).applyQuaternion(this.authoredToScene).normalize();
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

    // Build a frame around the actual rest-axis sign, not the anatomical
    // label. In the restored Ao VRM0 files left extends along -X and right
    // along +X; the opposite assumption folded arms away from their targets.
    this._axisX.copy(this._upperDir).multiplyScalar(axisSign);
    this._axisY.copy(this._bendNormal).multiplyScalar(-axisSign);
    this._axisZ.crossVectors(this._axisX, this._axisY).normalize();
    this._axisY.crossVectors(this._axisZ, this._axisX).normalize();

    this._basisMat.makeBasis(this._axisX, this._axisY, this._axisZ);
    this._qUpperWorld.setFromRotationMatrix(this._basisMat);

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
    const signedElbowY = -axisSign * elbowAngle;
    this._euler.set(0, signedElbowY, 0, 'YXZ');
    this._qLowerLocal.setFromEuler(this._euler);
    lower.quaternion.slerp(this._qLowerLocal, blend);

    if (hand) {
      this._euler.set(wristRoll * axisSign * (side === 'left' ? 1 : -1), 0, 0, 'YXZ');
      this._qHandLocal.setFromEuler(this._euler);
      hand.quaternion.slerp(this._qHandLocal, blend);
    }
  }

  private applyFingers(side: 'left' | 'right', curl: number, blend: number): void {
    const c = Math.max(0, Math.min(1, curl));
    const sign = this.armAxisSign[side];
    // Curl toward the palm side (-Y) using the measured rest axis.
    const proxZ = -sign * c * 1.12;
    const midZ = -sign * c * 1.24;
    const list = side === 'left' ? LEFT_FINGER_BONES : RIGHT_FINGER_BONES;
    for (const bone of list) {
      const node = this.bones.get(bone);
      if (!node) continue;
      if (bone.includes('Thumb')) {
        this._euler.set(0.35 * c * sign, -0.45 * c * sign, -sign * c * 0.45, 'YXZ');
      } else if (bone.includes('Proximal')) {
        this._euler.set(0, 0, proxZ, 'YXZ');
      } else {
        this._euler.set(0, 0, midZ, 'YXZ');
      }
      this._qTarget.setFromEuler(this._euler);
      node.quaternion.slerp(this._qTarget, blend);
    }
  }

  public dispose(): void {
    this.bones.clear();
  }
}

/**
 * Retargets an external glTF/Three.js skeletal AnimationClip onto a loaded VRM's
 * normalized humanoid rig by matching standard Mixamo / glTF / VRM bone naming patterns.
 */
export function retargetAnimationClipToVrm(
  clip: THREE.AnimationClip,
  vrm: VRM,
): THREE.AnimationClip {
  const tracks: THREE.KeyframeTrack[] = [];
  const aliasMap: Array<[RegExp, VRMHumanBoneName]> = [
    [/hips|pelvis/i, 'hips'],
    [/spine2|upperchest/i, 'upperChest'],
    [/spine1|chest/i, 'chest'],
    [/spine/i, 'spine'],
    [/neck/i, 'neck'],
    [/head/i, 'head'],
    [/left.*shoulder|shoulder.*l|clavicle.*l/i, 'leftShoulder'],
    [/left.*(upperarm|arm)|upperarm.*l/i, 'leftUpperArm'],
    [/left.*(forearm|lowerarm)|forearm.*l/i, 'leftLowerArm'],
    [/left.*hand|hand.*l/i, 'leftHand'],
    [/right.*shoulder|shoulder.*r|clavicle.*r/i, 'rightShoulder'],
    [/right.*(upperarm|arm)|upperarm.*r/i, 'rightUpperArm'],
    [/right.*(forearm|lowerarm)|forearm.*r/i, 'rightLowerArm'],
    [/right.*hand|hand.*r/i, 'rightHand'],
    [/left.*(upleg|thigh|upperleg)|thigh.*l/i, 'leftUpperLeg'],
    [/left.*(leg|shin|calf|lowerleg)|calf.*l/i, 'leftLowerLeg'],
    [/left.*foot|foot.*l/i, 'leftFoot'],
    [/right.*(upleg|thigh|upperleg)|thigh.*r/i, 'rightUpperLeg'],
    [/right.*(leg|shin|calf|lowerleg)|calf.*r/i, 'rightLowerLeg'],
    [/right.*foot|foot.*r/i, 'rightFoot'],
  ];

  for (const track of clip.tracks) {
    const dot = track.name.indexOf('.');
    if (dot < 0) continue;
    const rawBone = track.name.slice(0, dot);
    const prop = track.name.slice(dot + 1);
    if (prop !== 'quaternion' && !(prop === 'position' && /hips|pelvis/i.test(rawBone))) {
      continue;
    }

    let mapped: VRMHumanBoneName | null = null;
    for (const [pattern, targetName] of aliasMap) {
      if (pattern.test(rawBone)) {
        mapped = targetName;
        break;
      }
    }
    if (!mapped) continue;

    const normNode = vrm.humanoid.getNormalizedBoneNode(mapped);
    if (!normNode) continue;
    const cloned = track.clone();
    cloned.name = `${normNode.name}.${prop}`;
    tracks.push(cloned);
  }

  return new THREE.AnimationClip(`${clip.name}_vrm`, clip.duration, tracks);
}
