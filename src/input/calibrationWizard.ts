export interface CalibrationBoardSettings {
  columns: number;
  rows: number;
  squareMillimetres: number;
}

export interface CalibrationFrameQuality {
  laplacianVariance: number;
  meanLuminance: number;
  clippedFraction: number;
  fingerprint: string;
  warnings: string[];
}

export interface CalibrationPoint { x: number; y: number }

export interface CalibrationGridQuality {
  medianSpacingPx: number;
  spacingCoefficientOfVariation: number;
  lineResidualRatio: number;
  /** Detector-native corner scores are diagnostic only; their scale is model-specific. */
  medianCornerScore: number | null;
  minimumCornerScore: number | null;
  warnings: string[];
}

/** Reject incomplete, folded, or badly ordered grids before trusting image quality. */
export function assessCalibrationGrid(
  corners: readonly (CalibrationPoint & { u: number; v: number; score?: number })[], columns: number, rows: number,
): CalibrationGridQuality {
  if (!Number.isInteger(columns) || !Number.isInteger(rows) || columns < 3 || rows < 3 || corners.length !== columns * rows) {
    throw new Error('Invalid checkerboard grid dimensions.');
  }
  const grid = new Array<typeof corners[number] | undefined>(columns * rows);
  for (const corner of corners) {
    if (!Number.isInteger(corner.u) || !Number.isInteger(corner.v) || corner.u < 0 || corner.u >= columns || corner.v < 0 || corner.v >= rows ||
      !Number.isFinite(corner.x) || !Number.isFinite(corner.y) || (corner.score !== undefined && !Number.isFinite(corner.score))) {
      throw new Error('Invalid checkerboard corner coordinates.');
    }
    const index = corner.v * columns + corner.u;
    if (grid[index]) throw new Error('Duplicate checkerboard grid coordinate.');
    grid[index] = corner;
  }
  if (grid.some(corner => !corner)) throw new Error('Checkerboard grid has missing coordinates.');
  const at = (u: number, v: number) => grid[v * columns + u]!;
  const spacing: number[] = [];
  for (let v = 0; v < rows; v++) for (let u = 0; u < columns; u++) {
    const point = at(u, v);
    if (u + 1 < columns) spacing.push(Math.hypot(at(u + 1, v).x - point.x, at(u + 1, v).y - point.y));
    if (v + 1 < rows) spacing.push(Math.hypot(at(u, v + 1).x - point.x, at(u, v + 1).y - point.y));
  }
  const sorted = [...spacing].sort((a, b) => a - b);
  const medianSpacingPx = sorted[Math.floor(sorted.length / 2)];
  const mean = spacing.reduce((sum, value) => sum + value, 0) / spacing.length;
  const spacingCoefficientOfVariation = Math.sqrt(spacing.reduce((sum, value) => sum + (value - mean) ** 2, 0) / spacing.length) / Math.max(mean, 1e-6);
  let residualSquared = 0, residualCount = 0;
  // Projective spacing is nonuniform, so measure perpendicular distance to the
  // row/column line instead of comparing with linear interpolation.
  for (let v = 0; v < rows; v++) for (let u = 1; u < columns - 1; u++) {
    const a = at(0, v), b = at(columns - 1, v), p = at(u, v), length = Math.hypot(b.x-a.x,b.y-a.y);
    residualSquared += ((b.x-a.x)*(p.y-a.y)-(b.y-a.y)*(p.x-a.x)) ** 2 / Math.max(1e-6,length*length); residualCount++;
  }
  for (let u = 0; u < columns; u++) for (let v = 1; v < rows - 1; v++) {
    const a = at(u, 0), b = at(u, rows - 1), p = at(u, v), length = Math.hypot(b.x-a.x,b.y-a.y);
    residualSquared += ((b.x-a.x)*(p.y-a.y)-(b.y-a.y)*(p.x-a.x)) ** 2 / Math.max(1e-6,length*length); residualCount++;
  }
  const lineResidualRatio = Math.sqrt(residualSquared / Math.max(1, residualCount)) / Math.max(medianSpacingPx, 1e-6);
  const scores = corners.flatMap(corner => corner.score === undefined ? [] : [corner.score]).sort((a, b) => a - b);
  const medianCornerScore = scores.length ? scores[Math.floor(scores.length / 2)] : null;
  const minimumCornerScore = scores.length ? scores[0] : null;
  const warnings: string[] = [];
  if (medianSpacingPx < 2.5) warnings.push('Checkerboard corners are too close together for reliable calibration.');
  if (spacingCoefficientOfVariation > 1.25) warnings.push('Checkerboard spacing is extremely inconsistent; check partial occlusion or a false grid detection.');
  if (lineResidualRatio > 0.22) warnings.push('Checkerboard grid geometry is irregular; keep the board flat and fully visible.');
  return { medianSpacingPx, spacingCoefficientOfVariation, lineResidualRatio, medianCornerScore, minimumCornerScore, warnings };
}

/** Measure image quality inside the detected board hull, ignoring the background. */
export function analyzeCalibrationBoardFrame(
  rgba: Uint8ClampedArray, width: number, height: number, corners: readonly CalibrationPoint[],
): CalibrationFrameQuality & { coverage: number } {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 9 || height < 9 || rgba.length !== width * height * 4) {
    throw new Error('Invalid calibration frame dimensions.');
  }
  if (corners.length < 4 || corners.some(({x,y}) => !Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0 || x >= width || y >= height)) {
    throw new Error('Invalid checkerboard corner geometry.');
  }
  const points = corners.map(point => ({x:point.x,y:point.y})).sort((a,b)=>a.x-b.x || a.y-b.y);
  const cross = (o:CalibrationPoint,a:CalibrationPoint,b:CalibrationPoint)=>(a.x-o.x)*(b.y-o.y)-(a.y-o.y)*(b.x-o.x);
  const lower:CalibrationPoint[]=[],upper:CalibrationPoint[]=[];
  for(const point of points){while(lower.length>=2&&cross(lower[lower.length-2],lower[lower.length-1],point)<=0)lower.pop();lower.push(point);}
  for(let i=points.length-1;i>=0;i--){const point=points[i];while(upper.length>=2&&cross(upper[upper.length-2],upper[upper.length-1],point)<=0)upper.pop();upper.push(point);}
  lower.pop();upper.pop();const hull=[...lower,...upper];
  if(hull.length<4)throw new Error('Checkerboard corners do not form a valid board region.');
  const minX=Math.max(1,Math.floor(Math.min(...hull.map(p=>p.x)))),maxX=Math.min(width-2,Math.ceil(Math.max(...hull.map(p=>p.x))));
  const minY=Math.max(1,Math.floor(Math.min(...hull.map(p=>p.y)))),maxY=Math.min(height-2,Math.ceil(Math.max(...hull.map(p=>p.y))));
  const luminance=(x:number,y:number)=>{const i=(y*width+x)*4;return 0.2126*rgba[i]+0.7152*rgba[i+1]+0.0722*rgba[i+2];};
  const inside=(x:number,y:number)=>{let hit=false;for(let i=0,j=hull.length-1;i<hull.length;j=i++){
    const a=hull[i],b=hull[j];if((a.y>y)!==(b.y>y)&&x<(b.x-a.x)*(y-a.y)/(b.y-a.y)+a.x)hit=!hit;
  }return hit;};
  let sum=0,sumSquared=0,clipped=0,count=0,lapSum=0,lapSquared=0,lapCount=0;
  for(let y=minY;y<=maxY;y++)for(let x=minX;x<=maxX;x++)if(inside(x,y)){
    const value=luminance(x,y);sum+=value;sumSquared+=value*value;count++;if(value<4||value>251)clipped++;
    const response=4*value-luminance(x-1,y)-luminance(x+1,y)-luminance(x,y-1)-luminance(x,y+1);
    lapSum+=response;lapSquared+=response*response;lapCount++;
  }
  if(count<16||lapCount===0)throw new Error('Detected checkerboard region is too small to assess.');
  const meanLuminance=sum/count,clippedFraction=clipped/count;
  const contrast=Math.sqrt(Math.max(0,sumSquared/count-meanLuminance*meanLuminance));
  const laplacianVariance=Math.max(0,lapSquared/lapCount-(lapSum/lapCount)**2);
  const warnings:string[]=[];
  if(laplacianVariance<18)warnings.push('Checkerboard edge sharpness is low; check focus and motion blur.');
  if(meanLuminance<24)warnings.push('Checkerboard is very dark.');
  if(meanLuminance>232)warnings.push('Checkerboard is very bright.');
  // Printed calibration boards intentionally contain black and white cells. A high clipped
  // fraction is actionable only when the image has also lost checker contrast.
  if(clippedFraction>0.98&&contrast<20)warnings.push('Checkerboard is nearly flat and clipped; reduce glare or adjust exposure.');
  const grid:number[]=[];
  for(let gy=0;gy<8;gy++)for(let gx=0;gx<9;gx++){
    const x=Math.round(minX+(maxX-minX)*(gx+0.5)/9),y=Math.round(minY+(maxY-minY)*(gy+0.5)/8);
    grid.push(luminance(x,y));
  }
  let fingerprint='';for(let y=0;y<8;y++)for(let x=0;x<8;x++)fingerprint+=grid[y*9+x]>grid[y*9+x+1]?'1':'0';
  return {laplacianVariance,meanLuminance,clippedFraction,fingerprint,warnings,coverage:count/(width*height)};
}

export function analyzeCalibrationFrame(rgba: Uint8ClampedArray, width: number, height: number): CalibrationFrameQuality {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 9 || height < 9 || rgba.length !== width * height * 4) {
    throw new Error('Invalid calibration frame dimensions.');
  }
  const luminance = (x: number, y: number) => {
    const offset = (y * width + x) * 4;
    return 0.2126 * rgba[offset] + 0.7152 * rgba[offset + 1] + 0.0722 * rgba[offset + 2];
  };
  let sum = 0, clipped = 0;
  const count = width * height;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const value = luminance(x, y); sum += value;
    if (value < 4 || value > 251) clipped++;
  }
  const meanLuminance = sum / count;
  let laplacianSum = 0, laplacianSquared = 0, samples = 0;
  for (let y = 1; y < height - 1; y++) for (let x = 1; x < width - 1; x++) {
    const center = luminance(x, y);
    const response = 4 * center - luminance(x - 1, y) - luminance(x + 1, y) - luminance(x, y - 1) - luminance(x, y + 1);
    laplacianSum += response; laplacianSquared += response * response; samples++;
  }
  const laplacianVariance = Math.max(0, laplacianSquared / samples - (laplacianSum / samples) ** 2);
  const grid = new Float32Array(9 * 8);
  for (let gy = 0; gy < 8; gy++) for (let gx = 0; gx < 9; gx++) {
    const x = Math.min(width - 1, Math.floor((gx + 0.5) * width / 9));
    const y = Math.min(height - 1, Math.floor((gy + 0.5) * height / 8));
    grid[gy * 9 + gx] = luminance(x, y);
  }
  let fingerprint = '';
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
    fingerprint += grid[y * 9 + x] > grid[y * 9 + x + 1] ? '1' : '0';
  }
  const clippedFraction = clipped / count;
  const warnings: string[] = [];
  if (laplacianVariance < 18) warnings.push('Low edge sharpness; check focus and motion blur.');
  if (meanLuminance < 24) warnings.push('Frame is very dark.');
  if (meanLuminance > 232) warnings.push('Frame is very bright.');
  if (clippedFraction > 0.98 && laplacianVariance < 18) warnings.push('The frame is nearly flat and clipped near black or white.');
  return { laplacianVariance, meanLuminance, clippedFraction, fingerprint, warnings };
}

export function fingerprintDistance(a: string, b: string): number {
  if (a.length !== b.length || !/^[01]*$/.test(a) || !/^[01]*$/.test(b)) return Infinity;
  let distance = 0;
  for (let index = 0; index < a.length; index++) if (a[index] !== b[index]) distance++;
  return distance;
}

export const CALIBRATION_VIEWS = [
  'Center, medium distance, board facing the camera',
  'Move the board toward the left side of the image',
  'Move the board toward the right side of the image',
  'Move the board toward the top of the image',
  'Move the board toward the bottom of the image',
  'Move the board closer to the camera',
  'Move the board farther from the camera',
  'Tilt the board so its left edge is closer to the camera',
  'Tilt the board so its right edge is closer to the camera',
] as const;

export function validBoardSettings(settings: CalibrationBoardSettings): boolean {
  return Number.isInteger(settings.columns) && settings.columns >= 3 && settings.columns <= 50
    && Number.isInteger(settings.rows) && settings.rows >= 3 && settings.rows <= 50
    && Number.isFinite(settings.squareMillimetres) && settings.squareMillimetres >= 0.1 && settings.squareMillimetres <= 1000;
}

export function calibrationCommand(settings: CalibrationBoardSettings, sessionId?: string): string {
  if (!validBoardSettings(settings)) throw new Error('Invalid checkerboard settings.');
  if (sessionId !== undefined && !/^[a-z0-9]+$/.test(sessionId)) throw new Error('Invalid capture session ID.');
  const pattern = sessionId ? `palmstrike-checkerboard-${sessionId}-*.png` : 'palmstrike-checkerboard-*.png';
  return `python3 scripts/calibrate-camera.py --cols ${settings.columns} --rows ${settings.rows} --square-mm ${settings.squareMillimetres} --output camera-calibration.json ${pattern}`;
}
