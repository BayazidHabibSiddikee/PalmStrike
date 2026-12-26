import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { SquareMarkerDetector } from '../src/input/squareMarker.ts';
import { SquareMarkerTracker } from '../src/input/squareMarkerTracking.ts';

const integer = (value, name, minimum, maximum) => {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < minimum || parsed > maximum) {
    throw new Error(`${name} must be an integer from ${minimum} to ${maximum}.`);
  }
  return parsed;
};

export function parseArgs(args) {
  const options = { device: '/dev/video0', width: 640, height: 480, processWidth: 320,
    processHeight: 240, durationMs: 5000, fps: 30, inputFormat: 'mjpeg' };
  for (let index = 0; index < args.length; index += 1) {
    const key = args[index];
    const value = args[++index];
    if (!value) throw new Error(`Missing value for ${key}.`);
    switch (key) {
      case '--device': options.device = value; break;
      case '--width': options.width = integer(value, key, 160, 4096); break;
      case '--height': options.height = integer(value, key, 120, 2160); break;
      case '--process-width': options.processWidth = integer(value, key, 160, 1920); break;
      case '--process-height': options.processHeight = integer(value, key, 120, 1080); break;
      case '--duration-ms': options.durationMs = integer(value, key, 1000, 60000); break;
      case '--fps': options.fps = integer(value, key, 1, 120); break;
      case '--input-format':
        if (!['mjpeg', 'yuyv422'].includes(value)) throw new Error(`${key} must be mjpeg or yuyv422.`);
        options.inputFormat = value;
        break;
      default: throw new Error(`Unknown option ${key}.`);
    }
  }
  if (options.processWidth % 2 || options.processHeight % 2) throw new Error('Processing dimensions must be even.');
  return options;
}

function latencySummary(samples) {
  const sorted = [...samples].sort((a, b) => a - b);
  const percentile = fraction => sorted[Math.max(0, Math.ceil(sorted.length * fraction) - 1)];
  return { median: Number(percentile(0.5).toFixed(3)), p95: Number(percentile(0.95).toFixed(3)),
    max: Number(sorted.at(-1).toFixed(3)) };
}

export function summarize(detectorSamples, processingSamples, firstFrameAt, lastFrameAt, detectedFrames, markerCount,
  countsByWeapon, identitySwitches, wallMs, partialBytes) {
  if (!detectorSamples.length || detectorSamples.length !== processingSamples.length) {
    throw new Error('Camera returned no complete frames or inconsistent timing samples.');
  }
  const spanSeconds = (lastFrameAt - firstFrameAt) / 1000;
  return {
    framesProcessed: detectorSamples.length,
    cameraFps: spanSeconds > 0 ? Number(((detectorSamples.length - 1) / spanSeconds).toFixed(2)) : 0,
    detectorLatencyMs: latencySummary(detectorSamples),
    detectorAndTrackingLatencyMs: latencySummary(processingSamples),
    framesWithMarkers: detectedFrames,
    markersDetected: markerCount,
    detectionsByWeapon: { chevalier_sword: countsByWeapon.chevalier_sword, soulsucker_sword: countsByWeapon.soulsucker_sword },
    trackIdentitySwitches: identitySwitches,
    wallTimeMs: Math.round(wallMs),
    trailingPartialFrameBytes: partialBytes,
    frameStorage: 'none; processed synchronously in memory',
  };
}

export async function benchmarkCamera(options) {
  const detector = new SquareMarkerDetector(options.processWidth, options.processHeight);
  const tracker = new SquareMarkerTracker(2, 180, 420);
  const frameBytes = options.processWidth * options.processHeight * 4;
  const frame = Buffer.allocUnsafe(frameBytes);
  const detectorSamples = [];
  const processingSamples = [];
  let frameOffset = 0;
  let firstFrameAt = 0;
  let lastFrameAt = 0;
  let detectedFrames = 0;
  let markerCount = 0;
  const countsByWeapon = { chevalier_sword: 0, soulsucker_sword: 0 };
  let identitySwitches = 0;
  let stderr = '';
  const start = performance.now();
  const ffmpegArgs = [
    '-hide_banner', '-loglevel', 'error', '-f', 'v4l2', '-framerate', String(options.fps),
    '-video_size', `${options.width}x${options.height}`, '-input_format', options.inputFormat,
    '-i', options.device, '-t', (options.durationMs / 1000).toFixed(3), '-vf',
    `scale=${options.processWidth}:${options.processHeight}`, '-pix_fmt', 'rgba', '-f', 'rawvideo', 'pipe:1',
  ];
  const child = spawn('ffmpeg', ffmpegArgs, { stdio: ['ignore', 'pipe', 'pipe'] });
  child.stderr.on('data', chunk => { if (stderr.length < 4096) stderr += chunk.toString().slice(0, 4096 - stderr.length); });
  child.stdout.on('data', chunk => {
    let sourceOffset = 0;
    while (sourceOffset < chunk.length) {
      const copied = Math.min(frameBytes - frameOffset, chunk.length - sourceOffset);
      chunk.copy(frame, frameOffset, sourceOffset, sourceOffset + copied);
      frameOffset += copied;
      sourceOffset += copied;
      if (frameOffset === frameBytes) {
        const frameTime = performance.now();
        if (!firstFrameAt) firstFrameAt = frameTime;
        lastFrameAt = frameTime;
        const processingStart = performance.now();
        const detectorStart = performance.now();
        const detections = detector.detectAll(new Uint8ClampedArray(frame.buffer, frame.byteOffset, frame.byteLength), 2);
        detectorSamples.push(performance.now() - detectorStart);
        const tracks = tracker.update(detections, frameTime - start);
        processingSamples.push(performance.now() - processingStart);
        if (detections.length) detectedFrames += 1;
        markerCount += detections.length;
        for (const detection of detections) countsByWeapon[detection.weaponId] += 1;
        for (const track of tracks) if (track.identityChanged) identitySwitches += 1;
        frameOffset = 0;
      }
    }
  });

  const exitCode = await new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', (code, signal) => {
      if (code === 0) resolve(code);
      else reject(new Error(`ffmpeg ended with ${signal ?? `exit code ${code}`}.${stderr ? ` ${stderr.trim()}` : ''}`));
    });
  });
  const wallMs = performance.now() - start;
  return { ...summarize(detectorSamples, processingSamples, firstFrameAt, lastFrameAt, detectedFrames, markerCount, countsByWeapon,
    identitySwitches, wallMs, frameOffset),
    input: { device: options.device, capture: `${options.width}x${options.height}`, requestedFps: options.fps,
      format: options.inputFormat, processed: `${options.processWidth}x${options.processHeight}` }, ffmpegExitCode: exitCode };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const options = parseArgs(process.argv.slice(2));
    console.log(JSON.stringify(await benchmarkCamera(options), null, 2));
  } catch (error) {
    console.error(error.message);
    console.error('Usage: node --import tsx scripts/benchmark-live-camera.mjs [--device /dev/video0] [--width 640] [--height 480] [--process-width 320] [--process-height 240] [--duration-ms 5000] [--fps 30] [--input-format mjpeg|yuyv422]');
    process.exitCode = 1;
  }
}
