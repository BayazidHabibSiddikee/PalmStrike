import { assessCalibrationModel, validCalibration, type CameraCalibration } from './cameraCalibration.ts';

const prefix = 'palmstrike.camera-calibration.v1:';
type StorageLike = Pick<Storage, 'length' | 'key' | 'getItem' | 'setItem' | 'removeItem'>;
export interface CameraCalibrationProfile { width:number; height:number; calibration:CameraCalibration }

function key(deviceId: string, width: number, height: number): string | null {
  if (!deviceId || !Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) return null;
  return `${prefix}${encodeURIComponent(deviceId)}:${width}x${height}`;
}

export function saveCameraCalibration(storage: StorageLike, deviceId: string, calibration: CameraCalibration): boolean {
  if (!validCalibration(calibration) || !assessCalibrationModel(calibration).usable) return false;
  const id=key(deviceId,calibration.width,calibration.height);
  if (!id) return false;
  try { storage.setItem(id, JSON.stringify(calibration)); return true; } catch { return false; }
}

export function loadCameraCalibration(storage: StorageLike, deviceId: string, width: number, height: number): CameraCalibration | null {
  const id=key(deviceId,width,height); if(!id)return null;
  try {
    const raw=storage.getItem(id); if(!raw)return null;
    const calibration=JSON.parse(raw) as CameraCalibration;
    return calibration && validCalibration(calibration) && calibration.width===width && calibration.height===height && assessCalibrationModel(calibration).usable ? calibration : null;
  } catch { return null; }
}

export function resetCameraCalibration(storage: StorageLike, deviceId: string, width: number, height: number): boolean {
  const id=key(deviceId,width,height); if(!id)return false;
  try { storage.removeItem(id); return true; } catch { return false; }
}

/** List only valid profiles belonging to one camera; malformed entries are ignored. */
export function listCameraCalibrations(storage:StorageLike,deviceId:string):CameraCalibrationProfile[] {
  if(!deviceId)return [];
  const cameraPrefix=`${prefix}${encodeURIComponent(deviceId)}:`;
  const profiles:CameraCalibrationProfile[]=[];
  try {
    for(let index=0;index<storage.length;index++){
      const id=storage.key(index);if(!id?.startsWith(cameraPrefix))continue;
      const match=/^(\d+)x(\d+)$/.exec(id.slice(cameraPrefix.length));if(!match)continue;
      const width=Number(match[1]),height=Number(match[2]),raw=storage.getItem(id);if(!raw)continue;
      try {
        const calibration=JSON.parse(raw) as CameraCalibration;
        if(validCalibration(calibration)&&calibration.width===width&&calibration.height===height&&assessCalibrationModel(calibration).usable)profiles.push({width,height,calibration});
      }catch { /* A corrupt profile must not hide other resolutions. */ }
    }
  }catch{return profiles;}
  return profiles.sort((a,b)=>a.width-b.width||a.height-b.height);
}
