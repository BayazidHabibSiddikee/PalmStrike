import type { AnatomicalHandSide } from './handMapping.ts';

export type MarkerWeaponId = 'chevalier_sword' | 'soulsucker_sword';
export interface MarkerPoint { x: number; y: number; radius: number; radiusY?: number; aspectRatio?: number; tiltRadians?: number; rotation?: number; confidence?: number; weaponId?: MarkerWeaponId; trackId?: number; identityChanged?: boolean; pose?: import('./poseFilter.ts').FilteredPose }
export interface MarkerGrip { x: number; y: number; confidence: number }
export interface WeaponMarker extends MarkerPoint {
  side: AnatomicalHandSide;
  speed: number;
  swing: boolean;
}
export interface MarkerDetectorOptions {
  minContrast?: number;
  minRadiusPx?: number;
  maxRadiusPx?: number;
  minRingMatches?: number;
  minCodeConfidence?: number;
  maxResults?: number;
}
export interface MarkerDetectorMetrics { durationMs: number; pixelsScanned: number; detections: number }
export interface MarkerTrackerOptions { lossGraceMs?: number }

/** Jointly associate up to two detections with anatomical grips. Previous IDs provide
 * a small continuity preference, while the reach limit still permits real transfers. */
export function associateMarkers(
  tags: readonly MarkerPoint[], left: MarkerGrip | null, right: MarkerGrip | null,
  previous: Partial<Record<AnatomicalHandSide, MarkerWeaponId>> = {},
): { left: MarkerPoint | null; right: MarkerPoint | null } {
  if(tags.length===1 && left && right && left.confidence>=0.65 && right.confidence>=0.65) {
    const tag=tags[0], l=Math.hypot(tag.x-left.x,tag.y-left.y), r=Math.hypot(tag.x-right.x,tag.y-right.y);
    const known=tag.weaponId && (tag.confidence??0)>=0.7;
    const leftMatch=known && previous.left===tag.weaponId, rightMatch=known && previous.right===tag.weaponId;
    if(l<=0.27 && r<=0.27 && Math.abs(l-r)<0.045 && !!leftMatch===!!rightMatch) return {left:null,right:null};
  }
  const choices: Array<MarkerPoint | null> = [null, ...tags.slice(0, 2)];
  let bestLeft: MarkerPoint | null=null, bestRight: MarkerPoint | null=null, bestCount=-1, bestCost=Infinity;
  const cost=(tag:MarkerPoint | null, grip:MarkerGrip | null, side:AnatomicalHandSide):number => {
    if(!tag)return 0;
    if(!grip || grip.confidence<0.65)return Infinity;
    const distance=Math.hypot(tag.x-grip.x,tag.y-grip.y);
    if(distance>0.27)return Infinity;
    const known=previous[side] && tag.weaponId && (tag.confidence??0)>=0.7;
    return distance + (known ? (previous[side]===tag.weaponId ? -0.12 : 0.12) : 0);
  };
  for(const l of choices) for(const r of choices) {
    if(l && l===r)continue;
    const value=cost(l,left,'left')+cost(r,right,'right');
    if(!Number.isFinite(value))continue;
    const count=Number(!!l)+Number(!!r);
    if(count>bestCount || (count===bestCount && value<bestCost)){bestCount=count;bestCost=value;bestLeft=l;bestRight=r;}
  }
  return {left:bestLeft,right:bestRight};
}

function normalizeAngle(angle: number): number {
  return ((angle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
}

const MARKER_CODE_POINTS = [[0, -29], [10, -27], [20, -20], [-20, 20], [-28, 8]] as const;
const MARKER_CODE_PATTERNS = [
  ['chevalier_sword', [1, 1, 1, 0, 0]],
  ['soulsucker_sword', [1, 0, 1, 1, 1]],
  // Preserve detection of already printed three-mark codes.
  ['chevalier_sword', [1, 1, 1]],
  ['soulsucker_sword', [1, 0, 1]],
] as const;

// Match concentric bands in both axes. Pixels stay in raw camera coordinates
// until the result is projected into the same preview space as tracked hands.
export class MarkerDetector {
  private readonly luminance: Uint8Array;
  private readonly work: Uint8ClampedArray;
  private readonly runs = new Int32Array(8);
  public metrics: MarkerDetectorMetrics = { durationMs: 0, pixelsScanned: 0, detections: 0 };
  constructor(readonly width = 320, readonly height = 240, readonly options: MarkerDetectorOptions = {}) {
    this.luminance = new Uint8Array(width * height);
    this.work = new Uint8ClampedArray(width * height * 4);
  }

  /** Detect several separated print markers. `detect` remains the legacy best-hit API. */
  detectAll(rgba: Uint8ClampedArray, maxMarkers = 4): MarkerPoint[] {
    const started = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (rgba.length !== this.width * this.height * 4) {
      this.metrics = { durationMs: 0, pixelsScanned: 0, detections: 0 };
      return [];
    }
    const found: MarkerPoint[] = [];
    const limit = Math.max(0, Math.min(8, this.options.maxResults ?? 4, maxMarkers));
    if (limit === 0) {
      this.metrics = { durationMs: (typeof performance !== 'undefined' ? performance.now() : Date.now()) - started,
        pixelsScanned: 0, detections: 0 };
      return found;
    }
    const work = this.work;
    work.set(rgba);
    let pixelsScanned = 0;
    for (let n = 0; n < limit; n++) {
      const point = this.detect(work);
      pixelsScanned += this.metrics.pixelsScanned;
      if (!point) break;
      found.push(point);
      const cx = Math.round((1 - point.x) * this.width);
      const cy = Math.round(point.y * this.height);
      const radius = Math.ceil(point.radius * this.width * 1.8);
      for (let y = Math.max(0, cy-radius); y < Math.min(this.height, cy+radius); y++) {
        for (let x = Math.max(0, cx-radius); x < Math.min(this.width, cx+radius); x++) {
          const i = (y*this.width+x)*4;
          work[i] = work[i+1] = work[i+2] = 128;
        }
      }
    }
    this.metrics = {
      durationMs: (typeof performance !== 'undefined' ? performance.now() : Date.now()) - started,
      pixelsScanned,
      detections: found.length,
    };
    return found;
  }

  detect(rgba: Uint8ClampedArray): MarkerPoint | null {
    const started = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const { width, height, luminance, runs } = this;
    if (rgba.length !== luminance.length * 4) {
      this.metrics = { durationMs: 0, pixelsScanned: 0, detections: 0 };
      return null;
    }
    let low = 255, high = 0;
    for (let i = 0, j = 0; i < luminance.length; i++, j += 4) {
      const v = (rgba[j] + 2 * rgba[j + 1] + rgba[j + 2]) >> 2;
      luminance[i] = v;
      if (v > high) high = v;
      if (v < low) low = v;
    }
    const contrast = this.options.minContrast ?? 75;
    if (high - low < contrast) {
      this.metrics = { durationMs: (typeof performance !== 'undefined' ? performance.now() : Date.now()) - started,
        pixelsScanned: width * height, detections: 0 };
      return null;
    }
    const threshold = (high + low) / 2;
    let best = 0, bestY = 0, bestMatches = 0, bx = 0, by = 0;
    for (let y = 1; y < height - 1; y++) {
      const row = y * width;
      let count = 0;
      let dark = luminance[row] < threshold;
      for (let x = 1; x < width; x++) {
        if ((luminance[row + x] < threshold) === dark) continue;
        dark = !dark;
        runs[count++ & 7] = x;
        if (dark || count < 8) continue;
        const start = runs[count & 7];
        const r = (x - start) / 2;
        if (r < (this.options.minRadiusPx ?? 9) || r > (this.options.maxRadiusPx ?? 70) || r < best) continue;
        const cx = Math.floor(start + r);
        const unit = r / 4;
        let valid = true;
        for (let k = 1; k <= 6; k++) {
          const expected = start + (k <= 3 ? k : k + 1) * unit;
          if (Math.abs(runs[(count + k) & 7] - expected) > unit * 0.56) {
            valid = false;
            break;
          }
        }
        if (!valid) continue;
        // The center is white. Find both edges of its vertical chord.
        let top = y, bottom = y;
        while (top > 0 && luminance[(top - 1) * width + cx] >= threshold && y - top < r) top--;
        while (bottom < height - 1 && luminance[(bottom + 1) * width + cx] >= threshold && bottom - y < r) bottom++;
        const cy = Math.round((top + bottom) / 2);
        const ry = (bottom - top + 1) * 2;
        if (ry < 0.55 * r || ry > r * 1.6 || cy < ry || cy + ry >= height) continue;
        // Search the outer edge to avoid amplifying center quantization.
        let vertical = 0;
        for (let v = Math.round(0.65 * r); v <= Math.min(cy - 1, height - cy - 2, r * 1.45); v++) {
          if (luminance[(cy - v) * width + cx] < threshold &&
              luminance[(cy + v) * width + cx] < threshold &&
              luminance[(cy - Math.round(v * 0.63)) * width + cx] >= threshold &&
              luminance[(cy + Math.round(v * 0.63)) * width + cx] >= threshold) vertical = v;
        }
        if (!vertical || Math.abs(vertical - ry) > r * 0.38) continue;
        let matches = 0;
        for (let d = 0; d < 8; d++) {
          const angle = d * Math.PI / 4;
          for (let band = 0; band < 4; band++) {
            const scale = (band + 0.5) / 4;
            const px = cx + Math.round(Math.cos(angle) * r * scale);
            const py = cy + Math.round(Math.sin(angle) * (vertical + 0.5) * scale);
            if ((luminance[py * width + px] < threshold) === (band % 2 === 1)) matches++;
          }
        }
        if (matches >= (this.options.minRingMatches ?? 29)) {
          best = r;
          bestY = vertical;
          bestMatches = matches;
          bx = cx;
          by = cy;
        }
      }
    }
    if (!best) {
      this.metrics = { durationMs: (typeof performance !== 'undefined' ? performance.now() : Date.now()) - started,
        pixelsScanned: width * height, detections: 0 };
      return null;
    }
    // Decode five asymmetric marks printed at known radial coordinates.
    // Search rotation and a small perspective-tolerant scale range.
    let rotation = 0;
    let codeConfidence = 0;
    let weaponId: MarkerWeaponId | undefined;
    const contrastRange = Math.max(1, (high - low) * 0.5);
    for (let step = 0; step < 24; step++) {
      const angle = step * Math.PI / 12;
      for (const scale of [0.92, 1, 1.08]) {
        const coords = MARKER_CODE_POINTS.map(([x, y]) => [
          Math.round(bx + scale * (x * Math.cos(angle) - y * Math.sin(angle)) * best / 44),
          Math.round(by + scale * (x * Math.sin(angle) + y * Math.cos(angle)) * bestY / 44),
        ]);
        const samples = coords.map(([x, y]) => luminance[y! * width + x!]);
        for (const [candidateId, expected] of MARKER_CODE_PATTERNS) {
          const candidate = samples.reduce((sum, value, index) => {
            const dark = expected[index] === 1;
            const separation = dark ? threshold - value : value - threshold;
            return sum + Math.max(0, Math.min(1, separation / contrastRange));
          }, 0) / samples.length;
          if (candidate > codeConfidence) {
            codeConfidence = candidate;
            rotation = angle;
            weaponId = candidateId;
          }
        }
      }
    }
    if (codeConfidence < (this.options.minCodeConfidence ?? 0.75)) weaponId = undefined;
    this.metrics = { durationMs: (typeof performance !== 'undefined' ? performance.now() : Date.now()) - started,
      pixelsScanned: width * height, detections: 1 };
    const aspectRatio = Math.min(1, bestY / best);
    const confidence = weaponId
      ? Math.min(0.98, 0.35 + 0.25 * (bestMatches / 32) + 0.4 * codeConfidence)
      : 0.35;
    return { x: 1 - bx / width, y: by / height, radius: best / width,
      radiusY: bestY / height, aspectRatio, tiltRadians: Math.acos(aspectRatio),
      rotation, confidence, weaponId };
  }
}

export class MarkerTracker {
  private last: { point: MarkerPoint; time: number; side: AnatomicalHandSide } | null = null;
  private filtered: MarkerPoint | null = null;
  private missingSince = -1;
  private armed = false;
  private stillSince = -1;
  constructor(private readonly options: MarkerTrackerOptions = {}) {}
  reset(): void {
    this.last = null;
    this.filtered = null;
    this.missingSince = -1;
    this.armed = false;
    this.stillSince = -1;
  }

  update(point: MarkerPoint | null, left: MarkerGrip | null, right: MarkerGrip | null, now: number): WeaponMarker | null {
    if (!point) {
      if (this.missingSince < 0) this.missingSince = now;
      if (this.last && now - this.missingSince <= (this.options.lossGraceMs ?? 220)) {
        return { ...this.filtered!, side: this.last.side, speed: 0, swing: false };
      }
      this.reset();
      return null;
    }
    const detectedPoint = point;
    this.missingSince = -1;
    const distance = (grip: MarkerGrip | null) => grip && grip.confidence >= 0.65
      ? Math.hypot(detectedPoint.x - grip.x, detectedPoint.y - grip.y) : Infinity;
    const l = distance(left), r = distance(right);
    if (Math.min(l, r) > 0.27) { this.reset(); return null; }
    // Preserve established anatomical identity while both wrists are nearly
    // equidistant. A clear separation can still transfer the marker.
    if (Math.abs(l - r) < 0.045 && !this.last) return null;
    const side = Math.abs(l - r) < 0.045 ? this.last!.side : l < r ? 'left' : 'right';
    this.filtered = this.filtered
      ? { ...detectedPoint, x: this.filtered.x + (detectedPoint.x - this.filtered.x) * 0.42,
          y: this.filtered.y + (detectedPoint.y - this.filtered.y) * 0.42,
          radius: this.filtered.radius + (detectedPoint.radius - this.filtered.radius) * 0.35,
          rotation: this.filtered.rotation === undefined || detectedPoint.rotation === undefined
            ? detectedPoint.rotation
            : normalizeAngle(this.filtered.rotation + Math.atan2(
                Math.sin(detectedPoint.rotation - this.filtered.rotation),
                Math.cos(detectedPoint.rotation - this.filtered.rotation),
              ) * 0.42) }
      : { ...detectedPoint };
    point = this.filtered;
    const last = this.last;
    this.last = { point: { ...detectedPoint }, side, time: now };
    if (!last || side !== last.side || now - last.time > 175 || now <= last.time) {
      this.armed = false;
      this.stillSince = now;
      return { ...point, side, speed: 0, swing: false };
    }
    // Keep strike velocity on raw detections. Filtering is for pose stability
    // and must not erase a fast real swing.
    const delta = Math.hypot(detectedPoint.x - last.point.x, detectedPoint.y - last.point.y);
    const speed = delta * 1000 / Math.max(25, now - last.time);
    if (speed < 0.32) {
      if (this.stillSince < 0) this.stillSince = now;
      if (now - this.stillSince >= 90) this.armed = true;
    } else this.stillSince = -1;
    const swing = this.armed && speed >= 0.84 && delta >= 0.025 && delta < 0.24;
    if (swing || delta >= 0.24) this.armed = false;
    return { ...point, side, speed, swing };
  }
}
