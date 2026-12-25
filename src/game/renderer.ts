import * as THREE from 'three';

export interface RendererOptimizationOptions {
  shadowMapResolution?: number; // e.g. 512 or 1024 for mobile/low-end
  maxPixelRatio?: number; // e.g. 1.5 or 1.0 to prevent fillrate lag
  toneMapping?: THREE.ToneMapping;
  toneMappingExposure?: number;
  enableShadows?: boolean;
}

export function configureOptimizedRenderer(
  renderer: THREE.WebGLRenderer,
  options: RendererOptimizationOptions = {},
): void {
  const maxPixelRatio = options.maxPixelRatio ?? 1.5;

  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = options.toneMapping ?? THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = options.toneMappingExposure ?? 1.05;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, maxPixelRatio));

  renderer.shadowMap.enabled = options.enableShadows ?? true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.info.autoReset = true;

  // WebGL context loss recovery handlers & pipeline stabilization
  const canvas = renderer.domElement;
  if (canvas) {
    canvas.addEventListener(
      'webglcontextlost',
      (event) => {
        event.preventDefault();
        console.warn('WebGL context lost. Attempting recovery...');
      },
      false,
    );

    canvas.addEventListener(
      'webglcontextrestored',
      () => {
        console.log('WebGL context restored successfully.');
        renderer.setPixelRatio(Math.min(window.devicePixelRatio, maxPixelRatio));
      },
      false,
    );
  }
}

export function configureOptimizedShadowLight(
  light: THREE.DirectionalLight,
  shadowMapResolution = 1024,
): void {
  light.castShadow = true;
  light.shadow.mapSize.width = shadowMapResolution;
  light.shadow.mapSize.height = shadowMapResolution;
  light.shadow.camera.near = 1;
  light.shadow.camera.far = 35;
  light.shadow.bias = -0.0005;
  light.shadow.normalBias = 0.02;
  const d = 7;
  light.shadow.camera.left = -d;
  light.shadow.camera.right = d;
  light.shadow.camera.top = d;
  light.shadow.camera.bottom = -d;
  light.shadow.camera.updateProjectionMatrix();
}

/** Reallocate shadow targets only when the quality tier changes. */
export function setAdaptiveShadowScale(light: THREE.DirectionalLight, baseSize: number, scale: number): boolean {
  const size = scale <= 0.7 ? Math.min(baseSize, 512) : baseSize;
  const shadow = light.shadow;
  if (shadow.mapSize.x === size && shadow.mapSize.y === size) return false;
  shadow.map?.dispose();
  shadow.map = null;
  shadow.mapPass?.dispose();
  shadow.mapPass = null;
  shadow.mapSize.set(size, size);
  shadow.needsUpdate = true;
  return true;
}
