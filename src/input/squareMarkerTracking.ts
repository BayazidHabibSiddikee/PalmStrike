import type { MarkerWeaponId } from './weaponMarker.ts';
import type { SquareMarker } from './squareMarker.ts';

export interface SquareMarkerTrack {
  trackId: number;
  marker: SquareMarker;
  detected: boolean;
  ageMs: number;
  identityChanged: boolean;
}

interface TrackState {
  id: number;
  marker: SquareMarker;
  x: number;
  y: number;
  vx: number;
  vy: number;
  lastSeen: number;
  lastUpdate: number;
  identityChanged: boolean;
  visible: boolean;
}

function center(marker: SquareMarker): { x:number; y:number } {
  let x=0,y=0;
  for(const corner of marker.corners){x+=corner.x/4;y+=corner.y/4;}
  return {x,y};
}

function validMarker(marker:SquareMarker):boolean {
  if(!marker||!['chevalier_sword','soulsucker_sword'].includes(marker.weaponId)||!Array.isArray(marker.corners)||marker.corners.length!==4||
    !Number.isFinite(marker.errors)||marker.errors<0||marker.corners.some(point=>!point||!Number.isFinite(point.x)||!Number.isFinite(point.y)))return false;
  let winding=0,area=0;
  for(let i=0;i<4;i++){
    const a=marker.corners[i],b=marker.corners[(i+1)%4],c=marker.corners[(i+2)%4];
    const cross=(b.x-a.x)*(c.y-b.y)-(b.y-a.y)*(c.x-b.x);
    if(!Number.isFinite(cross)||Math.abs(cross)<0.01||(winding&&Math.sign(cross)!==winding))return false;
    winding=Math.sign(cross);area+=a.x*b.y-b.x*a.y;
  }
  return Math.abs(area)>2;
}

/** Deterministic constant-velocity association for a small number of coded planar targets. */
export class SquareMarkerTracker {
  private static readonly MAX_ASSOCIATION_DISTANCE = 110;
  private static readonly IDENTITY_CHANGE_PENALTY = 18;
  private static readonly SAME_ID_NEW_TRACK_PENALTY = SquareMarkerTracker.MAX_ASSOCIATION_DISTANCE + 1;
  private static readonly NEW_IDENTITY_TRACK_PENALTY = 92;
  private readonly tracks = new Map<number,TrackState>();
  private nextId = 1;
  private lastTimestamp=-Infinity;
  public metrics={decodedIdentityChanges:0,targetLossEvents:0,reacquisitions:0,invalidObservations:0};
  constructor(readonly maxTracks=2,readonly lossGraceMs=220,readonly expiryMs=420) {
    if(!Number.isInteger(maxTracks)||maxTracks<1||maxTracks>8||!Number.isFinite(lossGraceMs)||lossGraceMs<0||
      !Number.isFinite(expiryMs)||expiryMs<lossGraceMs)throw new Error('Invalid square marker tracking limits.');
  }

  reset():void { this.tracks.clear();this.nextId=1;this.lastTimestamp=-Infinity;this.metrics={decodedIdentityChanges:0,targetLossEvents:0,reacquisitions:0,invalidObservations:0}; }

  update(markers:readonly SquareMarker[],now:number):SquareMarkerTrack[] {
    if(!Number.isFinite(now))throw new Error('Invalid square marker timestamp.');
    if(now<this.lastTimestamp)throw new Error('Square marker timestamps must be monotonic.');
    this.lastTimestamp=now;
    // A stopped camera can resume with a detection and no intervening empty frames.
    // Expire from lastSeen before assignment so stale tracks cannot claim it.
    for(const [id,state] of this.tracks){
      if(now-state.lastSeen>this.expiryMs){
        this.tracks.delete(id);
      }
    }
    const valid=markers.filter(validMarker);
    this.metrics.invalidObservations+=markers.length-valid.length;
    const observations=valid.slice(0,this.maxTracks).map(marker=>({marker,...center(marker)}));
    const states=[...this.tracks.values()].sort((a,b)=>a.id-b.id);
    const dtFor=(track:TrackState)=>Math.max(0,Math.min(0.42,(now-track.lastUpdate)/1000));
    const costs=observations.map(observation=>states.map(track=>{
      const dt=dtFor(track),predictedX=track.x+track.vx*dt,predictedY=track.y+track.vy*dt;
      const distance=Math.hypot(observation.x-predictedX,observation.y-predictedY);
      const side=track.marker.corners.reduce((sum,p,i)=>sum+Math.hypot(p.x-track.marker.corners[(i+1)%4].x,p.y-track.marker.corners[(i+1)%4].y)/4,0);
      const gate=Math.max(42,Math.min(SquareMarkerTracker.MAX_ASSOCIATION_DISTANCE,
        side*1.65+Math.hypot(track.vx,track.vy)*dt*0.25));
      return distance<=gate?distance+(track.marker.weaponId===observation.marker.weaponId?0:SquareMarkerTracker.IDENTITY_CHANGE_PENALTY):Infinity;
    }));
    const best: number[] = new Array(observations.length).fill(-1);
    let bestCost=Infinity;
    const visit=(index:number,used:number[],assignment:number[],cost:number):void=>{
      if(index===observations.length){if(cost<bestCost){bestCost=cost;for(let i=0;i<best.length;i++)best[i]=assignment[i];}return;}
      // If a same-identity track is in gate, prefer its continuity even for
      // fast movement. Otherwise retain the lower new-target bias so a newly
      // decoded identity can replace a stale/different target cleanly.
      const hasSameIdentityCandidate=states.some((track,stateIndex)=>
        track.marker.weaponId===observations[index].marker.weaponId&&Number.isFinite(costs[index][stateIndex]));
      const newTrackPenalty=hasSameIdentityCandidate
        ?SquareMarkerTracker.SAME_ID_NEW_TRACK_PENALTY
        :SquareMarkerTracker.NEW_IDENTITY_TRACK_PENALTY;
      assignment[index]=-1;visit(index+1,used,assignment,cost+newTrackPenalty);
      for(let j=0;j<states.length;j++)if(!used.includes(j)&&Number.isFinite(costs[index][j])){
        used.push(j);assignment[index]=j;visit(index+1,used,assignment,cost+costs[index][j]);used.pop();
      }
    };
    visit(0,[],[],0);
    const seen=new Set<number>(),result:SquareMarkerTrack[]=[];
    for(let i=0;i<observations.length;i++){
      const observation=observations[i],stateIndex=best[i];
      let state=stateIndex>=0?states[stateIndex]:undefined;
      if(state){
        const dt=dtFor(state),identityChanged=state.marker.weaponId!==observation.marker.weaponId;
        if(!state.visible)this.metrics.reacquisitions++;
        if(identityChanged)this.metrics.decodedIdentityChanges++;
        if(dt>0){const measuredX=(observation.x-state.x)/dt,measuredY=(observation.y-state.y)/dt;
          state.vx=Math.max(-900,Math.min(900,state.vx*0.35+measuredX*0.65));
          state.vy=Math.max(-900,Math.min(900,state.vy*0.35+measuredY*0.65));}
        state.marker=observation.marker;state.x=observation.x;state.y=observation.y;state.lastSeen=now;state.lastUpdate=now;
        state.identityChanged=identityChanged;state.visible=true;seen.add(state.id);
      }else{
        if(this.tracks.size>=this.maxTracks){
          const oldest=[...this.tracks.values()].filter(track=>!seen.has(track.id)).sort((a,b)=>a.lastSeen-b.lastSeen||a.id-b.id)[0];
          if(oldest){if(oldest.visible)this.metrics.targetLossEvents++;this.tracks.delete(oldest.id);}
        }
        state={id:this.nextId++,marker:observation.marker,x:observation.x,y:observation.y,vx:0,vy:0,lastSeen:now,lastUpdate:now,identityChanged:false,visible:true};
        this.tracks.set(state.id,state);seen.add(state.id);
      }
      result.push({trackId:state.id,marker:state.marker,detected:true,ageMs:0,identityChanged:state.identityChanged});
    }
    for(const state of states){
      if(seen.has(state.id)||!this.tracks.has(state.id))continue;
      if(state.visible)this.metrics.targetLossEvents++;
      state.visible=false;
      const ageMs=Math.max(0,now-state.lastSeen);
      if(ageMs>this.expiryMs){this.tracks.delete(state.id);continue;}
      const dt=dtFor(state);state.x+=state.vx*dt;state.y+=state.vy*dt;state.lastUpdate=now;
      if(ageMs<=this.lossGraceMs)result.push({trackId:state.id,marker:state.marker,detected:false,ageMs,identityChanged:false});
    }
    return result.sort((a,b)=>a.trackId-b.trackId);
  }

  identity(trackId:number):MarkerWeaponId|undefined {return this.tracks.get(trackId)?.marker.weaponId;}
}
