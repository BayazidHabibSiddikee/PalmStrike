import type { HandReading, HandWorkerRequest, HandWorkerReply } from './handWorkerProtocol.ts';

interface WorkerPort {
  onmessage: ((event: MessageEvent<HandWorkerReply>) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
  onmessageerror: ((event: MessageEvent) => void) | null;
  postMessage(message: HandWorkerRequest, transfer?: Transferable[]): void;
  terminate(): void;
}
type Pending<T> = {resolve:(value:T)=>void; reject:(reason: Error)=>void; timer:ReturnType<typeof setTimeout>};

export function canUseHandWorker(): boolean {
  return typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined' &&
    typeof createImageBitmap === 'function';
}

/** One local, disposable worker per camera session. No frame queue. */
export class HandWorkerClient {
  private init: Pending<void> | null = null;
  private frame: (Pending<HandReading> & {id:number}) | null = null;
  private nextId = 0;
  private ready = false;
  private closed = false;

  constructor(private readonly port:WorkerPort, private readonly timeoutMs=8000, private readonly initTimeoutMs=180000) {
    port.onmessage = ({data}) => {
      if (this.closed) return;
      if (data.kind === 'ready' && this.init) {
        const pending=this.init;this.init=null;clearTimeout(pending.timer);
        this.ready=true;pending.resolve();
      } else if (data.kind === 'result' && this.frame?.id===data.id) {
        const pending=this.frame;this.frame=null;clearTimeout(pending.timer);
        pending.resolve({landmarks:data.landmarks,handedness:data.handedness});
      } else if (data.kind==='failure' && (data.id===undefined || this.frame?.id===data.id)) {
        this.close('Worker inference or initialization failed');
      }
    };
    port.onerror = () => this.close('Worker execution failed');
    port.onmessageerror = () => this.close('Worker message could not be read');
  }

  static create(initTimeoutMs=180000): HandWorkerClient {
    return new HandWorkerClient(new Worker(new URL('./handTracking.worker.ts',import.meta.url), {type:'module',name:'palmstrike-hand-ai'}), 8000, initTimeoutMs);
  }

  start(cpuFirst:boolean):Promise<void> {
    if(this.closed||this.ready||this.init) return Promise.reject(new Error('Invalid worker start'));
    return new Promise((resolve,reject)=>{
      this.init={resolve,reject,timer:setTimeout(()=>this.close('Worker initialization timed out'),this.initTimeoutMs)};
      try { this.port.postMessage({kind:'init',cpuFirst}); }
      catch { this.close(); }
    });
  }

  detect(bitmap:ImageBitmap,timestamp:number):Promise<HandReading> {
    if(this.closed||!this.ready||this.frame) {
      bitmap.close();
      return Promise.reject(new Error('Worker not available'));
    }
    return new Promise((resolve,reject)=>{
      const id=++this.nextId;
      this.frame={id,resolve,reject,timer:setTimeout(()=>this.close('Worker inference timed out'),this.timeoutMs)};
      try { this.port.postMessage({kind:'frame',id,bitmap,timestamp},[bitmap]); }
      catch { bitmap.close();this.close(); }
    });
  }

  close(reason='Hand worker closed'):void {
    if(this.closed)return;
    this.closed=true;this.ready=false;
    this.port.onmessage=this.port.onerror=this.port.onmessageerror=null;
    this.port.terminate();
    const err=new Error(reason);
    if(this.init){clearTimeout(this.init.timer);this.init.reject(err);this.init=null;}
    if(this.frame){clearTimeout(this.frame.timer);this.frame.reject(err);this.frame=null;}
  }
}

/** Camera constraints are ideals, so bound unexpectedly high-resolution
 * captures while preserving the complete frame and its aspect ratio. */
export function handBitmapSize(width:number,height:number,maxEdge=640):{width:number;height:number} {
  const bound=Math.max(320,Math.min(640,maxEdge));
  const scale=Math.min(1,bound/Math.max(width,height));
  return {width:Math.max(1,Math.round(width*scale)),height:Math.max(1,Math.round(height*scale))};
}
export function captureHandBitmap(video:HTMLVideoElement,timeoutMs=5000,maxEdge=640):Promise<ImageBitmap> {
  return new Promise((resolve,reject)=>{
    let expired=false;
    const timer=setTimeout(()=>{expired=true;reject(new Error('Camera bitmap capture timed out'));},timeoutMs);
    const {width,height}=handBitmapSize(video.videoWidth,video.videoHeight,maxEdge);
    let capture:Promise<ImageBitmap>;
    try {
      capture=width===video.videoWidth && height===video.videoHeight
        ? createImageBitmap(video)
        : createImageBitmap(video,{resizeWidth:width,resizeHeight:height,resizeQuality:'low'});
    } catch (error) {clearTimeout(timer);reject(error);return;}
    capture.then(bitmap=>{
      clearTimeout(timer);
      if(expired)bitmap.close();else resolve(bitmap);
    },error=>{clearTimeout(timer);if(!expired)reject(error);});
  });
}
