import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import type { FighterCameraPoint } from './fightCamera.ts';

/** Three ray samples per visible fighter, capped to the game's eight slots. */
export interface CameraClearance {
  blocked(from: THREE.Vector3, fighters: readonly FighterCameraPoint[]): boolean;
}

const MAX_INSTANCES = 4096;
const MAX_UNIQUE_TRIANGLES = 160_000;
const SAMPLE_HEIGHTS = [.4, 1.25, 1.7] as const;

interface Item {
  box: THREE.Box3;
  inverse: THREE.Matrix4;
  bvh: MeshBVH;
}
interface Node {
  box: THREE.Box3;
  left?: Node;
  right?: Node;
  items?: Item[];
}

function split(items: Item[]): Node {
  const box = new THREE.Box3();
  for (const item of items) box.union(item.box);
  if (items.length <= 8) return {box,items};
  const size = box.getSize(new THREE.Vector3());
  const axis = size.x >= size.z && size.x >= size.y ? 'x' : size.z >= size.y ? 'z' : 'y';
  items.sort((a,b)=>(a.box.min[axis]+a.box.max[axis])-(b.box.min[axis]+b.box.max[axis]));
  const half=items.length>>1;
  return {box,left:split(items.slice(0,half)),right:split(items.slice(half))};
}

/**
 * Static, CPU-only two-level BVH: world bounding boxes per scenery instance,
 * exact triangle BVH per distinct geometry. No extra rendered geometry, GPU
 * buffers, mutation of source assets or per-frame scene traversal. Dynamic
 * effects, sky, portals, and transparent props are excluded.
 */
export class ArenaCameraClearance implements CameraClearance {
  private tree: Node | undefined;
  private dirty = true;
  private disposed = false;
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly ray = new THREE.Ray();
  private readonly localRay = new THREE.Ray();
  private readonly endpoint = new THREE.Vector3();
  private readonly localEndpoint = new THREE.Vector3();
  private readonly boxHit = new THREE.Vector3();
  private readonly target = new THREE.Vector3();
  private distance = 0;
  private count = 0;
  private triangles = 0;
  private queries = 0;
  private limited = false;

  constructor(private readonly root:THREE.Object3D, private readonly excluded:ReadonlySet<THREE.Object3D> = new Set()) {}

  /** A lazy rebuild only when scenery is replaced, e.g. late local GLB. */
  invalidate():void { if(!this.disposed)this.dirty=true; }
  get stats(){return {instances:this.count,uniqueTriangles:this.triangles,queries:this.queries,limited:this.limited};}

  private clear():void {
    this.tree=undefined;
    for(const g of this.geometries)g.dispose();
    this.geometries.length=0;
    this.count=this.triangles=0;
    this.limited=false;
  }

  private rebuild():void {
    this.clear();
    this.dirty=false;
    this.root.updateWorldMatrix(true,true);
    const shared=new Map<THREE.BufferGeometry,MeshBVH>();
    const items:Item[]=[];
    const matrix=new THREE.Matrix4(),instance=new THREE.Matrix4();
    const visit=(obj:THREE.Object3D)=>{
      if(!obj.visible||this.excluded.has(obj))return;
      const mesh=obj as THREE.Mesh;
      if(mesh.isMesh && !(mesh as THREE.SkinnedMesh).isSkinnedMesh &&
          (Array.isArray(mesh.material)?mesh.material:[mesh.material]).every(m=>(m instanceof THREE.MeshStandardMaterial||m instanceof THREE.MeshLambertMaterial)&&!m.transparent)){
        const original=mesh.geometry;
        const position=original.getAttribute('position');
        if(position && position.count>=3){
          const local=original.boundingBox??new THREE.Box3();
          if(!original.boundingBox){
            const vertex=new THREE.Vector3();
            for(let i=0;i<position.count;i++)local.expandByPoint(vertex.fromBufferAttribute(position,i));
          }
          let bvh=shared.get(original);
          const im=mesh as THREE.InstancedMesh;
          const count=im.isInstancedMesh?im.count:1;
          for(let i=0;i<count;i++){
            if(items.length>=MAX_INSTANCES){this.limited=true;break;}
            matrix.copy(mesh.matrixWorld);
            if(im.isInstancedMesh){im.getMatrixAt(i,instance);matrix.multiply(instance);}
            const box=local.clone().applyMatrix4(matrix);
            // Ground-level carving/rubble cannot obstruct the lowest fighter sample.
            if(box.max.y<.22 || box.isEmpty() || !Number.isFinite(box.min.x+box.max.x+box.min.y+box.max.y+box.min.z+box.max.z))continue;
            if(Math.abs(matrix.determinant())<1e-10)continue;
            if(!bvh){
              const triangles=Math.floor((original.index?.count??position.count)/3);
              if(this.triangles+triangles>MAX_UNIQUE_TRIANGLES){this.limited=true;break;}
              // Position/index only; never change the rendered geometry or its indices.
              const geometry=new THREE.BufferGeometry();
              geometry.setAttribute('position',position.clone());
              if(original.index)geometry.setIndex(original.index.clone());
              bvh=new MeshBVH(geometry,{indirect:true});
              shared.set(original,bvh);
              this.geometries.push(geometry);
              this.triangles+=triangles;
            }
            items.push({box,inverse:matrix.clone().invert(),bvh});
          }
        }
      }
      for(const child of obj.children)visit(child);
    };
    visit(this.root);
    this.count=items.length;
    this.tree=items.length?split(items):undefined;
  }

  private intersects(box:THREE.Box3):boolean {
    if(box.containsPoint(this.ray.origin))return true;
    const hit=this.ray.intersectBox(box,this.boxHit);
    return !!hit&&hit.distanceToSquared(this.ray.origin)<this.distance*this.distance;
  }
  private hitNode(node:Node):boolean {
    if(!this.intersects(node.box))return false;
    if(node.left&&this.hitNode(node.left))return true;
    if(node.right&&this.hitNode(node.right))return true;
    if(node.items)for(const item of node.items){
      if(!this.intersects(item.box))continue;
      this.localRay.origin.copy(this.ray.origin).applyMatrix4(item.inverse);
      this.localEndpoint.copy(this.endpoint).applyMatrix4(item.inverse);
      this.localRay.direction.subVectors(this.localEndpoint,this.localRay.origin);
      const length=this.localRay.direction.length();
      if(length<1e-8)continue;
      this.localRay.direction.multiplyScalar(1/length);
      if(item.bvh.raycastFirst(this.localRay,THREE.DoubleSide,0,length))return true;
    }
    return false;
  }
  /** Finite segment, not an infinite ray: props behind the target don't count. */
  blocked(from:THREE.Vector3,fighters:readonly FighterCameraPoint[]):boolean {
    if(this.disposed||!Number.isFinite(from.x+from.y+from.z))return false;
    if(this.dirty)this.rebuild();
    if(!this.tree)return false;
    this.queries++;
    for(let i=0;i<Math.min(8,fighters.length);i++){
      const p=fighters[i];
      if(!Number.isFinite(p.x+p.z))continue;
      for(const y of SAMPLE_HEIGHTS){
        this.target.set(p.x,y,p.z);
        this.ray.origin.copy(from);
        this.ray.direction.subVectors(this.target,from);
        const length=this.ray.direction.length();
        if(length<.08)continue;
        this.ray.direction.multiplyScalar(1/length);
        this.distance=length-.04;
        this.ray.at(this.distance,this.endpoint);
        if(this.hitNode(this.tree))return true;
      }
    }
    return false;
  }
  dispose():void { if(this.disposed)return;this.disposed=true;this.clear(); }
}
