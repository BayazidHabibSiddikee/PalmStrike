// Transient normalized wrists and coarse per-digit curl estimates. No images,
// raw landmark arrays or relative z; never send to the game server.
export function makePoseBridge(send, clock=()=>performance.now()) {
  let seq=0, last=-Infinity;
  return obs=>{
    const now=clock();
    if (!obs || !Number.isFinite(obs.capturedAt) || obs.capturedAt<=last ||
        !Number.isFinite(now) || now-obs.capturedAt<0 || now-obs.capturedAt>350) return false;
    const valid=p=>p===null||(Array.isArray(p)&&p.length===2&&p.every(v=>Number.isFinite(v)&&v>=0&&v<=1));
    if (!valid(obs.left)||!valid(obs.right)) return false;
    const validCurls=p=>p===undefined||p===null||(Array.isArray(p)&&p.length===5&&p.every(v=>Number.isFinite(v)&&v>=0&&v<=1));
    if (!validCurls(obs.leftCurls)||!validCurls(obs.rightCurls)||
        (obs.left===null&&obs.leftCurls!=null)||(obs.right===null&&obs.rightCurls!=null)) return false;
    last=obs.capturedAt;
    send(JSON.stringify({v:1,kind:"pose",seq:++seq,age_ms:now-obs.capturedAt,left:obs.left,right:obs.right,left_curls:obs.leftCurls??null,right_curls:obs.rightCurls??null}));
    return true;
  };
}
