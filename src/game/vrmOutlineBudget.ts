import type { Material, Mesh, Object3D } from 'three';
/** Optional MToon outlines are separate draw passes. Preserve the original
 * material visibility and never touch skin, base color, textures or mesh. */
export class VrmOutlineBudget {
  private active=false;
  private readonly original=new Map<Material,boolean>();
  constructor(private readonly root:Object3D){}
  setActive(active:boolean):void{
    if(active===this.active)return;
    this.active=active;
    if(active){
      this.root.traverse(o=>{
        const m=o as Mesh;
        if(!m.isMesh)return;
        for(const material of (Array.isArray(m.material)?m.material:[m.material])){
          const tagged=material as Material&{isMToonMaterial?:boolean;isOutline?:boolean};
          if(tagged.isMToonMaterial===true&&tagged.isOutline===true&&!this.original.has(material)){
            this.original.set(material,material.visible);
            material.visible=false;
          }
        }
      });
    }else{
      for(const [material,visible] of this.original)material.visible=visible;
      this.original.clear();
    }
  }
}
