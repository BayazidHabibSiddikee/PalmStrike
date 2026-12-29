import * as THREE from 'three';

/** Reversible, local camera-first shading. Preserve the exact mesh, skeleton,
 * face texture, alpha, original colors and geometry. Only measured emergency
 * mode omits the expensive lighting shader. */
export class VrmEmergencyBudget {
  private active=false;
  private original=new Map<THREE.Mesh,THREE.Material|THREE.Material[]>();
  private replacements=new Map<THREE.Material,THREE.MeshBasicMaterial>();
  constructor(private root:THREE.Object3D){}
  private material(source:THREE.Material):THREE.Material {
    const m=source as THREE.Material&{isMToonMaterial?:boolean;isOutline?:boolean;color?:THREE.Color;map?:THREE.Texture|null;alphaMap?:THREE.Texture|null;fog?:boolean};
    if(m.isOutline||!m.color||!(m.isMToonMaterial||source instanceof THREE.MeshStandardMaterial))return source;
    let replacement=this.replacements.get(source);
    if(!replacement){
      replacement=new THREE.MeshBasicMaterial({color:m.color,map:m.map??null,alphaMap:m.alphaMap??null,
        side:m.side,transparent:m.transparent,opacity:m.opacity,alphaTest:m.alphaTest,
        depthWrite:m.depthWrite,depthTest:m.depthTest,vertexColors:m.vertexColors,
        blending:m.blending,toneMapped:m.toneMapped,fog:m.fog??true});
      replacement.name=source.name+' (camera emergency)';
      this.replacements.set(source,replacement);
    }
    replacement.visible=source.visible;
    return replacement;
  }
  setActive(active:boolean):void{
    if(active===this.active)return;
    this.active=active;
    if(active){
      this.root.traverse(o=>{
        const mesh=o as THREE.Mesh;if(!mesh.isMesh)return;
        const original=mesh.material;
        const mapped=Array.isArray(original)?original.map(m=>this.material(m)):this.material(original);
        if(Array.isArray(original)?(mapped as THREE.Material[]).every((m,i)=>m===original[i]):mapped===original)return;
        this.original.set(mesh,original);mesh.material=mapped;
      });
    }else{
      for(const [mesh,material] of this.original)mesh.material=material;
      this.original.clear();
    }
  }
  dispose():void{
    this.setActive(false);for(const replacement of this.replacements.values())replacement.dispose();this.replacements.clear();
  }
}
