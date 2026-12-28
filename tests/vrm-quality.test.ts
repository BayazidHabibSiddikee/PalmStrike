import { describe, test, expect } from 'bun:test';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { MToonMaterial } from '@pixiv/three-vrm';
import { BUNDLED_VRM_MODELS } from '../src/vrmLibrary.ts';
import { chooseVrmTextureQuality, enhanceVrmColorSampling, estimateExtraMipBytes, measureVrmGeometry } from '../src/vrmRenderQuality.ts';

describe('bundled model geometry', () => {
  for (const model of BUNDLED_VRM_MODELS) {
    test(model.name + ' contains its advertised triangles and primitive counts', () => {
      const bytes = readFileSync(new URL('../public/vrm/' + model.fileName, import.meta.url));
      expect(bytes.subarray(0, 4).toString()).toBe('glTF');
      expect(bytes.readUInt32LE(4)).toBe(2);
      expect(bytes.readUInt32LE(8)).toBe(bytes.length);
      const len = bytes.readUInt32LE(12);
      expect(bytes.readUInt32LE(16)).toBe(0x4e4f534a);
      const gltf = JSON.parse(bytes.subarray(20, 20 + len).toString());
      let triangles = 0, primitives = 0;
      for (const mesh of gltf.meshes) for (const p of mesh.primitives) {
        expect(p.mode ?? 4).toBe(4);
        const count = gltf.accessors[p.indices ?? p.attributes.POSITION].count;
        expect(count % 3).toBe(0);
        triangles += count / 3;
        primitives++;
      }
      expect(triangles).toBe(model.triangles);
      expect(triangles).toBeGreaterThanOrEqual(20_000);
      expect(primitives).toBe(model.primitives);
      expect(gltf.meshes.length).toBe(model.meshDefinitions);
      expect(gltf.extensions.VRM).toBeTruthy();
    });
  }
  test('loaded geometry measures unique position records, not repeated attributes', () => {
    const root = new THREE.Group();
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([0,0,0,1,0,0,0,1,0], 3));
    g.setIndex([0,1,2]);
    const mat = new THREE.MeshStandardMaterial();
    root.add(new THREE.Mesh(g, mat), new THREE.Mesh(g, mat));
    expect(measureVrmGeometry(root)).toEqual({triangles:2,meshObjects:2,uniqueVertexRecords:3,materials:1});
  });
});

function map(n=128) {
  const t = new THREE.Texture({width:n,height:n});
  t.minFilter=THREE.LinearFilter;
  t.magFilter=THREE.LinearFilter;
  t.generateMipmaps=false;
  t.colorSpace=THREE.SRGBColorSpace;
  return t;
}
describe('bounded color-map quality', () => {
  test('actual MToon color map uses the new filter without changing color or UVs', () => {
    const tex = map(128);
    tex.offset.set(.1,.2);
    const m = new MToonMaterial();
    m.name='Face';
    m.map=tex;
    const mask = map(128);
    m.normalMap=mask;
    const root = new THREE.Group();
    root.add(new THREE.Mesh(new THREE.BoxGeometry(), m));
    const p = chooseVrmTextureQuality(16,4096,false);
    const stats = enhanceVrmColorSampling(root,p);
    expect(stats.enhancedMaps).toBe(1);
    expect(stats.estimatedExtraMipBytes).toBe(estimateExtraMipBytes(128,128));
    expect(tex.minFilter).toBe(THREE.LinearMipmapLinearFilter);
    expect(tex.anisotropy).toBe(8);
    expect(tex.generateMipmaps).toBe(true);
    expect(tex.colorSpace).toBe(THREE.SRGBColorSpace);
    expect(tex.offset.toArray()).toEqual([.1,.2]);
    expect(m.normalMap).toBe(mask);
    expect(mask.minFilter).toBe(THREE.LinearFilter);
  });
  test('shared maps count once, prioritize face within a strict budget', () => {
    const root = new THREE.Group();
    const face = map(), hair = map();
    for (const [name,tex] of [['Hair',hair],['Face',face],['FaceOther',face]] as const) {
      const m = new THREE.MeshStandardMaterial({map:tex});m.name=name;
      root.add(new THREE.Mesh(new THREE.BoxGeometry(),m));
    }
    const p = { anisotropy:4,maxTextureSize:4096,extraMipBytes:estimateExtraMipBytes(128,128) };
    const stats=enhanceVrmColorSampling(root,p);
    expect(stats.enhancedMaps).toBe(1);
    expect(stats.estimatedExtraMipBytes).toBeLessThanOrEqual(p.extraMipBytes);
    expect(face.minFilter).toBe(THREE.LinearMipmapLinearFilter);
    expect(hair.minFilter).toBe(THREE.LinearFilter);
  });
  test('skip custom nearest, tiny, non-power-of-two, compressed and oversized textures', () => {
    const root=new THREE.Group(), textures=[map(),map(8),map(127),map(8192)];
    textures[0].minFilter=THREE.NearestFilter;
    for(const t of textures)root.add(new THREE.Mesh(new THREE.BoxGeometry(),new THREE.MeshStandardMaterial({map:t})));
    expect(enhanceVrmColorSampling(root,chooseVrmTextureQuality(8,4096,false)).enhancedMaps).toBe(0);
    expect(textures[0].minFilter).toBe(THREE.NearestFilter);
    const compressed=new THREE.CompressedTexture([],128,128);
    compressed.minFilter=THREE.LinearFilter;compressed.magFilter=THREE.LinearFilter;
    root.add(new THREE.Mesh(new THREE.BoxGeometry(),new THREE.MeshStandardMaterial({map:compressed})));
    expect(enhanceVrmColorSampling(root,chooseVrmTextureQuality(8,4096,false)).enhancedMaps).toBe(0);
  });
  test('mobile and invalid hardware capability policies are bounded', () => {
    expect(chooseVrmTextureQuality(16,4096,true)).toEqual({anisotropy:4,maxTextureSize:4096,extraMipBytes:8*1024*1024});
    expect(chooseVrmTextureQuality(16,4096,false).extraMipBytes).toBe(24*1024*1024);
    expect(chooseVrmTextureQuality(NaN,4096,false).extraMipBytes).toBe(0);
  });
});
