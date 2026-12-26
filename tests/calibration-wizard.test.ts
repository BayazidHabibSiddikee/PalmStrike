import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeCalibrationBoardFrame, analyzeCalibrationFrame, assessCalibrationGrid, CALIBRATION_VIEWS, calibrationCommand, fingerprintDistance, validBoardSettings } from '../src/input/calibrationWizard.ts';

function checkerboard(width = 72, height = 64): Uint8ClampedArray {
  const pixels = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const value = Math.floor(x / 8) % 2 === Math.floor(y / 8) % 2 ? 220 : 35;
    const offset = (y * width + x) * 4;
    pixels[offset] = pixels[offset + 1] = pixels[offset + 2] = value; pixels[offset + 3] = 255;
  }
  return pixels;
}

test('guided calibration covers positions, distance and two board tilts', () => {
  assert.equal(CALIBRATION_VIEWS.length, 9);
  assert.match(CALIBRATION_VIEWS[0], /Center/);
  assert.ok(CALIBRATION_VIEWS.some(view => /closer/.test(view)));
  assert.ok(CALIBRATION_VIEWS.some(view => /farther/.test(view)));
  assert.equal(CALIBRATION_VIEWS.filter(view => /Tilt/.test(view)).length, 2);
});

test('checkerboard grid assessment accepts projective spacing but flags folded and incomplete lattices', () => {
  const columns=9,rows=6;
  const projected=Array.from({length:rows},(_,v)=>Array.from({length:columns},(_,u)=>{
    const z=1+u*0.07;
    return {u,v,x:30+u*18/z,y:24+v*18/z,score:1};
  })).flat();
  const quality=assessCalibrationGrid(projected,columns,rows);
  assert.equal(quality.warnings.length,0);
  assert.ok(quality.spacingCoefficientOfVariation>0.05,'perspective should be reported rather than rejected');
  assert.equal(quality.medianCornerScore,1);
  assert.equal(quality.minimumCornerScore,1);
  const folded=projected.map(point=>point.v===3&&point.u===4?{...point,x:point.x+28}:point);
  assert.ok(assessCalibrationGrid(folded,columns,rows).warnings.some(warning=>warning.includes('geometry')));
  assert.throws(()=>assessCalibrationGrid(projected.slice(1),columns,rows),/dimensions/);
  assert.throws(()=>assessCalibrationGrid([...projected,{...projected[0]}],columns,rows),/dimensions/);
  const unscored=assessCalibrationGrid(projected.map(({score:_score,...point})=>point),columns,rows);
  assert.equal(unscored.medianCornerScore,null);
  assert.equal(unscored.minimumCornerScore,null);
});

test('checkerboard settings are bounded and command preserves measured board geometry', () => {
  assert.equal(validBoardSettings({ columns: 9, rows: 6, squareMillimetres: 25 }), true);
  assert.equal(validBoardSettings({ columns: 2, rows: 6, squareMillimetres: 25 }), false);
  assert.equal(validBoardSettings({ columns: 9.5, rows: 6, squareMillimetres: 25 }), false);
  assert.equal(validBoardSettings({ columns: 9, rows: 6, squareMillimetres: Infinity }), false);
  assert.equal(validBoardSettings({ columns: 9, rows: 6, squareMillimetres: 0.05 }), false);
  assert.match(calibrationCommand({ columns: 9, rows: 6, squareMillimetres: 25 }), /--cols 9 --rows 6 --square-mm 25/);
  assert.match(calibrationCommand({ columns: 9, rows: 6, squareMillimetres: 25 }, 'runabc'), /palmstrike-checkerboard-runabc-\*\.png/);
  assert.throws(() => calibrationCommand({ columns: 9, rows: 6, squareMillimetres: 25 }, '../unsafe'));
});

test('frame checks flag blur, darkness and saturation and fingerprint repeated views', () => {
  const sharp = analyzeCalibrationFrame(checkerboard(), 72, 64);
  assert.ok(sharp.laplacianVariance > 18);
  assert.equal(sharp.warnings.length, 0);
  const repeated = analyzeCalibrationFrame(checkerboard(), 72, 64);
  assert.equal(fingerprintDistance(sharp.fingerprint, repeated.fingerprint), 0);
  const blank = new Uint8ClampedArray(72 * 64 * 4);
  for (let i = 0; i < blank.length; i += 4) { blank[i] = blank[i + 1] = blank[i + 2] = 8; blank[i + 3] = 255; }
  const blurred = analyzeCalibrationFrame(blank, 72, 64);
  assert.ok(blurred.warnings.some(warning => warning.includes('sharpness')));
  assert.ok(blurred.warnings.some(warning => warning.includes('dark')));
  const saturated = new Uint8ClampedArray(72 * 64 * 4);
  for (let i = 0; i < saturated.length; i += 4) saturated[i] = saturated[i + 1] = saturated[i + 2] = saturated[i + 3] = 255;
  assert.ok(analyzeCalibrationFrame(saturated, 72, 64).warnings.some(warning => warning.includes('clipped')));
  assert.equal(fingerprintDistance(sharp.fingerprint, 'bad'), Infinity);
  assert.throws(() => analyzeCalibrationFrame(new Uint8ClampedArray(4), 1, 1));
});

test('checkerboard quality measures the detected board region rather than a clear background', () => {
  const width=96,height=80,pixels=new Uint8ClampedArray(width*height*4);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const inBoard=x>=24&&x<72&&y>=16&&y<64;
    const value=inBoard?(Math.floor((x-24)/6)%2===Math.floor((y-16)/6)%2?255:0):128;
    const i=(y*width+x)*4;pixels[i]=pixels[i+1]=pixels[i+2]=value;pixels[i+3]=255;
  }
  const corners=[{x:24,y:16},{x:71,y:16},{x:71,y:63},{x:24,y:63}];
  const quality=analyzeCalibrationBoardFrame(pixels,width,height,corners);
  assert.ok(quality.coverage>0.2&&quality.coverage<0.4);
  assert.ok(quality.clippedFraction>0.5);
  assert.equal(quality.warnings.length,0,'printed black and white checker cells are expected');
  assert.ok(quality.laplacianVariance>18,'sharp checkerboard edges should remain measurable');
  for(let y=16;y<64;y++)for(let x=24;x<72;x++){const i=(y*width+x)*4;pixels[i]=pixels[i+1]=pixels[i+2]=255;}
  const overexposed=analyzeCalibrationBoardFrame(pixels,width,height,corners);
  assert.ok(overexposed.warnings.some(warning=>warning.includes('very bright')));
  assert.ok(overexposed.warnings.some(warning=>warning.includes('flat and clipped')));
  assert.throws(()=>analyzeCalibrationBoardFrame(pixels,width,height,[{x:NaN,y:0}]),/corner geometry/);
});

test('checkerboard coverage follows the detected quadrilateral instead of its larger axis-aligned bounds',()=>{
  const width=100,height=100,pixels=new Uint8ClampedArray(width*height*4);
  for(let i=0;i<pixels.length;i+=4){pixels[i]=pixels[i+1]=pixels[i+2]=128;pixels[i+3]=255;}
  const diamond=[{x:50,y:20},{x:80,y:50},{x:50,y:80},{x:20,y:50}];
  const quality=analyzeCalibrationBoardFrame(pixels,width,height,diamond);
  assert.ok(quality.coverage>0.17&&quality.coverage<0.19,`diamond hull coverage ${quality.coverage}`);
  assert.ok(quality.coverage<0.3,'the axis-aligned bounds cover 36% of the frame while the rotated board hull is smaller');
});

test('checkerboard-region quality catches blur hidden by sharp background detail', () => {
  const width=96,height=80,pixels=new Uint8ClampedArray(width*height*4);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const inBoard=x>=24&&x<72&&y>=16&&y<64;
    const value=inBoard?126:((x<12||x>83||y<12||y>67)?(x%2?25:230):126);
    const i=(y*width+x)*4;pixels[i]=pixels[i+1]=pixels[i+2]=value;pixels[i+3]=255;
  }
  const quality=analyzeCalibrationBoardFrame(pixels,width,height,[{x:24,y:16},{x:71,y:16},{x:71,y:63},{x:24,y:63}]);
  assert.ok(quality.laplacianVariance<18);
  assert.ok(quality.warnings.some(warning=>warning.includes('sharpness')));
  assert.ok(quality.meanLuminance>120&&quality.meanLuminance<132);
});
