import { Color, DirectionalLight, HemisphereLight, PerspectiveCamera, Scene, Vector3 } from 'three';
import type { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createOwnedOrbitControls } from './orbit-controls';
import { ModelSlot } from './model-slot';
import { TerrainDisplay } from './terrain-display';
import { SpatialLayer } from './spatial-layer';
import { SpatialInteraction } from './spatial-interaction';
import type {
  SpatialDiagnostics,
  SpatialDisplayObject,
  SpatialDisplayOrigin,
  SpatialEditHandlers,
  SpatialTool,
} from './spatial-types';
import type { TerrainHeightGrid, TerrainStatus } from './terrain-types';
import type { TerrainPlacementDisplayInput } from './terrain-placement-display-adapter';
import type { ModelBounds } from './model-types';
import type { ModelInput, ModelLimits, ModelLoadResult, ModelStatus } from './model-types';
import { browserEnvironment, type RenderBackend, type RendererEnvironment } from './runtime';
import {
  releaseDisplayGpu,
  releaseDisplayScene,
  type DisplayScene,
  type SceneAdapter,
} from './scene-adapter';
import type {
  CameraSnapshot,
  CameraState,
  RendererDiagnostics,
  RendererState,
  WorldMapRenderer,
} from './types';

const DEFAULT_CAMERA: CameraState = { position: [10, 9, 12], target: [0, 0, 0] };
const MIN_DISTANCE = 2;
const MAX_DISTANCE = 200;
const MIN_POLAR = 0.05;
const MAX_POLAR = Math.PI / 2 - 0.02;

export interface RendererOptions {
  readonly adapter?: SceneAdapter;
  readonly onError?: (message: string) => void;
  /** Internal test seam, not exported through business contracts. */
  readonly environment?: RendererEnvironment;
}

export function createWorldMapRenderer(options: RendererOptions = {}): WorldMapRenderer {
  return new RendererController(options);
}

class RendererController implements WorldMapRenderer {
  private state: RendererState = 'new';
  private readonly environment: RendererEnvironment;
  private readonly camera = new PerspectiveCamera(45, 1, 0.1, 1000);
  private readonly target = new Vector3();
  private backend: RenderBackend | null = null;
  private host: HTMLElement | null = null;
  private scene: Scene | null = null;
  private content: DisplayScene | null = null;
  private controls: OrbitControls | null = null;
  private disposeControls: (() => void) | null = null;
  // CR-07: editable spatial objects (state survives unmount/remount; the layer is rebuilt on mount)
  private spatial: SpatialLayer | null = null;
  private spatialObjects: readonly SpatialDisplayObject[] = [];
  private spatialOrigin: SpatialDisplayOrigin = { east: 0, north: 0, elevation: 0 };
  private spatialSelected: string | null = null;
  private spatialTool: SpatialTool = 'select';
  private spatialEditable = false;
  private spatialHandlers: SpatialEditHandlers | null = null;
  private spatialInput: SpatialInteraction | null = null;
  private spatialDetach: (() => void) | null = null;
  private spatialTarget: HTMLElement | null = null;
  private stopObserving: (() => void) | null = null;
  private frame: number | null = null;
  private wantsRunning = true;
  private frames = 0;
  private error: string | null = null;
  private size = { width: 1, height: 1, pixelRatio: 1 };
  private maxDistance = MAX_DISTANCE;
  private minDistance = MIN_DISTANCE;
  private readonly models = new ModelSlot((model) => {
    if (!this.scene) throw new Error('Renderer is not mounted');
    this.scene.add(model.root);
  });
  private readonly terrain = new TerrainDisplay((mesh) => {
    if (!this.scene) throw new Error('Renderer is not mounted');
    this.scene.add(mesh);
  });

  constructor(private readonly options: RendererOptions) {
    this.environment = options.environment ?? browserEnvironment;
    this.setCameraState(DEFAULT_CAMERA);
  }

  getState(): RendererState {
    return this.state;
  }

  mount(host: HTMLElement): void {
    this.requireAlive();
    if (this.host === host && this.backend !== null) return;
    if (this.backend !== null) this.unmount();
    this.host = host;
    this.error = null;
    try {
      if (!host.isConnected) throw new Error('Renderer host must be connected');
      this.backend = this.environment.createBackend();
      const canvas = this.backend.canvas;
      canvas.style.cssText = 'display:block;width:100%;height:100%;touch-action:none';
      canvas.setAttribute('aria-label', '3D display viewport');
      host.append(canvas);
      canvas.addEventListener('webglcontextlost', this.onContextLost);
      canvas.addEventListener('webglcontextrestored', this.onContextRestored);
      this.scene = new Scene();
      this.scene.background = new Color(0x111c2a);
      this.scene.add(new HemisphereLight(0xdceeff, 0x334155, 2));
      const sun = new DirectionalLight(0xffffff, 3);
      sun.position.set(5, 10, 7);
      this.scene.add(sun);
      this.content = this.options.adapter?.() ?? null;
      if (this.content) this.scene.add(this.content.root);
      this.spatial = new SpatialLayer();
      this.scene.add(this.spatial.root);
      this.spatial.sync(this.spatialObjects, this.spatialOrigin);
      this.spatial.setSelection(this.spatialSelected);
      if (this.spatialTarget) this.attachSpatialInput(this.spatialTarget);
      const ownedControls = createOwnedOrbitControls(this.camera, canvas);
      this.controls = ownedControls.controls;
      this.disposeControls = ownedControls.dispose;
      this.controls.target.copy(this.target);
      this.controls.minDistance = this.minDistance;
      this.controls.maxDistance = this.maxDistance;
      this.controls.minPolarAngle = MIN_POLAR;
      this.controls.maxPolarAngle = MAX_POLAR;
      this.controls.enableDamping = false;
      this.controls.enabled = this.wantsRunning;
      this.controls.update();
      this.stopObserving = this.environment.observeSize(host, this.measure);
      this.measure();
      this.state = this.wantsRunning ? 'running' : 'paused';
      this.schedule();
    } catch (error) {
      this.fail(error);
    }
  }

  pause(): void {
    this.requireAlive();
    this.wantsRunning = false;
    this.cancelFrame();
    if (this.controls) this.controls.enabled = false;
    if (this.state === 'running') this.state = 'paused';
  }

  resume(): void {
    this.requireAlive();
    this.wantsRunning = true;
    if (this.state === 'paused') {
      this.state = 'running';
      if (this.controls) this.controls.enabled = true;
      this.schedule();
    }
  }

  resize(width: number, height: number, pixelRatio = this.environment.pixelRatio()): void {
    this.requireAlive();
    if (
      ![width, height, pixelRatio].every(Number.isFinite) ||
      width < 0 ||
      height < 0 ||
      pixelRatio <= 0
    ) {
      throw new Error('Invalid viewport dimensions or pixel ratio');
    }
    this.size = {
      width: Math.max(1, Math.round(width)),
      height: Math.max(1, Math.round(height)),
      pixelRatio: Math.min(2, pixelRatio),
    };
    this.camera.aspect = this.size.width / this.size.height;
    this.camera.updateProjectionMatrix();
    this.backend?.setPixelRatio(this.size.pixelRatio);
    this.backend?.setSize(this.size.width, this.size.height);
  }

  getCameraState(): CameraSnapshot {
    return {
      position: this.camera.position.toArray(),
      target: (this.controls?.target ?? this.target).toArray(),
    };
  }

  setCameraState(value: CameraState): void {
    this.requireAlive();
    if (![...value.position, ...value.target].every(Number.isFinite))
      throw new Error('Invalid camera state');
    const position = new Vector3(...value.position);
    const target = new Vector3(...value.target);
    const offset = position.clone().sub(target);
    const distance = offset.length();
    const polar = Math.acos(offset.y / distance);
    if (
      !Number.isFinite(distance) ||
      distance < this.minDistance ||
      distance > this.maxDistance ||
      polar < MIN_POLAR ||
      polar > MAX_POLAR
    )
      throw new Error('Camera exceeds display limits');
    this.camera.position.copy(position);
    this.target.copy(target);
    this.camera.lookAt(target);
    this.controls?.target.copy(target);
    this.controls?.update();
  }

  resetCamera(): void {
    this.minDistance = MIN_DISTANCE;
    this.maxDistance = MAX_DISTANCE;
    this.camera.near = 0.1;
    this.camera.far = 1000;
    this.camera.updateProjectionMatrix();
    if (this.controls) {
      this.controls.minDistance = this.minDistance;
      this.controls.maxDistance = this.maxDistance;
    }
    this.setCameraState(DEFAULT_CAMERA);
  }

  loadModel(input: ModelInput, limits?: Partial<ModelLimits>): Promise<ModelLoadResult> {
    this.requireAlive();
    if (!this.scene) return Promise.resolve({ state: 'failed', error: 'Renderer is not mounted' });
    return this.models.load(input, { limits });
  }
  cancelModelLoad(): void {
    this.models.cancel();
  }
  unloadModel(): void {
    this.models.unload();
  }
  getModelStatus(): ModelStatus {
    return this.models.snapshot();
  }
  /** Display-only framing, not a Placement or coordinate conversion. */
  focusModel(): void {
    this.requireAlive();
    const bounds = this.models.snapshot().bounds;
    if (!bounds) throw new Error('No model to focus');
    this.focusBounds(bounds);
  }
  setTerrain(input: TerrainHeightGrid, placement?: TerrainPlacementDisplayInput): TerrainStatus {
    this.requireAlive();
    return this.terrain.set(input, placement);
  }
  unloadTerrain(): void {
    this.terrain.unload();
  }
  getTerrainStatus(): TerrainStatus {
    return this.terrain.snapshot();
  }
  focusTerrain(): void {
    this.requireAlive();
    const bounds = this.terrain.snapshot().bounds;
    if (!bounds) throw new Error('No terrain to focus');
    this.focusBounds(bounds);
  }
  private focusBounds(bounds: Pick<ModelBounds, 'size' | 'center'>): void {
    const radius = Math.max(Math.hypot(...bounds.size) / 2, 1e-6);
    const halfV = (this.camera.fov * Math.PI) / 360,
      halfH = Math.atan(Math.tan(halfV) * this.camera.aspect);
    const distance = (radius / Math.sin(Math.min(halfV, halfH))) * 1.15;
    this.minDistance = Math.max(radius * 0.01, 1e-8);
    this.maxDistance = Math.max(MAX_DISTANCE, distance * 20);
    this.camera.near = Math.max(radius * 0.001, 1e-9);
    this.camera.far = this.maxDistance + radius * 100;
    this.camera.updateProjectionMatrix();
    if (this.controls) {
      this.controls.minDistance = this.minDistance;
      this.controls.maxDistance = this.maxDistance;
    }
    const center = new Vector3(...bounds.center);
    const position = new Vector3(10, 9, 12).normalize().multiplyScalar(distance).add(center);
    this.setCameraState({ position: position.toArray(), target: bounds.center });
  }

  // ---- CR-07 spatial objects (display + direct manipulation; the draft owns the truth) ----------------
  setSpatialObjects(objects: readonly SpatialDisplayObject[], origin: SpatialDisplayOrigin): void {
    this.requireAlive();
    this.spatialObjects = objects;
    this.spatialOrigin = origin;
    this.spatial?.sync(objects, origin);
    this.spatial?.setSelection(this.spatialSelected);
  }
  setSpatialSelection(id: string | null): void {
    this.requireAlive();
    this.spatialSelected = id;
    this.spatial?.setSelection(id);
  }
  setSpatialEditing(options: {
    tool: SpatialTool;
    editable: boolean;
    handlers: SpatialEditHandlers | null;
  }): void {
    this.requireAlive();
    this.spatialTool = options.tool;
    this.spatialEditable = options.editable;
    this.spatialHandlers = options.handlers;
  }
  /**
   * Attach direct manipulation to the element that contains the canvas. The caller registers this AFTER its
   * own input guard so held-back input never reaches the editor. Returns the detach function.
   */
  attachSpatialInput(target: HTMLElement): () => void {
    this.requireAlive();
    this.spatialDetach?.();
    this.spatialTarget = target;
    this.spatialInput ??= new SpatialInteraction({
      layer: () => this.spatial,
      camera: () => this.camera,
      canvas: () => this.backend?.canvas ?? null,
      origin: () => this.spatialOrigin,
      tool: () => this.spatialTool,
      editable: () => this.spatialEditable,
      handlers: () => this.spatialHandlers,
    });
    const detach = this.spatialInput.attach(target);
    this.spatialDetach = () => {
      detach();
      if (this.spatialTarget === target) this.spatialTarget = null;
    };
    return this.spatialDetach;
  }
  /** Frame one object (or the whole spatial scene with null). Display-only camera move. */
  focusSpatialObject(id: string | null): void {
    this.requireAlive();
    const bounds = this.spatial?.bounds(id);
    if (!bounds) throw new Error('No spatial object to focus');
    this.focusBounds(bounds);
  }
  getSpatialDiagnostics(): SpatialDiagnostics {
    return (
      this.spatial?.diagnostics() ?? {
        objects: 0,
        meshes: 0,
        ownedGeometries: 0,
        materials: 0,
        selectedId: null,
      }
    );
  }
  /** Tests/tooling: what a press at this client position would select, and where an object is on screen. */
  pickSpatialAt(clientX: number, clientY: number): string | null {
    return this.spatialInput?.pickAt(clientX, clientY) ?? null;
  }
  getSpatialScreenPoint(id: string): { x: number; y: number } | null {
    return this.spatialInput?.screenPointOf(id) ?? null;
  }

  getDiagnostics(): RendererDiagnostics {
    return {
      state: this.state,
      frames: this.frames,
      pendingFrame: this.frame !== null,
      size: { ...this.size },
      resources: this.backend?.memory() ?? { geometries: 0, textures: 0 },
      error: this.error,
    };
  }

  unmount(): void {
    if (this.state === 'destroyed') return;
    this.release();
    this.state = 'unmounted';
  }

  destroy(): void {
    if (this.state === 'destroyed') return;
    this.release();
    this.state = 'destroyed';
  }

  private readonly measure = (): void => {
    if (!this.host) return;
    const rect = this.host.getBoundingClientRect();
    this.resize(rect.width, rect.height);
  };

  private readonly tick = (): void => {
    this.frame = null;
    if (this.state !== 'running') return;
    try {
      if (!this.host?.isConnected || this.backend?.canvas.parentElement !== this.host)
        throw new Error('Renderer canvas or host was removed');
      const ratio = Math.min(2, this.environment.pixelRatio());
      if (ratio !== this.size.pixelRatio) this.measure();
      this.controls?.update();
      if (this.scene) {
        this.backend.render(this.scene, this.camera);
        this.frames++;
      }
      this.schedule();
    } catch (error) {
      this.fail(error);
    }
  };

  private schedule(): void {
    if (this.state === 'running' && this.frame === null)
      this.frame = this.environment.requestFrame(this.tick);
  }
  private cancelFrame(): void {
    if (this.frame !== null) {
      this.environment.cancelFrame(this.frame);
      this.frame = null;
    }
  }
  private readonly onContextLost = (event: Event): void => {
    event.preventDefault();
    this.cancelFrame();
    // The browser already freed every GL object of the lost context. Dispose the GPU side of what is
    // displayed now (a no-op on a lost context) so Three detaches its per-epoch dispose listeners; the
    // content itself stays and is re-uploaded by the next render after restoration.
    this.terrain.releaseGpu();
    this.models.releaseGpu();
    if (this.content) releaseDisplayGpu(this.content);
    this.spatial?.releaseGpu();
    this.state = 'context-lost';
    if (this.controls) this.controls.enabled = false;
  };
  private readonly onContextRestored = (): void => {
    if (this.state !== 'context-lost') return;
    try {
      this.measure();
      this.state = this.wantsRunning ? 'running' : 'paused';
      if (this.controls) this.controls.enabled = this.wantsRunning;
      this.schedule();
    } catch (error) {
      this.fail(error);
    }
  };
  private release(): void {
    this.spatialDetach?.();
    this.spatialDetach = null;
    this.spatialInput?.dispose();
    this.spatialInput = null;
    this.spatial?.dispose();
    this.spatial = null;
    this.terrain.unload();
    this.models.unload();
    this.cancelFrame();
    this.stopObserving?.();
    this.stopObserving = null;
    if (this.controls) {
      this.target.copy(this.controls.target);
      this.disposeControls?.();
      this.disposeControls = null;
      this.controls = null;
    }
    const backend = this.backend;
    if (backend) {
      backend.canvas.removeEventListener('webglcontextlost', this.onContextLost);
      backend.canvas.removeEventListener('webglcontextrestored', this.onContextRestored);
    }
    if (this.content) {
      releaseDisplayScene(this.content);
      this.content = null;
    }
    this.scene?.clear();
    this.scene = null;
    if (backend) {
      backend.dispose();
      backend.forceContextLoss();
      backend.canvas.remove();
    }
    this.backend = null;
    this.host = null;
  }
  private fail(error: unknown): void {
    this.error = error instanceof Error ? error.message : String(error);
    this.release();
    this.state = 'error';
    this.options.onError?.(this.error);
  }
  private requireAlive(): void {
    if (this.state === 'destroyed') throw new Error('Renderer is destroyed');
  }
}
