import * as THREE from 'three';

/** Reversible scenery-only material and light substitutions.
 * No geometry, collider, skin, input or simulation data is changed. */
export class ArenaCameraBudget {
  private enabled=false;
  private emergency=false;
  private readonly hidden=new Map<THREE.Object3D,boolean>();
  private readonly optional=new Set<THREE.Object3D>();
  private readonly originalMesh=new Map<THREE.Mesh,THREE.Material|THREE.Material[]>();
  private readonly originalLight=new Map<THREE.PointLight,boolean>();
  private readonly simple=new Map<THREE.MeshStandardMaterial,THREE.MeshLambertMaterial>();
  constructor(private readonly root:THREE.Object3D){}
  get active():boolean{return this.enabled;}
  get reducedScenery():boolean{return this.emergency;}
  /** Only explicitly tagged ancillary effects/detail may disappear. New scenery
   * and asynchronously loaded architecture remain visible by default. */
  omitInEmergency(...objects:THREE.Object3D[]):void{
    for(const obj of objects)this.optional.add(obj);
    if(this.emergency){this.restoreVisibility();this.reduceScenery();}
  }
  setEmergency(active:boolean):void{
    if(active===this.emergency)return;
    this.restoreVisibility();
    this.emergency=active;
    if(active)this.reduceScenery();
  }
  private reduceScenery():void{
    // Architecture, terrain silhouettes, ring fixtures and light sources
    // define the map. Never hide them just because tracking is slow.
    for(const obj of this.optional){
      this.hidden.set(obj,obj.visible);obj.visible=false;
    }
  }
  private restoreVisibility():void{
    for(const [obj,visible] of this.hidden)obj.visible=visible;
    this.hidden.clear();
  }

  private material(source:THREE.Material):THREE.Material {
    if(!(source instanceof THREE.MeshStandardMaterial)||source.transparent)return source;
    let m=this.simple.get(source);
    if(!m){
      m=new THREE.MeshLambertMaterial();
      m.name=source.name+' (camera performance)';
      this.simple.set(source,m);
    }
    // Preserve the authored base color/texture and opacity. Lambert omits
    // PBR normal/roughness/reflection/weather fragment work on this copy.
    m.color.copy(source.color);m.emissive.copy(source.emissive);
    m.emissiveIntensity=source.emissiveIntensity;
    m.map=source.map;m.alphaMap=source.alphaMap;m.emissiveMap=source.emissiveMap;
    m.opacity=source.opacity;m.alphaTest=source.alphaTest;
    m.side=source.side;m.vertexColors=source.vertexColors;m.fog=source.fog;
    m.depthTest=source.depthTest;m.depthWrite=source.depthWrite;
    m.colorWrite=source.colorWrite;m.toneMapped=source.toneMapped;
    m.polygonOffset=source.polygonOffset;m.polygonOffsetFactor=source.polygonOffsetFactor;
    m.polygonOffsetUnits=source.polygonOffsetUnits;
    m.needsUpdate=true;
    return m;
  }

  setActive(active:boolean):void{
    if(active===this.enabled)return;
    this.enabled=active;
    if(active)this.apply();else this.restore();
  }
  private apply():void{
    this.root.traverse(obj=>{
      if(obj instanceof THREE.PointLight){
        this.originalLight.set(obj,obj.visible);obj.visible=false;return;
      }
      const mesh=obj as THREE.Mesh;
      if(!mesh.isMesh)return;
      const original=mesh.material;
      const replacement=Array.isArray(original)?original.map(m=>this.material(m)):this.material(original);
      if(Array.isArray(original)?(replacement as THREE.Material[]).every((m,i)=>m===original[i]):replacement===original)return;
      this.originalMesh.set(mesh,original);mesh.material=replacement;
    });
  }
  private restore():void{
    for(const [mesh,material] of this.originalMesh)mesh.material=material;
    for(const [light,visible] of this.originalLight)light.visible=visible;
    this.originalMesh.clear();this.originalLight.clear();
  }
  /** Async authored asset updates operate on the original materials, then
   * reapply the current mode including newly attached assets. */
  authoredUpdate(update:()=>void):void{
    if(!this.enabled&&!this.emergency){update();return;}
    this.restoreVisibility();this.restore();
    try{update();}finally{if(this.enabled)this.apply();if(this.emergency)this.reduceScenery();}
  }
  dispose():void{
    this.restoreVisibility();this.emergency=false;this.restore();this.enabled=false;
    for(const material of this.simple.values())material.dispose();
    this.simple.clear();this.optional.clear();
  }
}

export interface CameraQualityRenderer {
  getPixelRatio():number;
  setPixelRatio(value:number):void;
  shadowMap:{enabled:boolean;needsUpdate:boolean};
}

/** Prioritize tracking by removing optional shading/shadows, never by
 * making the entire image blurry. Cinematic always opts out. */
export class CameraFightBudget {
  private slowFrames=0;
  private saved:{renderer:CameraQualityRenderer;ratio:number;shadows:boolean}|null=null;
  private severe=false;
  private healthyMs=0;
  private overloadedMs=0;
  private reducedRaster=false;
  get active():boolean{return this.saved!==null;}
  get emergency():boolean{return this.severe;}
  update(renderer:CameraQualityRenderer,profile:string,active:boolean,frameMs:number,trackingMs=0):boolean{
    if(!active||profile==='cinematic'){
      this.restore();return false;
    }
    if(profile==='auto'&&!this.saved){
      const slow=(Number.isFinite(frameMs)&&frameMs>=50)||(Number.isFinite(trackingMs)&&trackingMs>=180);
      this.slowFrames=slow?this.slowFrames+1:0;
      // A detector already exceeding its freshness budget must not wait
      // for render FPS to look slow, especially on GPU/CPU contention.
      if(this.slowFrames<4 && trackingMs<400)return false;
    }
    if(!this.saved){
      this.saved={renderer,ratio:renderer.getPixelRatio(),shadows:renderer.shadowMap.enabled};
      // Keep the user's selected actual pixel ratio. The .60/.35 overrides
      // blurred the whole scene even on a device that rendered it fine.
      renderer.shadowMap.enabled=false;
    }
    if(!this.severe && (frameMs>=160 || trackingMs>=350)){
      this.severe=true;this.healthyMs=0;
    }else if(this.severe){
      // Recovery requires six seconds of actual healthy input, not one fast
      // callback. Cold model startup must not strip scenery for the whole match.
      if(trackingMs>0&&trackingMs<=130&&frameMs>0&&frameMs<=38)this.healthyMs+=frameMs;
      else this.healthyMs=0;
      if(this.healthyMs>=6000){
        this.severe=false;this.healthyMs=0;this.overloadedMs=0;
        if(this.reducedRaster&&this.saved){renderer.setPixelRatio(this.saved.ratio);this.reducedRaster=false;}
      }
    }
    // Only after sustained critical contention despite reduced scene/materials:
    // give up some raster detail to keep camera controls viable. Ordinary
    // Smooth/Auto preserve the original ratio; Cinematic remains untouched.
    if(this.severe && !this.reducedRaster && this.saved){
      if(trackingMs>=350||frameMs>=160)this.overloadedMs+=Math.min(250,Math.max(0,frameMs));
      else this.overloadedMs=0;
      if(this.overloadedMs>=900){
        renderer.setPixelRatio(Math.min(this.saved.ratio,Math.max(.5,this.saved.ratio*.65)));
        this.reducedRaster=true;
      }
    }
    return true;
  }
  restore():void{
    this.slowFrames=0;
    this.severe=false;this.healthyMs=0;this.overloadedMs=0;this.reducedRaster=false;
    const saved=this.saved;this.saved=null;
    if(!saved)return;
    saved.renderer.setPixelRatio(saved.ratio);
    saved.renderer.shadowMap.enabled=saved.shadows;
    saved.renderer.shadowMap.needsUpdate=true;
  }
}
