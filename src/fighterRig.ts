import { LocomotionCycle } from './game/locomotionCycle.ts';
import { placeFootContact } from './game/footContact.ts';
import type { StrikePath } from './input/handIntent.ts';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import type { GamePackId } from './platform/gamePack.ts';
import { ArenaId, FighterPalette, FighterStyleId, MoveType } from './types.ts';
import type { TrackedHands } from './types.ts';
import { chooseStageWeapon, WEAPONS, WeaponId, type WeaponDefinition } from './platform/weaponRegistry.ts';
import { ProceduralTextureSet } from './textures.ts';
import { VrmAvatarController, VrmAvatarInfo } from './vrmAvatar.ts';

function dampAngle(current: number, target: number, blend: number): number {
  let delta = (target - current) % (Math.PI * 2);
  if (delta > Math.PI) delta -= Math.PI * 2;
  if (delta < -Math.PI) delta += Math.PI * 2;
  return current + delta * blend;
}

export type FighterAnimState =
  | 'idle'
  | 'walk'
  | 'left_punch'
  | 'right_punch'
  | 'heavy_strike'
  | 'kick'
  | 'finisher'
  | 'finisher_tempest'
  | 'finisher_solar'
  | 'finisher_seismic'
  | 'block'
  | 'strong_guard'
  | 'parry'
  | 'dodge_left'
  | 'dodge_right'
  | 'special'
  | 'telegraph'
  | 'hit'
  | 'guard_break'
  | 'get_up'
  | 'ko'
  | 'victory';

/** Convert the two differently oriented asset pivots to the same wrist frame. */
export function swordAtGrip(scene: THREE.Group, definition: WeaponDefinition, side: 'left' | 'right'): THREE.Group {
  const model = scene.clone(true);
  const scale = definition.modelScale * (side === 'left' ? 0.82 : 1);
  model.scale.setScalar(scale);
  model.rotation.set(definition.modelPitch, 0, 0);
  model.position.set(...definition.modelGrip).multiplyScalar(-scale).applyQuaternion(model.quaternion);
  model.traverse(obj => {
    if (!(obj instanceof THREE.Mesh)) return;
    // Soulsucker includes two ground circles for its original turntable.
    if (obj.name.startsWith('vfx_circle')) {
      obj.visible = false;
      return;
    }
    obj.castShadow = true;
    obj.receiveShadow = true;
  });
  return model;
}

export class FighterRig {
  private static readonly weaponModelPromises = new Map<WeaponId, Promise<GLTF>>();
  public readonly root = new THREE.Group();
  private identityLabel?: THREE.Sprite;
  private identityKey = '';

  public setIdentityLabel(text: string, team: string): void {
    const key = text ? team + ':' + text : '';
    if (key === this.identityKey) return;
    this.identityKey = key;
    if (this.identityLabel) {
      this.root.remove(this.identityLabel);
      this.identityLabel.material.map?.dispose();
      this.identityLabel.material.dispose();
      this.identityLabel = undefined;
    }
    if (!text) return;
    const canvas = document.createElement('canvas');
    canvas.width = 384; canvas.height = 72;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#101729ed'; ctx.fillRect(0, 0, 384, 72);
    ctx.fillStyle = team === 'red' ? '#ff8e82' : '#9bd5ff';
    ctx.fillRect(0, 0, 8, 72);
    ctx.font = 'bold 26px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(text.slice(0, 32), 192, 36, 360);
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, depthTest: true, depthWrite: false, transparent: true }));
    sprite.position.set(0, 2.35, 0);
    sprite.scale.set(1.75, .33, 1);
    this.root.add(sprite); this.identityLabel = sprite;
  }
  private readonly body = new THREE.Group();
  private readonly torso = new THREE.Group();
  private readonly head = new THREE.Group();
  private readonly leftShoulder = new THREE.Group();
  private readonly leftElbow = new THREE.Group();
  private readonly rightShoulder = new THREE.Group();
  private readonly rightElbow = new THREE.Group();
  private readonly leftHip = new THREE.Group();
  private readonly rightHip = new THREE.Group();
  private readonly leftKnee = new THREE.Group();
  private readonly rightKnee = new THREE.Group();
  private readonly leftAnkle = new THREE.Group();
  private readonly rightAnkle = new THREE.Group();
  private readonly proceduralLegs = [
    [this.leftHip, this.leftKnee, this.leftAnkle], [this.rightHip, this.rightKnee, this.rightAnkle],
  ] as const;
  private readonly ankleRotation = new THREE.Quaternion();
  private proceduralGroundOffset = 0;
  private readonly auraRing: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  private readonly shieldMesh: THREE.Mesh<THREE.SphereGeometry, THREE.MeshPhysicalMaterial>;
  private readonly footPosition = new THREE.Vector3();
  private readonly toePosition = new THREE.Vector3();
  private readonly markerPoseWorldPosition = new THREE.Vector3();
  private readonly markerPoseRigPosition = new THREE.Vector3();
  private readonly markerCameraWorldPosition = new THREE.Vector3();
  private readonly markerCameraWorldQuaternion = new THREE.Quaternion();
  private readonly markerPoseWorldQuaternion = new THREE.Quaternion();
  private readonly contacts: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>[] = [];
  private readonly shadowMesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private readonly telegraphHalo: THREE.Mesh<THREE.TorusGeometry, THREE.MeshBasicMaterial>;

  private readonly giMat: THREE.MeshStandardMaterial;
  private readonly gloveMat: THREE.MeshStandardMaterial;
  private readonly trimMat: THREE.MeshStandardMaterial;

  private readonly flashMats: THREE.MeshStandardMaterial[] = [];
  private readonly baseEmissives: THREE.Color[] = [];
  private trackedHands: TrackedHands | null = null;
  private readonly ownedGeometries: THREE.BufferGeometry[] = [];
  private readonly ownedMaterials: THREE.Material[] = [];

  private hitFlash = 0;
  private readonly gait = new LocomotionCycle(Math.random() * Math.PI * 2);
  private time = Math.random() * 10;
  private animState: FighterAnimState = 'idle';
  private animProgress = 0;
  private moveSpeed = 0;
  private moveX = 0;
  private moveZ = 0;
  private strikePath?: StrikePath;
  private isBoss = false;
  private style = FighterStyleId.BOXING;

  public setFightingStyle(style: FighterStyleId): void {
    this.style = style;
    if (this.vrmAvatar) this.vrmAvatar.style = style;
  }
  private vrmAvatar: VrmAvatarController | null = null;
  private packId: GamePackId = 'hand_combat';
  private weaponId: WeaponId = 'chevalier_sword';
  private externalWeaponId: WeaponId | null = null;
  private weaponRequestGeneration = 0;
  private disposed = false;
  private readonly packPropGroups: Record<GamePackId, THREE.Group[]> = {
    hand_combat: [],
    sword_duel: [],
    wrestling_brawl: [],
    sorcery_clash: [],
  };
  private readonly sorceryOrbiters: THREE.Object3D[] = [];
  private readonly propDefaultParents: Array<{
    group: THREE.Group;
    parent: THREE.Object3D;
    side: 'left' | 'right' | 'torso';
  }> = [];
  private vrmLeftAnchor: THREE.Group | null = null;
  private vrmRightAnchor: THREE.Group | null = null;
  private vrmHipsAnchor: THREE.Group | null = null;

  constructor(
    palette: FighterPalette,
    textures: ProceduralTextureSet,
    options?: { isBoss?: boolean; scale?: number; name?: string },
  ) {
    this.isBoss = !!options?.isBoss;
    this.root.name = options?.name ?? 'Fighter';

    const giMat = new THREE.MeshStandardMaterial({
      color: palette.gi,
      roughness: 0.88,
      metalness: 0.05,
      bumpMap: textures.fabricBump,
      bumpScale: 0.015,
    });
    const trimMat = new THREE.MeshStandardMaterial({
      color: palette.trim,
      roughness: 0.55,
      metalness: 0.25,
    });
    const skinMat = new THREE.MeshStandardMaterial({
      color: palette.skin,
      roughness: 0.62,
      metalness: 0.02,
    });
    const beltMat = new THREE.MeshStandardMaterial({
      color: palette.belt,
      roughness: 0.78,
      metalness: 0.08,
    });
    const gloveMat = new THREE.MeshStandardMaterial({
      color: palette.gloves,
      roughness: 0.36,
      metalness: 0.14,
    });
    const bootMat = new THREE.MeshStandardMaterial({
      color: palette.boots,
      roughness: 0.48,
      metalness: 0.18,
    });
    const hairMat = new THREE.MeshStandardMaterial({
      color: palette.hair,
      roughness: 0.72,
      metalness: 0.05,
    });
    const metalMat = new THREE.MeshStandardMaterial({
      color: this.isBoss ? 0xd9a13b : 0xb8a37c,
      roughness: 0.24,
      metalness: 0.86,
    });
    const eyeMat = new THREE.MeshBasicMaterial({ color: palette.eyeGlow });

    this.giMat = giMat;
    this.trimMat = trimMat;
    this.gloveMat = gloveMat;

    this.ownedMaterials.push(
      giMat,
      trimMat,
      skinMat,
      beltMat,
      gloveMat,
      bootMat,
      hairMat,
      metalMat,
      eyeMat,
    );
    this.flashMats.push(giMat, trimMat, skinMat, gloveMat);
    for (const m of this.flashMats) {
      this.baseEmissives.push(m.emissive.clone());
    }

    const addPart = (
      parent: THREE.Object3D,
      geo: THREE.BufferGeometry,
      mat: THREE.Material,
      pos: [number, number, number],
      rot: [number, number, number] = [0, 0, 0],
      castShadow = true,
    ) => {
      this.ownedGeometries.push(geo);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(pos[0], pos[1], pos[2]);
      mesh.rotation.set(rot[0], rot[1], rot[2]);
      mesh.castShadow = castShadow;
      mesh.receiveShadow = true;
      parent.add(mesh);
      return mesh;
    };

    // Ground contact shadow (bottom-center pivot at y = 0)
    const shadowGeo = new THREE.PlaneGeometry(1.35, 1.35);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: textures.contactShadow,
      transparent: true,
      depthWrite: false,
      opacity: 0.72,
    });
    this.ownedGeometries.push(shadowGeo);
    this.ownedMaterials.push(shadowMat);
    this.shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
    this.shadowMesh.rotation.x = -Math.PI / 2;
    this.shadowMesh.position.y = 0.015;
    this.root.add(this.shadowMesh);
    // Small independent occlusion patches fade as each ankle leaves the floor.
    for (let i = 0; i < 2; i++) {
      const material = shadowMat.clone();
      this.ownedMaterials.push(material);
      const contact = new THREE.Mesh(shadowGeo, material);
      contact.rotation.x = -Math.PI / 2;
      contact.scale.set(0.32, 0.46, 1);
      this.contacts.push(contact);
      this.root.add(contact);
    }

    // Aura ring at feet
    const auraGeo = new THREE.RingGeometry(0.56, 0.7, 32);
    const auraMat = new THREE.MeshBasicMaterial({
      color: palette.accent,
      transparent: true,
      opacity: 0.0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.ownedGeometries.push(auraGeo);
    this.ownedMaterials.push(auraMat);
    this.auraRing = new THREE.Mesh(auraGeo, auraMat);
    this.auraRing.rotation.x = -Math.PI / 2;
    this.auraRing.position.y = 0.025;
    this.root.add(this.auraRing);

    // Main articulated body group
    this.body.position.set(0, 0, 0);
    this.root.add(this.body);

    // Hips / pelvis at y = 0.90
    this.torso.position.set(0, 0.9, 0);
    this.body.add(this.torso);

    // Pelvis sash / hakama skirt
    addPart(
      this.torso,
      new THREE.CylinderGeometry(0.24, 0.3, 0.24, 12),
      giMat,
      [0, -0.02, 0],
    );
    // Belt obi + brass buckle
    addPart(
      this.torso,
      new THREE.TorusGeometry(0.235, 0.045, 8, 20),
      beltMat,
      [0, 0.06, 0],
      [Math.PI / 2, 0, 0],
    );
    addPart(
      this.torso,
      new THREE.BoxGeometry(0.11, 0.08, 0.04),
      metalMat,
      [0, 0.06, 0.24],
    );
    // Hanging belt tails
    addPart(
      this.torso,
      new THREE.BoxGeometry(0.055, 0.26, 0.022),
      beltMat,
      [-0.06, -0.08, 0.26],
      [-0.12, 0, 0.14],
    );
    addPart(
      this.torso,
      new THREE.BoxGeometry(0.055, 0.22, 0.022),
      beltMat,
      [0.06, -0.06, 0.26],
      [-0.15, 0, -0.18],
    );

    // Chest / tapered martial gi torso
    addPart(
      this.torso,
      new THREE.CylinderGeometry(0.29, 0.22, 0.56, 12),
      giMat,
      [0, 0.34, 0],
    );
    // V-collar lapels + exposed sternum
    addPart(
      this.torso,
      new THREE.BoxGeometry(0.14, 0.24, 0.08),
      skinMat,
      [0, 0.48, 0.21],
    );
    addPart(
      this.torso,
      new THREE.BoxGeometry(0.06, 0.42, 0.07),
      trimMat,
      [-0.09, 0.36, 0.23],
      [0, 0, -0.22],
    );
    addPart(
      this.torso,
      new THREE.BoxGeometry(0.06, 0.42, 0.07),
      trimMat,
      [0.09, 0.36, 0.23],
      [0, 0, 0.22],
    );

    // Optional boss breastplate accent
    if (this.isBoss) {
      addPart(
        this.torso,
        new THREE.BoxGeometry(0.42, 0.28, 0.24),
        metalMat,
        [0, 0.44, 0.12],
      );
      // Glowing core emblem
      addPart(
        this.torso,
        new THREE.OctahedronGeometry(0.08, 0),
        eyeMat,
        [0, 0.45, 0.26],
        [0, 0, 0],
        false,
      );
    }

    // Neck + Head
    this.head.position.set(0, 0.68, 0.02);
    this.torso.add(this.head);

    addPart(this.head, new THREE.CylinderGeometry(0.085, 0.1, 0.14, 10), skinMat, [0, 0.04, 0]);
    // Sculpted head silhouette
    addPart(this.head, new THREE.SphereGeometry(0.185, 16, 14), skinMat, [0, 0.2, 0.01]);
    // Glowing eyes
    addPart(this.head, new THREE.BoxGeometry(0.055, 0.024, 0.03), eyeMat, [-0.065, 0.21, 0.17], [0, 0, 0], false);
    addPart(this.head, new THREE.BoxGeometry(0.055, 0.024, 0.03), eyeMat, [0.065, 0.21, 0.17], [0, 0, 0], false);

    if (this.isBoss) {
      // Shogun Kabuto helmet + crescent crest + mask
      addPart(
        this.head,
        new THREE.SphereGeometry(0.215, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.58),
        hairMat,
        [0, 0.22, 0],
      );
      addPart(
        this.head,
        new THREE.BoxGeometry(0.26, 0.11, 0.14),
        trimMat,
        [0, 0.12, 0.12],
      );
      // Curved golden horns (crescent)
      const hornLeft = new THREE.ConeGeometry(0.04, 0.3, 6);
      const hornRight = new THREE.ConeGeometry(0.04, 0.3, 6);
      addPart(this.head, hornLeft, metalMat, [-0.15, 0.42, 0.16], [-0.25, 0, 0.58]);
      addPart(this.head, hornRight, metalMat, [0.15, 0.42, 0.16], [-0.25, 0, -0.58]);
      addPart(this.head, new THREE.OctahedronGeometry(0.06, 0), metalMat, [0, 0.36, 0.21]);
    } else {
      // Hair crown + headband with trailing ribbons
      addPart(
        this.head,
        new THREE.SphereGeometry(0.198, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.56),
        hairMat,
        [0, 0.225, -0.01],
      );
      addPart(
        this.head,
        new THREE.TorusGeometry(0.188, 0.028, 6, 20),
        trimMat,
        [0, 0.26, 0.005],
        [Math.PI / 2, 0, 0],
      );
      // Trailing bandana ribbons behind head
      addPart(
        this.head,
        new THREE.BoxGeometry(0.055, 0.24, 0.018),
        trimMat,
        [-0.045, 0.18, -0.22],
        [0.42, 0, 0.2],
      );
      addPart(
        this.head,
        new THREE.BoxGeometry(0.048, 0.2, 0.018),
        trimMat,
        [0.05, 0.2, -0.23],
        [0.52, 0, -0.26],
      );
    }

    // Telegraph warning halo above opponent head
    const haloGeo = new THREE.TorusGeometry(0.32, 0.028, 8, 24);
    const haloMat = new THREE.MeshBasicMaterial({
      color: 0xff5a3c,
      transparent: true,
      opacity: 0,
    });
    this.ownedGeometries.push(haloGeo);
    this.ownedMaterials.push(haloMat);
    this.telegraphHalo = new THREE.Mesh(haloGeo, haloMat);
    this.telegraphHalo.rotation.x = Math.PI / 2;
    this.telegraphHalo.position.set(0, 0.56, 0);
    this.head.add(this.telegraphHalo);

    // Arms helper (shoulder -> upper arm -> elbow -> forearm -> wrap -> gloved fist)
    const buildArm = (
      shoulderGroup: THREE.Group,
      elbowGroup: THREE.Group,
      side: -1 | 1,
    ) => {
      shoulderGroup.position.set(side * 0.36, 0.54, 0);
      this.torso.add(shoulderGroup);

      // Shoulder pad / pauldron
      addPart(
        shoulderGroup,
        this.isBoss
          ? new THREE.BoxGeometry(0.26, 0.18, 0.26)
          : new THREE.SphereGeometry(0.125, 12, 10),
        this.isBoss ? metalMat : giMat,
        [side * 0.04, 0.04, 0],
        [0, 0, side * -0.18],
      );
      if (this.isBoss) {
        addPart(
          shoulderGroup,
          new THREE.ConeGeometry(0.055, 0.16, 6),
          trimMat,
          [side * 0.16, 0.14, 0],
          [0, 0, side * -0.6],
        );
      }
      // Upper arm
      addPart(
        shoulderGroup,
        new THREE.CapsuleGeometry(0.075, 0.22, 6, 10),
        giMat,
        [side * 0.03, -0.16, 0],
      );

      // Elbow pivot
      elbowGroup.position.set(side * 0.03, -0.32, 0);
      shoulderGroup.add(elbowGroup);

      // Forearm
      addPart(
        elbowGroup,
        new THREE.CapsuleGeometry(0.068, 0.22, 6, 10),
        skinMat,
        [0, -0.14, 0.02],
        [0.08, 0, 0],
      );
      // Wrist wrap cuff
      addPart(
        elbowGroup,
        new THREE.CylinderGeometry(0.076, 0.07, 0.09, 10),
        trimMat,
        [0, -0.25, 0.04],
      );
      // Sculpted fighting glove / fist
      const fist = addPart(
        elbowGroup,
        new THREE.SphereGeometry(0.115, 12, 10),
        gloveMat,
        [0, -0.36, 0.05],
      );
      fist.scale.set(1.0, 1.08, 1.15);
      // Knuckle ridge accent
      addPart(
        elbowGroup,
        new THREE.BoxGeometry(0.16, 0.055, 0.08),
        trimMat,
        [0, -0.42, 0.12],
      );
    };

    // Fighters face local +Z, so anatomical left is local +X.
    buildArm(this.leftShoulder, this.leftElbow, 1);
    buildArm(this.rightShoulder, this.rightElbow, -1);

    // Pack-specific 3D props & weapons attached to forearms/torso
    this.buildPackProps(addPart, metalMat, trimMat);

    // Legs helper (hip -> thigh -> shin -> boot)
    const buildLeg = (hipGroup: THREE.Group, knee: THREE.Group, ankle: THREE.Group, side: -1 | 1) => {
      hipGroup.position.set(side * 0.15, 0.86, 0);
      this.body.add(hipGroup);

      addPart(
        hipGroup,
        new THREE.CapsuleGeometry(0.1, 0.3, 6, 10),
        giMat,
        [0, -0.2, 0],
      );
      knee.position.y = -0.42;
      hipGroup.add(knee);
      addPart(
        knee,
        new THREE.CapsuleGeometry(0.082, 0.28, 6, 10),
        giMat,
        [0, -0.12, 0.01],
      );
      // Shin wrap
      addPart(
        knee,
        new THREE.CylinderGeometry(0.084, 0.078, 0.18, 10),
        trimMat,
        [0, -0.22, 0.015],
      );
      // Grounded boot
      ankle.position.y = -0.34;
      knee.add(ankle);
      addPart(
        ankle,
        new THREE.BoxGeometry(0.145, 0.1, 0.28),
        bootMat,
        [0, -0.05, 0.06],
      );
    };

    buildLeg(this.leftHip, this.leftKnee, this.leftAnkle, 1);
    buildLeg(this.rightHip, this.rightKnee, this.rightAnkle, -1);

    // Energy guard shield dome
    const shieldGeo = new THREE.SphereGeometry(0.82, 18, 14, 0, Math.PI, 0, Math.PI);
    const shieldMat = new THREE.MeshPhysicalMaterial({
      color: 0x66ccff,
      transparent: true,
      opacity: 0,
      roughness: 0.15,
      metalness: 0.1,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.ownedGeometries.push(shieldGeo);
    this.ownedMaterials.push(shieldMat);
    this.shieldMesh = new THREE.Mesh(shieldGeo, shieldMat);
    this.shieldMesh.position.set(0, 1.18, 0.32);
    this.shieldMesh.visible = false;
    this.body.add(this.shieldMesh);

    if (options?.scale) {
      this.root.scale.setScalar(options.scale);
    }
  }

  private buildPackProps(
    addPart: (
      parent: THREE.Object3D,
      geo: THREE.BufferGeometry,
      mat: THREE.Material,
      pos: [number, number, number],
      rot?: [number, number, number],
      castShadow?: boolean,
    ) => THREE.Mesh,
    metalMat: THREE.MeshStandardMaterial,
    trimMat: THREE.MeshStandardMaterial,
  ): void {
    const steelMat = new THREE.MeshStandardMaterial({
      color: 0xdbe7f3,
      roughness: 0.14,
      metalness: 0.94,
      emissive: 0x1e4a66,
      emissiveIntensity: 0.35,
    });
    const edgeGlowMat = new THREE.MeshBasicMaterial({ color: 0x80d8ff });
    const wrapEnergyMat = new THREE.MeshStandardMaterial({
      color: 0xb07838,
      roughness: 0.3,
      metalness: 0.45,
      emissive: 0x8c5a18,
      emissiveIntensity: 0.4,
    });
    const brawlMat = new THREE.MeshStandardMaterial({
      color: 0xd94b36,
      roughness: 0.28,
      metalness: 0.72,
      emissive: 0x42100a,
      emissiveIntensity: 0.35,
    });
    const orbCrystalMat = new THREE.MeshStandardMaterial({
      color: 0xd6a6ff,
      roughness: 0.12,
      metalness: 0.35,
      emissive: 0x9b4dff,
      emissiveIntensity: 0.95,
    });
    const orbRingMat = new THREE.MeshBasicMaterial({
      color: 0xc084fc,
      transparent: true,
      opacity: 0.78,
    });
    this.ownedMaterials.push(
      steelMat,
      edgeGlowMat,
      wrapEnergyMat,
      brawlMat,
      orbCrystalMat,
      orbRingMat,
    );

    // 1. Hand Combat: Glowing Chi hand-wrap rings on both fists
    for (const elbow of [this.leftElbow, this.rightElbow]) {
      const g = new THREE.Group();
      addPart(g, new THREE.TorusGeometry(0.069, 0.008, 6, 16), wrapEnergyMat, [0, -0.31, 0.05], [Math.PI / 2, 0, 0], false);
      addPart(g, new THREE.TorusGeometry(0.074, 0.007, 6, 16), wrapEnergyMat, [0, -0.38, 0.07], [Math.PI / 2, 0, 0], false);
      elbow.add(g);
      this.packPropGroups.hand_combat.push(g);
    }

    // 2. Sword Duel: Long Katana on Right + Wakizashi short blade on Left
    const buildBlade = (elbow: THREE.Group, bladeLen: number, side: -1 | 1) => {
      const g = new THREE.Group();
      g.position.set(0, -0.38, 0.06);
      g.rotation.set(Math.PI * 0.42, 0, side * -0.08);
      // Tsuka handle
      addPart(g, new THREE.CylinderGeometry(0.024, 0.026, 0.24, 8), trimMat, [0, -0.06, 0]);
      // Gold Tsuba guard
      addPart(g, new THREE.CylinderGeometry(0.068, 0.068, 0.018, 12), metalMat, [0, 0.07, 0]);
      // Steel blade
      addPart(g, new THREE.BoxGeometry(0.018, bladeLen, 0.058), steelMat, [0, 0.08 + bladeLen * 0.5, 0.008]);
      // Glowing honed edge strip
      addPart(g, new THREE.BoxGeometry(0.01, bladeLen * 0.94, 0.016), edgeGlowMat, [0, 0.08 + bladeLen * 0.5, 0.04], [0, 0, 0], false);
      elbow.add(g);
      this.packPropGroups.sword_duel.push(g);
    };
    buildBlade(this.rightElbow, 0.92, 1);
    buildBlade(this.leftElbow, 0.62, -1);

    // 3. Pro Wrestling: Heavy Titan Gauntlets + Championship Belt Crest
    for (const [idx, elbow] of [this.leftElbow, this.rightElbow].entries()) {
      const side = idx === 0 ? -1 : 1;
      const g = new THREE.Group();
      // Oversized brawler forearm guard
      addPart(g, new THREE.CylinderGeometry(0.115, 0.095, 0.22, 10), brawlMat, [0, -0.22, 0.04]);
      addPart(g, new THREE.TorusGeometry(0.118, 0.022, 6, 14), metalMat, [0, -0.14, 0.04], [Math.PI / 2, 0, 0]);
      // Spiked championship knuckle bar
      addPart(g, new THREE.BoxGeometry(0.21, 0.12, 0.14), brawlMat, [0, -0.37, 0.08]);
      addPart(g, new THREE.ConeGeometry(0.028, 0.09, 6), metalMat, [side * 0.09, -0.37, 0.15], [Math.PI / 2, 0, 0]);
      addPart(g, new THREE.ConeGeometry(0.028, 0.09, 6), metalMat, [-side * 0.04, -0.37, 0.15], [Math.PI / 2, 0, 0]);
      elbow.add(g);
      this.packPropGroups.wrestling_brawl.push(g);
    }
    const beltPlate = new THREE.Group();
    addPart(beltPlate, new THREE.BoxGeometry(0.26, 0.15, 0.05), metalMat, [0, 0.06, 0.25]);
    addPart(beltPlate, new THREE.OctahedronGeometry(0.045, 0), brawlMat, [0, 0.06, 0.28], [0, 0, 0], false);
    this.torso.add(beltPlate);
    this.packPropGroups.wrestling_brawl.push(beltPlate);

    // 4. Arcane Sorcery: Floating Runic Focus Orbs & Rings around both hands
    for (const [idx, elbow] of [this.leftElbow, this.rightElbow].entries()) {
      const side = idx === 0 ? -1 : 1;
      const g = new THREE.Group();
      const orbAnchor = new THREE.Group();
      orbAnchor.position.set(side * 0.12, -0.36, 0.12);
      addPart(orbAnchor, new THREE.OctahedronGeometry(0.085, 0), orbCrystalMat, [0, 0, 0], [0, 0, 0], false);
      addPart(orbAnchor, new THREE.TorusGeometry(0.14, 0.012, 6, 20), orbRingMat, [0, 0, 0], [Math.PI / 3, 0.4, 0], false);
      addPart(orbAnchor, new THREE.TorusGeometry(0.16, 0.01, 6, 20), orbRingMat, [0, 0, 0], [-Math.PI / 3, -0.4, 0], false);
      g.add(orbAnchor);
      elbow.add(g);
      this.packPropGroups.sorcery_clash.push(g);
      this.sorceryOrbiters.push(orbAnchor);
    }

    // Track default parents so pack weapons can reparent onto VRM humanoid bones
    const trackProp = (group: THREE.Group, parent: THREE.Object3D, side: 'left' | 'right' | 'torso') => {
      this.propDefaultParents.push({ group, parent, side });
    };
    this.packPropGroups.hand_combat.forEach((g, idx) =>
      trackProp(g, idx === 0 ? this.leftElbow : this.rightElbow, idx === 0 ? 'left' : 'right'),
    );
    this.packPropGroups.sword_duel.forEach((g, idx) =>
      trackProp(g, idx === 0 ? this.rightElbow : this.leftElbow, idx === 0 ? 'right' : 'left'),
    );
    this.packPropGroups.wrestling_brawl.forEach((g, idx) => {
      if (idx === 0) trackProp(g, this.leftElbow, 'left');
      else if (idx === 1) trackProp(g, this.rightElbow, 'right');
      else trackProp(g, this.torso, 'torso');
    });
    this.packPropGroups.sorcery_clash.forEach((g, idx) =>
      trackProp(g, idx === 0 ? this.leftElbow : this.rightElbow, idx === 0 ? 'left' : 'right'),
    );

    this.setGamePack(this.packId);
  }

  public setGamePack(pack: GamePackId): void {
    this.packId = pack;
    (Object.keys(this.packPropGroups) as GamePackId[]).forEach((id) => {
      const visible = id === pack;
      for (const grp of this.packPropGroups[id]) {
        grp.visible = visible && !(id === 'sword_duel' && this.externalWeaponGroups.length > 0 && !grp.userData.externalWeapon);
      }
    });
    if (pack === 'sword_duel') void this.ensureExternalSword();
  }

  public setWeaponForStage(stage: ArenaId, runSeed: number, fighterSlot: number): WeaponId {
    this.setWeapon(chooseStageWeapon(stage, runSeed, fighterSlot));
    return this.weaponId;
  }

  public setWeapon(weaponId: WeaponId): void {
    if (this.weaponId === weaponId) return;
    this.weaponId = weaponId;
    if (this.packId === 'sword_duel') void this.ensureExternalSword();
  }

  public getWeaponId(): WeaponId {
    return this.weaponId;
  }

  private async ensureExternalSword(): Promise<void> {
    if (this.disposed || this.externalWeaponId === this.weaponId) return;
    const requestedWeapon = this.weaponId;
    const generation = ++this.weaponRequestGeneration;
    if (this.externalWeaponGroups.length > 0) {
      for (const group of this.externalWeaponGroups) group.removeFromParent();
      const stale = new Set(this.externalWeaponGroups);
      this.propDefaultParents.splice(0, this.propDefaultParents.length, ...this.propDefaultParents.filter((item) => !stale.has(item.group)));
      this.packPropGroups.sword_duel.splice(0, this.packPropGroups.sword_duel.length, ...this.packPropGroups.sword_duel.filter((group) => !stale.has(group)));
      this.externalWeaponGroups.length = 0;
      this.externalWeaponId = null;
      for (const group of this.packPropGroups.sword_duel) group.visible = this.packId === 'sword_duel';
    }
    let request = FighterRig.weaponModelPromises.get(requestedWeapon);
    if (!request) {
      const definition = WEAPONS[requestedWeapon];
      request = new GLTFLoader().loadAsync(new URL(definition.modelPath, window.location.href).toString());
      FighterRig.weaponModelPromises.set(requestedWeapon, request);
    }
    try {
      const gltf = await request;
      if (this.disposed || generation !== this.weaponRequestGeneration || this.weaponId !== requestedWeapon) return;
      const definition = WEAPONS[requestedWeapon];
      for (const side of ['right', 'left'] as const) {
        const group = new THREE.Group();
        group.name = `${definition.id}_${side}`;
        group.userData.externalWeapon = true;
        group.position.set(...definition.gripPosition);
        group.rotation.set(...definition.gripRotation);
        group.rotation.z += side === 'left' ? 0.08 : -0.08;
        group.add(swordAtGrip(gltf.scene, definition, side));
        const defaultParent = side === 'right' ? this.rightElbow : this.leftElbow;
        defaultParent.add(group);
        const prop = { group, parent: defaultParent, side } as const;
        this.propDefaultParents.push(prop);
        this.packPropGroups.sword_duel.push(group);
        this.externalWeaponGroups.push(group);
        if (this.vrmAvatar) this.mountPropToVrm(prop);
        group.visible = this.packId === 'sword_duel';
      }
      this.externalWeaponId = requestedWeapon;
      // The source sword replaces the two procedural blade stand-ins.
      for (const prop of this.propDefaultParents) {
        if (prop.group.userData.externalWeapon) continue;
        if (prop.group.parent && this.packPropGroups.sword_duel.includes(prop.group)) prop.group.visible = false;
      }
    } catch {
      // A later stage can retry a transient failure. Never evict a newer request.
      if (FighterRig.weaponModelPromises.get(requestedWeapon) === request) {
        FighterRig.weaponModelPromises.delete(requestedWeapon);
      }
    }
  }

  private mountPropToVrm(prop: { group: THREE.Group; side: 'left' | 'right' | 'torso' }): void {
    if (prop.side === 'torso') {
      this.vrmHipsAnchor?.add(prop.group);
      return;
    }
    const anchor = prop.side === 'left' ? this.vrmLeftAnchor : this.vrmRightAnchor;
    const offset = anchor?.children[0];
    if (offset) offset.add(prop.group);
  }

  private readonly externalWeaponGroups: THREE.Group[] = [];

  public setStyleColors(gloveColor: number, trimColor: number, auraColor: number): void {
    this.gloveMat.color.setHex(gloveColor);
    this.trimMat.color.setHex(trimColor);
    this.auraRing.material.color.setHex(auraColor);
  }

  public setCustomPalette(
    giColor: number,
    wrapColor: number,
    gloveColor?: number,
    auraColor?: number,
  ): void {
    this.giMat.color.setHex(giColor);
    this.trimMat.color.setHex(wrapColor);
    if (typeof gloveColor === 'number') {
      this.gloveMat.color.setHex(gloveColor);
    }
    if (typeof auraColor === 'number') {
      this.auraRing.material.color.setHex(auraColor);
    }
  }

  public setTelegraphColor(hex: number): void {
    this.telegraphHalo.material.color.setHex(hex);
  }

  public triggerHitFlash(strength = 1.0): void {
    this.hitFlash = Math.max(this.hitFlash, strength);
  }

  public setMoveState(
    anim: FighterAnimState,
    progress: number,
    moveSpeed = 0,
    moveX = 0,
    moveZ = 0,
    path?: StrikePath,
  ): void {
    this.strikePath = path;
    this.animState = anim;
    this.animProgress = Math.max(0, Math.min(1, progress));
    this.moveSpeed = moveSpeed;
    this.moveX = moveX;
    this.moveZ = moveZ;
  }

  public getMovementDirection(): { moveX: number; moveZ: number } {
    return { moveX: this.moveX, moveZ: this.moveZ };
  }

  public setChiAura(ratio: number): void {
    const clamped = Math.max(0, Math.min(1, ratio));
    if (clamped >= 0.99) {
      this.auraRing.material.opacity = 0.55 + Math.sin(this.time * 8) * 0.2;
      const s = 1.06 + Math.sin(this.time * 6) * 0.06;
      this.auraRing.scale.setScalar(s);
    } else if (clamped > 0.25) {
      this.auraRing.material.opacity = clamped * 0.22;
      this.auraRing.scale.setScalar(0.95 + clamped * 0.1);
    } else {
      this.auraRing.material.opacity = 0;
    }
  }

  public attachVrm(avatar: VrmAvatarController): void {
    if (this.vrmAvatar === avatar) return;
    // An arena transfer explicitly detaches the pinned avatar before switching.
    this.detachVrm(true);
    this.vrmAvatar = avatar;
    avatar.style = this.style;
    this.body.visible = false;
    this.root.add(avatar.group);
    // Keep shield & telegraph halo visible around custom VRM characters
    this.root.add(this.shieldMesh);
    this.shieldMesh.position.set(0, 1.15, 0.25);
    this.root.add(this.telegraphHalo);
    this.telegraphHalo.position.set(0, 2.02, 0);

    // Mount active Game Pack weapons & props directly onto VRM normalized bones
    const lHand = avatar.getBoneNode('leftHand') ?? avatar.getBoneNode('leftLowerArm');
    const rHand = avatar.getBoneNode('rightHand') ?? avatar.getBoneNode('rightLowerArm');
    const hips = avatar.getBoneNode('hips');
    const legacy = avatar.info.version === 'VRM 0.x';

    if (lHand) {
      const anchor = new THREE.Group();
      // Align FighterRig's -Y forearm axis onto VRM normalized +X left arm axis
      anchor.position.set(legacy ? -0.06 : 0.06, 0, 0);
      anchor.rotation.set(0, 0, Math.PI / 2);
      if (legacy) anchor.rotateOnWorldAxis(new THREE.Vector3(0, 1, 0), Math.PI);
      const offset = new THREE.Group();
      offset.position.set(0, 0.36, -0.05);
      anchor.add(offset);
      lHand.add(anchor);
      this.vrmLeftAnchor = anchor;
      for (const item of this.propDefaultParents) {
        if (item.side === 'left') offset.add(item.group);
      }
    }
    if (rHand) {
      const anchor = new THREE.Group();
      // Align FighterRig's -Y forearm axis onto VRM normalized -X right arm axis
      anchor.position.set(legacy ? 0.06 : -0.06, 0, 0);
      anchor.rotation.set(0, 0, -Math.PI / 2);
      if (legacy) anchor.rotateOnWorldAxis(new THREE.Vector3(0, 1, 0), Math.PI);
      const offset = new THREE.Group();
      offset.position.set(0, 0.36, -0.05);
      anchor.add(offset);
      rHand.add(anchor);
      this.vrmRightAnchor = anchor;
      for (const item of this.propDefaultParents) {
        if (item.side === 'right') offset.add(item.group);
      }
    }
    if (hips) {
      const anchor = new THREE.Group();
      anchor.position.set(0, -0.02, legacy ? 0.04 : -0.04);
      if (legacy) anchor.rotation.y = Math.PI;
      hips.add(anchor);
      this.vrmHipsAnchor = anchor;
      for (const item of this.propDefaultParents) {
        if (item.side === 'torso') anchor.add(item.group);
      }
    }
  }

  public detachVrm(disposeAvatar = true): VrmAvatarController | null {
    const prev = this.vrmAvatar;
    if (!prev) return null;

    // Restore pack weapons & props to built-in FighterRig hierarchy
    for (const item of this.propDefaultParents) {
      item.parent.add(item.group);
    }
    this.vrmLeftAnchor?.removeFromParent();
    this.vrmRightAnchor?.removeFromParent();
    this.vrmHipsAnchor?.removeFromParent();
    this.vrmLeftAnchor = null;
    this.vrmRightAnchor = null;
    this.vrmHipsAnchor = null;

    this.root.remove(prev.group);
    this.vrmAvatar = null;
    if (disposeAvatar) {
      prev.dispose();
    }
    this.body.visible = true;
    this.body.add(this.shieldMesh);
    this.shieldMesh.position.set(0, 1.18, 0.32);
    this.head.add(this.telegraphHalo);
    this.telegraphHalo.position.set(0, 0.56, 0);
    return disposeAvatar ? null : prev;
  }

  public getVrmInfo(): VrmAvatarInfo | null {
    return this.vrmAvatar?.info ?? null;
  }

  public getHeadWorldPosition(out: THREE.Vector3): THREE.Vector3 {
    if (this.vrmAvatar) {
      return this.vrmAvatar.getHeadWorldPosition(out);
    }
    this.head.getWorldPosition(out);
    out.y += 0.2;
    return out;
  }

  public setLookTarget(worldPos: THREE.Vector3 | null): void {
    if (this.vrmAvatar) {
      this.vrmAvatar.setLookTargetWorld(worldPos);
    }
  }

  public getGloveWorldPosition(side: 'left' | 'right', out: THREE.Vector3): THREE.Vector3 {
    if (this.vrmAvatar) {
      return this.vrmAvatar.getHandWorldPosition(side, out);
    }
    const elbow = side === 'left' ? this.leftElbow : this.rightElbow;
    out.set(0, -0.38, 0.08);
    elbow.localToWorld(out);
    return out;
  }

  private updateContacts(): void {
    for (let i = 0; i < 2; i++) {
      const patch = this.contacts[i];
      const ankle = this.vrmAvatar?.getBoneNode(i === 0 ? 'leftFoot' : 'rightFoot');
      patch.visible = !this.vrmAvatar || !!ankle;
      if (!patch.visible) continue;
      const pos = this.footPosition;
      const toe = this.toePosition;
      if (ankle) {
        ankle.getWorldPosition(pos);
        const toeBone = this.vrmAvatar?.getBoneNode(i === 0 ? 'leftToes' : 'rightToes');
        if (toeBone) toeBone.getWorldPosition(toe);
        else ankle.localToWorld(toe.set(0, 0, 0.133));
      } else {
        const foot = i === 0 ? this.leftAnkle : this.rightAnkle;
        foot.localToWorld(pos.set(0, 0, 0));
        foot.localToWorld(toe.set(0, 0, 0.133));
      }
      this.root.worldToLocal(pos);
      this.root.worldToLocal(toe);
      placeFootContact(patch, pos, toe);
    }
  }

  public setTrackedHands(hands: TrackedHands | null, camera?:THREE.Camera): void {
    if(hands && camera){
      camera.updateWorldMatrix(true,false);
      camera.getWorldPosition(this.markerCameraWorldPosition);
      camera.getWorldQuaternion(this.markerCameraWorldQuaternion);
      this.root.updateWorldMatrix(true,false);
      for(const side of ['left','right'] as const){
        const pose=hands[side]?.marker?.pose;
        if(!pose)continue;
        this.markerPoseWorldPosition.set(...pose.threePosition).applyQuaternion(this.markerCameraWorldQuaternion).add(this.markerCameraWorldPosition);
        this.markerPoseRigPosition.copy(this.markerPoseWorldPosition);
        this.root.worldToLocal(this.markerPoseRigPosition);
        pose.rigPosition ??= [0,0,0];
        pose.rigPosition[0]=this.markerPoseRigPosition.x;pose.rigPosition[1]=this.markerPoseRigPosition.y;pose.rigPosition[2]=this.markerPoseRigPosition.z;
        this.markerPoseWorldQuaternion.set(...pose.threeQuaternion).premultiply(this.markerCameraWorldQuaternion);
        pose.worldQuaternion ??= [0,0,0,1];
        pose.worldQuaternion[0]=this.markerPoseWorldQuaternion.x;pose.worldQuaternion[1]=this.markerPoseWorldQuaternion.y;
        pose.worldQuaternion[2]=this.markerPoseWorldQuaternion.z;pose.worldQuaternion[3]=this.markerPoseWorldQuaternion.w;
      }
    }
    this.trackedHands = hands;
  }

  public update(dt: number): void {
    this.time += dt;
    this.gait.update(dt, this.moveSpeed, this.moveX, this.moveZ, this.animState === 'walk' || this.animState === 'idle' || this.animState === 'telegraph');
    const t = this.time;
    const p = this.animProgress;

    // Reset baseline fighting stance
    let torsoY = 0.9 + Math.sin(t * 3.8) * 0.025;
    let torsoRotX = 0.06;
    let torsoRotY = -0.18;
    let torsoRotZ = 0;
    let bodyX = 0;
    let bodyZ = 0;
    let bodyRotX = 0;
    let bodyY = 0;

    // Guard hands raised in boxing stance
    let lShX = -0.82 + Math.sin(t * 3.8) * 0.05;
    let lShY = 0.22;
    let lShZ = 0.16;
    let lElX = -1.35;

    let rShX = -0.78 + Math.cos(t * 3.8) * 0.05;
    let rShY = -0.25;
    let rShZ = -0.16;
    let rElX = -1.42;

    let lHipX = 0.16;
    let rHipX = -0.16;
    let lHipZ = 0;
    let rHipZ = 0;
    let shieldVisible = false;
    let shieldOpacity = 0;
    let shieldColor = 0x66ccff;
    let haloOpacity = 0;

    switch (this.animState) {
      case 'idle':
      case 'walk': {
        const forward = this.gait.swing * this.gait.forward;
        const lateral = this.gait.swing * this.gait.lateral;
        const stance = 1 - this.gait.weight;
        lHipX = 0.16 * stance + forward * 0.56;
        rHipX = -0.16 * stance - forward * 0.56;
        lHipZ = lateral * 0.45;
        rHipZ = -lateral * 0.45;
        bodyX = lateral * 0.035;
        torsoY += Math.abs(this.gait.swing) * 0.04;
        torsoRotX = 0.06 + this.gait.weight * 0.08;
        torsoRotY = -0.18 * stance + forward * 0.16;
        torsoRotZ = -lateral * 0.1;
        lShX = lShX * stance - 0.65 * this.gait.weight - forward * 0.28;
        rShX = rShX * stance - 0.65 * this.gait.weight + forward * 0.28;
        break;
      }
      case 'left_punch': {
        const ext = Math.sin(p * Math.PI);
        torsoRotY = -0.52 * ext;
        torsoRotX = 0.18 * ext;
        bodyZ = 0.28 * ext;
        lShX = -1.55 * ext - 0.82 * (1 - ext);
        lShY = -0.05 * ext;
        lElX = -0.1 * ext - 1.35 * (1 - ext);
        rShX = -0.95;
        rElX = -1.6;
        lHipX = -0.22 * ext;
        rHipX = 0.22 * ext;
        break;
      }
      case 'right_punch': {
        const ext = Math.sin(p * Math.PI);
        torsoRotY = 0.62 * ext;
        torsoRotX = 0.22 * ext;
        bodyZ = 0.34 * ext;
        rShX = -1.6 * ext - 0.78 * (1 - ext);
        rShY = 0.08 * ext;
        rElX = -0.08 * ext - 1.42 * (1 - ext);
        lShX = -0.98;
        lElX = -1.6;
        lHipX = 0.26 * ext;
        rHipX = -0.24 * ext;
        break;
      }
      case 'heavy_strike': {
        const ext = Math.sin(p * Math.PI);
        torsoRotY = 0.85 * ext;
        torsoRotX = 0.32 * ext;
        bodyZ = 0.42 * ext;
        rShX = -1.65 * ext - 0.35 * (1 - ext);
        rShY = -0.25 + 0.55 * ext;
        rElX = -0.12 * ext - 1.2 * (1 - ext);
        lShX = -1.1;
        lElX = -1.55;
        haloOpacity = 0.4 * (1 - p);
        break;
      }
      case 'kick': {
        const ext = Math.sin(p * Math.PI);
        torsoRotY = 0.34 * ext;
        torsoRotX = 0.18 * ext;
        bodyZ = 0.2 * ext;
        bodyY = 0.045 * ext;
        rHipX = -1.05 * ext - 0.16 * (1 - ext);
        rHipZ = 0.12 * ext;
        lHipX = 0.24 * ext + 0.16 * (1 - ext);
        lShX = -0.92;
        rShX = -0.86;
        lElX = -1.45;
        rElX = -1.5;
        break;
      }
      case 'finisher': {
        const ext = Math.sin(p * Math.PI);
        torsoRotY = 0.96 * ext;
        torsoRotX = 0.34 * ext;
        bodyZ = 0.54 * ext;
        bodyY = 0.14 * ext;
        lShX = -1.62 * ext - 0.5 * (1 - ext);
        rShX = -1.72 * ext - 0.5 * (1 - ext);
        lElX = -0.14 * ext - 1.3 * (1 - ext);
        rElX = -0.06 * ext - 1.3 * (1 - ext);
        shieldVisible = true;
        shieldOpacity = 0.28 * ext;
        shieldColor = 0xffd166;
        haloOpacity = 0.75 * ext;
        break;
      }
      case 'finisher_tempest': {
        const ext = Math.sin(p * Math.PI);
        torsoRotY = p * Math.PI * 2;
        torsoRotX = 0.24 * ext;
        bodyZ = 0.46 * ext;
        bodyY = 0.16 * ext;
        lShX = -1.48 * ext - 0.5 * (1 - ext);
        lShY = 0.75 * ext;
        lElX = -0.18;
        rShX = -1.48 * ext - 0.5 * (1 - ext);
        rShY = -0.75 * ext;
        rElX = -0.18;
        shieldVisible = true;
        shieldOpacity = 0.34 * ext;
        shieldColor = 0x38d9ff;
        haloOpacity = 0.85 * ext;
        break;
      }
      case 'finisher_solar': {
        const ext = Math.sin(p * Math.PI);
        torsoRotY = 1.15 * ext;
        torsoRotX = 0.4 * ext;
        bodyZ = 0.64 * ext;
        bodyY = 0.18 * ext;
        rShX = -1.85 * ext - 0.4 * (1 - ext);
        rShY = 0.28 * ext;
        rElX = -0.05;
        lShX = -0.95;
        lElX = -1.55;
        shieldVisible = true;
        shieldOpacity = 0.36 * ext;
        shieldColor = 0xff4d36;
        haloOpacity = 0.9 * ext;
        break;
      }
      case 'finisher_seismic': {
        const wind = Math.min(1, p * 2.2);
        const slam = Math.max(0, (p - 0.35) / 0.65);
        const arc = Math.sin(slam * Math.PI);
        torsoRotX = -0.35 * (1 - slam) + 0.62 * arc;
        bodyY = 0.36 * (1 - slam) * wind - 0.14 * arc;
        bodyZ = 0.52 * slam;
        lShX = -2.6 * (1 - slam) - 0.85 * slam;
        rShX = -2.6 * (1 - slam) - 0.85 * slam;
        lElX = -0.2;
        rElX = -0.2;
        shieldVisible = slam > 0.1;
        shieldOpacity = 0.38 * arc;
        shieldColor = 0xff9f1c;
        haloOpacity = 0.88 * Math.sin(p * Math.PI);
        break;
      }
      case 'parry': {
        const pop = Math.sin(p * Math.PI);
        lShX = -1.52;
        lShY = 0.72 * pop;
        lElX = -0.65;
        rShX = -1.52;
        rShY = -0.72 * pop;
        rElX = -0.65;
        torsoRotX = 0.12 * pop;
        bodyZ = 0.14 * pop;
        shieldVisible = true;
        shieldOpacity = 0.62 * pop;
        shieldColor = 0xfff0b3;
        haloOpacity = 0.7 * pop;
        break;
      }
      case 'dodge_left': {
        const dip = Math.sin(p * Math.PI);
        bodyX = -0.58 * dip;
        bodyY = -0.08 * dip;
        torsoRotZ = 0.38 * dip;
        torsoRotX = 0.22 * dip;
        lShX = -1.05;
        rShX = -1.15;
        break;
      }
      case 'dodge_right': {
        const dip = Math.sin(p * Math.PI);
        bodyX = 0.58 * dip;
        bodyY = -0.08 * dip;
        torsoRotZ = -0.38 * dip;
        torsoRotX = 0.22 * dip;
        lShX = -1.15;
        rShX = -1.05;
        break;
      }
      case 'telegraph': {
        const drive = this.gait.swing * this.gait.forward;
        lHipX += drive * 0.45;
        rHipX -= drive * 0.45;
        const pull = Math.sin(Math.min(1, p * 1.4) * (Math.PI / 2));
        torsoRotY = -0.68 * pull;
        torsoRotX = -0.14 * pull;
        bodyZ = -0.18 * pull;
        rShX = 0.35 * pull - 0.5 * (1 - pull);
        rShZ = -0.55 * pull;
        rElX = -1.1;
        haloOpacity = 0.55 + Math.sin(t * 24) * 0.3;
        break;
      }
      case 'block': {
        lShX = -1.25;
        lShY = 0.42;
        lElX = -1.45;
        rShX = -1.25;
        rShY = -0.42;
        rElX = -1.45;
        torsoRotX = -0.08;
        bodyZ = -0.08;
        shieldVisible = true;
        shieldOpacity = 0.26;
        shieldColor = 0x5fb8ff;
        break;
      }
      case 'strong_guard': {
        lShX = -1.42;
        lShY = 0.65;
        lShZ = 0.28;
        lElX = -1.5;
        rShX = -1.42;
        rShY = -0.65;
        rShZ = -0.28;
        rElX = -1.5;
        torsoY -= 0.08;
        torsoRotX = -0.14;
        shieldVisible = true;
        shieldOpacity = 0.44;
        shieldColor = 0xf7dc9b;
        break;
      }
      case 'special': {
        const surge = Math.sin(p * Math.PI);
        torsoRotX = 0.28 * surge;
        torsoRotY = 0;
        bodyZ = 0.52 * surge;
        bodyY = 0.18 * surge;
        lShX = -1.7 * surge - 0.4 * (1 - surge);
        rShX = -1.7 * surge - 0.4 * (1 - surge);
        lShY = 0.15;
        rShY = -0.15;
        lElX = -0.05;
        rElX = -0.05;
        shieldVisible = true;
        shieldOpacity = 0.38 * surge;
        shieldColor = 0xffc857;
        haloOpacity = 0.85 * surge;
        break;
      }
      case 'hit': {
        const recoil = Math.sin(p * Math.PI);
        const staggerPulse = Math.sin(p * Math.PI * 3.5) * 0.18 * (1 - p);
        torsoRotX = (-0.42 + staggerPulse) * recoil;
        torsoRotZ = (t % 2 > 1 ? 0.24 : -0.24) * recoil;
        bodyZ = -0.35 * recoil;
        lShX = -0.45;
        rShX = -0.45;
        lElX = -0.9;
        rElX = -0.9;
        break;
      }
      case 'guard_break': {
        const stun = Math.sin(p * Math.PI);
        torsoRotX = -0.26 * stun;
        torsoRotZ = Math.sin(t * 18) * 0.18 * stun;
        lShZ = 0.65 * stun;
        rShZ = -0.65 * stun;
        lElX = -0.5;
        rElX = -0.5;
        break;
      }
      case 'get_up': {
        const rise = p * p * (3 - 2 * p);
        const tuck = Math.sin(p * Math.PI);
        bodyRotX = -1.51 * (1 - rise) + 0.62 * tuck;
        bodyY = 0.22 * (1 - rise) - 0.21 * tuck;
        bodyZ = -0.45 * (1 - rise);
        torsoRotX = 0.45 * tuck;
        lHipX -= 0.9 * tuck;
        rHipX -= 0.55 * tuck;
        lElX += 0.85 * (1 - rise);
        rElX += 0.9 * (1 - rise);
        break;
      }
      case 'ko': {
        const fall = Math.min(1, p * 1.6);
        bodyRotX = -Math.PI * 0.48 * fall;
        bodyY = 0.22 * fall;
        bodyZ = -0.45 * fall;
        lShZ = 0.55 * fall;
        rShZ = -0.55 * fall;
        lElX = -0.4;
        rElX = -0.4;
        if (this.isBoss) {
          const recoil = Math.sin(Math.PI * Math.min(1, p * 1.35));
          torsoRotZ = -0.35 * recoil;
          torsoRotY = 0.3 * recoil;
          lShX -= 0.8 * recoil;
          lShZ += 0.35 * recoil;
        }
        break;
      }
      case 'victory': {
        const cheer = Math.sin(t * 4.5);
        torsoY += Math.abs(cheer) * 0.04;
        torsoRotX = -0.1;
        torsoRotY = 0;
        rShX = -2.6;
        rShZ = -0.25 - cheer * 0.08;
        rElX = -0.22;
        lShX = -0.8;
        lShZ = 0.72;
        lElX = -1.15;
        if (this.isBoss) {
          torsoRotY = Math.sin(t * 1.8) * 0.12;
          lShX = -1.25;
          rShX = -1.2;
          lShY = -0.45;
          rShY = 0.45;
          lShZ = 0.22;
          rShZ = -0.22;
          lElX = rElX = -1.1;
        }
        break;
      }
    }

    if (this.vrmAvatar) {
      this.vrmAvatar.update(dt, this.animState, p, this.moveSpeed, this.trackedHands, this.packId, this.moveX, this.moveZ, this.isBoss, this.strikePath);
      if (this.packId === 'sorcery_clash') {
        this.sorceryOrbiters.forEach((orb, idx) => {
          const dir = idx === 0 ? 1 : -1;
          orb.rotation.y = t * 2.6 * dir;
          orb.rotation.x = Math.sin(t * 2.1 + idx) * 0.45;
          orb.position.y = -0.36 + Math.sin(t * 4.2 + idx * 1.5) * 0.035;
        });
      }
      this.shieldMesh.visible = shieldVisible;
      if (shieldVisible) {
        this.shieldMesh.material.opacity = shieldOpacity;
        this.shieldMesh.material.color.setHex(shieldColor);
      }
      this.telegraphHalo.material.opacity = haloOpacity;
      if (haloOpacity > 0.01) {
        this.telegraphHalo.scale.setScalar(0.9 + Math.sin(t * 22) * 0.14);
      }
      if (this.hitFlash > 0) {
        this.hitFlash = Math.max(0, this.hitFlash - dt * 5.2);
      }
      this.vrmAvatar.setHitFlash(this.hitFlash);
      this.updateContacts();
      return;
    }

    if (this.strikePath && (this.animState === 'left_punch' || this.animState === 'right_punch')) {
      const left = this.animState === 'left_punch';
      const arc = Math.sin(p * Math.PI);
      const pitch = this.strikePath === 'uppercut' ? (0.5 - p) * 2.2
        : this.strikePath === 'chop' || this.strikePath === 'hammer' ? (p - 0.5) * 2.2 : 0;
      if (left) lShX += pitch * arc;
      else rShX += pitch * arc;
      if (this.strikePath === 'hook') {
        if (left) { lShY += (0.5 - p) * arc * 2; lElX -= 0.72 * arc; }
        else { rShY -= (0.5 - p) * arc * 2; rElX -= 0.72 * arc; }
      }
    }

    // Apply landmarks only to free arms. The normal pose damper also handles loss.
    if (this.animState === 'idle' || this.animState === 'walk') {
      const left = this.trackedHands?.left;
      const right = this.trackedHands?.right;
      if (left?.valid && left.confidence >= 0.5) {
        lShX += THREE.MathUtils.clamp((left.position.y - 0.5) * 1.7, -0.65, 0.5);
        lShY = THREE.MathUtils.clamp((0.35 - left.position.x) * 1.6, -0.52, 0.55);
        lElX += THREE.MathUtils.clamp(left.position.z * 2, -0.25, 0.8);
      }
      if (right?.valid && right.confidence >= 0.5) {
        rShX += THREE.MathUtils.clamp((right.position.y - 0.5) * 1.7, -0.65, 0.5);
        rShY = THREE.MathUtils.clamp((0.65 - right.position.x) * 1.6, -0.55, 0.52);
        rElX += THREE.MathUtils.clamp(right.position.z * 2, -0.25, 0.8);
      }
    }

    // Ease all articulated joints through state changes so punches and guards
    // do not teleport between procedural poses.
    const poseBlend = 1 - Math.exp(-15 * Math.min(dt, 1 / 30));
    this.body.position.y -= this.proceduralGroundOffset;
    this.body.position.x += (bodyX - this.body.position.x) * poseBlend;
    this.body.position.y += (bodyY - this.body.position.y) * poseBlend;
    this.body.position.z += (bodyZ - this.body.position.z) * poseBlend;
    this.body.rotation.x = dampAngle(this.body.rotation.x, bodyRotX, poseBlend);

    this.torso.position.y += (torsoY - this.torso.position.y) * poseBlend;
    this.torso.rotation.x = dampAngle(this.torso.rotation.x, torsoRotX, poseBlend);
    this.torso.rotation.y = dampAngle(this.torso.rotation.y, torsoRotY, poseBlend);
    this.torso.rotation.z = dampAngle(this.torso.rotation.z, torsoRotZ, poseBlend);

    this.leftShoulder.rotation.x = dampAngle(this.leftShoulder.rotation.x, lShX, poseBlend);
    this.leftShoulder.rotation.y = dampAngle(this.leftShoulder.rotation.y, lShY, poseBlend);
    this.leftShoulder.rotation.z = dampAngle(this.leftShoulder.rotation.z, lShZ, poseBlend);
    this.leftElbow.rotation.x = dampAngle(this.leftElbow.rotation.x, lElX, poseBlend);
    this.rightShoulder.rotation.x = dampAngle(this.rightShoulder.rotation.x, rShX, poseBlend);
    this.rightShoulder.rotation.y = dampAngle(this.rightShoulder.rotation.y, rShY, poseBlend);
    this.rightShoulder.rotation.z = dampAngle(this.rightShoulder.rotation.z, rShZ, poseBlend);
    this.rightElbow.rotation.x = dampAngle(this.rightElbow.rotation.x, rElX, poseBlend);

    this.leftHip.rotation.x = dampAngle(this.leftHip.rotation.x, lHipX, poseBlend);
    this.rightHip.rotation.x = dampAngle(this.rightHip.rotation.x, rHipX, poseBlend);
    this.leftHip.rotation.z = dampAngle(this.leftHip.rotation.z, lHipZ, poseBlend);
    this.rightHip.rotation.z = dampAngle(this.rightHip.rotation.z, rHipZ, poseBlend);
    const walking = this.animState === 'walk' || this.animState === 'idle' || this.animState === 'telegraph';
    const leftBend = 0.1 + (walking ? this.gait.liftLeft * 0.65 : 0);
    const rightBend = 0.1 + (walking ? this.gait.liftRight * 0.65 : 0);
    this.leftKnee.rotation.x = dampAngle(this.leftKnee.rotation.x, leftBend, poseBlend);
    this.rightKnee.rotation.x = dampAngle(this.rightKnee.rotation.x, rightBend, poseBlend);
    // Keep each boot level in the stance while the knee bends beneath it.
    for (const [hip, knee, ankle] of this.proceduralLegs) {
      this.ankleRotation.copy(hip.quaternion).multiply(knee.quaternion).invert();
      ankle.quaternion.slerp(this.ankleRotation, poseBlend);
    }
    // Keep the lowest sole on the floor during grounded locomotion. Remove the
    // previous correction before measuring, so it cannot accumulate.
    let groundTarget = 0;
    if (walking) {
      let lowest = Infinity;
      for (const [, , ankle] of this.proceduralLegs) {
        ankle.localToWorld(this.footPosition.set(0, -0.1, 0.06));
        this.root.worldToLocal(this.footPosition);
        lowest = Math.min(lowest, this.footPosition.y);
      }
      groundTarget = THREE.MathUtils.clamp(-lowest, -0.12, 0.05);
    }
    const groundBlend = 1 - Math.exp(-20 * Math.min(dt, 0.1));
    this.proceduralGroundOffset += (groundTarget - this.proceduralGroundOffset) * groundBlend;
    this.body.position.y += this.proceduralGroundOffset;
    this.updateContacts();

    this.shieldMesh.visible = shieldVisible;
    if (shieldVisible) {
      this.shieldMesh.material.opacity = shieldOpacity;
      this.shieldMesh.material.color.setHex(shieldColor);
    }

    this.telegraphHalo.material.opacity = haloOpacity;
    if (haloOpacity > 0.01) {
      const hs = 0.9 + Math.sin(t * 22) * 0.14;
      this.telegraphHalo.scale.setScalar(hs);
    }

    if (this.packId === 'sorcery_clash') {
      this.sorceryOrbiters.forEach((orb, idx) => {
        const dir = idx === 0 ? 1 : -1;
        orb.rotation.y = t * 2.6 * dir;
        orb.rotation.x = Math.sin(t * 2.1 + idx) * 0.45;
        orb.position.y = -0.36 + Math.sin(t * 4.2 + idx * 1.5) * 0.035;
      });
    }

    // Decay hit flash
    if (this.hitFlash > 0) {
      this.hitFlash = Math.max(0, this.hitFlash - dt * 5.2);
      for (let i = 0; i < this.flashMats.length; i++) {
        this.flashMats[i].emissive.setHex(0xffffff).multiplyScalar(this.hitFlash * 0.55);
      }
    } else {
      for (let i = 0; i < this.flashMats.length; i++) {
        this.flashMats[i].emissive.copy(this.baseEmissives[i]);
      }
    }
  }

  public mapMoveToAnim(move: MoveType): FighterAnimState {
    switch (move) {
      case MoveType.LEFT_PUNCH:
        return 'left_punch';
      case MoveType.RIGHT_PUNCH:
        return 'right_punch';
      case MoveType.HEAVY_STRIKE:
        return 'heavy_strike';
      case MoveType.KICK:
        return 'kick';
      case MoveType.BLOCK:
        return 'block';
      case MoveType.STRONG_GUARD:
        return 'strong_guard';
      case MoveType.DODGE_LEFT:
        return 'dodge_left';
      case MoveType.DODGE_RIGHT:
        return 'dodge_right';
      case MoveType.SPECIAL:
        return 'special';
      default:
        return 'idle';
    }
  }

  public dispose(): void {
    this.setIdentityLabel('', '');
    this.disposed = true;
    this.weaponRequestGeneration++;
    this.externalWeaponGroups.length = 0;
    this.detachVrm(true);
    for (const g of this.ownedGeometries) g.dispose();
    for (const m of this.ownedMaterials) m.dispose();
  }
}
