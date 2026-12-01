/**
 * Head Preview Controller (F01 Head Preview)
 *
 * Owns exactly one Three.js Scene / Camera / Renderer / Controls for the lifetime of a mounted
 * preview. React state updates never recreate it; React only calls setAsset() and dispose().
 *
 * Guarantees:
 * - model replacement disposes the previous model before the next one is attached
 * - a stale asynchronous load (asset changed, or preview disposed) is disposed on arrival and
 *   never attached
 * - rendering is on demand (one animation frame per change), and the pending frame, resize
 *   observer, controls listeners, renderer and WebGL context are released on dispose()
 *
 * Facial morph writes are delegated to the single FACS Runtime Controller.
 */

import { runtimeErrorZh } from './ui-contract/zh-messages';
import {
  Box3,
  Color,
  DirectionalLight,
  HemisphereLight,
  PerspectiveCamera,
  Scene,
  Sphere,
  Vector3,
} from 'three';
import type { Camera, Object3D, Texture } from 'three';
import type { AssetReadModelResponse, ModelAssetContent } from '@hairuibo/ipc-contracts';
import { ModelLoadError } from './model-loader';
import type { LoadedPreviewModel } from './model-loader';
import { FacsRuntimeController } from './facs-runtime-controller';
import { FacsRuntimeError } from './facs-morph-manifest';
import type { FacsCameraState } from './ui-contract/types';
import { isFacsCameraState } from './ui-contract/types';

export type PreviewErrorKind =
  | 'missing-asset'
  | 'unsupported-asset'
  | 'invalid-model'
  | 'parse-failure'
  | 'missing-resource'
  | 'rejected-resource'
  | 'renderer-init'
  | 'facs-mapping'
  | 'unknown';

export type PreviewState =
  | { readonly status: 'idle' }
  | { readonly status: 'loading' }
  | { readonly status: 'loaded' }
  | { readonly status: 'error'; readonly errorKind: PreviewErrorKind; readonly message: string };

/** Subset of WebGLRenderer used by the preview. */
export interface PreviewRenderer {
  readonly domElement: HTMLElement;
  setPixelRatio(ratio: number): void;
  setSize(width: number, height: number, updateStyle?: boolean): void;
  render(scene: Object3D, camera: Camera): void;
  dispose(): void;
  forceContextLoss?(): void;
}

/** Subset of OrbitControls used by the preview. */
export interface PreviewControls {
  readonly target: Vector3;
  minDistance: number;
  maxDistance: number;
  update(): boolean | void;
  addEventListener(type: 'change', listener: () => void): void;
  removeEventListener(type: 'change', listener: () => void): void;
  dispose(): void;
}

export interface PreviewDependencies {
  createRenderer(): PreviewRenderer;
  /** Optional studio reflections; the controller owns the returned resource. */
  createEnvironment?(renderer: PreviewRenderer): { readonly texture: Texture; dispose(): void };
  createControls(camera: PerspectiveCamera, domElement: HTMLElement): PreviewControls;
  readModel(assetId: string): Promise<AssetReadModelResponse>;
  parseModel(content: ModelAssetContent): Promise<LoadedPreviewModel>;
  requestFrame(callback: () => void): number;
  cancelFrame(handle: number): void;
  /** Observe the container size; returns an unsubscribe function. */
  observeResize?(
    container: PreviewContainer,
    onResize: (width: number, height: number) => void,
  ): () => void;
  readonly pixelRatio?: number;
}

/** Container contract: an element the renderer canvas is appended to. */
export interface PreviewContainer {
  readonly clientWidth: number;
  readonly clientHeight: number;
  appendChild(node: HTMLElement): unknown;
  removeChild(node: HTMLElement): unknown;
  contains(node: HTMLElement | null): boolean;
}

const MESSAGES: Record<PreviewErrorKind, string> = {
  'missing-asset': '当前项目中找不到这个模型资源。',
  'unsupported-asset': '这个资源不是 GLB/GLTF 模型。',
  'invalid-model': '模型文件不是有效的 GLB/GLTF 2.0 文档。',
  'parse-failure': 'glTF 加载器无法解析这个模型。',
  'missing-resource': '模型引用的相对资源缺失。',
  'rejected-resource': '模型引用了允许的资源目录之外的文件。',
  'renderer-init': '无法初始化 3D 渲染器（WebGL 不可用）。',
  'facs-mapping': '正式 FACS 映射数据无效。',
  unknown: '模型预览意外失败。',
};

function errorState(errorKind: PreviewErrorKind): PreviewState {
  return { status: 'error', errorKind, message: MESSAGES[errorKind] };
}

const DEFAULT_CAMERA_POSITION = new Vector3(0, 0.2, 2.5);
const DEFAULT_TARGET = new Vector3(0, 0, 0);

export class HeadPreviewController {
  readonly facs = new FacsRuntimeController(() => this.requestRender());
  private assetId: string | null = null;
  private pendingLoad: Promise<void> | null = null;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(25, 1, 0.01, 1000);
  private readonly lights: (HemisphereLight | DirectionalLight)[] = [];
  private readonly homePosition = DEFAULT_CAMERA_POSITION.clone();
  private readonly homeTarget = DEFAULT_TARGET.clone();
  private renderer: PreviewRenderer | null = null;
  private environment: { readonly texture: Texture; dispose(): void } | null = null;
  private controls: PreviewControls | null = null;
  private model: LoadedPreviewModel | null = null;
  private stopObserving: (() => void) | null = null;
  private frameHandle: number | null = null;
  private loadToken = 0;
  private disposed = false;
  private state: PreviewState = { status: 'idle' };
  private listener: (state: PreviewState) => void;
  private cameraListeners = new Set<(state: FacsCameraState) => void>();

  private readonly onControlsChange = (): void => {
    this.requestRender();
    for (const listener of this.cameraListeners) listener(this.getCameraState());
  };

  subscribeCamera(listener: (state: FacsCameraState) => void): () => void {
    this.cameraListeners.add(listener);
    return () => {
      this.cameraListeners.delete(listener);
    };
  }

  constructor(
    private readonly container: PreviewContainer,
    onState: (state: PreviewState) => void,
    private readonly deps: PreviewDependencies,
    private readonly faceFraming = false,
  ) {
    this.listener = onState;
    this.scene.background = faceFraming ? null : new Color(0x343840);
    this.scene.environmentIntensity = 0.36;
    const hemisphere = new HemisphereLight(0xf5f7fc, 0x564a44, 0.4);
    const key = new DirectionalLight(0xfffaf4, 1.62);
    key.name = 'Portrait Key';
    key.position.set(-0.28, 0.34, 0.78);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    Object.assign(key.shadow.camera, {
      left: -0.24,
      right: 0.24,
      top: 0.24,
      bottom: -0.24,
      near: 0.05,
      far: 3,
    });
    key.shadow.camera.updateProjectionMatrix();
    key.shadow.normalBias = 0.0022;
    key.shadow.bias = -0.00018;
    key.shadow.radius = 6;
    const fill = new DirectionalLight(0xeff4ff, 0.82);
    fill.name = 'Portrait Fill';
    fill.position.set(0.38, 0.14, 0.72);
    const rim = new DirectionalLight(0xdce8ff, 0.55);
    rim.name = 'Portrait Rim';
    rim.position.set(0.36, 0.32, -0.56);
    // Soft frontal-side studio wrap light to polish cheek transitions smoothly.
    const side = new DirectionalLight(0xfff2e8, 0.28);
    side.name = 'Portrait Side';
    side.position.set(-0.68, 0.08, 0.34);
    this.lights.push(hemisphere, key, fill, rim, side);
    this.scene.add(...this.lights);
    this.camera.position.copy(this.homePosition);

    const runtime = this.createRuntime();
    if (!runtime) {
      this.setState(errorState('renderer-init'));
      return;
    }
    runtime.controls.target.copy(this.homeTarget);
    runtime.controls.addEventListener('change', this.onControlsChange);
    container.appendChild(runtime.renderer.domElement);
    this.resize(container.clientWidth, container.clientHeight);
    this.stopObserving =
      deps.observeResize?.(container, (width, height) => {
        this.resize(width, height);
      }) ?? null;
  }

  /** Current state (also delivered through the listener). */
  getState(): PreviewState {
    return this.state;
  }

  getCameraState(): FacsCameraState {
    return {
      position: this.camera.position.toArray(),
      target: (this.controls?.target ?? this.homeTarget).toArray(),
    };
  }

  restoreCameraState(state: FacsCameraState): void {
    if (!isFacsCameraState(state))
      throw new FacsRuntimeError(
        'FACS_CAMERA_INVALID',
        'Expected finite camera position and distinct target',
      );
    this.camera.position.fromArray(state.position);
    this.controls?.target.fromArray(state.target);
    this.camera.lookAt(new Vector3().fromArray(state.target));
    this.controls?.update();
    this.requestRender();
  }

  /** True while a renderer exists (false after dispose or renderer init failure). */
  hasRenderer(): boolean {
    return this.renderer !== null;
  }

  /** Number of objects currently attached to the scene besides the lights (0 or 1). */
  attachedModelCount(): number {
    const lights: readonly Object3D[] = this.lights;
    return this.scene.children.filter((child) => !lights.includes(child)).length;
  }

  /**
   * Show the model of an existing project Asset, or clear the preview with null.
   * Resolves when this request settles; stale requests resolve without side effects.
   */
  setAsset(assetId: string | null): Promise<void> {
    if (
      assetId === this.assetId &&
      (this.state.status === 'loaded' || this.state.status === 'loading')
    )
      return this.pendingLoad ?? Promise.resolve();
    this.assetId = assetId;
    this.pendingLoad = this.loadAsset(assetId);
    return this.pendingLoad;
  }

  private async loadAsset(assetId: string | null): Promise<void> {
    if (this.disposed || !this.renderer) {
      return;
    }
    const token = ++this.loadToken;
    this.detachModel();
    if (assetId === null) {
      this.setState({ status: 'idle' });
      this.requestRender();
      return;
    }
    this.setState({ status: 'loading' });

    let loaded: LoadedPreviewModel;
    try {
      const response = await this.deps.readModel(assetId);
      if (!this.isCurrent(token)) {
        return;
      }
      if (response.status !== 'loaded') {
        this.setState(errorState(response.status));
        return;
      }
      loaded = await this.deps.parseModel(response);
      if (this.isCurrent(token) && response.facsRuntime) {
        try {
          this.facs.loadHead(loaded.scene, response.facsRuntime);
        } catch (error) {
          loaded.dispose();
          throw error;
        }
      }
    } catch (error) {
      if (this.isCurrent(token)) {
        this.setState(
          error instanceof FacsRuntimeError
            ? { status: 'error', errorKind: 'facs-mapping', message: runtimeErrorZh(error) }
            : errorState(error instanceof ModelLoadError ? error.kind : 'unknown'),
        );
      }
      return;
    }

    if (!this.isCurrent(token)) {
      // Asset changed or preview unmounted while parsing: never attach, release now.
      loaded.dispose();
      return;
    }
    this.model = loaded;
    this.scene.add(loaded.scene);
    this.frameModel(loaded.scene);
    this.setState({ status: 'loaded' });
  }

  /** Restore the camera framing computed for the current model. */
  resetView(): void {
    if (!this.controls) {
      return;
    }
    this.camera.position.copy(this.homePosition);
    this.controls.target.copy(this.homeTarget);
    this.camera.lookAt(this.homeTarget);
    this.controls.update();
    this.requestRender();
  }

  /** Turn the camera around the neutral pose while keeping the eyes at the orbit center. */
  setViewPreset(degrees: 0 | 45 | 90 | 180): void {
    const position = this.homePosition
      .clone()
      .sub(this.homeTarget)
      .applyAxisAngle(new Vector3(0, 1, 0), (degrees * Math.PI) / 180)
      .add(this.homeTarget);
    this.restoreCameraState({ position: position.toArray(), target: this.homeTarget.toArray() });
  }

  /** Apply a container size in CSS pixels. Zero sizes (hidden container) are ignored. */
  resize(width: number, height: number): void {
    if (!this.renderer || width <= 0 || height <= 0) {
      return;
    }
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.requestRender();
  }

  /** Release every resource. The controller is unusable afterwards. Idempotent. */
  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.loadToken++;
    this.listener = () => undefined;
    this.cameraListeners.clear();
    if (this.frameHandle !== null) {
      this.deps.cancelFrame(this.frameHandle);
      this.frameHandle = null;
    }
    this.stopObserving?.();
    this.stopObserving = null;
    this.detachModel();
    for (const light of this.lights) {
      this.scene.remove(light);
      light.dispose();
    }
    this.lights.length = 0;
    this.releaseRenderer();
  }

  /** Create renderer + controls; on any failure release what was created and return null. */
  private createRuntime(): { renderer: PreviewRenderer; controls: PreviewControls } | null {
    try {
      const renderer = this.deps.createRenderer();
      this.renderer = renderer;
      renderer.setPixelRatio(this.deps.pixelRatio ?? 1);
      this.environment = this.deps.createEnvironment?.(renderer) ?? null;
      this.scene.environment = this.environment?.texture ?? null;
      const controls = this.deps.createControls(this.camera, renderer.domElement);
      this.controls = controls;
      return { renderer, controls };
    } catch {
      this.releaseRenderer();
      return null;
    }
  }

  private isCurrent(token: number): boolean {
    return !this.disposed && token === this.loadToken;
  }

  private setState(state: PreviewState): void {
    this.state = state;
    this.listener(state);
  }

  private detachModel(): void {
    this.facs.unloadHead();
    if (!this.model) {
      return;
    }
    this.scene.remove(this.model.scene);
    this.model.dispose();
    this.model = null;
  }

  private releaseRenderer(): void {
    this.scene.environment = null;
    this.environment?.dispose();
    this.environment = null;
    if (this.controls) {
      this.controls.removeEventListener('change', this.onControlsChange);
      this.controls.dispose();
      this.controls = null;
    }
    if (this.renderer) {
      const canvas = this.renderer.domElement;
      this.renderer.dispose();
      this.renderer.forceContextLoss?.();
      if (this.container.contains(canvas)) {
        this.container.removeChild(canvas);
      }
      this.renderer = null;
    }
  }

  /** Frame the model's bounding sphere and remember it as the reset pose. */
  private frameModel(object: Object3D): void {
    const box = new Box3().setFromObject(object);
    if (box.isEmpty()) {
      this.homePosition.copy(DEFAULT_CAMERA_POSITION);
      this.homeTarget.copy(DEFAULT_TARGET);
    } else {
      const sphere = box.getBoundingSphere(new Sphere());
      const radius = Math.max(sphere.radius, 1e-3);
      const fov = (this.camera.fov * Math.PI) / 180;
      const distance = (radius / Math.sin(fov / 2)) * 1.15;
      this.homeTarget.copy(sphere.center);
      this.homePosition.copy(sphere.center).add(new Vector3(0, radius * 0.15, distance));
      const leftEye = object.getObjectByName('FACS_EyePivot_L');
      const rightEye = object.getObjectByName('FACS_EyePivot_R');
      if (leftEye && rightEye) {
        const eyeHeight =
          (leftEye.getWorldPosition(new Vector3()).y + rightEye.getWorldPosition(new Vector3()).y) /
          2;
        this.homePosition.y = eyeHeight;
        // Keep the orbit center at eye height too: zoom follows the
        // camera-to-target line and must not lower the camera toward the mouth.
        this.homeTarget.y = eyeHeight;
        if (this.faceFraming) {
          this.homePosition.z = this.homeTarget.z + distance * 0.28;
        }
      }
      this.camera.near = Math.max(distance / 100, 1e-3);
      this.camera.far = distance * 100;
      this.camera.updateProjectionMatrix();
      if (this.controls) {
        this.controls.minDistance = this.faceFraming
          ? Math.min(radius * 0.5, distance * 0.14)
          : radius * 0.5;
        this.controls.maxDistance = distance * 5;
      }
    }
    this.resetView();
  }

  private requestRender(): void {
    if (this.disposed || !this.renderer || this.frameHandle !== null) {
      return;
    }
    this.frameHandle = this.deps.requestFrame(() => {
      this.frameHandle = null;
      if (this.disposed || !this.renderer) {
        return;
      }
      // Damped controls emit 'change' from update(), which schedules the next frame.
      this.controls?.update();
      this.renderer.render(this.scene, this.camera);
    });
  }
}
