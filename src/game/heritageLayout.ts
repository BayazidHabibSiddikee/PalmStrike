/** Metres, Y up. The same deterministic instances drive runtime and art reviews. */
export type Landmark = 'aqueduct' | 'monastery';
export type Form = 'block' | 'beam' | 'shaft' | 'roof' | 'peak' | 'pine' | 'light' | 'bronze';
export interface Part {
  form: Form; x: number; y: number; z: number;
  w: number; h: number; d: number; yaw: number; roll: number; tint: number;
}
export function heritageLayout(site: Landmark): Part[] {
  const parts: Part[] = [];
  let seed = site === 'aqueduct' ? 521 : 994;
  function random() {
    seed = (Math.imul(seed,1664525)+1013904223) >>> 0;
    return seed / 4294967296;
  }
  const pi = Math.PI;
  // Local X runs along the facade and positive Z points into the courtyard.
  function facade(x: number,z: number,yaw: number) {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    return (form:Form,u:number,y:number,v:number,w:number,h:number,d:number,roll=0) => {
      parts.push({form,x:x+c*u+s*v,y,z:z-s*u+c*v,w,h,d,yaw,roll,tint:.76+.24*random()});
    };
  }
  const world = facade(0,0,0);
  for(let i=0;i<48;i++) {
    const a = i*pi/24+random()*.09, r = 35+random()*12;
    const h = (site==='aqueduct'?6:10)+random()*12;
    world('peak',Math.cos(a)*r,h*.36-2,Math.sin(a)*r,11+random()*10,h,10+random()*7,(random()-.5)*.4);
  }
  if(site==='aqueduct') {
    // Long spans to the north and south, stepped ruins on the flanks.
    for(const end of [-1,1]) {
      const put = facade(0,15*end,end===-1?0:pi);
      for(let i=-3;i<=3;i++) {
        const x=i*5.6+2.8;
        const ruined = (i===-3 && end===1) || i===3;
        const rows = ruined ? 4 : 8;
        for(let j=0;j<rows;j++) put('block',x,j*.49+.17,0,1.32-j*.028,.485,1.75);
        put('block',x,.19,0,1.92,.53,2.29);
        put('block',x,rows*.49,0,1.68,.26,2.14);
        if(ruined) continue;
        for(let j=0;j<4;j++) put('block',x,4.32+j*.58,0,1.08-j*.17,.59,1.32);
        if(i===-3) continue;
        const damaged = i===-2 && end===1;
        for(let j=0;j<17;j++) {
          if(damaged && j>4) continue;
          const t=(j+.5)*pi/17;
          put('block',x-2.8+2.79*Math.cos(t),4.02+2.79*Math.sin(t),0,
            .52,j===8?.9:.68,j===8?2.06:1.83,t-pi/2);
        }
        if(damaged) continue;
        for(let j=0;j<5;j++) {
          const u=x-5.6+(j+.5)*1.12;
          put('block',u,7.38,0,1.115,.5,1.71);
          put('block',u,7.71,0,1.115,.18,2.05);
          if(random()>.18) put('block',u,8.01,-.56,1.1,.45,.34);
        }
      }
      const side=facade(14*end,0,-end*pi/2);
      for(let i=-9;i<=9;i++) {
        const n=1+Math.floor(4*random());
        for(let j=0;j<n;j++) side('block',i*1.3+.24*(j%2),.23+j*.53,0,1.29,.526,1);
        if(i%4===0) {
          for(let j=0;j<6;j++) side('shaft',i*1.3,.42+j*.86,0,1.19-j*.05,.85,1.19-j*.05);
          side('block',i*1.3,5.28,0,1.55,.3,1.55);
        }
      }
    }
    // Narrow cypresses and warm recessed niches break up the skyline.
    for(let i=0;i<40;i++){
      const a=random()*2*pi, r=22+random()*5, h=3+random()*7;
      world('pine',Math.sin(a)*r,h*.48,Math.cos(a)*r,1.45,h,1.45);
    }
  } else {
    // Two three-storey watch temples and two single-level cloisters.
    for(let i=0;i<4;i++) {
      const a=i*pi/2, put=facade(-Math.sin(a)*16,-Math.cos(a)*16,a);
      const tiers=i%2===0?3:1;
      for(let j=0;j<3;j++) for(let x=-5;x<=5;x++)
        put('block',x*1.32,.18+j*.45,0,1.31,.448,6.5-j*.38);
      for(let j=0;j<5;j++) put('block',0,.05+.135*j,4.9-.35*j,4.6,.15+.27*j,.43);
      for(let k=0;k<tiers;k++){
        const y=1.3+3.6*k, w=(i%2===0?12:16)-k*2.6;
        for(const side of [-1,1]) {
          for(let p=-3;p<=3;p++){
            const x=p*w/6;
            put('beam',x,y+1.29,2.24*side,.28,2.74,.28);
            put('bronze',x,y+.23,2.24*side,.36,.24,.36);
            put('beam',x,y+2.49,2.24*side,.77,.27,.68);
            if(p===3) continue;
            const mid=x+w/12;
            put('beam',mid,y+1.25,side*1.91,w/6,2.55,.16);
            put('light',mid,y+1.38,side*2.02,w/6*.73,1.37,.05);
            for(let slat=-2;slat<=2;slat++)put('beam',mid+slat*w/44,y+1.38,side*2.08,.042,1.4,.055);
            put('beam',mid,y+1.35,side*2.09,w/6,.07,.06);
          }
          put('beam',0,y+2.66,side*2.24,w+1,.29,.32);
          put('bronze',0,y+2.83,side*2.28,w+1.5,.09,.38);
        }
        for(const side of [-1,1])put('beam',side*w/2,y+1.27,0,.22,2.6,4.15);
        put('roof',0,y+3.4,0,w+2.4,1.25,7.45);
        put('bronze',0,y+4.04,0,w*.68,.16,.24);
      }
      if(tiers>1) {
        put('bronze',0,13,0,.19,2.3,.19);
        for(let j=0;j<5;j++)put('bronze',0,12.56+j*.27,0,.94-.15*j,.11,.94-.15*j);
      }
    }
    for(let i=0;i<68;i++) {
      const a=random()*pi*2, r=20+random()*9, h=5+random()*9;
      const x=Math.cos(a)*r,z=Math.sin(a)*r;
      world('beam',x,h*.35,z,.28,h*.72,.28);
      for(let k=0;k<4;k++)world('pine',x,h*(.38+k*.15),z,h*(.42-k*.07),h*.43,h*(.42-k*.07));
    }
  }
  return parts;
}
