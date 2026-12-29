import * as THREE from 'three';

/** A single small world-space point batch. Unlike the previous camera-screen
 * ribbons, these follow the actual fighter skeleton and need no camera frames. */
export class ChiFingertips {
  readonly points: THREE.Points<THREE.BufferGeometry,THREE.PointsMaterial>;
  private readonly positions=new Float32Array(30);
  private readonly texture:THREE.DataTexture;
  private readonly position:THREE.BufferAttribute;
  private count=0;
  private charged=false;

  constructor(){
    const side=32,data=new Uint8Array(side*side*4);
    for(let y=0;y<side;y++)for(let x=0;x<side;x++){
      const r=Math.hypot((x+.5-side/2)/(side/2),(y+.5-side/2)/(side/2));
      const a=Math.max(0,1-r);
      const i=(y*side+x)*4;
      data[i]=255;data[i+1]=255;data[i+2]=255;data[i+3]=Math.round(255*Math.pow(a,1.25));
    }
    this.texture=new THREE.DataTexture(data,side,side);this.texture.needsUpdate=true;
    this.position=new THREE.BufferAttribute(this.positions,3).setUsage(THREE.DynamicDrawUsage);
    const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',this.position);
    geometry.setDrawRange(0,0);
    const material=new THREE.PointsMaterial({color:0xb8ecff,size:.18,map:this.texture,transparent:true,opacity:1,blending:THREE.AdditiveBlending,depthWrite:false,depthTest:true,toneMapped:false,sizeAttenuation:true});
    this.points=new THREE.Points(geometry,material);
    this.points.name='ChargedFingertips';
    this.points.frustumCulled=false;this.points.visible=false;
  }

  setCharge(ratio:number):void{
    this.charged=Number.isFinite(ratio)&&ratio>=1;
    if(!this.charged)this.clear();
  }
  get active():boolean{return this.charged;}
  begin():void{this.count=0;}
  add(position:THREE.Vector3):void{
    if(!this.charged||this.count>=10||!Number.isFinite(position.x+position.y+position.z))return;
    const i=this.count++*3;this.positions[i]=position.x;this.positions[i+1]=position.y;this.positions[i+2]=position.z;
  }
  end():void{
    this.points.geometry.setDrawRange(0,this.count);
    this.position.needsUpdate=true;
    this.points.visible=this.charged&&this.count>0;
  }
  clear():void{
    this.count=0;this.points.visible=false;this.points.geometry.setDrawRange(0,0);
  }
  dispose():void{this.points.removeFromParent();this.points.geometry.dispose();this.points.material.dispose();this.texture.dispose();}
}
