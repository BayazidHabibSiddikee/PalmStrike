import { readFileSync, statSync } from 'node:fs';
import { resolve, sep } from 'node:path';

const requiredRuntimeFiles = [
  'mediapipe/hand_landmarker.task',
  'mediapipe/wasm/vision_wasm_internal.wasm',
  'mediapipe/wasm/vision_wasm_internal.js',
  'fonts/space-grotesk-latin.woff2',
];

/** Check the built entry and its direct local dependencies without exposing paths. */
export function productionReadiness(directory: string): boolean {
  try {
    const root = resolve(directory);
    const html = readFileSync(resolve(root, 'index.html'), 'utf8');
    const references = [...html.matchAll(/(?:src|href)=["'](\/[^"'?#]+)(?:[?#][^"']*)?["']/g)]
      .map(match => match[1].slice(1));
    if (!references.some(file => /^assets\/.*\.js$/.test(file))) return false;
    return [...requiredRuntimeFiles, ...references].every(file => {
      const path = resolve(root, file);
      return path.startsWith(root + sep) && statSync(path).isFile();
    });
  } catch {
    return false;
  }
}
