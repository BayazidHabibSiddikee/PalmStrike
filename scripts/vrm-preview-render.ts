import * as THREE from 'three';
import { VrmAvatarController } from '../src/vrmAvatar.ts';
import { BUNDLED_VRM_MODELS } from '../src/vrmLibrary.ts';

declare global {
  interface Window { renderVrmPreview: (id: string) => Promise<string>; }
}

// Offline authoring tool. The game only loads the small rendered previews.
window.renderVrmPreview = async (id: string) => {
  const model = BUNDLED_VRM_MODELS.find(entry => entry.id === id);
  if (!model) throw new Error('Unknown VRM model.');
  const { controller } = await VrmAvatarController.loadFromUrl(new URL(model.url, location.href).toString());
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
  try {
    renderer.setSize(384, 512);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    const scene = new THREE.Scene();
    scene.add(controller.group, new THREE.HemisphereLight(0xdce9ff, 0x655260, 2.0));
    const key = new THREE.DirectionalLight(0xffe5c1, 2.6);
    key.position.set(3, 4, 4);
    const rim = new THREE.DirectionalLight(0x83baff, 2.0);
    rim.position.set(-3, 2, -2);
    scene.add(key, rim);
    const camera = new THREE.OrthographicCamera(-0.78, 0.78, 1.04, -1.04, 0.1, 20);
    camera.position.set(0.55, 1.18, 3.5);
    camera.lookAt(0, 0.88, 0);
    for (let frame = 0; frame < 45; frame++) {
      controller.retargeter.update(1 / 60, 'idle', 0, 0);
      controller.vrm.update(1 / 60);
    }
    renderer.render(scene, camera);
    return renderer.domElement.toDataURL('image/webp', 0.88);
  } finally {
    controller.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
  }
};
