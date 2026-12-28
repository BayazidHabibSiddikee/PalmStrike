import * as THREE from 'three';
import { ArenaFinish, hasArenaFinish } from './game/arenaFinish.ts';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { attachDecorativeAsset, disposeDecorativeAsset, installObsidianFloor, OBSIDIAN_COURTYARD } from './game/arenaArt.ts';
import { buildCourtyardDetail, installCourtyardSurfaces, type CourtyardDetail } from './game/arenaDetail.ts';
import { ArenaFirelight } from './game/arenaFirelight.ts';
import { ARENAS, PORTAL_ANGLES } from './constants.ts';
import { buildHeritageScenery } from './game/heritageScenery.ts';
import { ProceduralTextureSet } from './textures.ts';
import { ArenaId } from './types.ts';

export interface ArenaPortal {
  targetArena: ArenaId;
  position: THREE.Vector3;
  ringMesh: THREE.Mesh;
}

export interface BuiltArena {
  finish?: ArenaFinish;
  group: THREE.Group;
  portals: ArenaPortal[];
  skyMesh: THREE.Mesh;
  ambientDrifter?: THREE.InstancedMesh;
  update: (time: number, dt: number) => void;
  dispose: () => void;
}

function createSkyDome(topHex: number, horizonHex: number): THREE.Mesh {
  const geo = new THREE.SphereGeometry(72, 24, 16);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      topColor: { value: new THREE.Color(topHex) },
      horizonColor: { value: new THREE.Color(horizonHex) },
    },
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 topColor;
      uniform vec3 horizonColor;
      varying vec3 vWorldPos;
      void main() {
        float h = clamp(normalize(vWorldPos).y * 1.45, 0.0, 1.0);
        vec3 col = mix(horizonColor, topColor, pow(h, 0.72));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  return new THREE.Mesh(geo, mat);
}

function addPortalArch(
  parent: THREE.Group,
  geometries: THREE.BufferGeometry[],
  materials: THREE.Material[],
  pos: THREE.Vector3,
  rotY: number,
  colorHex: number,
  woodMat: THREE.Material,
): THREE.Mesh {
  const arch = new THREE.Group();
  arch.position.copy(pos);
  arch.rotation.y = rotY;
  parent.add(arch);

  const pGeo = new THREE.CylinderGeometry(0.11, 0.14, 2.5, 8);
  const beamGeo = new THREE.BoxGeometry(2.0, 0.18, 0.24);
  const ringGeo = new THREE.TorusGeometry(0.68, 0.055, 8, 24);
  const ringMat = new THREE.MeshBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity: 0.78,
  });
  geometries.push(pGeo, beamGeo, ringGeo);
  materials.push(ringMat);

  const left = new THREE.Mesh(pGeo, woodMat);
  left.position.set(-0.78, 1.25, 0);
  left.castShadow = true;
  const right = new THREE.Mesh(pGeo, woodMat);
  right.position.set(0.78, 1.25, 0);
  right.castShadow = true;
  const top = new THREE.Mesh(beamGeo, woodMat);
  top.position.set(0, 2.48, 0);
  top.castShadow = true;

  const ringMesh = new THREE.Mesh(ringGeo, ringMat);
  ringMesh.position.set(0, 1.25, 0);

  arch.add(left, right, top, ringMesh);
  return ringMesh;
}

export function buildArenaEnvironment(
  arenaId: ArenaId,
  textures: ProceduralTextureSet,
  unlockedArenas: ArenaId[],
): BuiltArena {
  const cfg = ARENAS[arenaId];
  const group = new THREE.Group();
  const finish = hasArenaFinish(arenaId) ? new ArenaFinish(arenaId, group) : undefined;
  let disposed = false;
  let courtyardDetail: CourtyardDetail | undefined;
  let firelight: ArenaFirelight | undefined;
  const importedAssets: THREE.Object3D[] = [];
  const importedTextures: THREE.Texture[] = [];
  group.name = `Arena_${arenaId}`;
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const portals: ArenaPortal[] = [];
  const swayingBanners: THREE.Mesh[] = [];
  const flameMeshes: THREE.Mesh[] = [];
  let ambientDrifter: THREE.InstancedMesh | undefined;
  const drifterData: Array<{ x: number; y: number; z: number; spd: number; phase: number }> = [];
  const dummy = new THREE.Object3D();

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  // Sky gradient dome
  const skyMesh = createSkyDome(cfg.skyTop, cfg.skyHorizon);
  trackGeo(skyMesh.geometry);
  trackMat(skyMesh.material as THREE.Material);
  group.add(skyMesh);

  // Extended natural outdoor terrain (never a floating box)
  const outerGroundMat = trackMat(
    new THREE.MeshStandardMaterial({
      color:
        arenaId === ArenaId.TRAINING_VILLAGE
          ? 0x5c7344
          : arenaId === ArenaId.MOUNTAIN_DOJO
            ? 0x3b3d4a
            : arenaId === ArenaId.SKY_SHRINE
              ? 0x89bfc9
              : 0x1b151a,
      map: textures.outerTerrainMap,
      bumpMap: textures.outerTerrainBump,
      bumpScale: 0.065,
      roughness: 0.94,
      metalness: 0.04,
    }),
  );
  const outerGround = new THREE.Mesh(trackGeo(new THREE.CircleGeometry(68, 48)), outerGroundMat);
  outerGround.rotation.x = -Math.PI / 2;
  outerGround.position.y = -0.08;
  outerGround.receiveShadow = true;
  group.add(outerGround);

  // Main raised fighting ring slab with procedural PBR maps
  const ringMap =
    arenaId === ArenaId.TRAINING_VILLAGE
      ? textures.villageFloorMap
      : arenaId === ArenaId.MOUNTAIN_DOJO
        ? textures.dojoFloorMap
        : textures.darkFloorMap;
  const ringBump =
    arenaId === ArenaId.TRAINING_VILLAGE
      ? textures.villageFloorBump
      : arenaId === ArenaId.MOUNTAIN_DOJO
        ? textures.dojoFloorBump
        : textures.darkFloorBump;

  const ringTopMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: ringMap,
      bumpMap: ringBump,
      bumpScale: 0.035,
      roughness: arenaId === ArenaId.DARK_ARENA ? 0.56 : 0.86,
      metalness: arenaId === ArenaId.DARK_ARENA ? 0.25 : 0.06,
    }),
  );
  const ringRimMat = trackMat(
    new THREE.MeshStandardMaterial({
      color:
        arenaId === ArenaId.TRAINING_VILLAGE
          ? 0x6e553b
          : arenaId === ArenaId.MOUNTAIN_DOJO
            ? 0x434654
            : 0x2a1f24,
      roughness: 0.78,
      metalness: 0.16,
    }),
  );

  const ringSides = arenaId === ArenaId.DARK_ARENA ? 8 : 36;
  const ringBase = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(cfg.ringRadius + 0.4, cfg.ringRadius + 0.9, 0.22, ringSides)),
    ringRimMat,
  );
  ringBase.position.y = -0.11;
  ringBase.receiveShadow = true;
  group.add(ringBase);

  const ringTop = new THREE.Mesh(
    trackGeo(new THREE.CircleGeometry(cfg.ringRadius, ringSides)),
    ringTopMat,
  );
  ringTop.rotation.x = -Math.PI / 2;
  ringTop.position.y = 0.004;
  ringTop.receiveShadow = true;
  group.add(ringTop);

  // Shared wood & stone materials
  const woodMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.woodMap,
      bumpMap: textures.woodBump,
      bumpScale: 0.03,
      roughness: 0.84,
      metalness: 0.04,
    }),
  );
  const vermilionMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xa63029,
      roughness: 0.58,
      metalness: 0.1,
    }),
  );
  const stoneMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: arenaId === ArenaId.DARK_ARENA ? 0x2c262d : 0x72747d,
      roughness: 0.86,
      metalness: 0.1,
    }),
  );
  const lanternGlowMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: arenaId === ArenaId.DARK_ARENA ? 0xff7b29 : 0xffd17a,
    }),
  );

  // Arena-specific architectural props & natural perimeters
  if (arenaId === ArenaId.TRAINING_VILLAGE) {
    // Wooden fence posts around outer ring
    const postGeo = trackGeo(new THREE.CylinderGeometry(0.11, 0.13, 1.1, 8));
    const ropeMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0xb89660, roughness: 0.92 }),
    );
    const postCount = 12;
    for (let i = 0; i < postCount; i++) {
      const a = (i / postCount) * Math.PI * 2;
      const px = Math.cos(a) * (cfg.ringRadius + 0.55);
      const pz = Math.sin(a) * (cfg.ringRadius + 0.55);
      const post = new THREE.Mesh(postGeo, woodMat);
      post.position.set(px, 0.55, pz);
      post.castShadow = true;
      group.add(post);
      // Warm lantern on every 3rd post
      if (i % 3 === 0) {
        const cap = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.08, 0.22, 0.16, 6)), woodMat);
        cap.position.set(px, 1.38, pz);
        const bulb = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.12, 10, 8)), lanternGlowMat);
        bulb.position.set(px, 1.22, pz);
        group.add(cap, bulb);
      }
    }
    const ropeRing = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(cfg.ringRadius + 0.55, 0.04, 6, 48)),
      ropeMat,
    );
    ropeRing.rotation.x = Math.PI / 2;
    ropeRing.position.y = 0.84;
    group.add(ropeRing);

    // Original Blender-authored dojo. Keep a procedural stand-in visible until
    // the GLB is ready so a slow or unavailable asset request never leaves an
    // empty part of the arena.
    const fallbackHouse = new THREE.Group();
    fallbackHouse.position.set(-4.2, 0, -10.5);
    fallbackHouse.rotation.y = 0.35;
    const wallMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xded3be, roughness: 0.92 }));
    const roofMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x705136, roughness: 0.94 }));
    const body = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(5.6, 2.8, 3.8)), wallMat);
    body.position.y = 1.4;
    body.castShadow = true;
    const roof = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(4.6, 2.2, 4)), roofMat);
    roof.position.y = 3.85;
    roof.rotation.y = Math.PI / 4;
    roof.castShadow = true;
    const door = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.4, 2.0, 0.12)), woodMat);
    door.position.set(0, 1.0, 1.9);
    fallbackHouse.add(body, roof, door);
    group.add(fallbackHouse);

    new GLTFLoader().load(
      '/models/village-dojo.glb',
      (gltf) => {
        if (disposed) {
          disposeDecorativeAsset(gltf.scene);
          return;
        }
        gltf.scene.position.set(-4.2, 0, -10.5);
        gltf.scene.rotation.y = 0.35;
        gltf.scene.traverse((obj) => {
          const mesh = obj as THREE.Mesh;
          if (!mesh.isMesh) return;
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          mesh.frustumCulled = false;
        });
        importedAssets.push(gltf.scene);
        group.remove(fallbackHouse);
        group.add(gltf.scene);
      },
      undefined,
      () => {
        // Retain the stand-in if the static model was omitted from a deployment.
      },
    );

    // Wing-chun wooden training dummy off to the side
    const dummyPost = new THREE.Group();
    dummyPost.position.set(4.1, 0, -4.4);
    const trunk = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.14, 0.17, 1.75, 10)), woodMat);
    trunk.position.y = 0.88;
    trunk.castShadow = true;
    const arm1 = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.04, 0.045, 0.72, 8)), woodMat);
    arm1.rotation.z = Math.PI / 2;
    arm1.position.set(0, 1.32, 0.25);
    const arm2 = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.04, 0.045, 0.52, 8)), woodMat);
    arm2.rotation.z = Math.PI / 2;
    arm2.position.set(0, 1.08, 0.2);
    dummyPost.add(trunk, arm1, arm2);
    group.add(dummyPost);

    // Instanced pine grove surrounding the village clearing
    const pineCount = 46;
    const trunkMesh = new THREE.InstancedMesh(
      trackGeo(new THREE.CylinderGeometry(0.18, 0.28, 2.2, 7)),
      woodMat,
      pineCount,
    );
    const foliageMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.88 }),
    );
    const crownMesh = new THREE.InstancedMesh(
      trackGeo(new THREE.ConeGeometry(1.45, 3.6, 8)),
      foliageMat,
      pineCount,
    );
    for (let i = 0; i < pineCount; i++) {
      const a = (i / pineCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.2;
      const dist = 12.5 + Math.random() * 19;
      const s = 0.82 + Math.random() * 0.48;
      dummy.position.set(Math.cos(a) * dist, 1.1 * s, Math.sin(a) * dist);
      dummy.rotation.set(0, Math.random() * Math.PI * 2, 0);
      dummy.scale.set(s, s, s);
      dummy.updateMatrix();
      trunkMesh.setMatrixAt(i, dummy.matrix);

      dummy.position.y = 3.4 * s;
      dummy.updateMatrix();
      crownMesh.setMatrixAt(i, dummy.matrix);
      crownMesh.setColorAt(
        i,
        new THREE.Color().setHSL(0.28 + Math.random() * 0.05, 0.42, 0.28 + Math.random() * 0.1),
      );
    }
    trunkMesh.computeBoundingSphere();
    crownMesh.computeBoundingSphere();
    if (crownMesh.instanceColor) crownMesh.instanceColor.needsUpdate = true;
    group.add(trunkMesh, crownMesh);
  } else if (arenaId === ArenaId.MOUNTAIN_DOJO) {
    // Grand vermilion Torii Gate framing the horizon
    const torii = new THREE.Group();
    torii.position.set(0, 0, -9.2);
    const tPillarGeo = trackGeo(new THREE.CylinderGeometry(0.28, 0.34, 5.2, 12));
    const lP = new THREE.Mesh(tPillarGeo, vermilionMat);
    lP.position.set(-2.9, 2.6, 0);
    lP.castShadow = true;
    const rP = new THREE.Mesh(tPillarGeo, vermilionMat);
    rP.position.set(2.9, 2.6, 0);
    rP.castShadow = true;
    const beamTop = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(8.2, 0.48, 0.65)), vermilionMat);
    beamTop.position.set(0, 5.25, 0);
    const beamCap = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(8.8, 0.22, 0.82)), stoneMat);
    beamCap.position.set(0, 5.58, 0);
    const beamMid = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(6.8, 0.28, 0.42)), vermilionMat);
    beamMid.position.set(0, 4.15, 0);
    torii.add(lP, rP, beamTop, beamCap, beamMid);
    group.add(torii);

    // Stone lanterns + swaying crimson banners
    const bannerMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0xb82f2a, roughness: 0.82, side: THREE.DoubleSide }),
    );
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
      const dist = cfg.ringRadius + 1.25;
      const x = Math.cos(a) * dist;
      const z = Math.sin(a) * dist;
      const base = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.24, 0.34, 0.9, 6)), stoneMat);
      base.position.set(x, 0.45, z);
      const fire = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.26, 0.28, 0.26)), lanternGlowMat);
      fire.position.set(x, 1.04, z);
      const roof = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.46, 0.28, 6)), stoneMat);
      roof.position.set(x, 1.32, z);
      group.add(base, fire, roof);

      if (i % 2 === 0) {
        const pole = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.05, 0.06, 3.6, 6)), woodMat);
        pole.position.set(x * 1.3, 1.8, z * 1.3);
        const banner = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(0.65, 1.9)), bannerMat);
        banner.position.set(x * 1.3 + 0.32, 2.5, z * 1.3);
        swayingBanners.push(banner);
        group.add(pole, banner);
      }
    }

    // Ring of distant mountain peaks
    const peakCount = 16;
    const peakGeo = trackGeo(new THREE.ConeGeometry(7.5, 16, 6));
    const peakMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0x3b3f56, roughness: 0.92, flatShading: true }),
    );
    const peaks = new THREE.InstancedMesh(peakGeo, peakMat, peakCount);
    for (let i = 0; i < peakCount; i++) {
      const a = (i / peakCount) * Math.PI * 2;
      const dist = 28 + Math.random() * 12;
      const h = 0.7 + Math.random() * 0.95;
      dummy.position.set(Math.cos(a) * dist, 7 * h, Math.sin(a) * dist);
      dummy.rotation.set(0, Math.random() * Math.PI, 0);
      dummy.scale.set(1 + Math.random() * 0.5, h, 1 + Math.random() * 0.5);
      dummy.updateMatrix();
      peaks.setMatrixAt(i, dummy.matrix);
    }
    peaks.computeBoundingSphere();
    group.add(peaks);

    // Sakura petals drifting
    const petalCount = 70;
    const pMat = trackMat(
      new THREE.MeshBasicMaterial({ color: 0xffc6d4, transparent: true, opacity: 0.85, side: THREE.DoubleSide }),
    );
    ambientDrifter = new THREE.InstancedMesh(trackGeo(new THREE.PlaneGeometry(0.14, 0.1)), pMat, petalCount);
    ambientDrifter.frustumCulled = false;
    for (let i = 0; i < petalCount; i++) {
      drifterData.push({
        x: (Math.random() - 0.5) * 18,
        y: 0.8 + Math.random() * 7.5,
        z: (Math.random() - 0.5) * 18,
        spd: 0.45 + Math.random() * 0.65,
        phase: Math.random() * Math.PI * 2,
      });
    }
    group.add(ambientDrifter);
  } else if (arenaId === ArenaId.SKY_SHRINE) {
    // Ivory & jade colonnade encircling the cloud terrace
    const marbleMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0xe9eef0, roughness: 0.42, metalness: 0.08 }),
    );
    const jadeMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0x2f9c8c, roughness: 0.28, metalness: 0.35 }),
    );
    const goldMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0xe8c272, roughness: 0.26, metalness: 0.82 }),
    );
    const orbMat = trackMat(
      new THREE.MeshBasicMaterial({ color: 0x7cf5ff }),
    );

    // Grand horizon sky arch
    const arch = new THREE.Group();
    arch.position.set(0, 0, -9.8);
    const pGeo = trackGeo(new THREE.CylinderGeometry(0.32, 0.38, 6.2, 12));
    const lCol = new THREE.Mesh(pGeo, marbleMat);
    lCol.position.set(-3.2, 3.1, 0);
    lCol.castShadow = true;
    const rCol = new THREE.Mesh(pGeo, marbleMat);
    rCol.position.set(3.2, 3.1, 0);
    rCol.castShadow = true;
    const archTop = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(3.2, 0.24, 10, 28, Math.PI)), goldMat);
    archTop.position.set(0, 5.4, 0);
    const sunDisk = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(1.35, 0.09, 10, 28)), orbMat);
    sunDisk.position.set(0, 5.2, 0);
    arch.add(lCol, rCol, archTop, sunDisk);
    group.add(arch);

    // 8 carved shrine pillars + floating jade lanterns
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      const dist = cfg.ringRadius + 1.55;
      const x = Math.cos(a) * dist;
      const z = Math.sin(a) * dist;
      const col = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.18, 0.24, 2.2, 8)), marbleMat);
      col.position.set(x, 1.1, z);
      col.castShadow = true;
      const cap = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.54, 0.16, 0.54)), jadeMat);
      cap.position.set(x, 2.25, z);
      const orb = new THREE.Mesh(trackGeo(new THREE.OctahedronGeometry(0.22, 0)), orbMat);
      orb.position.set(x, 2.85, z);
      flameMeshes.push(orb);
      group.add(col, cap, orb);
    }

    // Ring of floating jade sky islands in the distance
    const islCount = 12;
    const islGeo = trackGeo(new THREE.ConeGeometry(3.6, 5.2, 6));
    const islMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0x5c8f99, roughness: 0.85, flatShading: true }),
    );
    const islands = new THREE.InstancedMesh(islGeo, islMat, islCount);
    for (let i = 0; i < islCount; i++) {
      const a = (i / islCount) * Math.PI * 2;
      const dist = 20 + Math.random() * 14;
      const s = 0.7 + Math.random() * 0.9;
      dummy.position.set(Math.cos(a) * dist, 1.8 + Math.random() * 5.2, Math.sin(a) * dist);
      dummy.rotation.set(Math.PI, Math.random() * Math.PI, 0);
      dummy.scale.set(s, s * 0.7, s);
      dummy.updateMatrix();
      islands.setMatrixAt(i, dummy.matrix);
    }
    islands.computeBoundingSphere();
    group.add(islands);

    // Rising cyan wind motes
    const moteCount = 75;
    const mMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xaef6ff, transparent: true, opacity: 0.82 }));
    ambientDrifter = new THREE.InstancedMesh(trackGeo(new THREE.OctahedronGeometry(0.06, 0)), mMat, moteCount);
    ambientDrifter.frustumCulled = false;
    for (let i = 0; i < moteCount; i++) {
      drifterData.push({
        x: (Math.random() - 0.5) * 18,
        y: Math.random() * 7.2,
        z: (Math.random() - 0.5) * 18,
        spd: 0.55 + Math.random() * 0.75,
        phase: Math.random() * Math.PI * 2,
      });
    }
    group.add(ambientDrifter);
  } else if (arenaId === ArenaId.AMBER_AQUEDUCT || arenaId === ArenaId.FROSTBELL_MONASTERY) {
    const amber = arenaId === ArenaId.AMBER_AQUEDUCT;
    const scenery = buildHeritageScenery(amber ? 'aqueduct' : 'monastery', textures, geometries, materials);
    // Frame the principal facade behind the default three-quarter combat camera.
    scenery.group.rotation.y = amber ? .66 : .58;
    group.add(scenery.group);
    courtyardDetail = buildCourtyardDetail(cfg.ringRadius, textures.outerTerrainMap, textures.outerTerrainBump);
    group.add(courtyardDetail.group);
    firelight = new ArenaFirelight(cfg.ringRadius);
    group.add(firelight.group);
    outerGroundMat.color.setHex(amber ? 0x977052 : 0x617681);
    // Only use the bundled courtyard as a PBR material source. Its architecture
    // stays out of the scene. Late arrivals are released on arena changes.
    void new GLTFLoader().loadAsync(OBSIDIAN_COURTYARD).then(({scene}) => {
      if (disposed) { disposeDecorativeAsset(scene); return; }
      importedAssets.push(scene);
      scenery.useStone(scene);
      courtyardDetail?.useCourtyardMaterial(scene);
      if (installCourtyardSurfaces(scene, outerGround, ringBase)) {
        outerGroundMat.color.setHex(amber ? 0xcda578 : 0x9aabbb);
        ringRimMat.color.setHex(amber ? 0xdfbc88 : 0x8c9fb1);
      }
    }, () => { /* Keep local terrain and wood materials. */ });
    const loader = new THREE.TextureLoader();
    void installObsidianFloor(url => loader.loadAsync(url), ringTopMat, () => disposed,
      maps => {
        importedTextures.push(...maps);
        ringTopMat.color.setHex(amber ? 0xeac892 : 0xa5bcd0);
        ringTopMat.roughness = amber ? .95 : .71;
      }, textures.darkFloorMap.anisotropy);
    const count = amber ? 48 : 84;
    ambientDrifter = new THREE.InstancedMesh(trackGeo(new THREE.OctahedronGeometry(amber ? .012 : .023, 0)),
      trackMat(new THREE.MeshBasicMaterial({color:amber ? 0xffdb90 : 0xe7f5ff})), count);
    ambientDrifter.frustumCulled = false;
    for (let i=0;i<count;i++) drifterData.push({
      x: Math.sin(i*33.71)*10, y: (i*.753)%7, z: Math.cos(i*7.91)*10,
      spd:(amber ? .11 : .45)+.22*(i%7)/7, phase:i*2.4,
    });
    group.add(ambientDrifter);
  } else {
    // Dark Arena: procedural monolith fallback, authored courtyard and braziers
    const monoCount = 18;
    const monoGeo = trackGeo(new THREE.ConeGeometry(1.15, 7.5, 5));
    const monoMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0x241d26, roughness: 0.82, metalness: 0.2, flatShading: true }),
    );
    const monos = new THREE.InstancedMesh(monoGeo, monoMat, monoCount);
    for (let i = 0; i < monoCount; i++) {
      const a = (i / monoCount) * Math.PI * 2;
      const dist = 10.5 + Math.random() * 14;
      const h = 0.75 + Math.random() * 1.15;
      dummy.position.set(Math.cos(a) * dist, 3.0 * h, Math.sin(a) * dist);
      dummy.rotation.set((Math.random() - 0.5) * 0.18, Math.random() * Math.PI, (Math.random() - 0.5) * 0.18);
      dummy.scale.set(0.8 + Math.random() * 0.8, h, 0.8 + Math.random() * 0.8);
      dummy.updateMatrix();
      monos.setMatrixAt(i, dummy.matrix);
    }
    monos.castShadow = monos.receiveShadow = true;
    monos.computeBoundingSphere();
    group.add(monos);

    // Deterministic chipped stones, batched by sector and form. The original
    // courtyard's rock maps replace the procedural fallback when it arrives.
    courtyardDetail = buildCourtyardDetail(cfg.ringRadius, textures.outerTerrainMap, textures.outerTerrainBump);
    group.add(courtyardDetail.group);

    firelight = new ArenaFirelight(cfg.ringRadius);
    group.add(firelight.group);

    // Original Blender authored exterior. Local GLB includes its PBR maps.
    // Keep the original monoliths until a successful, current load.
    void attachDecorativeAsset(
      () => new GLTFLoader().loadAsync(OBSIDIAN_COURTYARD).then(gltf => gltf.scene),
      group, monos, () => disposed, asset => {
        importedAssets.push(asset);
        finish?.bind(asset);
        courtyardDetail?.useCourtyardMaterial(asset);
        installCourtyardSurfaces(asset, outerGround, ringBase);
        firelight?.setOuterLoaded(true);
      },
    );
    const loader = new THREE.TextureLoader();
    void installObsidianFloor(
      url => loader.loadAsync(url),
      ringTopMat, () => disposed, maps => importedTextures.push(...maps),
      textures.darkFloorMap.anisotropy,
    );

    // Rising ember ash particles
    const emberCount = 80;
    const eMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xff8533 }));
    ambientDrifter = new THREE.InstancedMesh(trackGeo(new THREE.OctahedronGeometry(0.055, 0)), eMat, emberCount);
    ambientDrifter.frustumCulled = false;
    for (let i = 0; i < emberCount; i++) {
      drifterData.push({
        x: (Math.random() - 0.5) * 16,
        y: Math.random() * 6.5,
        z: (Math.random() - 0.5) * 16,
        spd: 0.55 + Math.random() * 0.9,
        phase: Math.random() * Math.PI * 2,
      });
    }
    group.add(ambientDrifter);
  }

  // Realm portal arches for exploration transitions
  const otherArenas = (Object.keys(ARENAS) as ArenaId[]).filter((id) => id !== arenaId);
  otherArenas.forEach((target, idx) => {
    const unlocked = unlockedArenas.includes(target);
    const angle = PORTAL_ANGLES[idx];
    const dist = cfg.ringRadius + 2.6;
    const pos = new THREE.Vector3(Math.cos(angle) * dist, 0, Math.sin(angle) * dist);
    const ringMesh = addPortalArch(
      group,
      geometries,
      materials,
      pos,
      -angle + Math.PI / 2,
      unlocked ? ARENAS[target].accentColor : 0x555555,
      woodMat,
    );
    portals.push({ targetArena: target, position: pos, ringMesh });
  });

  const update = (time: number, dt: number) => {
    firelight?.update(time);
    for (const p of portals) {
      p.ringMesh.rotation.z = time * 1.15;
    }
    for (let i = 0; i < swayingBanners.length; i++) {
      swayingBanners[i].rotation.y = Math.sin(time * 2.1 + i) * 0.14;
    }
    for (let i = 0; i < flameMeshes.length; i++) {
      const f = flameMeshes[i];
      const s = 0.9 + Math.sin(time * 13 + i * 2.1) * 0.2;
      f.scale.set(0.95, s, 0.95);
      f.rotation.y = time * 2.4 + i;
    }
    if (ambientDrifter) {
      for (let i = 0; i < drifterData.length; i++) {
        const d = drifterData[i];
        if (arenaId === ArenaId.MOUNTAIN_DOJO || arenaId === ArenaId.FROSTBELL_MONASTERY) {
          d.y -= d.spd * dt;
          d.x += Math.sin(time + d.phase) * dt * 0.6;
          if (d.y < 0.05) d.y = 7.8;
        } else {
          d.y += d.spd * dt;
          d.x += Math.cos(time * 1.4 + d.phase) * dt * 0.35;
          if (d.y > 7.0) d.y = 0.1;
        }
        dummy.position.set(d.x, d.y, d.z);
        dummy.rotation.set(time * 1.2 + d.phase, time * 0.9, d.phase);
        dummy.scale.setScalar(1);
        dummy.updateMatrix();
        ambientDrifter.setMatrixAt(i, dummy.matrix);
      }
      ambientDrifter.instanceMatrix.needsUpdate = true;
    }
  };

  finish?.bind(group, outerGround);
  const ownedInstances: THREE.InstancedMesh[] = [];
  group.traverse(obj => {
    const mesh = obj as THREE.InstancedMesh;
    if (mesh.isInstancedMesh && !courtyardDetail?.meshes.includes(mesh) && mesh.parent !== firelight?.group) ownedInstances.push(mesh);
  });

  return {
    group, finish,
    portals,
    skyMesh,
    ambientDrifter,
    update,
    dispose: () => {
      if (disposed) return;
      disposed = true;
      finish?.dispose();
      courtyardDetail?.dispose();
      firelight?.dispose();
      for (const mesh of ownedInstances) mesh.dispose();
      for (const asset of importedAssets) disposeDecorativeAsset(asset);
      for (const texture of importedTextures) texture.dispose();
      importedTextures.length = 0;
      importedAssets.length = 0;
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
    },
  };
}
