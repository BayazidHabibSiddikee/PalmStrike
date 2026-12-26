import * as THREE from 'three';

/**
 * Keep the mixer pose separate from procedural IK and gesture overlays.
 * Three skips writes for unchanged tracks, so procedural writes between
 * mixer updates would otherwise corrupt held or paused animation poses.
 */
export class AnimatedPoseCache {
  private readonly nodes = new Map<string, THREE.Object3D | null>();
  private readonly actionNodes = new WeakMap<THREE.AnimationAction, THREE.Object3D[]>();
  private readonly rotations = new Map<THREE.Object3D, THREE.Quaternion>();
  private readonly active = new Set<THREE.Object3D>();

  constructor(private readonly root: THREE.Object3D) {}

  restore(): void {
    for (const [node, rotation] of this.rotations) node.quaternion.copy(rotation);
  }

  capture(actions: Iterable<THREE.AnimationAction>): void {
    const active = this.active;
    active.clear();
    for (const action of actions) {
      if (!action.enabled || !action.isScheduled() || action.getEffectiveWeight() <= 0) continue;
      let bound = this.actionNodes.get(action);
      if (!bound) {
        bound = [];
        for (const track of action.getClip().tracks) {
          if (!track.name.endsWith('.quaternion')) continue;
          const name = track.name.slice(0, -'.quaternion'.length);
          let node = this.nodes.get(name);
          if (node === undefined) {
            node = this.root.getObjectByName(name) ?? null;
            this.nodes.set(name, node);
          }
          if (node) bound.push(node);
        }
        this.actionNodes.set(action, bound);
      }
      for (const node of bound) active.add(node);
    }
    for (const node of this.rotations.keys()) {
      if (!active.has(node)) this.rotations.delete(node);
    }
    for (const node of active) {
      const rotation = this.rotations.get(node);
      if (rotation) rotation.copy(node.quaternion);
      else this.rotations.set(node, node.quaternion.clone());
    }
  }

  clear(): void {
    this.nodes.clear();
    this.rotations.clear();
    this.active.clear();
  }
}
