import * as THREE from 'three';
import { PORTAL_ANGLES } from '../constants.ts';

/** Stable, bounded placement; the render layer never changes collision or game state. */
export interface RubblePlacement {
  x: number; z: number; width: number; height: number; depth: number;
  yaw: number; variant: number; tint: number; sector: number;
}
const TAU = Math.PI * 2;
export const RUBBLE_COUNT = 144;
export const RUBBLE_SECTORS = 4;
export const RUBBLE_VARIANTS = 3;
const GROUND_Y = -0.08;

function rng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

export function courtyardRubble(ringRadius: number, seed = 0x0b51d1a): RubblePlacement[] {
  const random = rng(seed);
  const portals = PORTAL_ANGLES
    .map(a => [Math.cos(a) * (ringRadius + 2.6), Math.sin(a) * (ringRadius + 2.6)]);
  const braziers = Array.from({length: 6}, (_, i) => {
    const a = i * TAU / 6;
    return [Math.cos(a) * (ringRadius + .9), Math.sin(a) * (ringRadius + .9)];
  });
  const placements: RubblePlacement[] = [];
  // Samples live in the unbuilt strip between the arena slab and the authored
  // ruins. An excluded corridor around each portal keeps the approaches clear.
  for (let i = 0; i < RUBBLE_COUNT * 20 && placements.length < RUBBLE_COUNT; i++) {
    const a = random() * TAU;
    const radius = ringRadius + 1.65 + random() * 3.1;
    const x = Math.cos(a) * radius, z = Math.sin(a) * radius;
    const t = random();
    const width = .11 + t * t * .54, depth = width * (.6 + random() * .6);
    const height = width * (.28 + random() * .42);
    const bound = Math.hypot(width, depth);
    if (radius - bound < ringRadius + 1.03 || radius + bound > 10.40) continue;
    if (portals.some(([px,pz]) => Math.hypot(x-px,z-pz) < 1.55 + bound)) continue;
    if (braziers.some(([px,pz]) => Math.hypot(x-px,z-pz) < .8 + bound)) continue;
    if (placements.some(p => Math.hypot(x-p.x,z-p.z) < .52 *
      (Math.hypot(p.width,p.depth) + bound))) continue;
    placements.push({x,z,width,height,depth,yaw:random()*TAU,
      variant:Math.floor(random()*RUBBLE_VARIANTS),
      tint:.70 + random()*.30, sector:Math.floor(a/TAU*RUBBLE_SECTORS)});
  }
  return placements;
}

/** Three chipped rock forms. Repeated positions are distorted identically so
 * UV seams stay closed. The conservative unit envelope is used for clearance. */
function rubbleGeometry(variant: number): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, 1);
  const p = g.getAttribute('position');
  for (let i=0;i<p.count;i++) {
    const x=p.getX(i), y=p.getY(i), z=p.getZ(i);
    const noise=.83+.14*Math.sin(x*9.5+z*5.1+variant*2.9)*Math.cos(y*6.8-z*7.1);
    p.setXYZ(i,x*noise, Math.max(-.46, y*noise*.66)+.46,z*noise);
  }
  p.needsUpdate=true;
  g.computeVertexNormals();
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

export interface CourtyardDetail {
  group: THREE.Group;
  material: THREE.MeshStandardMaterial;
  placements: RubblePlacement[];
  meshes: THREE.InstancedMesh[];
  /** Reuse the already loaded courtyard's CC0 rock textures; no extra requests
   * or cloned GPU images. Texture ownership remains with the loaded GLTF. */
  useCourtyardMaterial(asset: THREE.Object3D): boolean;
  dispose(): void;
}

export function buildCourtyardDetail(ringRadius: number, fallbackMap?: THREE.Texture,
  fallbackBump?: THREE.Texture): CourtyardDetail {
  const placements = courtyardRubble(ringRadius);
  const group = new THREE.Group();
  group.name = 'Obsidian procedural scree';
  const material = new THREE.MeshStandardMaterial({
    color:0x574e50,map:fallbackMap??null,bumpMap:fallbackBump??null,
    bumpScale:.025,roughness:.93,metalness:0,
  });
  const geometries = Array.from({length:RUBBLE_VARIANTS},(_,v)=>rubbleGeometry(v));
  const meshes: THREE.InstancedMesh[] = [];
  const dummy = new THREE.Object3D(), tint = new THREE.Color();
  for(let sector=0;sector<RUBBLE_SECTORS;sector++) for(let variant=0;variant<RUBBLE_VARIANTS;variant++) {
    const batch=placements.filter(p=>p.sector===sector&&p.variant===variant);
    if(!batch.length)continue;
    const mesh=new THREE.InstancedMesh(geometries[variant],material,batch.length);
    mesh.name=`Scree sector ${sector} form ${variant}`;
    batch.forEach((p,i)=>{
      dummy.position.set(p.x,GROUND_Y-.009,p.z);
      dummy.rotation.set(0,p.yaw,0);
      dummy.scale.set(p.width,p.height,p.depth);
      dummy.updateMatrix();
      mesh.setMatrixAt(i,dummy.matrix);
      tint.setRGB(p.tint,p.tint*.96,p.tint*.94);
      mesh.setColorAt(i,tint);
    });
    mesh.instanceMatrix.needsUpdate=true;
    if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true;
    mesh.castShadow=true;mesh.receiveShadow=true;
    mesh.computeBoundingBox();mesh.computeBoundingSphere();
    group.add(mesh);meshes.push(mesh);
  }
  let disposed=false;
  return {group,material,placements,meshes,
    useCourtyardMaterial(asset) {
      if(disposed)return false;
      let rock:THREE.MeshStandardMaterial|undefined;
      asset.traverse(o=>{
        const m=o as THREE.Mesh;
        if(!m.isMesh)return;
        for(const candidate of Array.isArray(m.material)?m.material:[m.material]) {
          const c=candidate as THREE.MeshStandardMaterial;
          if(c.isMeshStandardMaterial && c.name.includes('Poly Haven Dark Rock') && c.map && c.normalMap)rock=c;
        }
      });
      if(!rock)return false;
      material.map=rock.map;material.normalMap=rock.normalMap;
      material.normalScale.copy(rock.normalScale); material.bumpMap=null;
      material.color.copy(rock.color);material.roughness=rock.roughness;
      material.metalness=rock.metalness;material.needsUpdate=true;
      return true;
    },
    dispose() {
      if(disposed)return;
      disposed=true;
      group.removeFromParent();
      for(const mesh of meshes)mesh.dispose();
      for(const g of geometries)g.dispose();
      material.dispose();
      // Never dispose shared fallback maps or GLTF-owned rock maps here.
    },
  };
}

/** Extend the authored PBR palette to the terrain and exposed raised slab.
 * Nothing is installed until both source materials have the required maps.
 * Tile UVs on the receiving geometry so the borrowed images need no clones. */
export function installCourtyardSurfaces(asset: THREE.Object3D,
  outer: THREE.Mesh<THREE.BufferGeometry,THREE.MeshStandardMaterial>,
  rim: THREE.Mesh<THREE.BufferGeometry,THREE.MeshStandardMaterial>): boolean {
  let rock: THREE.MeshStandardMaterial|undefined, stone: THREE.MeshStandardMaterial|undefined;
  asset.traverse(o=>{
    const mesh=o as THREE.Mesh;
    if(!mesh.isMesh)return;
    for(const candidate of Array.isArray(mesh.material)?mesh.material:[mesh.material]){
      const m=candidate as THREE.MeshStandardMaterial;
      if(!m.isMeshStandardMaterial || !m.map || !m.normalMap)continue;
      if(m.name.includes('Poly Haven Dark Rock'))rock=m;
      if(m.name.includes('Poly Haven Rock Wall 09') && m.roughnessMap)stone=m;
    }
  });
  if(!rock||!stone)return false;
  if(outer.userData.courtyardSurface || rim.userData.courtyardSurface)return false;
  const outerUV=outer.geometry.getAttribute('uv');
  const rimUV=rim.geometry.getAttribute('uv'), position=rim.geometry.getAttribute('position');
  const normal=rim.geometry.getAttribute('normal');
  if(!outerUV||!rimUV||!position||!normal)return false;
  for(let i=0;i<outerUV.count;i++)outerUV.setXY(i,outerUV.getX(i)*48,outerUV.getY(i)*48);
  outerUV.needsUpdate=true;
  for(let i=0;i<rimUV.count;i++){
    if(Math.abs(normal.getY(i))>.9)rimUV.setXY(i,position.getX(i)/1.8,position.getZ(i)/1.8);
    else rimUV.setXY(i,rimUV.getX(i)*18,rimUV.getY(i)*.15);
  }
  rimUV.needsUpdate=true;
  const apply=(target:THREE.MeshStandardMaterial,source:THREE.MeshStandardMaterial,tint:number,scale:number)=>{
    target.map=source.map;target.normalMap=source.normalMap;target.roughnessMap=source.roughnessMap;
    target.bumpMap=null;target.color.setHex(tint);
    target.normalScale.copy(source.normalScale).multiplyScalar(scale);
    target.roughness=source.roughness;target.metalness=source.metalness;
    target.needsUpdate=true;
  };
  apply(outer.material,rock,0x777077,.7);
  apply(rim.material,stone,0x9a9091,.8);
  outer.userData.courtyardSurface = rim.userData.courtyardSurface = true;
  return true;
}
