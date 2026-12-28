import * as THREE from 'three';

export const landscapes = {
  harbor: { name: 'Lantern Harbor', skyTop: 0x152153, skyHorizon: 0xffa18d, fogColor: 0xb77f94,
    keyColor: 0xffd2a0, hemiSky: 0xb9ccff, hemiGround: 0x64445c, floor: 0xead2af, accent: 0xffbf62 },
  canyon: { name: 'Sunset Canyon', skyTop: 0x55366b, skyHorizon: 0xffca7a, fogColor: 0xe5a076,
    keyColor: 0xffcf93, hemiSky: 0xffeed2, hemiGround: 0x994e38, floor: 0xffcc97, accent: 0xffec9a },
  city: { name: 'Neon Rooftop', skyTop: 0x080f2a, skyHorizon: 0x634e99, fogColor: 0x484075,
    keyColor: 0xd2eaff, hemiSky: 0x99cfff, hemiGround: 0x634c91, floor: 0x9caccd, accent: 0x56ffe9 },
};
export type Landscape = 'original' | keyof typeof landscapes;
export function parseLandscape(raw: string | null): Landscape {
  return raw === 'harbor' || raw === 'canyon' || raw === 'city' ? raw : 'original';
}
export function readLandscape(): Landscape {
  try { return parseLandscape(localStorage.getItem('palmstrike_landscape')); }
  catch { return 'original'; }
}

// Batch repeated architecture by mesh and shading, including differently coloured instances.
export function buildLandscape(id: keyof typeof landscapes, group: THREE.Group, radius: number,
  geometries: THREE.BufferGeometry[], materials: THREE.Material[], random: () => number, rockBump?: THREE.Texture, rockRoughness?: THREE.Texture) {
  const palette = landscapes[id];
  const batches = new Map<string, { transforms: THREE.Matrix4[], colors: THREE.Color[] }>();
  const dummy = new THREE.Object3D();
  function piece(kind: string, color: number, x: number, y: number, z: number,
                 w: number, h: number, d: number, angle = 0) {
    let batch = batches.get(kind);
    if (!batch) {
      batch = { transforms: [], colors: [] };
      batches.set(kind, batch);
    }
    dummy.position.set(x, y, z);
    dummy.rotation.set(0, -angle, 0);
    dummy.scale.set(w,h,d);
    dummy.updateMatrix();
    batch.transforms.push(dummy.matrix.clone());
    batch.colors.push(new THREE.Color(color));
  }
  // Keep scenery outside the traversable ring and its three exit portals.
  const ground = id === 'harbor' ? 0x295572 : id === 'city' ? 0x191d39 : 0xbe9b70;
  piece('box', ground, 0, id === 'city' ? -7 : -0.45, 0, 110, 0.3, 110);
  for (let i=0; i<48; i++) {
    const a = i*Math.PI/24;
    piece('light', palette.accent, radius*Math.cos(a), 0.013, radius*Math.sin(a),
      0.055,0.012,radius*0.105,a);
  }
  if (id === 'city') {
    piece('rock', 0x242442, 0,-3.2,0,2*radius+1,6,2*radius+1);
    for (let i=0; i<54; i++) {
      const a=i*2.4, r=radius+8+random()*23, x=r*Math.cos(a), z=r*Math.sin(a);
      const h=3+random()*16, w=2+random()*2;
      const neon=[0x54e7ff,0xfa74d0,0x958aff][i%3];
      piece('box', i%2 ? 0x202642 : 0x31305b,x,h/2-6,z,w,h,w,a);
      piece('light',neon,x,h-6,z,w+0.06,0.09,w+0.06,a);
      for(let j=1;j<h-4;j+=0.65) {
        if(random()<0.35) continue;
        piece('light',neon,x-(w/2+0.01)*Math.cos(a),h-6-j,z-(w/2+0.01)*Math.sin(a),
          0.025,0.095,w*0.75,a);
      }
    }
  } else if (id === 'harbor') {
    for(let i=0;i<18;i++) {
      const a=i*Math.PI/9, r=radius+6+random()*6, x=r*Math.cos(a), z=r*Math.sin(a);
      const decks=1+i%3;
      for(let j=0;j<decks;j++) {
        const w=3.1-j*0.46;
        piece('box',0x642d33,x,0.68+j*1.65,z,w,1.64,w,a);
        piece('light',0xffb449,x,0.86+j*1.65,z,w+0.02,0.32,w+0.02,a);
        piece('roof',0x17324b,x,1.78+j*1.65,z,w*1.75,0.94,w*1.75,a+Math.PI/4);
      }
      for(const offset of [-0.09,0.09]) {
        const k=a+offset;
        piece('box',0x4e2534,9*Math.cos(k),1,9*Math.sin(k),0.11,2.5,0.11);
        piece('lamp',0xff8241,9*Math.cos(k),2.3,9*Math.sin(k),0.45,0.68,0.45);
      }
    }
    for(let i=0;i<180;i++) {
      const a=random()*Math.PI*2,r=radius+1+random()*9;
      piece('glint',i%3 ? 0x6291a9 : 0xffb278,r*Math.cos(a),-0.29,r*Math.sin(a),0.6,0.01,0.045);
    }
  } else {
    for(let i=0;i<36;i++) {
      const a=i*2.4,r=radius+9+random()*24,w=3+random()*7;
      const x=r*Math.cos(a), z=r*Math.sin(a), h=2+random()*11;
      for(let j=0;j<6;j++) {
        const size=w*(1-j*0.09);
        piece('rock',[0x763c43,0xb45335,0xca7045,0x913e36,0xe0874e,0xffb969][j],
          x,h*(j+0.5)/6-0.35,z,size,h/6+0.12,size*0.81,a);
      }
    }
    // Small partly buried stones and shallow ripple rings outside the playable ring.
    for(let i=0;i<18;i++) {
      const a=random()*Math.PI*2, r=radius+2.4+random()*6;
      const x=r*Math.cos(a), z=r*Math.sin(a), w=0.35+random()*0.65;
      piece('rock',0x8c7361,x,-0.17,z,w,w*0.64,w*0.8,a);
      piece('ripple',0xa48b68,x,-0.285,z,w*1.55,0.023,w*1.55,a);
    }
    piece('lamp',0xffedb3, -12,10,-32,7,7,7);
  }
  const water: THREE.InstancedMesh[] = [];
  let rippleMaterial: THREE.MeshStandardMaterial | undefined;
  for (const [kind,batch] of batches) {
    const geo = kind==='ripple' ? new THREE.TorusGeometry(0.5,0.024,4,22).rotateX(Math.PI/2) : kind==='rock' ? new THREE.CylinderGeometry(0.46,0.52,1,9) :
      kind==='roof' ? new THREE.ConeGeometry(0.5,1,4) :
      kind==='lamp' ? new THREE.SphereGeometry(0.5,12,8) : new THREE.BoxGeometry();
    const mat = ['lamp','light','glint'].includes(kind)
      ? new THREE.MeshBasicMaterial({fog:kind!=='lamp'}) : new THREE.MeshStandardMaterial({roughness:kind==='rock' ? 0.92 : 0.82});
    if (kind==='rock' && mat instanceof THREE.MeshStandardMaterial) {
      mat.flatShading = true;
      mat.bumpMap = rockBump ?? null;
      mat.bumpScale = 0.06;
      mat.roughnessMap = rockRoughness ?? null;
      mat.onBeforeCompile = shader => {
        shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>',
          'float rim = pow(1.0 - clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0), 3.0); outgoingLight += diffuseColor.rgb * rim * 0.12;\n#include <opaque_fragment>');
      };
      mat.customProgramCacheKey = () => 'strike-rock-rim-v1';
    }
    if (kind === "ripple" && mat instanceof THREE.MeshStandardMaterial) {
      rippleMaterial = mat; mat.transparent = true; mat.opacity = 0.24; mat.depthWrite = false;
    }
    geometries.push(geo);
    materials.push(mat);
    const mesh=new THREE.InstancedMesh(geo,mat,batch.transforms.length);
    mesh.name='Landscape_'+id+'_'+kind;
    batch.transforms.forEach((m,i)=>{mesh.setMatrixAt(i,m);mesh.setColorAt(i,batch.colors[i]);});
    group.add(mesh);
    if(kind==='glint') water.push(mesh);
  }
  return (time:number) => {
    for(const mesh of water) mesh.position.x=Math.sin(time*0.8)*0.22;
    if (rippleMaterial) rippleMaterial.opacity = 0.19 + Math.sin(time*1.2)*0.055;
  };
}
