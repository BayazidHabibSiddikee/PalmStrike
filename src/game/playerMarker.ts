import * as THREE from 'three';
/** Screen coordinates of a world-space head anchor; no marker behind the
 * camera, outside the view, or in the top HUD. */
export function projectPlayerMarker(head:THREE.Vector3,camera:THREE.Camera):{x:number;y:number}|null{
  head.project(camera);
  if(![head.x,head.y,head.z].every(Number.isFinite)||head.z< -1||head.z>1||Math.abs(head.x)>.94||head.y>.76||head.y<-.94)return null;
  return{x:(head.x+1)*50,y:(1-head.y)*50};
}
