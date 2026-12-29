// Presentation-only camera: this never changes fighter positions, input or hitboxes.
import * as THREE from 'three';
import type {CameraClearance} from './cameraClearance.ts';
import {normalizeFightViewpoint,type FightViewpoint} from './fightViewpoint.ts';

export interface FighterCameraPoint { x: number; z: number }
export interface CameraEffects {
  zoom: number;
  shake: number;
  reduced: boolean;
  smooth: boolean;
}

const clamp = THREE.MathUtils.clamp;
const follow = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);
const degrees = THREE.MathUtils.degToRad;
const padding = [-.72,.72] as const;
const heights = [0,2.45] as const;

/** A stable, fixed-side broadcast rig. It fits padded fighter silhouettes rather
 * than relying on their separation alone, including perspective depth. */
export class FightCamera {
  private readonly aim = new THREE.Vector3();
  private readonly position = new THREE.Vector3();
  private readonly right = new THREE.Vector3();
  private readonly up = new THREE.Vector3();
  private readonly back = new THREE.Vector3();
  private readonly delta = new THREE.Vector3();
  private readonly desiredAim = new THREE.Vector3();
  private readonly restAim = new THREE.Vector3();
  private readonly restPosition = new THREE.Vector3();
  private readonly defaultPoints: readonly FighterCameraPoint[] = [{x: 0, z: 0}];
  private initialized = false;
  private kind = '';
  private distance = 5;
  private elevation = .24;
  private yaw = .76;
  private clock = 0;
  private aspect = 0;
  private view: FightViewpoint = 'adaptive';
  private clearancePitch = 0;
  private clearanceHold = 0;

  reset(): void {
    this.initialized = false;
    this.clock = 0;
    this.clearancePitch = 0;
    this.clearanceHold = 0;
  }

  /** Camera-space fit with room for gloves, kicks, head and foot positions.
   * Tests use the real Three projection to check the entire silhouette. */
  private fit(points: readonly FighterCameraPoint[], fov: number, aspect: number): number {
    const tangent = Math.tan(degrees(fov / 2));
    const horizontal = tangent * aspect * .84;
    const vertical = tangent * .80;
    let required = 3.8;
    for (const p of points) {
      if (!Number.isFinite(p.x) || !Number.isFinite(p.z)) continue;
      for (const x of padding) for (const z of padding) for (const y of heights) {
        this.delta.set(p.x+x, y, p.z+z).sub(this.aim);
        const depth = this.delta.dot(this.back);
        required = Math.max(required,
          depth + .25,
          depth + Math.abs(this.delta.dot(this.right)) / horizontal,
          depth + Math.abs(this.delta.dot(this.up)) / vertical);
      }
    }
    return required;
  }

  private basis(pitch:number):void {
    this.back.set(Math.sin(this.yaw)*Math.cos(pitch),Math.sin(pitch),Math.cos(this.yaw)*Math.cos(pitch));
    this.right.set(Math.cos(this.yaw),0,-Math.sin(this.yaw));
    this.up.crossVectors(this.back,this.right);
  }

  private lens(camera: THREE.PerspectiveCamera, fov: number): void {
    if (Math.abs(camera.fov - fov) > 1e-6) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
  }

  private apply(camera: THREE.PerspectiveCamera, dt: number, effects: CameraEffects): void {
    // Coherent oscillation instead of uncorrelated random jitter every frame.
    // Keep offsets outside the base pose to avoid accumulating drift.
    this.clock += dt;
    camera.position.copy(this.position);
    if (!effects.reduced && effects.shake > 0) {
      const amplitude = Math.min(.14, effects.shake * .32) * (effects.smooth ? .45 : 1);
      camera.position.x += Math.sin(this.clock * 47) * amplitude;
      camera.position.y += Math.sin(this.clock * 61 + .8) * amplitude * .62;
      camera.position.z += Math.cos(this.clock * 37) * amplitude * .25;
    }
    camera.lookAt(this.aim);
    camera.updateMatrixWorld(true);
  }

  frame(camera: THREE.PerspectiveCamera, fighters: readonly FighterCameraPoint[], seconds: number,
        baseFov: number, effects: CameraEffects, kind = 'combat', view: FightViewpoint = 'adaptive', clearance?: CameraClearance): void {
    view = normalizeFightViewpoint(view);
    const dt = clamp(Number.isFinite(seconds) ? seconds : 0, 0, .1);
    const aspect = Math.max(.15, Number.isFinite(camera.aspect) ? camera.aspect : 1);
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity, count = 0;
    let first: FighterCameraPoint | undefined, second: FighterCameraPoint | undefined;
    for (const p of fighters) {
      if (!Number.isFinite(p.x) || !Number.isFinite(p.z)) continue;
      minX = Math.min(minX,p.x); maxX = Math.max(maxX,p.x);
      minZ = Math.min(minZ,p.z); maxZ = Math.max(maxZ,p.z);
      if (count === 0) first = p; else if (count === 1) second = p;
      count++;
    }
    const points = count ? fighters : this.defaultPoints;
    const span = count ? Math.hypot(maxX-minX,maxZ-minZ) : 0;
    this.desiredAim.set(count ? (minX+maxX)*.5 : 0, 1.20, count ? (minZ+maxZ)*.5 : 0);
    const fresh = !this.initialized || this.kind !== kind || (effects.reduced && this.view !== view);
    this.view = view;
    const rotated = this.aspect !== aspect;
    this.aspect = aspect;
    // Portrait widens the lens instead of making fighters tiny. Wider fights
    // get a higher viewpoint, but the lens never flips to the opposite side.
    let desiredYaw = view === 'side' ? 1.38 : .76;
    if (view === 'adaptive' && !effects.reduced && count === 2 && first && second && span > 1.2) {
      // Prefer a mild side-on angle, identical for either fighter ordering.
      const dx = second.x - first.x, dz = second.z - first.z;
      const alignment = (dx*Math.sin(.76)+dz*Math.cos(.76))*(dx*Math.cos(.76)-dz*Math.sin(.76))/(span*span);
      desiredYaw -= clamp(alignment*1.05, -.36, .36);
    }
    // Raise the rig as the group approaches the camera-facing rim, where
    // low-angle shots can look through outer lamps and roof trim.
    const towardRim = this.desiredAim.x*Math.sin(desiredYaw)+this.desiredAim.z*Math.cos(desiredYaw);
    const basePitch = view === 'tactical' ? .88 : view === 'wide' ? .46 : view === 'side' ? .29 : .22;
    const desiredElevation = clamp(basePitch + Math.max(0,span-2.5)*.037 +
      Math.max(0,1-aspect)*(.40 + .10*span) + clamp((towardRim-1.3)*.19,0,.60), basePitch, view === 'tactical' ? 1.28 : 1.14);
    if (fresh) {
      this.aim.copy(this.desiredAim);
      this.elevation = desiredElevation;
      this.yaw = desiredYaw;
      this.clock = 0;
      this.clearancePitch = 0;
      this.clearanceHold = 0;
    } else {
      this.aim.lerp(this.desiredAim, follow(5.5,dt));
      this.elevation += (desiredElevation-this.elevation)*follow(desiredElevation>this.elevation?6:3,dt);
      this.yaw += (desiredYaw-this.yaw)*follow(2.3,dt);
    }
    const natural = clamp(baseFov, 44, 60) + (view === 'wide' ? 5 : 0);
    const portrait = clamp((1.2-aspect)*20,0,17);
    // Limit combat punch-in; the silhouette fit still has final authority.
    const targetFov = natural + portrait - (effects.reduced ? 0 : clamp(effects.zoom,0,4)*.6);
    const fov = fresh || rotated ? targetFov : THREE.MathUtils.lerp(camera.fov,targetFov,follow(7,dt));
    this.lens(camera,fov);
    // Hold a raised recovery angle, then gradually release after obstruction.
    // Follow the desired pose normally; the barrier never affects simulation.
    const previousClearancePitch=this.clearancePitch;
    this.clearanceHold=Math.max(0,this.clearanceHold-dt);
    if(this.clearanceHold===0)this.clearancePitch = Math.max(0,this.clearancePitch-dt*.42);
    let pitch=Math.max(this.elevation,this.clearancePitch);
    this.basis(pitch);
    const required = this.fit(points, fov, aspect);
    // Dolly out before clipping; glide back in slowly. Extra framing margin
    // absorbs normal movement without zoom pumping or missing a fighter.
    const desiredDistance = Math.max(view === 'wide' ? 7.4 : view === 'tactical' ? 5.8 : 4.65, required*1.075);
    this.distance = fresh || rotated ? desiredDistance : Math.max(required,
      THREE.MathUtils.lerp(this.distance,desiredDistance,follow(desiredDistance>this.distance ? 9 : 2.6,dt)));
    this.position.copy(this.aim).addScaledVector(this.back,this.distance);
    if(clearance?.blocked(this.position,points)){
      // Raise until the finite sightlines clear. Each step recomputes the
      // frustum fit; wide portrait shots can move above intervening roofs.
      // Preserve the selected dolly distance first. If necessary, try a
      // compact top-down shot rather than passing through the obstruction.
      const heldDistance=this.distance;
      for(let pass=0;pass<7;pass++){
        pitch = pass===6 ? 1.47 :
          pass===0 && previousClearancePitch>pitch+.001 ? previousClearancePitch : Math.min(1.47,pitch+.19);
        this.basis(pitch);
        this.distance=Math.max(pass<3?heldDistance:4.65,this.fit(points,fov,aspect)*1.075);
        this.position.copy(this.aim).addScaledVector(this.back,this.distance);
        if(!clearance.blocked(this.position,points)||(pitch>=1.47&&pass>=3))break;
      }
      this.clearancePitch=pitch;
      this.clearanceHold=.45;
    }
    this.initialized = true;
    this.kind = kind;
    this.apply(camera,dt,effects);
    // An impact offset must not put the camera back behind a prop.
    if(clearance && effects.shake>0 && !effects.reduced && clearance.blocked(camera.position,points)){
      camera.position.copy(this.position);
      camera.lookAt(this.aim);
      camera.updateMatrixWorld(true);
    }
  }

  /** Local eye-level view; remains independent of combat and network state. */
  firstPerson(camera:THREE.PerspectiveCamera, head:THREE.Vector3, rival:FighterCameraPoint,
              facing:THREE.Vector3, seconds:number):void {
    const dt=clamp(Number.isFinite(seconds)?seconds:0,0,.1);
    this.delta.set(rival.x-head.x,0,rival.z-head.z);
    const length=this.delta.length();
    if(length>.04)this.delta.divideScalar(length);
    else this.delta.copy(facing).setY(0).normalize();
    if(this.delta.lengthSq()<.01)this.delta.set(0,0,1);
    // Head geometry is omitted in this view; keep the camera just ahead of
    // the eye anchor and the real animated arms in the lower field of view.
    this.restPosition.copy(head).addScaledVector(this.delta,.035);
    const distance=Math.max(.65,length);
    this.desiredAim.copy(this.restPosition).addScaledVector(this.delta,distance);
    this.desiredAim.y=THREE.MathUtils.lerp(head.y,1.20,clamp(distance/2,.45,1));
    const fresh=!this.initialized||this.kind!=='fpv';
    if(fresh){this.position.copy(this.restPosition);this.aim.copy(this.desiredAim);}
    else {this.position.lerp(this.restPosition,follow(18,dt));this.aim.lerp(this.desiredAim,follow(16,dt));}
    this.lens(camera,clamp(78+Math.max(0,1-camera.aspect)*15,78,90));
    this.kind='fpv';this.initialized=true;
    // No random shake or camera zoom in FPV; avoid disorientation.
    camera.position.copy(this.position);camera.lookAt(this.aim);camera.updateMatrixWorld(true);
  }

  /** Existing replay, exploration and hero shots use independent damped aim
   * and position, so a moving look target no longer jerks the lens. */
  shot(camera: THREE.PerspectiveCamera, position: THREE.Vector3, aim: THREE.Vector3,
       seconds: number, baseFov: number, effects: CameraEffects, kind: string): void {
    const dt = clamp(Number.isFinite(seconds) ? seconds : 0, 0, .1);
    if (!this.initialized || this.kind !== kind) {
      // Explicit phase boundaries and replay seeks snap to the new shot.
      this.position.copy(position);
      this.aim.copy(aim);
      this.restPosition.copy(position);
      this.restAim.copy(aim);
      this.clock = 0;
    } else {
      this.position.lerp(effects.reduced && (kind === 'title' || kind === 'victory') ? this.restPosition : position, follow(4.5,dt));
      this.aim.lerp(effects.reduced && (kind === 'title' || kind === 'victory') ? this.restAim : aim, follow(6,dt));
    }
    const fov = clamp(baseFov,44,60) - (effects.reduced ? 0 : clamp(effects.zoom,0,6)*.6);
    if (this.position.distanceToSquared(this.aim) < .25) {
      this.position.copy(this.aim).add(this.delta.set(0,.8,3));
    }
    this.lens(camera, THREE.MathUtils.lerp(camera.fov,fov,follow(7,dt)));
    this.initialized = true;
    this.kind = kind;
    this.apply(camera,dt,effects);
  }
}
