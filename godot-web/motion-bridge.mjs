// Normalized webcam movement only, timestamp is the underlying observation,
// not the later provider poll. Never refresh stale movement by replaying it.
export function makeMotionBridge(send, clock=()=>performance.now()) {
 let seq=0, last=-Infinity;
 return (frame, capturedAt)=>{
  const now=clock();
  if(!frame || !Number.isFinite(capturedAt)||capturedAt<=last||
     !Number.isFinite(now)||now-capturedAt<0||now-capturedAt>350) return false;
  if(![frame.moveX,frame.moveZ].every(v=>Number.isFinite(v)&&Math.abs(v)<=1)) return false;
  last=capturedAt;
  send(JSON.stringify({v:1,kind:"motion",seq:++seq,age_ms:now-capturedAt,x:frame.moveX,z:frame.moveZ}));
  return true;
 };
}
