import { expect, test } from 'bun:test';
import { downloadReplayAsset, ReplayAssetError } from '../src/game/replayAssetDownload.ts';

const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const asset = '/vrm/space-suit.vrm';
function streamFetcher(chunks: Uint8Array[], interval: number, onCancel = () => {}): typeof fetch {
  return (async () => {
    let index = 0;
    return new Response(new ReadableStream<Uint8Array>({
      async pull(controller) {
        await delay(interval);
        if (index >= chunks.length) controller.close();
        else controller.enqueue(chunks[index++]);
      },
      cancel: onCancel,
    }));
  }) as typeof fetch;
}

test('slow but continuous stream completes beyond one idle window and reports byte progress', async () => {
  const progress: number[] = [];
  const start = performance.now();
  const result = await downloadReplayAsset(asset, {
    signal: new AbortController().signal, maxBytes: 10, idleMs: 120, totalMs: 1000,
    fetcher: streamFetcher([new Uint8Array([1,2]),new Uint8Array([3,4]),new Uint8Array([5])], 60),
    onBytes: value => progress.push(value),
  });
  expect(performance.now()-start).toBeGreaterThan(120);
  expect([...new Uint8Array(result)]).toEqual([1,2,3,4,5]);
  expect(progress).toEqual([0,2,4,5]);
});

test('header stall and stalled body are distinct retryable connectivity failures', async () => {
  const signal = new AbortController().signal;
  const never = (() => new Promise<Response>(() => {})) as typeof fetch;
  const stalls = (async () => new Response(new ReadableStream({
    pull() { return new Promise<void>(() => {}); }
  }))) as typeof fetch;
  for (const fetcher of [never, stalls]) {
    await expect(downloadReplayAsset(asset,{signal,maxBytes:10,idleMs:30,totalMs:500,fetcher}))
      .rejects.toMatchObject({kind:'idle',retryable:true});
  }
});

test('continually dripping stream cannot bypass bounded total deadline', async () => {
  let cancelled = false;
  await expect(downloadReplayAsset(asset,{
    signal:new AbortController().signal,maxBytes:100,idleMs:150,totalMs:100,
    fetcher:streamFetcher(Array.from({length:30},()=>new Uint8Array([1])),20,()=>{cancelled=true;}),
  })).rejects.toMatchObject({kind:'deadline',retryable:true});
  expect(cancelled).toBe(true);
});

test('exit cancels immediately, stops progress and never retries itself', async () => {
  const controller = new AbortController();
  let cancelled = false;
  const progress: number[] = [];
  let calls=0;
  const fetching=streamFetcher([new Uint8Array([1]),new Uint8Array([2])],30,()=>{cancelled=true;});
  const task=downloadReplayAsset(asset,{
    signal:controller.signal,maxBytes:100,idleMs:500,totalMs:1000,
    fetcher:((...args: Parameters<typeof fetch>)=>{calls++;return fetching(...args);}) as typeof fetch,
    onBytes: n=>{progress.push(n);if(n>0)controller.abort();},
  });
  await expect(task).rejects.toMatchObject({kind:'cancelled',retryable:false});
  await delay(60);
  expect(progress).toEqual([0,1]);
  expect(cancelled).toBe(true);
  expect(calls).toBe(1);
});

test('pre-aborted request does not even call fetch', async () => {
  const controller=new AbortController();controller.abort();
  let called=false;
  await expect(downloadReplayAsset(asset,{signal:controller.signal,maxBytes:10,fetcher:(async()=>{called=true;return new Response('x')}) as typeof fetch}))
    .rejects.toBeInstanceOf(ReplayAssetError);
  expect(called).toBe(false);
});

test('declared and actual decoded byte limits reject oversized responses', async () => {
  const signal=new AbortController().signal;
  const oversized=(async()=>new Response(new Uint8Array([1]),{headers:{'content-length':'11'}})) as typeof fetch;
  const decoded=streamFetcher([new Uint8Array(7),new Uint8Array(7)],1);
  for (const fetcher of [oversized,decoded]) {
    await expect(downloadReplayAsset(asset,{signal,maxBytes:10,fetcher})).rejects.toMatchObject({kind:'size',retryable:false});
  }
});

test('status handling distinguishes unavailable file from temporary server error; redirects fail closed', async () => {
  for (const [status,retryable] of [[404,false],[403,false],[429,true],[503,true]] as const) {
    let redirect: RequestRedirect | undefined;
    const fetcher=(async (_: RequestInfo | URL, init?: RequestInit)=>{redirect=init?.redirect;return new Response(null,{status});}) as typeof fetch;
    await expect(downloadReplayAsset(asset,{signal:new AbortController().signal,maxBytes:10,fetcher})).rejects.toMatchObject({kind:'http',retryable});
    expect(redirect).toBe('error');
  }
});

test('empty stream, lost connection, and retry recovery are explicit', async () => {
  const signal=new AbortController().signal;
  const empty=(async()=>new Response(new Uint8Array())) as typeof fetch;
  const broken=(async()=>{throw Error('connection reset')}) as typeof fetch;
  for (const fetcher of [empty,broken]) {
    await expect(downloadReplayAsset(asset,{signal,maxBytes:10,fetcher})).rejects.toMatchObject({kind:'network',retryable:true});
  }
  const recovered=await downloadReplayAsset(asset,{signal,maxBytes:10,fetcher:streamFetcher([new Uint8Array([4,2])],1)});
  expect([...new Uint8Array(recovered)]).toEqual([4,2]);
});
