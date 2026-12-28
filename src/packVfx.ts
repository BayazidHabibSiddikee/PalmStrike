import * as THREE from 'three';
import { CombatParticles } from './particles.ts';
import { makeCrescentGeometry, createArcaneGlowTexture } from './game/cinematicImpact.ts';

export interface ProjectileLaunchOpts {
  owner: 'p1' | 'p2';
  origin: THREE.Vector3;
  speed: number;
  colorHex: number;
  scale?: number;
  onImpact: (impactPos: THREE.Vector3) => void;
}

interface PooledProjectile {
  group: THREE.Group;
  coreMat: THREE.MeshBasicMaterial;
  haloMat: THREE.MeshBasicMaterial;
  halo: THREE.Mesh;
  glow: THREE.Sprite;
  active: boolean;
  owner: 'p1' | 'p2';
  speed: number;
  life: number;
  maxLife: number;
  trailTimer: number;
  colorHex: number;
  onImpact: ((pos: THREE.Vector3) => void) | null;
}

interface PooledSlashArc {
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  active: boolean;
  life: number;
  maxLife: number;
  baseScale: number;
  sweepDir: number;
}

const MAX_PROJECTILES = 10;
const MAX_SLASHES = 8;

export class PackVfxEngine {
  public readonly group = new THREE.Group();
  private readonly projectiles: PooledProjectile[] = [];
  private readonly slashes: PooledSlashArc[] = [];
  private readonly ownedGeos: THREE.BufferGeometry[] = [];
  private readonly ownedMats: THREE.Material[] = [];
  private readonly glowTexture = createArcaneGlowTexture();
  private readonly _dir = new THREE.Vector3();
  private readonly _target = new THREE.Vector3();

  constructor() {
    const coreGeo = new THREE.SphereGeometry(0.105, 12, 8);
    const haloGeo = new THREE.TorusGeometry(0.18, 0.022, 6, 18);
    const slashGeo = makeCrescentGeometry();
    this.ownedGeos.push(coreGeo, haloGeo, slashGeo);

    for (let i = 0; i < MAX_PROJECTILES; i++) {
      const grp = new THREE.Group();
      const coreMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
      const haloMat = new THREE.MeshBasicMaterial({
        color: 0xc084fc,
        transparent: true,
        opacity: 0.78,
        blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
      });
      const glowMat = new THREE.SpriteMaterial({
        map: this.glowTexture, color: 0xc084fc, transparent: true,
        blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, opacity: .72,
      });
      const glow = new THREE.Sprite(glowMat);
      glow.scale.set(.83,.83,1);
      this.ownedMats.push(coreMat, haloMat, glowMat);

      const core = new THREE.Mesh(coreGeo, coreMat);
      const halo = new THREE.Mesh(haloGeo, haloMat);
      grp.add(core);
      grp.add(halo, glow);
      grp.visible = false;
      this.group.add(grp);

      this.projectiles.push({
        group: grp,
        coreMat,
        haloMat,
        halo,
        glow,
        active: false,
        owner: 'p1',
        speed: 9.5,
        life: 0,
        maxLife: 1.35,
        trailTimer: 0,
        colorHex: 0xc084fc,
        onImpact: null,
      });
    }

    for (let i = 0; i < MAX_SLASHES; i++) {
      const sMat = new THREE.MeshBasicMaterial({
        color: 0x80d8ff,
        transparent: true,
        opacity: 0.9,
        side: THREE.DoubleSide,
        depthWrite: false,
        vertexColors:true, blending:THREE.AdditiveBlending, toneMapped:false,
      });
      this.ownedMats.push(sMat);
      const mesh = new THREE.Mesh(slashGeo, sMat);
      mesh.visible = false;
      this.group.add(mesh);
      this.slashes.push({
        mesh,
        active: false,
        life: 0,
        maxLife: 0.24,
        baseScale: 1,
        sweepDir: 1,
      });
    }
  }

  public launchProjectile(opts: ProjectileLaunchOpts): void {
    const slot =
      this.projectiles.find((p) => !p.active) ?? this.projectiles[0];
    slot.active = true;
    slot.owner = opts.owner;
    slot.speed = opts.speed;
    slot.life = 0;
    slot.maxLife = 1.35;
    slot.trailTimer = 0;
    slot.colorHex = opts.colorHex;
    slot.onImpact = opts.onImpact;
    slot.group.position.copy(opts.origin);
    slot.group.scale.setScalar(opts.scale ?? 1.0);
    slot.coreMat.color.setHex(0xffffff);
    slot.haloMat.color.setHex(opts.colorHex);
    slot.haloMat.opacity = 0.78;
    slot.halo.rotation.set(0,0,0);
    slot.glow.material.color.setHex(opts.colorHex);
    slot.glow.material.rotation=0;slot.glow.scale.set(.83,.83,1);
    slot.glow.material.opacity=.72;
    slot.group.visible = true;
  }

  public spawnSlashArc(
    origin: THREE.Vector3,
    yaw: number,
    tiltZ: number,
    colorHex: number,
    scale = 1.0,
    sweepDir = 1,
  ): void {
    const slot = this.slashes.find((s) => !s.active) ?? this.slashes[0];
    slot.active = true;
    slot.life = 0;
    slot.maxLife = 0.24;
    slot.baseScale = scale;
    slot.sweepDir = sweepDir;
    slot.mesh.position.copy(origin);
    slot.mesh.rotation.set(Math.PI * 0.48, yaw - Math.PI * 0.35, tiltZ);
    slot.mesh.scale.setScalar(scale * 0.72);
    slot.mesh.material.color.setHex(colorHex);
    slot.mesh.material.opacity = 0.92;
    slot.mesh.visible = true;
  }

  public clear(): void {
    for (const p of this.projectiles) {
      p.active = false;
      p.group.visible = false;
      p.onImpact = null;
    }
    for (const s of this.slashes) {
      s.active = false;
      s.mesh.visible = false;
    }
  }

  public update(
    dt: number,
    p1Pos: THREE.Vector3,
    p2Pos: THREE.Vector3,
    particles: CombatParticles,
  ): void {
    for (const p of this.projectiles) {
      if (!p.active) continue;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        p.group.visible = false;
        p.onImpact = null;
        continue;
      }

      const tgtBase = p.owner === 'p1' ? p2Pos : p1Pos;
      this._target.set(tgtBase.x, 1.24, tgtBase.z);
      this._dir.subVectors(this._target, p.group.position);
      const dist = this._dir.length();
      if (dist <= 0.45) {
        const cb = p.onImpact;
        const hitPos = p.group.position.clone();
        p.active = false;
        p.group.visible = false;
        p.onImpact = null;
        cb?.(hitPos);
        continue;
      }

      this._dir.divideScalar(dist);
      p.group.position.addScaledVector(this._dir, p.speed * dt);
      p.halo.rotation.z += dt * 11;
      p.halo.rotation.x += dt * 7;
      const pulse=.88+.12*Math.sin(p.life*17);
      p.glow.scale.set(.83*pulse,.83*pulse,1);
      p.glow.material.rotation=p.life*2.8;
      p.glow.material.opacity=.64+.08*pulse;

      p.trailTimer -= dt;
      if (p.trailTimer <= 0) {
        p.trailTimer = 0.035;
        particles.spawnBurst(p.group.position, p.colorHex, 2, 1.8, 0.55);
      }
    }

    for (const s of this.slashes) {
      if (!s.active) continue;
      s.life += dt;
      if (s.life >= s.maxLife) {
        s.active = false;
        s.mesh.visible = false;
        continue;
      }
      const t = s.life / s.maxLife;
      const eased = 1 - Math.pow(1 - t, 3);
      s.mesh.scale.setScalar(s.baseScale * (0.72 + eased * 0.65));
      s.mesh.rotation.y += s.sweepDir * dt * 7.5;
      s.mesh.material.opacity = (1 - t) * 0.9;
    }
  }

  public dispose(): void {
    this.clear();
    for (const g of this.ownedGeos) g.dispose();
    for (const m of this.ownedMats) m.dispose();
    this.glowTexture.dispose();
  }
}
