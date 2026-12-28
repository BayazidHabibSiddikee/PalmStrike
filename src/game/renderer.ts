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
        // Respect the selected profile and adaptive tier after restoration.
        renderer.setPixelRatio(renderer.getPixelRatio());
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
  configureArenaShadowFrustum(light, false);
}

/** Static, stable shadow projection sized for the fighting area. The dark
 * courtyard's near perimeter receives coverage without widening to the horizon.
 * The renderer's single shadow map avoids six expensive point-shadow passes. */
export function configureArenaShadowFrustum(light: THREE.DirectionalLight, courtyard: boolean): void {
  const d = courtyard ? 12.5 : 10;
  light.shadow.camera.near = 1;
  light.shadow.camera.far = courtyard ? 45 : 35;
  light.shadow.bias = courtyard ? -0.00022 : -0.0005;
  light.shadow.normalBias = courtyard ? 0.015 : 0.02;
  light.shadow.radius = courtyard ? 2.0 : 1.5;
  light.shadow.camera.left = -d;
  light.shadow.camera.right = d;
  light.shadow.camera.top = d;
  light.shadow.camera.bottom = -d;
  light.shadow.camera.updateProjectionMatrix();
  light.shadow.needsUpdate = true;
}

/** Three resizes its existing shadow render target on the next pass. */
export function applyGraphicsBudget(
  renderer: Pick<THREE.WebGLRenderer, 'getPixelRatio' | 'setPixelRatio'>,
  light: THREE.DirectionalLight,
  budget: import('./graphicsProfile.ts').GraphicsBudget,
): void {
  if (Math.abs(renderer.getPixelRatio() - budget.pixelRatio) > 1e-6) {
    renderer.setPixelRatio(budget.pixelRatio);
  }
  if (light.shadow.mapSize.width !== budget.shadowResolution ||
      light.shadow.mapSize.height !== budget.shadowResolution) {
    light.shadow.mapSize.set(budget.shadowResolution, budget.shadowResolution);
    light.shadow.needsUpdate = true;
  }
}
