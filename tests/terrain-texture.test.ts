import {test,expect} from 'bun:test';
import { terrainDetailPixels } from '../src/game/terrainTexture.ts';
test('terrain detail is bounded, deterministic, nonuniform and opaque',()=>{
 const a=terrainDetailPixels(256,71),b=terrainDetailPixels(256,71);
 expect(a.color).toEqual(b.color);expect(a.relief).toEqual(b.relief);
 expect(a.color.length).toBe(256*256*4);expect(a.relief.length).toBe(a.color.length);
 let min=255,max=0,low=255,high=0;
 for(let i=0;i<a.color.length;i+=4){
  expect(a.color[i+3]).toBe(255);expect(a.relief[i+3]).toBe(255);
  min=Math.min(min,a.color[i]);max=Math.max(max,a.color[i]);
  low=Math.min(low,a.relief[i]);high=Math.max(high,a.relief[i]);
 }
 expect(max-min).toBeGreaterThan(15);expect(high-low).toBeGreaterThan(40);
 expect(()=>terrainDetailPixels(2048)).toThrow();
});
test('repeat boundaries are smooth across periodic tile seam',()=>{
 const n=128,{color,relief}=terrainDetailPixels(n);
 for(const data of [color,relief]){
  let seam=0,near=0;
  for(let i=0;i<n;i++){
   seam+=Math.abs(data[(i*n+n-1)*4]-data[(i*n)*4]);
   seam+=Math.abs(data[((n-1)*n+i)*4]-data[i*4]);
   near+=Math.abs(data[(i*n+1)*4]-data[(i*n)*4]);
   near+=Math.abs(data[(n+i)*4]-data[i*4]);
  }
  expect(seam/(2*n)).toBeLessThan(15);
  expect(seam).toBeLessThan(near*3+2*n);
 }
});
