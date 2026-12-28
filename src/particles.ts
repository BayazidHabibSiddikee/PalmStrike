import * as THREE from 'three';
import {CinematicImpactPool, type ImpactEvent} from './game/cinematicImpact.ts';
import type { GamePackId } from './platform/gamePack.ts';
import type { FinisherBranchId } from './types.ts';

type ParticleMode = 'burst' | 'vortex' | 'pillar';

interface Particle {
  active: boolean;
  life: number;
  maxLife: number;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  vortexCenter: THREE.Vector3;
  angularVel: number;
  mode: ParticleMode;
  scale: number;
  gravity: number;
  drag: number;
  twinkle: boolean;
  color: THREE.Color;
}

interface ShockRing {
  mesh: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  life: number;
  delay: number;
  maxLife: number;
  maxScale: number;
  faceCamera: boolean;
  tiltX: number;
  tiltZ: number;
}

const MAX_PARTICLES = 480;
const MAX_RINGS = 18;

export class CombatParticles {
  public readonly group = new THREE.Group();
  private readonly cinematic = new CinematicImpactPool();
  private readonly instanced: THREE.InstancedMesh<
    THREE.OctahedronGeometry,
    THREE.MeshBasicMaterial
  >;
  private readonly particles: Particle[] = [];
  private readonly rings: ShockRing[] = [];
  private readonly dummy = new THREE.Object3D();
  private readonly zeroMatrix = new THREE.Matrix4().makeScale(0, 0, 0);
  private readonly _vortexOffset = new THREE.Vector3();

  constructor() {
    const geo = new THREE.OctahedronGeometry(0.065, 0);
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.96,
    });
    this.instanced = new THREE.InstancedMesh(geo, mat, MAX_PARTICLES);
    this.instanced.frustumCulled = false;
    this.instanced.count=0;
    this.instanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.particles.push({
        active: false,
        life: 0,
        maxLife: 0.4,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        vortexCenter: new THREE.Vector3(),
        angularVel: 0,
        mode: 'burst',
        scale: 1,
        gravity: 9.5,
        drag: 0,
        twinkle: false,
        color: new THREE.Color(0xffffff),
      });
      this.instanced.setMatrixAt(i, this.zeroMatrix);
      this.instanced.setColorAt(i, new THREE.Color(0xffffff));
    }
    this.instanced.instanceMatrix.needsUpdate = true;
    if (this.instanced.instanceColor) {
      this.instanced.instanceColor.needsUpdate = true;
    }
    this.group.add(this.instanced, this.cinematic.group);

    const ringGeo = new THREE.RingGeometry(0.24, 0.34, 32);
    for (let i = 0; i < MAX_RINGS; i++) {
      const rMat = new THREE.MeshBasicMaterial({
        color: 0xffd166,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(ringGeo, rMat);
      mesh.visible = false;
      this.group.add(mesh);
      this.rings.push({
        mesh,
        life: 0,
        delay: 0,
        maxLife: 0.35,
        maxScale: 3.5,
        faceCamera: true,
        tiltX: 0,
        tiltZ: 0,
      });
    }
  }

  public spawnCinematicImpact(event: ImpactEvent, origin: THREE.Vector3, pack: GamePackId,
    dark: boolean, color?: number, spell?: unknown): void {
    this.cinematic.spawn(event, origin, pack, dark, color, spell);
  }

  public spawnBurst(
    origin: THREE.Vector3,
    colorHex: number,
    count = 16,
    speed = 4.2,
    size = 1.0,
  ): void {
    let spawned = 0;
    for (let i = 0; i < MAX_PARTICLES && spawned < count; i++) {
      const p = this.particles[i];
      if (p.active) continue;
      p.active = true;
      p.mode = 'burst';
      p.life = 0;
      p.maxLife = 0.24 + Math.random() * 0.26;
      p.pos.copy(origin);
      const theta = Math.random() * Math.PI * 2;
      const phi = (Math.random() - 0.35) * Math.PI;
      const spd = speed * (0.45 + Math.random() * 0.85);
      p.vel.set(
        Math.cos(theta) * Math.cos(phi) * spd,
        Math.sin(phi) * spd + 1.4,
        Math.sin(theta) * Math.cos(phi) * spd,
      );
      p.scale = size * (0.6 + Math.random() * 0.9);
      p.gravity = 9.5;
      p.drag = 0.2;
      p.twinkle = false;
      p.color.setHex(colorHex);
      this.instanced.setColorAt(i, p.color);
      spawned++;
    }
    if (spawned > 0 && this.instanced.instanceColor) {
      this.instanced.instanceColor.needsUpdate = true;
    }
  }

  /**
   * Emits branch-specific 3D particle shockwaves for Jab-Cross-Jab finishers:
   * - tempest: helical cyan-violet vortex + tilted counter-rotating shock rings
   * - solar: multi-stage crimson-gold starburst shockwaves + high-velocity embers
   * - seismic: expanding horizontal arena-floor quake rings + vertical pillar shards
   */
  public spawnBranchShockwave(
    branch: FinisherBranchId,
    impactPos: THREE.Vector3,
    groundPos: THREE.Vector3,
  ): void {
    if (branch === 'tempest') {
      this.spawnRing(impactPos, 0x38d9ff, 5.2, false, 0.46, 0, Math.PI * 0.28, 0.35);
      this.spawnRing(impactPos, 0xc084fc, 5.8, false, 0.5, 0.04, -Math.PI * 0.28, -0.35);
      this.spawnRing(impactPos, 0xffffff, 3.8, true, 0.32, 0.02);

      let spawned = 0;
      const palette = [0x38d9ff, 0x7df9ff, 0xc084fc, 0xffffff];
      for (let i = 0; i < MAX_PARTICLES && spawned < 38; i++) {
        const p = this.particles[i];
        if (p.active) continue;
        p.active = true;
        p.mode = 'vortex';
        p.life = 0;
        p.maxLife = 0.48 + Math.random() * 0.24;
        const angle = (spawned / 38) * Math.PI * 2;
        const radius = 0.22 + (spawned % 3) * 0.14;
        p.vortexCenter.copy(impactPos);
        p.pos.set(
          impactPos.x + Math.cos(angle) * radius,
          impactPos.y + (Math.random() - 0.5) * 0.24,
          impactPos.z + Math.sin(angle) * radius,
        );
        // vel.x = radial expansion, vel.y = vertical swirl speed, vel.z = unused
        p.vel.set(2.4 + Math.random() * 1.4, (Math.random() - 0.2) * 2.2, 0);
        p.angularVel = (spawned % 2 === 0 ? 1 : -1) * (10 + Math.random() * 6);
        p.scale = 1.05 + Math.random() * 0.65;
        p.gravity = 0;
        p.drag = 0.5;
        p.twinkle = true;
        p.color.setHex(palette[spawned % palette.length]);
        this.instanced.setColorAt(i, p.color);
        spawned++;
      }
      if (spawned > 0 && this.instanced.instanceColor) {
        this.instanced.instanceColor.needsUpdate = true;
      }
      return;
    }

    if (branch === 'seismic') {
      const floorPt = this._vortexOffset.copy(groundPos).setY(0.06);
      this.spawnRing(floorPt, 0xff9f1c, 5.6, false, 0.42, 0);
      floorPt.y = 0.09;
      this.spawnRing(floorPt, 0xffe08a, 7.2, false, 0.48, 0.055);
      floorPt.y = 0.12;
      this.spawnRing(floorPt, 0xff5400, 8.8, false, 0.54, 0.11);
      this.spawnRing(impactPos, 0xfff0b3, 4.2, true, 0.34, 0);

      let spawned = 0;
      const palette = [0xff9f1c, 0xff5400, 0xffe08a, 0xd9a13b];
      for (let i = 0; i < MAX_PARTICLES && spawned < 38; i++) {
        const p = this.particles[i];
        if (p.active) continue;
        p.active = true;
        p.mode = 'pillar';
        p.life = 0;
        p.maxLife = 0.52 + Math.random() * 0.28;
        const theta = Math.random() * Math.PI * 2;
        const ringR = 0.25 + Math.random() * 0.9;
        p.pos.set(
          groundPos.x + Math.cos(theta) * ringR,
          0.08 + Math.random() * 0.2,
          groundPos.z + Math.sin(theta) * ringR,
        );
        const outSpd = 1.6 + Math.random() * 2.8;
        p.vel.set(
          Math.cos(theta) * outSpd,
          6.4 + Math.random() * 4.8,
          Math.sin(theta) * outSpd,
        );
        p.scale = 1.25 + Math.random() * 0.85;
        p.gravity = 17.0;
        p.drag = 0.35;
        p.twinkle = false;
        p.color.setHex(palette[spawned % palette.length]);
        this.instanced.setColorAt(i, p.color);
        spawned++;
      }
      if (spawned > 0 && this.instanced.instanceColor) {
        this.instanced.instanceColor.needsUpdate = true;
      }
      return;
    }

    // Default / 'solar': Triple concentric crimson-gold starburst shockwaves
    this.spawnRing(impactPos, 0xffffff, 4.0, true, 0.32, 0);
    this.spawnRing(impactPos, 0xffd166, 5.4, true, 0.4, 0.045);
    this.spawnRing(impactPos, 0xff4733, 6.8, true, 0.48, 0.09);

    let spawned = 0;
    const palette = [0xff4733, 0xffb703, 0xfff3b0, 0xffffff];
    for (let i = 0; i < MAX_PARTICLES && spawned < 42; i++) {
      const p = this.particles[i];
      if (p.active) continue;
      p.active = true;
      p.mode = 'burst';
      p.life = 0;
      p.maxLife = 0.38 + Math.random() * 0.28;
      p.pos.copy(impactPos);
      const u = Math.random() * 2 - 1;
      const theta = Math.random() * Math.PI * 2;
      const r = Math.sqrt(Math.max(0, 1 - u * u));
      const spd = 4.5 + Math.random() * 4.2;
      p.vel.set(r * Math.cos(theta) * spd, u * spd + 0.8, r * Math.sin(theta) * spd);
      p.scale = 1.2 + Math.random() * 0.75;
      p.gravity = 4.5;
      p.drag = 1.1;
      p.twinkle = true;
      p.color.setHex(palette[spawned % palette.length]);
      this.instanced.setColorAt(i, p.color);
      spawned++;
    }
    if (spawned > 0 && this.instanced.instanceColor) {
      this.instanced.instanceColor.needsUpdate = true;
    }
  }

  /**
   * Launches a celebratory 3D spherical firework shell with shimmering trails and expanding ring.
   */
  public spawnFirework(
    origin: THREE.Vector3,
    palette: number[],
    count = 54,
  ): void {
    this.spawnRing(origin, palette[0], 5.6, true, 0.58);

    let spawned = 0;
    for (let i = 0; i < MAX_PARTICLES && spawned < count; i++) {
      const p = this.particles[i];
      if (p.active) continue;
      p.active = true;
      p.mode = 'burst';
      p.life = 0;
      p.maxLife = 1.05 + Math.random() * 0.75;
      p.pos.copy(origin);

      const u = Math.random() * 2 - 1;
      const theta = Math.random() * Math.PI * 2;
      const r = Math.sqrt(Math.max(0, 1 - u * u));
      const isCore = spawned < Math.floor(count * 0.22);
      const spd = isCore
        ? 1.8 + Math.random() * 1.4
        : 3.4 + Math.random() * 2.2;

      p.vel.set(
        r * Math.cos(theta) * spd,
        u * spd + 0.5,
        r * Math.sin(theta) * spd,
      );
      p.scale = isCore ? 1.5 + Math.random() * 0.5 : 1.05 + Math.random() * 0.75;
      p.gravity = 2.4;
      p.drag = 1.35;
      p.twinkle = true;
      p.color.setHex(isCore ? 0xfff6d1 : palette[spawned % palette.length]);
      this.instanced.setColorAt(i, p.color);
      spawned++;
    }
    if (spawned > 0 && this.instanced.instanceColor) {
      this.instanced.instanceColor.needsUpdate = true;
    }
  }

  public spawnRing(
    origin: THREE.Vector3,
    colorHex: number,
    maxScale = 4.0,
    faceCamera = true,
    maxLife = 0.36,
    delay = 0,
    tiltX = -Math.PI / 2,
    tiltZ = 0,
  ): void {
    const slot = this.rings.find((r) => !r.mesh.visible && r.delay <= 0) ?? this.rings[0];
    slot.mesh.position.copy(origin);
    slot.mesh.visible = delay <= 0;
    slot.mesh.material.color.setHex(colorHex);
    slot.mesh.material.opacity = delay <= 0 ? 0.92 : 0;
    slot.mesh.scale.setScalar(0.35);
    slot.tiltX = faceCamera ? 0 : tiltX;
    slot.tiltZ = faceCamera ? 0 : tiltZ;
    slot.mesh.rotation.set(slot.tiltX, 0, slot.tiltZ);
    slot.life = 0;
    slot.delay = delay;
    slot.maxLife = maxLife;
    slot.maxScale = maxScale;
    slot.faceCamera = faceCamera;
  }

  public update(dt: number, cameraPos?: THREE.Vector3): void {
    this.cinematic.update(dt, cameraPos);
    let anyDirty = false;
    let lastActive = -1;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        this.instanced.setMatrixAt(i, this.zeroMatrix);
        anyDirty = true;
        continue;
      }
      lastActive = i;
      const ratio = 1 - p.life / p.maxLife;
      if (p.mode === 'vortex') {
        this._vortexOffset.subVectors(p.pos, p.vortexCenter);
        const angleStep = p.angularVel * dt;
        const cosA = Math.cos(angleStep);
        const sinA = Math.sin(angleStep);
        const rx = this._vortexOffset.x * cosA - this._vortexOffset.z * sinA;
        const rz = this._vortexOffset.x * sinA + this._vortexOffset.z * cosA;
        const len = Math.max(0.05, Math.hypot(rx, rz));
        const expand = p.vel.x * dt;
        p.pos.set(
          p.vortexCenter.x + rx * ((len + expand) / len),
          p.pos.y + p.vel.y * dt,
          p.vortexCenter.z + rz * ((len + expand) / len),
        );
      } else {
        if (p.drag > 0) {
          const damp = Math.exp(-p.drag * dt);
          p.vel.multiplyScalar(damp);
        }
        p.vel.y -= p.gravity * dt;
        p.pos.addScaledVector(p.vel, dt);
        if (p.mode === 'pillar' && p.pos.y < 0.04) {
          p.pos.y = 0.04;
          p.vel.y = Math.abs(p.vel.y) * 0.25;
        }
      }

      this.dummy.position.copy(p.pos);
      this.dummy.rotation.set(p.life * 8, p.life * 6, 0);
      const twinkleMult =
        p.twinkle && ratio < 0.45
          ? 0.65 + 0.55 * Math.abs(Math.sin(p.life * 28 + i))
          : 1;
      this.dummy.scale.setScalar(p.scale * ratio * twinkleMult);
      this.dummy.updateMatrix();
      this.instanced.setMatrixAt(i, this.dummy.matrix);
      anyDirty = true;
    }
    this.instanced.count=lastActive+1;
    if (anyDirty) {
      this.instanced.instanceMatrix.needsUpdate = true;
    }

    for (const r of this.rings) {
      if (!r.mesh.visible && r.delay <= 0) continue;
      if (r.delay > 0) {
        r.delay -= dt;
        if (r.delay <= 0) {
          r.mesh.visible = true;
          r.mesh.material.opacity = 0.92;
        } else {
          continue;
        }
      }
      r.life += dt;
      if (r.life >= r.maxLife) {
        r.mesh.visible = false;
        r.delay = 0;
        continue;
      }
      const t = r.life / r.maxLife;
      const eased = 1 - Math.pow(1 - t, 3);
      r.mesh.scale.setScalar(0.35 + eased * r.maxScale);
      r.mesh.material.opacity = (1 - t) * 0.88;
      if (cameraPos && r.faceCamera) {
        r.mesh.lookAt(cameraPos);
      }
    }
  }

  public clear(): void {
    this.cinematic.clear();
    for(let i=0;i<MAX_PARTICLES;i++) {
      this.particles[i].active=false;
      this.instanced.setMatrixAt(i,this.zeroMatrix);
    }
    this.instanced.count=0;
    this.instanced.instanceMatrix.needsUpdate=true;
    for(const ring of this.rings){ring.mesh.visible=false;ring.delay=0;}
  }

  public dispose(): void {
    this.cinematic.dispose();
    this.instanced.dispose();
    this.instanced.geometry.dispose();
    this.instanced.material.dispose();
    for (const r of this.rings) {
      r.mesh.material.dispose();
    }
    if (this.rings.length > 0) {
      this.rings[0].mesh.geometry.dispose();
    }
  }
}
