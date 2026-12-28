import { surfaceFinish } from './game/surfaceFinish.ts';
import { buildLandscape, landscapes, type Landscape } from './game/landscapes.ts';
import { publicAssetUrl } from './game/publicAssetUrl.ts';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { ARENAS } from './constants.ts';
import { ProceduralTextureSet } from './textures.ts';
import { ArenaId } from './types.ts';
import { mergeStaticScene } from './game/mergeStaticScene.ts';
import { createEvergreenCrown } from './game/evergreenCrown.ts';
import { ambientDriftOffset } from './game/ambientDrift.ts';
import { createCloudTexture } from './game/skyAtmosphere.ts';
import { createTerrainDetail } from './game/terrainDetail.ts';

export interface ArenaPortal {
  targetArena: ArenaId;
  position: THREE.Vector3;
  ringMesh: THREE.Mesh;
}

export interface BuiltArena {
  group: THREE.Group;
  portals: ArenaPortal[];
  skyMesh: THREE.Mesh;
  ambientDrifter?: THREE.InstancedMesh;
  update: (time: number, dt: number, lowDetail?: boolean) => void;
  dispose: () => void;
}

export function createArenaRandom(arenaId: ArenaId): () => number {
  let seed = 0x811c9dc5;
  for (const char of arenaId) seed = Math.imul(seed ^ char.charCodeAt(0), 0x01000193) >>> 0;
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 0x100000000;
  };
}

function createSkyDome(topHex: number, horizonHex: number, clouds: THREE.DataTexture, cloudStrength: number): THREE.Mesh {
  const geo = new THREE.SphereGeometry(72, 24, 16);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      topColor: { value: new THREE.Color(topHex) },
      horizonColor: { value: new THREE.Color(horizonHex) },
      cloudMap: { value: clouds },
      cloudStrength: { value: cloudStrength },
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
      uniform sampler2D cloudMap;
      uniform float cloudStrength;
      varying vec3 vWorldPos;
      void main() {
        vec3 direction = normalize(vWorldPos - cameraPosition);
        float h = clamp(direction.y * 1.45, 0.0, 1.0);
        vec3 col = mix(horizonColor, topColor, pow(h, 0.72));
        vec2 cloudUV = direction.xz / max(direction.y + 0.12, 0.08) * 0.19;
        float broad = texture2D(cloudMap, cloudUV).r;
        float detail = texture2D(cloudMap, cloudUV * 2.7 + vec2(0.31, 0.17)).r;
        float cloud = smoothstep(0.48, 0.72, broad * 0.78 + detail * 0.22);
        cloud *= smoothstep(0.025, 0.17, direction.y) * cloudStrength;
        vec3 litCloud = mix(horizonColor, vec3(0.92, 0.94, 0.98), 0.68);
        col = mix(col, litCloud, cloud);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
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
  landscape: Landscape = 'original',
): BuiltArena {
  const theme = landscape === 'original' ? undefined : landscapes[landscape];
  const cfg = { ...ARENAS[arenaId], ...theme };
  let updateLandscape: ((time: number) => void) | undefined;
  const random = createArenaRandom(arenaId);
  const group = new THREE.Group();
  let disposed = false;
  const importedAssets: THREE.Object3D[] = [];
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
  const clouds = createCloudTexture();
  const cloudStrength = arenaId === ArenaId.SKY_SHRINE ? 0.48 : arenaId === ArenaId.DARK_ARENA ? 0.10 : 0.32;
  const skyMesh = createSkyDome(cfg.skyTop, cfg.skyHorizon, clouds, cloudStrength);
  trackGeo(skyMesh.geometry);
  trackMat(skyMesh.material as THREE.Material);
  group.add(skyMesh);

  // Extended natural outdoor terrain (never a floating box)
  const terrainDetail = createTerrainDetail();
  const finish = surfaceFinish();
  const finishTexture = (pixels: Uint8Array) => {
    const tex = new THREE.DataTexture(pixels, 256, 256);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.generateMipmaps = true;
    tex.needsUpdate = true;
    return tex;
  };
  const roughFinish = finishTexture(finish.rough);
  const metalFinish = finishTexture(finish.metal);
  const reliefFinish = finishTexture(finish.relief);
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
      map: terrainDetail,
      bumpMap: terrainDetail,
      bumpScale: 0.045,
      roughness: 0.94,
      metalness: 0.04,
    }),
  );
  const outerGround = new THREE.Mesh(trackGeo(new THREE.CircleGeometry(68, 48)), outerGroundMat);
  outerGround.rotation.x = -Math.PI / 2;
  outerGround.position.y = -0.08;
  outerGround.receiveShadow = true;
  // The shrine sits above the clouds, with a finite terrace added below.
  if (!theme && arenaId !== ArenaId.SKY_SHRINE) group.add(outerGround);

  // Main raised fighting ring slab with procedural PBR maps
  const ringMap =
    arenaId === ArenaId.TRAINING_VILLAGE
      ? textures.villageFloorMap
      : arenaId === ArenaId.MOUNTAIN_DOJO
        ? textures.dojoFloorMap
        : arenaId === ArenaId.SKY_SHRINE ? textures.shrineFloorMap : textures.darkFloorMap;
  const ringBump =
    arenaId === ArenaId.TRAINING_VILLAGE
      ? textures.villageFloorBump
      : arenaId === ArenaId.MOUNTAIN_DOJO
        ? textures.dojoFloorBump
        : arenaId === ArenaId.SKY_SHRINE ? textures.shrineFloorBump : textures.darkFloorBump;

  const ringTopMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: theme?.floor ?? 0xffffff,
      map: ringMap,
      bumpMap: landscape === "city" ? reliefFinish : ringBump,
      roughnessMap: roughFinish,
      metalnessMap: landscape === "city" ? metalFinish : null,
      bumpScale: arenaId === ArenaId.SKY_SHRINE ? 0.012 : 0.035,
      roughness: arenaId === ArenaId.SKY_SHRINE ? 0.58 : arenaId === ArenaId.DARK_ARENA ? 0.56 : 0.86,
      metalness: landscape === "city" ? 0.65 : arenaId === ArenaId.DARK_ARENA ? 0.25 : 0.06,
    }),
  );
  if (landscape === 'city') {
    ringTopMat.onBeforeCompile = shader => {
      shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>',
        '#include <color_fragment>\n#ifdef USE_BUMPMAP\n diffuseColor.rgb *= mix(0.48, 1.0, smoothstep(0.16, 0.49, texture2D(bumpMap, vBumpMapUv).r));\n#endif');
    };
    ringTopMat.customProgramCacheKey = () => 'strike-painted-cracks-v1';
  }
  const ringRimMat = trackMat(
    new THREE.MeshStandardMaterial({
      color:
        arenaId === ArenaId.TRAINING_VILLAGE
          ? 0x6e553b
          : arenaId === ArenaId.MOUNTAIN_DOJO
            ? 0x434654
            : arenaId === ArenaId.SKY_SHRINE ? 0x397b78 : 0x2a1f24,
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
      roughness: 0.73, roughnessMap: roughFinish,
      metalness: 0.58, metalnessMap: metalFinish,
      bumpMap: reliefFinish, bumpScale: 0.012,
    }),
  );
  const stoneMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: arenaId === ArenaId.DARK_ARENA ? 0x2c262d : 0x72747d,
      roughness: 0.96, roughnessMap: roughFinish, bumpMap: reliefFinish, bumpScale: 0.045,
      metalness: 0.06,
    }),
  );
  const lanternGlowMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: arenaId === ArenaId.DARK_ARENA ? 0xff7b29 : 0xffd17a,
    }),
  );

  // Arena-specific architectural props & natural perimeters
  if (landscape !== 'original') {
    updateLandscape = buildLandscape(landscape, group, cfg.ringRadius, geometries, materials, random, reliefFinish, roughFinish);
  } else if (arenaId === ArenaId.TRAINING_VILLAGE) {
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
      publicAssetUrl('models/village-dojo.glb'),
      (gltf) => {
        if (disposed) {
          disposeImportedAsset(gltf.scene);
          return;
        }
        const dojo = mergeStaticScene(gltf.scene);
        dojo.position.set(-4.2, 0, -10.5);
        dojo.rotation.y = 0.35;
        dojo.traverse((obj) => {
          const mesh = obj as THREE.Mesh;
          if (!mesh.isMesh) return;
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          mesh.frustumCulled = !(mesh as THREE.SkinnedMesh).isSkinnedMesh;
        });
        importedAssets.push(dojo);
        group.remove(fallbackHouse);
        group.add(dojo);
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

    // Two continuous ridgelines conceal the edge of the clearing. The
    // periodic height function closes the seam at the back of each ridge.
    for (let layer = 0; layer < 2; layer++) {
      const ridge = trackGeo(new THREE.CylinderGeometry(30 + layer * 13, 19 + layer * 12, 1, 144, 4, true));
      const positions = ridge.getAttribute('position');
      for (let i = 0; i < positions.count; i++) {
        const angle = Math.atan2(positions.getZ(i), positions.getX(i)) + layer * 1.3;
        const t = positions.getY(i) + 0.5;
        const height = 6 + layer * 6 + Math.sin(angle * 5) * 2.2 +
          Math.cos(angle * 11) * 1.3 + Math.sin(angle * 23) * 0.72 + Math.cos(angle * 41) * 0.36;
        positions.setY(i, t * height - 0.6);
      }
      ridge.computeVertexNormals();
      group.add(new THREE.Mesh(ridge, trackMat(new THREE.MeshStandardMaterial({
        color: layer ? 0x566880 : 0x2d4943, side: THREE.BackSide, flatShading: true, roughness: 1,
      }))));
    }

    // Layered evergreen silhouettes share two draws across the whole grove.
    const pineCount = 128;
    const trunkMesh = new THREE.InstancedMesh(
      trackGeo(new THREE.CylinderGeometry(0.1, 0.18, 2.2, 7)), woodMat, pineCount,
    );
    const foliageMat = trackMat(new THREE.MeshStandardMaterial({ roughness: 1, vertexColors: true }));
    const crown = trackGeo(createEvergreenCrown());
    foliageMat.side = THREE.DoubleSide;
    const crownMesh = new THREE.InstancedMesh(crown, foliageMat, pineCount * 3);
    let seed = 4186;
    const random = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const leaf = new THREE.Color();
    for (let i = 0; i < pineCount; i++) {
      const a = (i / pineCount) * Math.PI * 2 + (random() - 0.5) * 0.12;
      const dist = 11 + random() * 12;
      const size = 0.52 + random() * 0.8;
      const x = Math.cos(a) * dist;
      const z = Math.sin(a) * dist;
      dummy.position.set(x, 1.1 * size - 0.1, z);
      dummy.rotation.set(0, random() * Math.PI * 2, 0);
      dummy.scale.setScalar(size);
      dummy.updateMatrix();
      trunkMesh.setMatrixAt(i, dummy.matrix);
      const hue = 0.35 + random() * 0.09;
      const lightness = 0.045 + random() * 0.055;
      for (let tier = 0; tier < 3; tier++) {
        const width = size * (1 - tier * 0.19);
        dummy.scale.set(width, size * (1 - tier * 0.1), width);
        dummy.position.y = (2.15 + tier * 0.88) * size;
        dummy.rotation.y += 0.5;
        dummy.updateMatrix();
        crownMesh.setMatrixAt(i * 3 + tier, dummy.matrix);
        crownMesh.setColorAt(i * 3 + tier, leaf.setHSL(hue, 0.43, lightness + tier * 0.017));
      }
    }
    trunkMesh.computeBoundingSphere();
    crownMesh.computeBoundingSphere();
    if (crownMesh.instanceColor) crownMesh.instanceColor.needsUpdate = true;
    group.add(trunkMesh, crownMesh);

    // Ground cover uses one instanced draw and stays outside the fighting area.
    const grassVertices: number[] = [];
    const grassColors: number[] = [];
    for (let blade = 0; blade < 7; blade++) {
      const angle = blade * Math.PI * 2 / 7;
      const x = Math.cos(angle), z = Math.sin(angle);
      const height = 0.19 + random() * 0.19;
      grassVertices.push(
        x * 0.035 - z * 0.022, 0, z * 0.035 + x * 0.022,
        x * 0.035 + z * 0.022, 0, z * 0.035 - x * 0.022,
        x * 0.15, height, z * 0.15,
      );
      grassColors.push(0.11, 0.16, 0.055, 0.11, 0.16, 0.055, 0.30, 0.39, 0.13);
    }
    const grassGeo = trackGeo(new THREE.BufferGeometry());
    grassGeo.setAttribute('position', new THREE.Float32BufferAttribute(grassVertices, 3));
    grassGeo.setAttribute('color', new THREE.Float32BufferAttribute(grassColors, 3));
    grassGeo.computeVertexNormals();
    const grassMat = trackMat(new THREE.MeshStandardMaterial({
      vertexColors: true, side: THREE.DoubleSide, roughness: 1,
    }));
    const grass = new THREE.InstancedMesh(grassGeo, grassMat, 950);
    let grassCount = 0;
    for (let i = 0; i < grass.count; i++) {
      const angle = random() * Math.PI * 2;
      const distance = Math.sqrt(7 * 7 + random() * (21 * 21 - 7 * 7));
      const x = Math.cos(angle) * distance, z = Math.sin(angle) * distance;
      // Keep the dojo footprint and portal approaches clear.
      const nearHouse = Math.hypot(x + 4.2, z + 10.5) < 4.8;
      if (nearHouse) continue;
      dummy.position.set(x, -0.075, z);
      dummy.rotation.set(0, random() * Math.PI * 2, 0);
      const scale = 0.55 + random() * 0.75;
      dummy.scale.setScalar(scale);
      dummy.updateMatrix();
      grass.setMatrixAt(grassCount++, dummy.matrix);
    }
    grass.count = grassCount;
    grass.computeBoundingSphere();
    group.add(grass);

    // Soft ground contact beneath the instanced trees avoids floating trunks.
    const treeShade = new THREE.InstancedMesh(
      trackGeo(new THREE.PlaneGeometry(1, 1)),
      trackMat(new THREE.MeshBasicMaterial({
        map: textures.contactShadow, transparent: true, opacity: 0.6, depthWrite: false,
      })),
      pineCount,
    );
    const trunkMatrix = new THREE.Matrix4();
    const trunkPosition = new THREE.Vector3();
    for (let i = 0; i < pineCount; i++) {
      trunkMesh.getMatrixAt(i, trunkMatrix);
      trunkPosition.setFromMatrixPosition(trunkMatrix);
      dummy.position.set(trunkPosition.x - 0.35, -0.072, trunkPosition.z - 0.35);
      dummy.rotation.set(-Math.PI / 2, 0, 0);
      dummy.scale.set(2.8, 2.3, 1);
      dummy.updateMatrix();
      treeShade.setMatrixAt(i, dummy.matrix);
    }
    treeShade.computeBoundingSphere();
    group.add(treeShade);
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
      const dist = 28 + random() * 12;
      const h = 0.7 + random() * 0.95;
      dummy.position.set(Math.cos(a) * dist, 7 * h, Math.sin(a) * dist);
      dummy.rotation.set(0, random() * Math.PI, 0);
      dummy.scale.set(1 + random() * 0.5, h, 1 + random() * 0.5);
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
        x: (random() - 0.5) * 18,
        y: 0.8 + random() * 7.5,
        z: (random() - 0.5) * 18,
        spd: 0.45 + random() * 0.65,
        phase: random() * Math.PI * 2,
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

    // A stepped foundation supports the pillars and arch above the cloud layer.
    const terraceMat = trackMat(new THREE.MeshStandardMaterial({
      map: textures.shrineFloorMap,
      bumpMap: textures.shrineFloorBump,
      bumpScale: 0.012,
      roughness: 0.65,
      metalness: 0.06,
    }));
    const foundation = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(11.2, 10.7, 1.05, 48)),
      [marbleMat, terraceMat, marbleMat],
    );
    foundation.name = 'ShrineTerrace';
    foundation.position.y = -0.61;
    foundation.receiveShadow = true;
    const foundationBand = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(10.9, 10.85, 0.12, 48)),
      jadeMat,
    );
    foundationBand.position.y = -1.1;
    group.add(foundation, foundationBand);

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

    // Eight pillars with shared stepped plinths and brass collars.
    const plinthGeo = trackGeo(new THREE.CylinderGeometry(0.34, 0.44, 0.24, 8));
    const collarGeo = trackGeo(new THREE.TorusGeometry(0.2, 0.035, 6, 16));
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
      const plinth = new THREE.Mesh(plinthGeo, jadeMat);
      plinth.position.set(x, 0.035, z);
      plinth.receiveShadow = true;
      const collar = new THREE.Mesh(collarGeo, goldMat);
      collar.rotation.x = Math.PI / 2;
      collar.position.set(x, 2.04, z);
      const orb = new THREE.Mesh(trackGeo(new THREE.OctahedronGeometry(0.22, 0)), orbMat);
      orb.position.set(x, 2.85, z);
      flameMeshes.push(orb);
      group.add(col, plinth, collar, cap, orb);
    }

    // Ring of floating jade sky islands in the distance
    const islCount = 12;
    const islGeo = trackGeo(new THREE.ConeGeometry(3.6, 5.2, 6));
    const islMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0x5c8f99, roughness: 0.85, flatShading: true }),
    );
    const islands = new THREE.InstancedMesh(islGeo, islMat, islCount);
    const islandCaps = new THREE.InstancedMesh(
      trackGeo(new THREE.CylinderGeometry(3.6, 3.55, 0.24, 6)),
      trackMat(new THREE.MeshStandardMaterial({ color: 0x81a994, roughness: 0.94, flatShading: true })),
      islCount,
    );
    for (let i = 0; i < islCount; i++) {
      const a = (i / islCount) * Math.PI * 2;
      const dist = 20 + random() * 14;
      const s = 0.7 + random() * 0.9;
      dummy.position.set(Math.cos(a) * dist, 1.8 + random() * 5.2, Math.sin(a) * dist);
      dummy.rotation.set(Math.PI, random() * Math.PI, 0);
      dummy.scale.set(s, s * 0.7, s);
      dummy.updateMatrix();
      islands.setMatrixAt(i, dummy.matrix);
      dummy.position.y += 2.6 * s * 0.7;
      dummy.rotation.set(0, dummy.rotation.y, 0);
      dummy.updateMatrix();
      islandCaps.setMatrixAt(i, dummy.matrix);
    }
    islands.computeBoundingSphere();
    islandCaps.computeBoundingSphere();
    group.add(islands, islandCaps);

    // Low, overlapping cloud banks leave the fighting platform unobstructed.
    const cloudMat = trackMat(new THREE.MeshStandardMaterial({
      color: 0xd5e8ed, roughness: 1, flatShading: false,
    }));
    const clouds = new THREE.InstancedMesh(
      trackGeo(new THREE.SphereGeometry(1, 12, 8)), cloudMat, 96,
    );
    clouds.name = 'ShrineCloudBanks';
    for (let i = 0; i < 32; i++) {
      const a = i / 32 * Math.PI * 2;
      const distance = 14 + random() * 27;
      const x = Math.cos(a) * distance;
      const z = Math.sin(a) * distance;
      const y = -1.8 - random() * 5;
      for (let lobe = 0; lobe < 3; lobe++) {
        dummy.position.set(x + (lobe - 1) * 2.1, y + (lobe === 1 ? 0.45 : 0), z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(2.8 + random() * 1.8, 0.65 + random() * 0.6, 2 + random() * 1.5);
        dummy.updateMatrix();
        clouds.setMatrixAt(i * 3 + lobe, dummy.matrix);
      }
    }
    clouds.computeBoundingSphere();
    group.add(clouds);
    dummy.scale.setScalar(1);

    // Rising cyan wind motes
    const moteCount = 75;
    const mMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xaef6ff, transparent: true, opacity: 0.82 }));
    ambientDrifter = new THREE.InstancedMesh(trackGeo(new THREE.OctahedronGeometry(0.06, 0)), mMat, moteCount);
    ambientDrifter.frustumCulled = false;
    for (let i = 0; i < moteCount; i++) {
      drifterData.push({
        x: (random() - 0.5) * 18,
        y: random() * 7.2,
        z: (random() - 0.5) * 18,
        spd: 0.55 + random() * 0.75,
        phase: random() * Math.PI * 2,
      });
    }
    group.add(ambientDrifter);
  } else {
    // Dark Arena: Jagged basalt monoliths + flaming bronze braziers
    const monoCount = 18;
    const monoGeo = trackGeo(new THREE.ConeGeometry(1.15, 7.5, 5));
    const monoMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0x241d26, roughness: 0.82, metalness: 0.2, flatShading: true }),
    );
    const monos = new THREE.InstancedMesh(monoGeo, monoMat, monoCount);
    for (let i = 0; i < monoCount; i++) {
      const a = (i / monoCount) * Math.PI * 2;
      const dist = 10.5 + random() * 14;
      const h = 0.75 + random() * 1.15;
      dummy.position.set(Math.cos(a) * dist, 3.0 * h, Math.sin(a) * dist);
      dummy.rotation.set((random() - 0.5) * 0.18, random() * Math.PI, (random() - 0.5) * 0.18);
      dummy.scale.set(0.8 + random() * 0.8, h, 0.8 + random() * 0.8);
      dummy.updateMatrix();
      monos.setMatrixAt(i, dummy.matrix);
    }
    monos.computeBoundingSphere();
    group.add(monos);

    // Flaming bronze braziers around octagon
    const bronzeMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0x80603b, roughness: 0.36, metalness: 0.78 }),
    );
    const flameMat = trackMat(
      new THREE.MeshBasicMaterial({ color: 0xff7722 }),
    );
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const px = Math.cos(a) * (cfg.ringRadius + 0.9);
      const pz = Math.sin(a) * (cfg.ringRadius + 0.9);
      const ped = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.32, 0.44, 0.85, 8)), bronzeMat);
      ped.position.set(px, 0.42, pz);
      const bowl = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.5, 0.24, 0.28, 8)), bronzeMat);
      bowl.position.set(px, 0.92, pz);
      const flame = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.32, 0.85, 7)), flameMat);
      flame.position.set(px, 1.38, pz);
      flameMeshes.push(flame);
      group.add(ped, bowl, flame);
    }

    // Rising ember ash particles
    const emberCount = 80;
    const eMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xff8533 }));
    ambientDrifter = new THREE.InstancedMesh(trackGeo(new THREE.OctahedronGeometry(0.055, 0)), eMat, emberCount);
    ambientDrifter.frustumCulled = false;
    for (let i = 0; i < emberCount; i++) {
      drifterData.push({
        x: (random() - 0.5) * 16,
        y: random() * 6.5,
        z: (random() - 0.5) * 16,
        spd: 0.55 + random() * 0.9,
        phase: random() * Math.PI * 2,
      });
    }
    group.add(ambientDrifter);
  }

  // Sparse sunlit dust in the outdoor village and desert. Standard lighting
  // and scene fog shade the grains; one instanced draw and a lower count on weak GPUs.
  const dusty = landscape === 'canyon' || (landscape === 'original' && arenaId === ArenaId.TRAINING_VILLAGE);
  const dustCount = 96;
  const dust = dusty ? new THREE.InstancedMesh(
    trackGeo(new THREE.IcosahedronGeometry(0.025, 0)),
    trackMat(new THREE.MeshStandardMaterial({ color: 0xd4ad7b, roughness: 0.95,
      transparent: true, opacity: 0.30, depthWrite: false })), dustCount) : undefined;
  const dustSeeds = dust ? Array.from({length:dustCount}, () => ({
    x: (random()-0.5)*28, y: random()*4.8+0.15, z: (random()-0.5)*28,
    phase: random()*Math.PI*2, scale: 0.45+random()*0.85,
  })) : [];
  if (dust) { dust.frustumCulled = false; group.add(dust); }

  // Realm portal arches for exploration transitions
  const otherArenas = (Object.keys(ARENAS) as ArenaId[]).filter((id) => id !== arenaId);
  otherArenas.forEach((target, idx) => {
    const unlocked = unlockedArenas.includes(target);
    const angles = [-Math.PI * 0.78, -Math.PI * 0.5, -Math.PI * 0.22];
    const angle = angles[idx % angles.length];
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

  const update = (time: number, dt: number, lowDetail = false) => {
    if (dust) {
      dust.count = lowDetail ? 24 : dustCount;
      for (let i=0; i<dust.count; i++) {
        const d = dustSeeds[i];
        dummy.position.set(((d.x + time*0.32+14)%28+28)%28-14,
          d.y + Math.sin(time*0.55+d.phase)*0.13,
          d.z + Math.sin(time*0.28+d.phase)*0.45);
        dummy.rotation.set(0,0,0);
        dummy.scale.setScalar(d.scale);
        dummy.updateMatrix();
        dust.setMatrixAt(i,dummy.matrix);
      }
      dust.instanceMatrix.needsUpdate = true;
    }
    updateLandscape?.(time);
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
        const falling = arenaId === ArenaId.MOUNTAIN_DOJO;
        d.x += ambientDriftOffset(time, dt, d.phase, falling);
        if (falling) {
          d.y -= d.spd * dt;
          if (d.y < 0.05) d.y = 7.8;
        } else {
          d.y += d.spd * dt;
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

  return {
    group,
    portals,
    skyMesh,
    ambientDrifter,
    update,
    dispose: () => {
      if (disposed) return;
      disposed = true;
      group.traverse(node => {
        if (node instanceof THREE.InstancedMesh) node.dispose();
      });
      for (const asset of importedAssets) disposeImportedAsset(asset);
      importedAssets.length = 0;
      clouds.dispose();
      terrainDetail.dispose();
      roughFinish.dispose(); metalFinish.dispose(); reliefFinish.dispose();
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
    },
  };
}

function disposeImportedAsset(root: THREE.Object3D): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    geometries.add(mesh.geometry);
    for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      materials.add(material);
    }
  });
  for (const geometry of geometries) geometry.dispose();
  const textures = new Set<THREE.Texture>();
  for (const material of materials) {
    for (const value of Object.values(material)) {
      if (value instanceof THREE.Texture) textures.add(value);
    }
    material.dispose();
  }
  for (const texture of textures) texture.dispose();
}
