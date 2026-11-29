/** TEST_ONLY production-contract entry. No injected grid, fake IPC or alternate database. */
import { createWorldMapRenderer } from '../renderer';
import { createTerrainBindingApi } from '../binding-api';
import {
  TerrainBindingController,
  exactAssetBytes,
  type TerrainBindingSelection,
} from '../terrain-binding';
import type { WorldMapRenderer } from '../types';
const host = document.getElementById('viewport');
if (!host) throw new Error('Missing TEST_ONLY viewport');
const trace: unknown[] = [];
// The app's legacy Window declaration is narrower than the actual approved Preload.
// Keep this typed boundary local; never widen/change the shared Window/IPC contract.
const formal = window.hairuiboAPI as unknown as Parameters<typeof createTerrainBindingApi>[0];
for (const name of [
  'getCurrentProjectContext',
  'loadWorldMapRendererView',
  'getWorldMapTerrain',
  'readAssetVersionBytes',
] as const)
  if (typeof formal[name] !== 'function')
    throw new Error(`Approved Preload method missing: ${name}`);
const approved = createTerrainBindingApi(formal);
const api = {
  ...approved,
  getWorldMapTerrain: async (r: Parameters<typeof approved.getWorldMapTerrain>[0]) => {
    const v = await approved.getWorldMapTerrain(r);
    trace.push({
      method: 'getWorldMapTerrain',
      request: r,
      version: v.historicalView?.terrainVersion.terrainVersionId,
      recipe: v.historicalView?.samplingRecipe,
      placement: v.historicalView?.placement,
      readiness: v.historicalView?.readiness,
      sources: v.historicalView?.sources,
    });
    return v;
  },
  readAssetVersionBytes: async (r: Parameters<typeof approved.readAssetVersionBytes>[0]) => {
    const v = await approved.readAssetVersionBytes(r);
    trace.push({
      method: 'readAssetVersionBytes',
      request: r,
      assetId: v.assetId,
      assetVersionId: v.assetVersionId,
      sizeBytes: v.sizeBytes,
      hashSha256: v.hashSha256,
      actualLength: v.bytes.byteLength,
    });
    return v;
  },
};
let renderer: WorldMapRenderer = createWorldMapRenderer();
renderer.mount(host);
let binding = new TerrainBindingController(api, renderer),
  modelRequest: AbortController | null = null;
const retired: WorldMapRenderer[] = [];
function stopModel(): void {
  modelRequest?.abort();
  modelRequest = null;
  renderer.cancelModelLoad();
}
function checkModel(request: AbortController): void {
  if (request.signal.aborted || modelRequest !== request)
    throw new Error('TEST_ONLY model request expired');
}
function show(): void {
  const status = document.getElementById('status');
  if (status) status.textContent = JSON.stringify(binding.snapshot(), null, 2);
}
const test = {
  select: async (s: TerrainBindingSelection) => {
    const previous = binding.snapshot().requested;
    if (previous && (previous.projectId !== s.projectId || previous.worldMapId !== s.worldMapId))
      stopModel();
    const result = await binding.select(s);
    if (result.state === 'ready') renderer.focusTerrain();
    show();
    return result;
  },
  state: () => binding.snapshot(),
  terrain: () => renderer.getTerrainStatus(),
  diagnostics: () => renderer.getDiagnostics(),
  camera: () => renderer.getCameraState(),
  trace: () => structuredClone(trace),
  clear: () => {
    stopModel();
    binding.clear();
    show();
  },
  model: () => renderer.getModelStatus(),
  loadGlb: async (source: {
    projectId: string;
    assetId: string;
    assetVersionId: string;
    sha256: string;
    sizeBytes: number;
  }) => {
    stopModel();
    const request = new AbortController();
    modelRequest = request;
    const owner = binding.snapshot().requested;
    if (owner?.projectId !== source.projectId) throw new Error('TEST_ONLY model project mismatch');
    const before = await approved.getCurrentProjectContext();
    const bytes = await exactAssetBytes(
      api,
      {
        projectId: source.projectId,
        assetId: source.assetId,
        assetVersionId: source.assetVersionId,
      },
      source,
      request.signal,
    );
    checkModel(request);
    const context = await approved.getCurrentProjectContext();
    checkModel(request);
    if (context?.projectId !== source.projectId || context.sessionId !== before?.sessionId)
      throw new Error('TEST_ONLY model session expired');
    const view = new DataView(bytes);
    if (
      bytes.byteLength < 12 ||
      view.getUint32(0, true) !== 0x46546c67 ||
      view.getUint32(4, true) !== 2
    )
      throw new Error('MODEL_UNSUPPORTED: production preview only accepts self-contained GLB2');
    return renderer.loadModel({ data: bytes });
  },
  focus: () => renderer.focusTerrain(),
  destroy: () => {
    stopModel();
    binding.dispose();
    renderer.destroy();
    retired.push(renderer);
    show();
  },
  remount: () => {
    test.destroy();
    renderer = createWorldMapRenderer();
    renderer.mount(host);
    binding = new TerrainBindingController(api, renderer);
  },
  retired: () => retired.map((r) => r.getDiagnostics()),
};
declare global {
  interface Window {
    wmProductionBinding: typeof test;
  }
}
window.wmProductionBinding = test;
document.getElementById('focus')?.addEventListener('click', () => test.focus());
document.getElementById('clear')?.addEventListener('click', () => test.clear());
window.addEventListener(
  'pagehide',
  () => {
    stopModel();
    binding.dispose();
    renderer.destroy();
  },
  { once: true },
);
show();
