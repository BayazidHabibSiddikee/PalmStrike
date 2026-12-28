// Closed irregular ridges and overlapping sprays of needles, in unit model space.
export function silhouette(peak:boolean) {
  const vertices:number[]=[], uv:number[]=[], indices:number[]=[];
  const sides=peak?23:12, rows=peak?9:4;
  for(let j=0;j<=rows;j++) for(let i=0;i<=sides;i++) {
    const a=(i%sides)*2*Math.PI/sides, t=j/rows;
    const n=Math.sin(a*3+j*1.4)*.5+Math.cos(a*5-j*.86)*.5;
    const r=peak ? (.52-.485*t**1.5)*(.93+.18*n+.065*Math.sin(11*a+j*.4)) :
      (.5-.49*t)*(.82+.14*n+(i%2===0?.13:-.11));
    const h=peak ? t-.5+(.04+.055*t)*n+.026*Math.cos(7*a+j*.55) : t-.5+.1*n+(i%2===0?-.11:0)*(1-t);
    vertices.push(r*Math.cos(a)+(peak?.13*t:0),h,r*Math.sin(a));
    uv.push(i/sides*3,t*3);
    const k=j*(sides+1)+i;
    if(i && j)indices.push(k-sides-2,k-1,k-sides-1,k-sides-1,k-1,k);
  }
  const top=rows*(sides+1);
  for(let i=1;i<sides-1;i++)indices.push(top,top+i+1,top+i,0,i,i+1);
  return {vertices,uv,indices};
}
