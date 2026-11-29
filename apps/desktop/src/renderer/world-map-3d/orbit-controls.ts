import type { Camera } from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

/**
 * Three 0.180.0 compatibility adapter, private to the renderer.
 * disconnect() looks up the CURRENT canvas root, which may be detached, and
 * omits the temporary Control-key keyup handler. Retain its ORIGINAL root.
 * These two pinned-version fields must be rechecked when upgrading Three;
 * listener-accounting tests cover both failure modes.
 */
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
