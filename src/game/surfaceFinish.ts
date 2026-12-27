// Deterministic sparse cracks and flake/roughness maps. No per-frame material work.
export function surfaceFinish(size = 256) {
  let seed = 0x74ea01;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const rough = new Uint8Array(size * size * 4);
  const metal = new Uint8Array(rough.length);
  const relief = new Uint8Array(rough.length);
  const crack = new Uint8Array(size * size);
  for (let n = 0; n < 12; n++) {
    let x = random()*size, y = random()*size, angle = random()*Math.PI*2;
    for(let j=0;j<28;j++) {
      angle += (random()-0.5)*0.9;
      x += Math.cos(angle)*1.5; y += Math.sin(angle)*1.5;
      const width = j % 9 === 0 ? 2 : 1;
      for(let dy=-width;dy<=width;dy++) for(let dx=-width;dx<=width;dx++) {
        const px = (Math.round(x)+dx+size*2)%size, py = (Math.round(y)+dy+size*2)%size;
        crack[py*size+px] = Math.max(crack[py*size+px], Math.max(0, 220 - Math.hypot(dx,dy)*100));
      }
    }
  }
  for(let p=0;p<crack.length;p++) {
    const grain = random(), flake = random() > 0.975 ? 0.5+random()*0.5 : 0;
    const gap = crack[p]/255, i=p*4;
    for(let c=0;c<3;c++) {
      rough[i+c] = Math.round(Math.min(255, 188+grain*45-flake*85+gap*16));
      metal[i+c] = Math.round(12+flake*180);
      relief[i+c] = Math.round(126+grain*22+flake*18-gap*88);
    }
    rough[i+3]=metal[i+3]=relief[i+3]=255;
  }
  return { rough, metal, relief, crack };
}
