// Pipe fixed-rate, unmirrored RGBA frames from a local decoder into stdin.
import { Tracker } from '../public/pose-lab/pose.mjs';

const [width,height,fps,side,fx,fy,cx,cy,k1=0,k2=0]=process.argv.slice(2).map(Number);
if (![width,height].every(n=>Number.isInteger(n)&&n>0&&n<=8192) ||
    ![fps,side,fx,fy,cx,cy,k1,k2].every(Number.isFinite) ||
    Math.min(fps,side,fx,fy)<=0) {
  throw Error('Expected width height fps sideMm fx fy cx cy [k1 k2]');
}
const camera={fx,fy,cx,cy,k1,k2};
const tracker=new Tracker();
const data=Buffer.alloc(width*height*4);
let used=0,frames=0,hits=0;
for await (const chunk of process.stdin) {
  let offset=0;
  while (offset<chunk.length) {
    const size=Math.min(data.length-used,chunk.length-offset);
    chunk.copy(data,used,offset,offset+size);
    used+=size;
    offset+=size;
    if (used===data.length) {
      const ms=frames*1000/fps;
      const pose=tracker.update({width,data},ms,camera,side);
      if (pose) hits++;
      console.log(JSON.stringify({frame:frames,ms,pose}));
      frames++;
      used=0;
    }
  }
}
if (used || !frames) throw Error('Empty or incomplete RGBA stream');
console.error(JSON.stringify({frames,hits,misses:frames-hits}));
