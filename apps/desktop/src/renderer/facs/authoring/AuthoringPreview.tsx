/**
 * AuthoringPreview — embeds the sealed F01 head preview in the workspace.
 *
 * Reuses HeadPreview's scene lifetime and passes authoring state to its FACS Runtime Controller.
 * The injectable FacialPreviewDriver remains available for existing caller integrations.
 */

import {
  Component,
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { ErrorInfo, ReactNode } from 'react';
import { CF01_PRODUCTION_ASSET_ID } from '@hairuibo/ipc-contracts';
import type { FacsCameraState } from '../ui-contract/types';
import type { ExpressionPhaseType } from '@hairuibo/shared-types';
import { useProjectAssets } from '../project-assets';
import { toPercent } from './draft-model';
import type { ExpressionDraft } from './draft-model';
import { buildFacialPreviewState } from './facial-preview-driver';
import type { FacialPreviewDriver } from './facial-preview-driver';
import type { PreviewState } from '../head-preview-controller';
import { buildPreviewStageViewModel, toPreviewStageStatus } from '../ui-contract/preview-stage';
import type { PreviewStageStatus } from '../ui-contract/preview-stage';

/** Collapsed state of the AU readout card on the stage, remembered per viewer (storage may be unavailable). */
const AU_HUD_KEY = 'facs.preview.auHud';
function readHudCollapsed(): boolean {
  try {
    return window.localStorage.getItem(AU_HUD_KEY) === 'collapsed';
  } catch {
    return false;
  }
}
function writeHudCollapsed(collapsed: boolean): void {
  try {
    window.localStorage.setItem(AU_HUD_KEY, collapsed ? 'collapsed' : 'open');
  } catch {
    /* not persisted */
  }
}

// Three.js is only downloaded when the workspace preview is opened.
const HeadPreview = lazy(() => import('../HeadPreview'));

class PreviewBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }
  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[FACS Authoring] Head preview failed', error.name, info.componentStack);
  }
  override render(): ReactNode {
    return this.state.failed ? (
      <p className="error" role="alert">
        无法启动 3D 预览，编辑不受影响。
      </p>
    ) : (
      this.props.children
    );
  }
}

export interface AuthoringPreviewProps {
  readonly initialCameraState?: FacsCameraState | null;
  readonly onCameraStateChange?: (camera: FacsCameraState) => void;
  readonly draft: ExpressionDraft;
  readonly phase: ExpressionPhaseType | null;
  readonly selectedAu: string | null;
  /** The expression name shown at the top left of the stage. */
  readonly title?: string;
  readonly driver: FacialPreviewDriver;
  /** The stable preview status (F01 state mapped for the UI); never F01 internals. */
  readonly onStatusChange?: (status: PreviewStageStatus) => void;
  /** Test seam: replaces the lazy F01 preview (keeps WebGL out of jsdom). */
  readonly renderHead?: (
    assetId: string | null,
    onStateChange: (state: PreviewState) => void,
  ) => ReactNode;
}

export function AuthoringPreview({
  draft,
  phase,
  selectedAu,
  title,
  driver,
  onStatusChange,
  renderHead,
  initialCameraState,
  onCameraStateChange,
}: AuthoringPreviewProps): React.ReactElement {
  const [assetId, setAssetId] = useState<string | null>(CF01_PRODUCTION_ASSET_ID);
  const assets = useProjectAssets(true);
  const state = useMemo(() => buildFacialPreviewState(draft, phase), [draft, phase]);

  // Preserve the existing caller hook; HeadPreview applies the same state to the loaded head.
  useEffect(() => {
    driver.applyFacialState(state);
  }, [driver, state]);

  const [status, setStatus] = useState<PreviewStageStatus>('idle');
  const onStatusChangeRef = useRef(onStatusChange);
  onStatusChangeRef.current = onStatusChange;
  const handleHeadState = useCallback((headState: PreviewState): void => {
    const next = toPreviewStageStatus(headState);
    setStatus(next);
    onStatusChangeRef.current?.(next);
  }, []);
  const stage = buildPreviewStageViewModel({
    status,
    assetId,
    driver,
    facialState: state,
    selectedAuCode: selectedAu,
  });

  const selected = state.activeAUs.find((au) => au.code === selectedAu) ?? null;
  const channels = state.activeAUs.slice(0, 5);
  // The readout card covers the lower right of the head (cheek, jaw, ear): it folds into a one-line pill.
  const [hudCollapsed, setHudCollapsed] = useState(readHudCollapsed);
  const toggleHud = useCallback(
    () =>
      setHudCollapsed((value) => {
        writeHudCollapsed(!value);
        return !value;
      }),
    [],
  );
  // only GLB / GLTF models can be shown on the stage (other project assets are not offered)
  const models =
    assets.status === 'ready' ? assets.assets.filter((a) => /\.(glb|gltf)$/i.test(a.name)) : [];

  return (
    <section
      className="stage"
      data-testid="face-preview"
      data-od-id="model-viewport"
      data-preview-status={stage.status}
      data-deformation-mode={stage.deformationMode}
      aria-label="3D 面部预览"
    >
      <div className="floor" />
      <div className="stage-head">
        <PreviewBoundary>
          <Suspense fallback={<p className="loading stage-note">正在加载 3D 渲染器…</p>}>
            {renderHead ? (
              renderHead(assetId, handleHeadState)
            ) : (
              <HeadPreview
                authoring
                assetId={assetId}
                facialState={state}
                initialCameraState={initialCameraState}
                onCameraStateChange={onCameraStateChange}
                onStateChange={handleHeadState}
              />
            )}
          </Suspense>
        </PreviewBoundary>
      </div>
      <div className="st-tl">
        <span className="t" data-testid="stage-title">
          {title ?? ''}
        </span>
        <div className="r">
          <span className="pill-d ac" data-testid="preview-phase">
            {state.phase ?? 'STATIC'}
          </span>
          <span className="pill-d">
            {assetId === CF01_PRODUCTION_ASSET_ID ? 'FACS 头模' : '项目模型'}
          </span>
        </div>
      </div>
      {models.length > 0 && (
        <label className="st-tr">
          <span>模型资源</span>
          <select
            className="select"
            value={assetId ?? ''}
            aria-label="预览模型资源"
            onChange={(event) => {
              setAssetId(event.target.value === '' ? null : event.target.value);
            }}
          >
            <option value={CF01_PRODUCTION_ASSET_ID}>CF01 正式头部</option>
            <option value="">— 选择资源 —</option>
            {models.map((asset) => (
              <option key={asset.assetId} value={asset.assetId}>
                {asset.name} ({asset.type})
              </option>
            ))}
          </select>
        </label>
      )}
      {assets.status === 'error' && <p className="stage-note error st-tr">无法列出项目资源。</p>}
      {hudCollapsed ? (
        <button
          type="button"
          className="st-br st-br-pill"
          data-od-id="binding-readout"
          data-testid="preview-aux"
          aria-expanded={false}
          onClick={toggleHud}
          title="展开 AU 数值"
        >
          AU 驱动（{state.activeAUs.length} 激活）<span className="st-br-toggle">展开 ▴</span>
        </button>
      ) : (
        <div className="st-br" data-od-id="binding-readout" data-testid="preview-aux">
          <h5>
            <span>AU 数值 · 驱动模型</span>
            <button
              type="button"
              className="st-br-toggle"
              aria-expanded
              onClick={toggleHud}
              title="收起 AU 数值"
              data-testid="preview-aux-collapse"
            >
              收起 ▾
            </button>
          </h5>
          <div className="bl">
            {channels.length === 0 && <div className="bmore">尚未添加 AU</div>}
            {channels.map((au, index) => (
              <div className="bind" key={`${au.code}-${au.laterality ?? 'b'}-${index}`}>
                <code>
                  {au.code}
                  {au.laterality === null ? '' : `.${au.laterality.slice(0, 1).toUpperCase()}`}
                </code>
                <span className="v">{au.intensity.toFixed(2)}</span>
                <span className="b">
                  <i style={{ width: `${toPercent(au.intensity)}%` }} />
                </span>
              </div>
            ))}
            {state.activeAUs.length > channels.length && (
              <div className="bmore">另有 {state.activeAUs.length - channels.length} 条通道</div>
            )}
          </div>
          <div className="bmore">
            当前 AU：
            <strong data-testid="preview-selected-au">
              {selected ? `${selected.code} · ${toPercent(selected.intensity)}%` : '—'}
            </strong>
          </div>
        </div>
      )}
      {!driver.deforms && (renderHead !== undefined || assetId !== CF01_PRODUCTION_ASSET_ID) && (
        <p className="stage-note fa-muted st-note" data-testid="preview-driver-note">
          面部形变暂未应用，预览目前只显示头部模型。
        </p>
      )}
    </section>
  );
}
