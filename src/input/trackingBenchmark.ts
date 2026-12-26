export interface TrackingFixtureTarget { id:string; x:number; y:number }
export interface TrackingFixtureDetection { trackId:number; x:number; y:number; confidence?:number }
export interface TrackingFixtureFrame {
  timestampMs:number;
  sourceFrameIndex:number;
  expected:TrackingFixtureTarget[];
  detections:TrackingFixtureDetection[];
  processingMs?:number;
}
export interface TrackingFixture { version:1; frames:TrackingFixtureFrame[] }
export interface TrackingBenchmarkReport {
  frames:number;
  sourceFrameGaps:number;
  sourceGapEvents:number;
  expectedVisible:number;
  matched:number;
  missed:number;
  falsePositive:number;
  precision:number|null;
  recall:number|null;
  identitySwitches:number;
  identitySwapEvents:number;
  identitySwappedTargets:number;
  reacquisitions:number;
  medianProcessingMs:number|null;
  p95ProcessingMs:number|null;
  medianCallbackFps:number|null;
  matchRadius:number;
}

const MAX_FRAMES=30_000;
const MAX_TARGETS=8;
const finite=(value:unknown):value is number=>typeof value==='number'&&Number.isFinite(value);
const percentile=(values:number[],fraction:number):number|null=>{
  if(!values.length)return null;
  values.sort((a,b)=>a-b);
  const index=(values.length-1)*fraction,low=Math.floor(index),high=Math.ceil(index);
  return values[low]+(values[high]-values[low])*(index-low);
};
function assign(expected:readonly TrackingFixtureTarget[],detections:readonly TrackingFixtureDetection[],radius:number):Array<[number,number]>{
  type State={count:number;cost:number;pairs:Array<[number,number]>};
  let states=new Map<number,State>([[0,{count:0,cost:0,pairs:[]}]]);
  for(let targetIndex=0;targetIndex<expected.length;targetIndex++){
    const next=new Map(states);
    for(const [mask,state] of states)for(let detectionIndex=0;detectionIndex<detections.length;detectionIndex++){
      const bit=1<<detectionIndex;if(mask&bit)continue;
      const target=expected[targetIndex],detection=detections[detectionIndex];
      const distance=Math.hypot(target.x-detection.x,target.y-detection.y);if(distance>radius)continue;
      const candidate:State={count:state.count+1,cost:state.cost+distance,pairs:[...state.pairs,[targetIndex,detectionIndex]]};
      const existing=next.get(mask|bit);
      if(!existing||candidate.count>existing.count||(candidate.count===existing.count&&candidate.cost<existing.cost))next.set(mask|bit,candidate);
    }
    states=next;
  }
  let best:State={count:-1,cost:Infinity,pairs:[]};
  for(const state of states.values())if(state.count>best.count||(state.count===best.count&&state.cost<best.cost))best=state;
  return best.pairs;
}

/** Evaluate a locally annotated replay. Capture-frame gaps describe only indices supplied by the replay source. */
export function evaluateTrackingFixture(value:unknown,matchRadius=0.08):TrackingBenchmarkReport{
  if(!value||typeof value!=='object'||Array.isArray(value))throw new Error('Tracking fixture must be an object.');
  const fixture=value as Partial<TrackingFixture>;
  if(fixture.version!==1||!Array.isArray(fixture.frames)||fixture.frames.length<1||fixture.frames.length>MAX_FRAMES||
    !finite(matchRadius)||matchRadius<=0||matchRadius>1)throw new Error('Tracking fixture version, frame count, or match radius is invalid.');
  let sourceFrameGaps=0,sourceGapEvents=0,expectedVisible=0,matched=0,falsePositive=0,identitySwitches=0,identitySwapEvents=0,identitySwappedTargets=0,reacquisitions=0,previousIndex=-1,lastTimestamp=-Infinity;
  const assignments=new Map<string,{trackId:number;wasMissing:boolean}>(),latency:number[]=[],intervals:number[]=[];
  const previousFrameAssignment=new Map<string,number>();
  for(let frameIndex=0;frameIndex<fixture.frames.length;frameIndex++){
    const frame=fixture.frames[frameIndex];
    if(!frame||!finite(frame.timestampMs)||frame.timestampMs<lastTimestamp||!Number.isSafeInteger(frame.sourceFrameIndex)||frame.sourceFrameIndex<0||
      !Array.isArray(frame.expected)||!Array.isArray(frame.detections)||frame.expected.length>MAX_TARGETS||frame.detections.length>MAX_TARGETS||
      (frame.processingMs!==undefined&&(!finite(frame.processingMs)||frame.processingMs<0)))throw new Error(`Invalid tracking frame ${frameIndex}.`);
    if(previousIndex>=0){
      if(frame.sourceFrameIndex<=previousIndex)throw new Error(`Source frame indices must increase at frame ${frameIndex}.`);
      const gap=frame.sourceFrameIndex-previousIndex-1;
      sourceFrameGaps+=gap;if(gap>0)sourceGapEvents++;
    }
    if(frameIndex>0&&frame.timestampMs>lastTimestamp)intervals.push(frame.timestampMs-lastTimestamp);
    previousIndex=frame.sourceFrameIndex;lastTimestamp=frame.timestampMs;
    const ids=new Set<string>(),tracks=new Set<number>();
    for(const target of frame.expected){
      if(!target||typeof target.id!=='string'||!target.id||target.id.length>100||ids.has(target.id)||!finite(target.x)||!finite(target.y)||target.x<0||target.x>1||target.y<0||target.y>1)
        throw new Error(`Invalid or duplicate expected target at frame ${frameIndex}.`);
      ids.add(target.id);
    }
    for(const detection of frame.detections){
      if(!detection||!Number.isSafeInteger(detection.trackId)||detection.trackId<0||tracks.has(detection.trackId)||!finite(detection.x)||!finite(detection.y)||
        detection.x<0||detection.x>1||detection.y<0||detection.y>1||
        (detection.confidence!==undefined&&(!finite(detection.confidence)||detection.confidence<0||detection.confidence>1)))
        throw new Error(`Invalid or duplicate detection at frame ${frameIndex}.`);
      tracks.add(detection.trackId);
    }
    const matchedTargets=new Set<string>(),matchedTracks=new Set<number>(),currentFrameAssignment=new Map<string,number>();
    for(const [targetIndex,detectionIndex] of assign(frame.expected,frame.detections,matchRadius)){
      const target=frame.expected[targetIndex],detection=frame.detections[detectionIndex];
      matchedTargets.add(target.id);matchedTracks.add(detection.trackId);matched++;
      currentFrameAssignment.set(target.id,detection.trackId);
      const previous=assignments.get(target.id);
      if(previous){if(previous.trackId!==detection.trackId)identitySwitches++;if(previous.wasMissing)reacquisitions++;}
      assignments.set(target.id,{trackId:detection.trackId,wasMissing:false});
    }
    const swappedPairs=new Set<string>();
    for(const [targetId,currentTrackId] of currentFrameAssignment){
      const previousTrackId=previousFrameAssignment.get(targetId);
      if(previousTrackId===undefined||previousTrackId===currentTrackId)continue;
      for(const [otherId,otherCurrentTrackId] of currentFrameAssignment){
        if(otherId===targetId||otherCurrentTrackId!==previousTrackId||previousFrameAssignment.get(otherId)!==currentTrackId)continue;
        const pair=[targetId,otherId].sort().join('\u0000');
        if(!swappedPairs.has(pair)){swappedPairs.add(pair);identitySwappedTargets+=2;}
      }
    }
    identitySwapEvents+=swappedPairs.size;
    previousFrameAssignment.clear();
    for(const [targetId,trackId] of currentFrameAssignment)previousFrameAssignment.set(targetId,trackId);
    expectedVisible+=frame.expected.length;
    falsePositive+=frame.detections.length-matchedTracks.size;
    for(const [id,previous] of assignments)if(!matchedTargets.has(id))previous.wasMissing=true;
    if(frame.processingMs!==undefined)latency.push(frame.processingMs);
  }
  const medianInterval=percentile(intervals,0.5),precision=matched+falsePositive?matched/(matched+falsePositive):null;
  return {frames:fixture.frames.length,sourceFrameGaps,sourceGapEvents,expectedVisible,matched,missed:expectedVisible-matched,falsePositive,
    precision,recall:expectedVisible?matched/expectedVisible:null,identitySwitches,identitySwapEvents,identitySwappedTargets,reacquisitions,
    medianProcessingMs:percentile(latency,0.5),p95ProcessingMs:percentile(latency,0.95),
    medianCallbackFps:medianInterval&&medianInterval>0?1000/medianInterval:null,matchRadius};
}
