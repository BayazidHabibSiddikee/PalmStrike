import * as THREE from 'three';
import { MoveType } from './types.ts';
import { CombatParticles } from './particles.ts';
import { makeCrescentGeometry, createArcaneGlowTexture } from './game/cinematicImpact.ts';
import { SPELL_APPEARANCE, SPELL_MOVES, spellGlyphTexture, spellColor, MAX_SERVER_SPELLS, type SpellMove, type ServerSpellView, type ReplaySpellFrame, parseReplaySpells } from './game/spellArt.ts';

export interface ProjectileLaunchOpts {
  owner: 'p1' | 'p2';
  origin: THREE.Vector3;
  speed: number;
  colorHex: number;
  scale?: number;
  spell?: SpellMove;
  dark?: boolean;
  destination?:THREE.Vector3;
  keepLaunchFrame?:boolean;
  onImpact: (impactPos: THREE.Vector3) => void;
}

interface PooledProjectile {
  group: THREE.Group;
  coreMat: THREE.MeshBasicMaterial;
  core: THREE.Mesh;
  glyph: THREE.Sprite;
  spell: SpellMove | null;
  dark: boolean;
  launchId:number;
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
  destination:THREE.Vector3|null;
  keepLaunchFrame:boolean;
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
  private readonly glyphTextures = new Map(SPELL_MOVES.map(move=>[move,spellGlyphTexture(move)]));
  private readonly coreGeo = new THREE.SphereGeometry(0.105,12,8);
  private readonly haloGeo = new THREE.TorusGeometry(0.18,0.022,6,18);
  private readonly remoteSlots: Array<{id:number|null; projectile:PooledProjectile; twin?:PooledProjectile}> = [];
  private readonly zAxis = new THREE.Vector3(0,0,1);
  private launchSeq=0;
  private readonly castSigils:THREE.Sprite[]=[];
  private castCount=0;
  private readonly _dir = new THREE.Vector3();
  private readonly _target = new THREE.Vector3();

  constructor() {
    const slashGeo = makeCrescentGeometry();
    this.ownedGeos.push(this.coreGeo, this.haloGeo, slashGeo);
    for(let i=0;i<MAX_PROJECTILES;i++)this.projectiles.push(this.makeProjectile());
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

  private makeProjectile(): PooledProjectile {
    const group=new THREE.Group();
    const coreMat=new THREE.MeshBasicMaterial({color:0xffffff,toneMapped:false});
    const haloMat=new THREE.MeshBasicMaterial({color:0xc084fc,transparent:true,opacity:.78,
      blending:THREE.AdditiveBlending,depthWrite:false,toneMapped:false});
    const glowMat=new THREE.SpriteMaterial({map:this.glowTexture,color:0xc084fc,transparent:true,
      blending:THREE.AdditiveBlending,depthWrite:false,toneMapped:false,opacity:.72});
    const glyphMat=new THREE.SpriteMaterial({map:this.glyphTextures.get(SPELL_MOVES[0]),color:0xffffff,transparent:true,
      blending:THREE.AdditiveBlending,depthWrite:false,toneMapped:false,opacity:.8});
    const core=new THREE.Mesh(this.coreGeo,coreMat),halo=new THREE.Mesh(this.haloGeo,haloMat);
    const glow=new THREE.Sprite(glowMat),glyph=new THREE.Sprite(glyphMat);glyph.visible=false;
    this.ownedMats.push(coreMat,haloMat,glowMat,glyphMat);
    group.add(core,halo,glow,glyph);group.visible=false;this.group.add(group);
    return {group,coreMat,core,haloMat,halo,glow,glyph,spell:null,dark:false,launchId:0,active:false,owner:'p1',
      speed:9.5,life:0,maxLife:1.35,trailTimer:0,colorHex:0xc084fc,onImpact:null,destination:null,keepLaunchFrame:false};
  }

  private configureVisual(p:PooledProjectile,move:SpellMove|null,dark:boolean,colorHex:number,scale:number):void {
    p.spell=move;p.dark=dark;p.colorHex=colorHex;p.life=0;
    p.group.name=move===MoveType.SPECIAL?'Chi projectile':'Spell projectile';
    p.group.scale.setScalar(scale);p.group.quaternion.identity();p.group.visible=true;
    p.halo.rotation.set(0,0,0);p.glow.material.rotation=0;p.glyph.material.rotation=0;
    const art=move?SPELL_APPEARANCE[move]:null;
    const secondary=art?(dark?art.darkSecondary:art.secondary):0xffffff;
    p.coreMat.color.setHex(secondary);
    p.haloMat.color.setHex(colorHex);p.haloMat.opacity=.78;
    p.glow.material.color.setHex(colorHex);p.glow.material.opacity=.72;
    p.core.scale.set(...(art?.core??[1,1,1]));
    p.halo.scale.set(...(art?.ring??[1,1,1]));
    p.glow.scale.set(art?.glowSize??.83,art?.glowSize??.83,1);
    p.glyph.visible=!!art;
    if(art&&move){
      p.glyph.material.map=this.glyphTextures.get(move)!;
      p.glyph.material.color.setHex(secondary);
      p.glyph.scale.set(art.glyphSize,art.glyphSize,1);
    }
  }

  private animateVisual(p:PooledProjectile,dt:number,direction:THREE.Vector3):void {
    const art=p.spell?SPELL_APPEARANCE[p.spell]:null,spin=art?.spin??11;
    if(direction.lengthSq()>1e-8)p.group.quaternion.setFromUnitVectors(this.zAxis,direction.normalize());
    p.halo.rotation.z=p.life*spin;p.halo.rotation.x=p.life*spin*.52;
    const pulse=.88+.12*Math.sin(p.life*17);
    const size=(art?.glowSize??.83)*pulse;p.glow.scale.set(size,size,1);
    p.glow.material.rotation=p.life*2.8;p.glow.material.opacity=.64+.08*pulse;
    if(art){p.glyph.material.rotation=-p.life*spin*.34;p.glyph.material.opacity=.67+.14*pulse;}
  }

  /** Render only the positions reported by the authoritative server. No local
   * onImpact callback, damage, projectile spawning from inputs, or new network. */
  public syncServerSpells(spells:readonly ServerSpellView[],fighters:readonly {id:string;x:number;z:number}[],dt:number,dark:boolean):void {
    const accepted=spells.slice(0,MAX_SERVER_SPELLS);
    for(const slot of this.remoteSlots){
      if(slot.id!==null&&!accepted.some(s=>s.id===slot.id)){
        slot.id=null;slot.projectile.group.visible=false;if(slot.twin)slot.twin.group.visible=false;
      }
    }
    for(const s of accepted){
      let slot=this.remoteSlots.find(r=>r.id===s.id);
      if(!slot){
        slot=this.remoteSlots.find(r=>r.id===null);
        if(!slot&&this.remoteSlots.length<MAX_SERVER_SPELLS){
          slot={id:null,projectile:this.makeProjectile()};this.remoteSlots.push(slot);
        }
        if(!slot)continue;
        slot.id=s.id;
        this.configureVisual(slot.projectile,s.move,dark,spellColor(s.move,dark),s.move===MoveType.SPECIAL?2.1:1);
        if(s.move===MoveType.SPECIAL){
          slot.twin??=this.makeProjectile();
          this.configureVisual(slot.twin,s.move,dark,spellColor(s.move,dark),2.1);
          slot.twin.group.position.set(s.x,1.24,s.z);
        }else if(slot.twin)slot.twin.group.visible=false;
        slot.projectile.group.position.set(s.x,1.24,s.z);
      }
      const p=slot.projectile;
      p.life+=Math.max(0,dt);
      this._target.set(s.x,1.24,s.z);
      p.group.position.lerp(this._target,1-Math.exp(-24*Math.max(0,dt)));
      const target=fighters.find(f=>f.id===s.targetId);
      if(target)this._dir.set(target.x-p.group.position.x,0,target.z-p.group.position.z);
      else this._dir.set(0,0,0);
      this.animateVisual(p,dt,this._dir);
      if(slot.twin?.group.visible&&s.move===MoveType.SPECIAL){
        const twin=slot.twin;
        twin.life=p.life;
        const dx=target?target.x-s.x:0,dz=target?target.z-s.z:1;
        const d=Math.hypot(dx,dz)||1;
        twin.group.position.copy(p.group.position).addScaledVector(this._dir.set(dz/d,0,-dx/d),.6);
        this.animateVisual(twin,dt,this._dir.set(dx,0,dz));
      }
    }
  }

  public captureSpellFrames():ReplaySpellFrame[]|undefined {
    const list=this.projectiles.filter(p=>p.active&&p.spell).map(p=>({
      id:p.launchId,move:p.spell!,owner:p.owner,x:p.group.position.x,y:p.group.position.y,z:p.group.position.z,
      age:p.life,color:p.colorHex,dark:p.dark,scale:p.group.scale.x,
    }));
    return list.length?list:undefined;
  }

  /** Replay uses recorded positions and age. It never re-simulates a hit. */
  public syncReplaySpells(frames:unknown,p1:THREE.Vector3,p2:THREE.Vector3):void {
    const accepted=parseReplaySpells(frames);
    for(const slot of this.remoteSlots)if(slot.twin)slot.twin.group.visible=false;
    for(const slot of this.remoteSlots)if(slot.id!==null&&!accepted.some(s=>s.id===slot.id)){
      slot.id=null;slot.projectile.group.visible=false;if(slot.twin)slot.twin.group.visible=false;
    }
    for(const s of accepted){
      let slot=this.remoteSlots.find(r=>r.id===s.id);
      if(!slot){
        slot=this.remoteSlots.find(r=>r.id===null);
        if(!slot&&this.remoteSlots.length<MAX_SERVER_SPELLS){
          slot={id:null,projectile:this.makeProjectile()};this.remoteSlots.push(slot);
        }
        if(!slot)continue;
        slot.id=s.id;this.configureVisual(slot.projectile,s.move,s.dark,s.color,s.scale);
      }
      const p=slot.projectile;p.life=s.age;p.group.position.set(s.x,s.y,s.z);
      const target=s.owner==='p1'?p2:p1;
      this._dir.set(target.x-s.x,1.24-s.y,target.z-s.z);
      this.animateVisual(p,0,this._dir);
    }
  }

  public beginCastFrame():void {
    this.castCount=0;for(const sigil of this.castSigils)sigil.visible=false;
  }
  public showCastSigil(move:SpellMove,origin:THREE.Vector3,progress:number,dark:boolean):void {
    if(this.castCount>=8||!Number.isFinite(progress)||progress<0||progress>.42)return;
    let sigil=this.castSigils[this.castCount];
    if(!sigil){
      const material=new THREE.SpriteMaterial({map:this.glyphTextures.get(move),transparent:true,
        blending:THREE.AdditiveBlending,depthWrite:false,toneMapped:false});
      sigil=new THREE.Sprite(material);sigil.name='Casting sigil';
      this.ownedMats.push(material);this.castSigils.push(sigil);this.group.add(sigil);
    }
    this.castCount++;
    const art=SPELL_APPEARANCE[move],t=progress/.42;
    sigil.material.map=this.glyphTextures.get(move)!;
    sigil.material.color.setHex(dark?art.darkSecondary:art.secondary);
    sigil.material.opacity=.26+.6*t;sigil.material.rotation=t*Math.PI*.9;
    sigil.position.copy(origin);const scale=art.glyphSize*(.5+.6*t);
    sigil.scale.set(scale,scale,1);sigil.visible=true;
  }

  public clearServerSpells():void{
    for(const slot of this.remoteSlots){slot.id=null;slot.projectile.group.visible=false;if(slot.twin)slot.twin.group.visible=false;}
  }

  /** One charged cast, two visible projectiles, one damage resolution.
   * Use the first arriving orb rather than tying damage to one pool slot. */
  public launchTwinChi(owner:'p1'|'p2',left:THREE.Vector3,right:THREE.Vector3,dark:boolean,
    onImpact:(position:THREE.Vector3)=>void,destination?:THREE.Vector3):void{
    let resolved=false;
    const impact=(position:THREE.Vector3)=>{
      if(resolved)return;
      resolved=true;
      onImpact(position);
    };
    for(const origin of [left,right])this.launchProjectile({
      owner,origin,speed:8.5,colorHex:spellColor(MoveType.SPECIAL,dark),
      spell:MoveType.SPECIAL,dark,scale:2.1,onImpact:impact,destination,keepLaunchFrame:true,
    });
  }

  public launchProjectile(opts: ProjectileLaunchOpts): void {
    const slot =
      this.projectiles.find((p) => !p.active) ?? this.projectiles[0];
    slot.active = true;
    slot.launchId=++this.launchSeq;
    slot.owner = opts.owner;
    slot.speed = opts.speed;
    slot.life = 0;
    slot.maxLife = 1.35;
    slot.trailTimer = 0;
    slot.colorHex = opts.colorHex;
    slot.onImpact = opts.onImpact;
    slot.destination=opts.destination?.clone()??null;
    slot.keepLaunchFrame=opts.keepLaunchFrame===true;
    slot.group.position.copy(opts.origin);
    this.configureVisual(slot,opts.spell??null,!!opts.dark,opts.colorHex,opts.scale??1);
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
    this.clearServerSpells();
    this.beginCastFrame();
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
    chiDt=dt,
  ): void {
    for (const p of this.projectiles) {
      if (!p.active) continue;
      const newborn=p.life===0;
      const elapsed=p.spell===MoveType.SPECIAL?Math.max(0,Math.min(.2,chiDt)):dt;
      p.life += elapsed;
      if(newborn&&p.keepLaunchFrame)continue; // guaranteed visible launch frame
      if (p.life >= p.maxLife) {
        p.active = false;
        p.group.visible = false;
        p.onImpact = null;
        continue;
      }

      const tgtBase = p.owner === 'p1' ? p2Pos : p1Pos;
      if(p.destination)this._target.copy(p.destination);
      else this._target.set(tgtBase.x, 1.24, tgtBase.z);
      this._dir.subVectors(this._target, p.group.position);
      const dist = this._dir.length();
      if (dist <= 0.45 + p.speed * elapsed) {
        const cb = p.onImpact;
        const hitPos = dist > 0.45 ? this._target.clone() : p.group.position.clone();
        p.active = false;
        p.group.visible = false;
        p.onImpact = null;
        cb?.(hitPos);
        continue;
      }

      this._dir.divideScalar(dist);
      p.group.position.addScaledVector(this._dir, p.speed * elapsed);
      this.animateVisual(p,elapsed,this._dir);

      p.trailTimer -= elapsed;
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
    for(const tex of this.glyphTextures.values())tex.dispose();
  }
}
