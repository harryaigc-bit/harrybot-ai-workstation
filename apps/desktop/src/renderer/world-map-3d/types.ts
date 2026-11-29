/** Module-local display contracts, NOT World Map business/IPC contracts. */
import type { ModelInput, ModelLimits, ModelLoadResult, ModelStatus } from './model-types';
import type { TerrainHeightGrid, TerrainStatus } from './terrain-types';
import type { TerrainPlacementDisplayInput } from './terrain-placement-display-adapter';
import type {
  SpatialDiagnostics,
  SpatialDisplayObject,
  SpatialDisplayOrigin,
  SpatialEditHandlers,
  SpatialTool,
} from './spatial-types';
export type RendererState =
  'new' | 'running' | 'paused' | 'context-lost' | 'unmounted' | 'error' | 'destroyed';
export interface CameraState {
  readonly position: readonly [number, number, number];
  readonly target: readonly [number, number, number];
}
export interface CameraSnapshot {
  position: [number, number, number];
  target: [number, number, number];
}
export interface RendererDiagnostics {
  readonly state: RendererState;
  readonly frames: number;
  readonly pendingFrame: boolean;
  readonly size: { readonly width: number; readonly height: number; readonly pixelRatio: number };
  readonly resources: { readonly geometries: number; readonly textures: number };
  readonly error: string | null;
}
export interface WorldMapRenderer {
  setTerrain(input: TerrainHeightGrid, placement?: TerrainPlacementDisplayInput): TerrainStatus;
  unloadTerrain(): void;
  getTerrainStatus(): TerrainStatus;
  focusTerrain(): void;
  loadModel(input: ModelInput, limits?: Partial<ModelLimits>): Promise<ModelLoadResult>;
  cancelModelLoad(): void;
  unloadModel(): void;
  getModelStatus(): ModelStatus;
  focusModel(): void;
  mount(host: HTMLElement): void;
  pause(): void;
  resume(): void;
  resize(width: number, height: number, pixelRatio?: number): void;
  unmount(): void;
  destroy(): void;
  getState(): RendererState;
  getCameraState(): CameraSnapshot;
  setCameraState(state: CameraState): void;
  resetCamera(): void;
  getDiagnostics(): RendererDiagnostics;
  // ---- CR-07 spatial objects ----
  setSpatialObjects(objects: readonly SpatialDisplayObject[], origin: SpatialDisplayOrigin): void;
  setSpatialSelection(id: string | null): void;
  setSpatialEditing(options: {
    tool: SpatialTool;
    editable: boolean;
    handlers: SpatialEditHandlers | null;
  }): void;
  attachSpatialInput(target: HTMLElement): () => void;
  focusSpatialObject(id: string | null): void;
  getSpatialDiagnostics(): SpatialDiagnostics;
  pickSpatialAt(clientX: number, clientY: number): string | null;
  getSpatialScreenPoint(id: string): { x: number; y: number } | null;
}
