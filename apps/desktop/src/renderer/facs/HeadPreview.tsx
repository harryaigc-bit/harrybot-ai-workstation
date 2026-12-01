/**
 * HeadPreview — F01 Three.js head model preview for an existing project Asset.
 *
 * The controller (scene/camera/renderer/controls) is created once per mount and disposed on
 * unmount; asset changes and ordinary React state updates never recreate it.
 */

import { runtimeErrorZh } from './ui-contract/zh-messages';
import { useEffect, useRef, useState } from 'react';
import { HeadPreviewController } from './head-preview-controller';
import type { PreviewDependencies, PreviewState } from './head-preview-controller';
import { createBrowserPreviewDependencies } from './head-preview-runtime';
import type { FacialPreviewState } from './authoring/facial-preview-driver';
import { FacsWorkspaceController } from './ui-contract/workspace';
import type { FacsCameraState } from './ui-contract/types';
import { DEFAULT_FACIAL_SIMULATION } from './facial-response';

export interface HeadPreviewProps {
  readonly authoring?: boolean;
  readonly initialCameraState?: FacsCameraState | null;
  readonly onCameraStateChange?: (state: FacsCameraState) => void;
  /** Host handoff for M14 or minimal contract verification; no Three.js objects. */
  readonly onWorkspaceReady?: (workspace: FacsWorkspaceController) => void;
  readonly facialState?: FacialPreviewState;
  /** Existing project Asset ID, or null for an empty preview. */
  readonly assetId: string | null;
  /** Test seam; defaults to the WebGL/OrbitControls runtime. */
  readonly createDependencies?: () => PreviewDependencies;
  /**
   * Observer for the controller's state (additive; does not affect the controller lifecycle).
   * Lets a shell learn loading / loaded / error without reaching into the controller.
   */
  readonly onStateChange?: (state: PreviewState) => void;
}

function statusText(state: PreviewState): string | null {
  switch (state.status) {
    case 'idle':
      return '请选择要预览的 GLB/GLTF 资源。';
    case 'loading':
      return '正在加载模型…';
    case 'loaded':
      return null;
    case 'error':
      return state.message;
  }
}

export function HeadPreview({
  assetId,
  authoring = false,
  facialState,
  initialCameraState,
  onCameraStateChange,
  onWorkspaceReady,
  createDependencies = createBrowserPreviewDependencies,
  onStateChange,
}: HeadPreviewProps): React.ReactElement {
  const containerRef = useRef<HTMLDivElement>(null);
  const controllerRef = useRef<HeadPreviewController | null>(null);
  const workspaceRef = useRef<FacsWorkspaceController | null>(null);
  const createDependenciesRef = useRef(createDependencies);
  const initialFraming = useRef(authoring);
  const onStateChangeRef = useRef(onStateChange);
  onStateChangeRef.current = onStateChange;
  const [state, setState] = useState<PreviewState>({ status: 'idle' });
  const [driverError, setDriverError] = useState<string | null>(null);
  const [simulation, setSimulation] = useState({ ...DEFAULT_FACIAL_SIMULATION });
  const callbacks = useRef({ onCameraStateChange, onWorkspaceReady });
  callbacks.current = { onCameraStateChange, onWorkspaceReady };
  const initialCamera = useRef(initialCameraState);
  const cameraRestored = useRef(false);

  // Mount/unmount only: one controller per mounted preview.
  useEffect(() => {
    const container = containerRef.current;
    if (!container) {
      return undefined;
    }
    const controller = new HeadPreviewController(
      container,
      (next) => {
        setState(next);
        onStateChangeRef.current?.(next);
      },
      createDependenciesRef.current(),
      initialFraming.current,
    );
    controllerRef.current = controller;
    const stopCamera = controller.subscribeCamera((camera) =>
      callbacks.current.onCameraStateChange?.(camera),
    );
    const workspace = new FacsWorkspaceController(controller);
    workspaceRef.current = workspace;
    callbacks.current.onWorkspaceReady?.(workspace);
    return () => {
      callbacks.current.onCameraStateChange?.(controller.getCameraState());
      stopCamera();
      workspace.dispose();
      workspaceRef.current = null;
      controllerRef.current = null;
      controller.dispose();
    };
  }, []);

  // Asset replacement reuses the same controller; stale loads are dropped inside it.
  useEffect(() => {
    void controllerRef.current?.setAsset(assetId);
  }, [assetId]);

  useEffect(() => {
    if (state.status !== 'loaded' || cameraRestored.current) return;
    cameraRestored.current = true;
    if (initialCamera.current) {
      try {
        controllerRef.current?.restoreCameraState(initialCamera.current);
      } catch (error) {
        setDriverError(runtimeErrorZh(error));
      }
    }
  }, [state]);

  useEffect(() => {
    const runtime = controllerRef.current?.facs;
    if (!runtime?.getCapabilities().loaded || !facialState) return;
    try {
      runtime.applyFacialState(facialState);
      setDriverError(null);
    } catch (error) {
      setDriverError(runtimeErrorZh(error));
    }
  }, [facialState, state]);

  useEffect(() => {
    controllerRef.current?.facs.setSimulationOptions(simulation);
  }, [simulation]);

  const text = statusText(state);
  const canReset = state.status === 'loaded';

  return (
    <div className="head-preview">
      <div className="head-preview-viewport" data-status={state.status}>
        {/* Canvas host is owned by the controller; React renders no children into it. */}
        <div className="head-preview-canvas-host" ref={containerRef} />
        {text !== null && (
          <p
            className={`head-preview-status${state.status === 'error' ? ' error' : ''}`}
            role={state.status === 'error' ? 'alert' : 'status'}
            data-error-kind={state.status === 'error' ? state.errorKind : undefined}
          >
            {text}
          </p>
        )}
      </div>
      <div className="head-preview-toolbar" aria-label="视口工具">
        {authoring && (
          <div className="head-preview-angles" role="group" aria-label="观察角度">
            {(
              [
                { angle: 0, label: '正面' },
                { angle: 45, label: '斜侧' },
                { angle: 90, label: '侧面' },
                { angle: 180, label: '后脑' },
              ] as const
            ).map(({ angle, label }) => (
              <button
                key={angle}
                type="button"
                className="nav-button"
                disabled={!canReset}
                onClick={() => controllerRef.current?.setViewPreset(angle)}
              >
                {label}
              </button>
            ))}
          </div>
        )}
        <button
          type="button"
          className="nav-button"
          disabled={!canReset}
          onClick={() => controllerRef.current?.resetView()}
        >
          重置视角
        </button>
        {!authoring && <span className="head-preview-hint">拖动旋转 · 滚轮缩放</span>}
        <div className="head-preview-simulation" role="group" aria-label="表情模拟">
          <label title="笑容自动带动脸颊和眼部，并补偿张嘴时的嘴唇张力；手动设置与静音优先。">
            <input
              type="checkbox"
              checked={simulation.secondaryCoupling}
              onChange={(event) =>
                setSimulation((old) => ({ ...old, secondaryCoupling: event.target.checked }))
              }
            />
            自然联动
          </label>
          <label title="关闭自动的左右微差；手动输入的单侧强度保持有效。">
            <input
              type="checkbox"
              checked={simulation.symmetryLocked}
              onChange={(event) =>
                setSimulation((old) => ({ ...old, symmetryLocked: event.target.checked }))
              }
            />
            锁定对称
          </label>
        </div>
      </div>
      {driverError && <p role="alert">{driverError}</p>}
    </div>
  );
}

export default HeadPreview;
