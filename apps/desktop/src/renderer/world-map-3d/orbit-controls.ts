import type { Camera } from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
export function createOwnedOrbitControls(
  camera: Camera,
  canvas: HTMLCanvasElement,
): {
  controls: OrbitControls;
  dispose: () => void;
} {
  const originalRoot = canvas.getRootNode();
  const controls = new OrbitControls(camera, canvas);
  const handlers = controls as unknown as {
    _interceptControlDown: EventListener;
    _interceptControlUp: EventListener;
  };
  return {
    controls,
    dispose: () => {
      controls.dispose();
      originalRoot.removeEventListener('keydown', handlers._interceptControlDown, true);
      originalRoot.removeEventListener('keyup', handlers._interceptControlUp, true);
    },
  };
}
