import { createRoot, type Root } from 'react-dom/client';
import { WorldMapViewport } from '../WorldMapViewport';
import type { WorldMapRenderer } from '../types';
import type { CameraState } from '../types';
import { createTestOnlyScene } from './test-only-scene';
import { decodeR16HeightGrid } from '../terrain-height-grid';
import type { R16HeightInput, TerrainHeightGrid } from '../terrain-types';
import { decodePngHeightSamples } from '../png-height-decoder';
import { testOnlyPngHeightGrid, type TestOnlyPngCalibration } from './png-height-grid';
import type { TerrainPlacementDisplayInput } from '../terrain-placement-display-adapter';

// TEST_ONLY: independent Electron entry. Never imported by the production app.
const host = document.getElementById('viewport');
if (!host) throw new Error('Missing TEST_ONLY viewport');
let root: Root | null = null;
let renderer: WorldMapRenderer | null = null;
const retired: WorldMapRenderer[] = [];
let extension: WEBGL_lose_context | null = null;
function ready(value: WorldMapRenderer): void {
  renderer = value;
}
function mount(): void {
  if (root) return;
  root = createRoot(host as HTMLElement);
  root.render(<WorldMapViewport adapter={createTestOnlyScene} onReady={ready} />);
}
function unmount(): void {
  if (renderer) retired.push(renderer);
  root?.unmount();
  root = null;
  renderer = null;
}
const api = {
  decodePng: async (bytes: number[]) => {
    const decoded = await decodePngHeightSamples(new Uint8Array(bytes).buffer);
    return { ...decoded, samples: Array.from(decoded.samples) };
  },
  setPngTerrain: async (
    bytes: number[],
    calibration: TestOnlyPngCalibration,
    placement: TerrainPlacementDisplayInput,
  ) => {
    const current = renderer;
    if (!current) throw new Error('No TEST_ONLY renderer');
    const decoded = await decodePngHeightSamples(new Uint8Array(bytes).buffer);
    if (current !== renderer || current.getState() === 'destroyed')
      throw new Error('TEST_ONLY viewport expired during PNG decode');
    return current.setTerrain(testOnlyPngHeightGrid(decoded, calibration), placement);
  },
  mount,
  unmount,
  diagnostics: () => renderer?.getDiagnostics(),
  retired: () => retired.map((value) => value.getDiagnostics()),
  camera: () => renderer?.getCameraState(),
  restoreCamera: (camera: CameraState) => renderer?.setCameraState(camera),
  reset: () => renderer?.resetCamera(),
  pause: () => renderer?.pause(),
  resume: () => renderer?.resume(),
  mountModel: (): void => {
    unmount();
    root = createRoot(host);
    root.render(<WorldMapViewport onReady={ready} />);
  },
  loadModel: (bytes: number[], resources: [string, number[]][] = []) => {
    if (!renderer) throw new Error('No TEST_ONLY renderer');
    return renderer.loadModel({
      data: new Uint8Array(bytes).buffer,
      resources: new Map(resources.map(([name, data]) => [name, new Uint8Array(data).buffer])),
    });
  },
  model: () => renderer?.getModelStatus(),
  focusModel: () => renderer?.focusModel(),
  unloadModel: () => renderer?.unloadModel(),
  cancelModel: () => renderer?.cancelModelLoad(),
  destroyModel: () => renderer?.destroy(),
  setTerrain: (input: Omit<TerrainHeightGrid, 'samples'> & { samples: number[] }) => {
    if (!renderer) throw new Error('No TEST_ONLY renderer');
    return renderer.setTerrain({ ...input, samples: new Float32Array(input.samples) });
  },
  setTerrainR16: (input: Omit<R16HeightInput, 'bytes'>, bytes: number[]) => {
    if (!renderer) throw new Error('No TEST_ONLY renderer');
    return renderer.setTerrain(
      decodeR16HeightGrid({ ...input, bytes: new Uint8Array(bytes).buffer }),
    );
  },
  terrain: () => renderer?.getTerrainStatus(),
  focusTerrain: () => renderer?.focusTerrain(),
  unloadTerrain: () => renderer?.unloadTerrain(),
  lose: (): void => {
    extension =
      host.querySelector('canvas')?.getContext('webgl2')?.getExtension('WEBGL_lose_context') ??
      null;
    if (!extension) throw new Error('WEBGL_lose_context unavailable');
    extension.loseContext();
  },
  restore: (): void => {
    extension?.restoreContext();
  },
};
declare global {
  interface Window {
    wmR01TestOnly: typeof api;
  }
}
window.wmR01TestOnly = api;
for (const action of ['mount', 'unmount', 'reset', 'pause', 'resume'] as const) {
  document.getElementById(action)?.addEventListener('click', api[action]);
}
mount();
document.getElementById('model-files')?.addEventListener('change', (event) => {
  void (async () => {
    const files = Array.from((event.target as HTMLInputElement).files ?? []);
    const primary = files.find((file) => /\.(glb|gltf)$/i.test(file.name));
    if (!primary || !renderer) return;
    const resources = new Map<string, ArrayBuffer>();
    for (const file of files)
      if (file !== primary) resources.set(file.name, await file.arrayBuffer());
    const result = await renderer.loadModel({ data: await primary.arrayBuffer(), resources });
    if (result.state === 'ready') renderer.focusModel();
    const status = document.getElementById('model-status');
    if (status) status.textContent = JSON.stringify(result);
  })().catch((error) => {
    const status = document.getElementById('model-status');
    if (status) status.textContent = String(error);
  });
});
document.getElementById('terrain-files')?.addEventListener('change', (event) => {
  void (async () => {
    const files = Array.from((event.target as HTMLInputElement).files ?? []);
    const metadata = files.find((file) => file.name.endsWith('.json'));
    const binary = files.find((file) => file.name.endsWith('.r16'));
    if (!metadata || !binary) throw new Error('Select explicit metadata JSON and raw R16 together');
    const input = JSON.parse(await metadata.text()) as Omit<R16HeightInput, 'bytes'>;
    const result = api.setTerrainR16(input, Array.from(new Uint8Array(await binary.arrayBuffer())));
    if (result.state === 'ready') api.focusTerrain();
    const status = document.getElementById('terrain-status');
    if (status) status.textContent = JSON.stringify(result);
  })().catch((error) => {
    const status = document.getElementById('terrain-status');
    if (status) status.textContent = String(error);
  });
});
document.getElementById('terrain-focus')?.addEventListener('click', () => api.focusTerrain());
document.getElementById('terrain-unload')?.addEventListener('click', () => api.unloadTerrain());
document.getElementById('png-files')?.addEventListener('change', (event) => {
  void (async () => {
    const files = Array.from((event.target as HTMLInputElement).files ?? []);
    const image = files.find((f) => f.name.endsWith('.png')),
      metadata = files.find((f) => f.name.endsWith('.json'));
    if (!image || !metadata)
      throw new Error('TEST_ONLY: select PNG and explicit calibration/placement JSON');
    const config = JSON.parse(await metadata.text()) as {
      calibration: TestOnlyPngCalibration;
      placement: TerrainPlacementDisplayInput;
    };
    const result = await api.setPngTerrain(
      Array.from(new Uint8Array(await image.arrayBuffer())),
      config.calibration,
      config.placement,
    );
    if (result.state === 'ready') api.focusTerrain();
    const status = document.getElementById('terrain-status');
    if (status) status.textContent = JSON.stringify(result);
  })().catch((error) => {
    const status = document.getElementById('terrain-status');
    if (status) status.textContent = String(error);
  });
});
