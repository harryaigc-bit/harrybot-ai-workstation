import type {
  TerrainIntegrationDescriptor,
  TerrainPlacement,
  TerrainVersion,
} from '@hairuibo/shared-types';
import type { RendererState } from '../world-map-3d/types';
import type { TerrainPlacementDisplayInput } from '../world-map-3d/terrain-placement-display-adapter';

/** Persistent label: the host never edits, picks, measures or exports. */
export const READ_ONLY_LABEL = '三维预览 · 只读';
export const CURRENT_LIVE_LABEL = '当前版本（实时）';

/**
 * Why the session gate is shown. NO_PROJECT and SESSION_INVALID are CONFIRMED mismatches (the parent
 * is told); UNVERIFIABLE means the session stayed unreadable (fail closed, not a confirmed change).
 */
export type PreviewGateReason = 'NO_PROJECT' | 'SESSION_INVALID' | 'UNVERIFIABLE';
/** What the host tells its parent; only confirmed mismatches. */
export type SessionChangeReason = 'NO_PROJECT' | 'SESSION_INVALID';
/** Approved cap on manual renderer recreations per mount. */
export const MAX_RECREATIONS = 3;
export type PreviewStatus = 'starting' | 'loading' | 'ready' | 'failed' | 'no-terrain' | 'gate';
export type RendererFailure = 'WEBGL_UNAVAILABLE' | 'RENDERER_FAILED';

export interface VersionOption {
  readonly id: string;
  readonly label: string;
  /** Short record-level badges, e.g. "可重建" / "缺少采样配方". */
  readonly badge: string;
  /** Explicit blockers derived from the record flags (empty = nothing known to block). */
  readonly blockers: readonly string[];
}

/** Everything the views need; produced by the host controller, never by React state. */
export interface HostSnapshot {
  readonly status: PreviewStatus;
  readonly gate: PreviewGateReason | null;
  readonly rendererState: RendererState | 'none';
  readonly rendererFailure: RendererFailure | null;
  readonly versions: readonly VersionOption[];
  /** null = CURRENT_LIVE; otherwise the historical TerrainVersion being previewed. */
  readonly selectedVersionId: string | null;
  /** Human label of what the canvas currently shows (may differ from the selection when stale). */
  readonly displayedLabel: string | null;
  readonly stale: boolean;
  readonly hasTerrain: boolean;
  readonly errorCode: string | null;
  /** Blockers of the requested version (record flags), shown beside a failure banner. */
  readonly requestedBlockers: readonly string[];
  /** The last session check was unreadable: the display is kept but flagged. */
  readonly sessionUnverified: boolean;
  /** The context stayed lost past the restoration timeout (the renderer is NOT recreated automatically). */
  readonly contextTimedOut: boolean;
  /** Manual recreations still allowed in this mount (approved maximum: 3). */
  readonly recreationsLeft: number;
  /** Counts renderer instances created by this host; used by tests and as a React key hint. */
  readonly rendererInstance: number;
}

export const INITIAL_SNAPSHOT: HostSnapshot = {
  status: 'starting',
  gate: null,
  rendererState: 'none',
  rendererFailure: null,
  versions: [],
  selectedVersionId: null,
  displayedLabel: null,
  stale: false,
  hasTerrain: false,
  errorCode: null,
  requestedBlockers: [],
  sessionUnverified: false,
  contextTimedOut: false,
  recreationsLeft: MAX_RECREATIONS,
  rendererInstance: 0,
};

// ---- Display origin -------------------------------------------------------------------

/**
 * Display origin policy (coordinate spaces are never mixed):
 *  - Terrain-local: the sampling-recipe grid (x, y=height, z), metres in the terrain frame.
 *  - Map frame: east/north/elevation, where `Placement.origin` is the map-frame position of the
 *    terrain-frame origin.
 *  - Three.js display: map frame minus `displayOrigin`, with north mapped to -Z.
 * `displayOrigin` is a MAP-frame point. The sealed adapter computes
 * `translation = (origin.x - east, origin.elevation - elevation, north - origin.y)`.
 * The host uses the current (live) Placement origin, so CURRENT_LIVE is drawn at the display
 * origin and any historical Placement appears at its true offset from it. The origin is fixed
 * for one terrain identity until a full reload, so switching versions can never accumulate
 * translation. Without a valid live Placement the map-frame zero is used (deterministic).
 */
export function deriveDisplayOrigin(
  live: TerrainPlacement | null | undefined,
): TerrainPlacementDisplayInput['displayOrigin'] {
  if (!live) return { east: 0, north: 0, elevation: 0 };
  const { x, y, elevation } = live.origin;
  return Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(elevation)
    ? { east: x, north: y, elevation }
    : { east: 0, north: 0, elevation: 0 };
}

// ---- Versions --------------------------------------------------------------------------

export function versionBlockers(version: TerrainVersion): readonly string[] {
  const flags = version.historical;
  if (!flags) return [];
  const out: string[] = [];
  if (flags.samplingRecipe === 'MISSING') out.push('缺少采样配方');
  if (flags.samplingRecipe === 'NOT_APPLICABLE') out.push('没有高度图来源');
  if (flags.placementSnapshot === 'MISSING') out.push('缺少历史摆放');
  return out;
}

/** Older versions only: the current version is previewed through the live entry. */
export function buildVersionOptions(
  descriptor: Pick<TerrainIntegrationDescriptor, 'versions' | 'currentVersion'> | null,
): readonly VersionOption[] {
  if (!descriptor) return [];
  const currentId = descriptor.currentVersion?.terrainVersionId;
  return descriptor.versions
    .filter((v) => v.terrainVersionId !== currentId)
    .map((v) => {
      const blockers = versionBlockers(v);
      return {
        id: v.terrainVersionId,
        label: `v${v.versionNumber}`,
        badge:
          v.historical === undefined ? '' : blockers.length === 0 ? '可重建' : blockers.join('、'),
        blockers,
      };
    });
}

// ---- Error classification --------------------------------------------------------------

export type ErrorClass =
  | 'RECIPE_MISSING'
  | 'SNAPSHOT_MISSING'
  | 'SOURCE_UNAVAILABLE'
  | 'INTEGRITY'
  | 'BUSY'
  | 'SESSION'
  | 'UNVERIFIED'
  | 'CHANGED'
  | 'UNSUPPORTED'
  | 'PLACEMENT_INVALID'
  | 'NOT_READY'
  | 'RENDER_FAILED'
  | 'GENERIC';

const CLASS_BY_CODE: Readonly<Record<string, ErrorClass>> = {
  SAMPLING_RECIPE_MISSING: 'RECIPE_MISSING',
  SAMPLING_RECIPE_NOT_READY: 'RECIPE_MISSING',
  HISTORICAL_SNAPSHOT_MISSING: 'SNAPSHOT_MISSING',
  SOURCE_VERSION_GONE: 'SOURCE_UNAVAILABLE',
  SOURCE_RECORD_MISMATCH: 'SOURCE_UNAVAILABLE',
  ASSET_BYTES_UNAVAILABLE: 'SOURCE_UNAVAILABLE',
  HAIRUIBO_ASSET_E_0011: 'SOURCE_UNAVAILABLE',
  HISTORICAL_INTEGRITY_FAILED: 'INTEGRITY',
  HISTORICAL_IDENTITY_MISMATCH: 'INTEGRITY',
  HAIRUIBO_ASSET_E_0004: 'INTEGRITY',
  HAIRUIBO_ASSET_E_0091: 'BUSY',
  HAIRUIBO_ASSET_E_0090: 'SESSION',
  ASSET_VERSION_BYTES_SESSION_EXPIRED: 'SESSION',
  PROJECT_SESSION_MISMATCH: 'SESSION',
  SESSION_UNREADABLE: 'UNVERIFIED',
  HAIRUIBO_PROJECT_E_0014: 'SESSION',
  CURRENT_VERSION_CHANGED: 'CHANGED',
  MAP_TERRAIN_MISMATCH: 'CHANGED',
  TERRAIN_VERSION_MISSING: 'CHANGED',
  HAIRUIBO_WORLDMAP_E_0900: 'CHANGED',
  HAIRUIBO_WORLDMAP_E_1613: 'CHANGED',
  PLACEMENT_INVALID: 'PLACEMENT_INVALID',
  HISTORICAL_NOT_READY: 'NOT_READY',
  TERRAIN_RENDER_FAILED: 'RENDER_FAILED',
  MODEL_SOURCE_UNSUPPORTED: 'UNSUPPORTED',
};

export function classifyError(code: string): ErrorClass {
  const known = CLASS_BY_CODE[code];
  if (known) return known;
  // The sealed decoder/recipe report unsupported inputs as PNG_* / RECIPE_* codes.
  if (/^(PNG_|RECIPE_)/.test(code)) return 'UNSUPPORTED';
  return 'GENERIC';
}

const ERROR_TEXT: Readonly<Record<ErrorClass, string>> = {
  RECIPE_MISSING: '此版本没有记录采样配方，无法还原三维形状',
  SNAPSHOT_MISSING: '此版本没有记录摆放信息，无法还原其历史位置',
  SOURCE_UNAVAILABLE: '此版本的来源文件不可用',
  INTEGRITY: '此版本的记录未通过完整性校验',
  BUSY: '读取繁忙，请稍后重试',
  SESSION: '项目会话已失效，请重新打开项目',
  UNVERIFIED: '正在确认项目会话…',
  CHANGED: '地形或版本已发生变化，请刷新后重试',
  UNSUPPORTED: '此地形来源暂不支持三维预览',
  PLACEMENT_INVALID: '地形摆放记录无效，无法显示',
  NOT_READY: '此版本的历史记录不完整，无法还原',
  RENDER_FAILED: '地形渲染失败',
  GENERIC: '地形不可渲染',
};

export const TEXT = {
  noProject: '未打开项目',
  sessionInvalid: '项目会话已失效，请重新打开项目',
  loading: '正在读取地形…',
  noTerrain: '此地图尚未绑定地形',
  apiUnavailable: '应用接口不可用，无法使用三维预览',
  webglUnavailable: '当前环境无法使用三维显示',
  contextLost: '图形上下文丢失，正在恢复…',
  rendererFailed: '三维显示出现故障，请重新创建',
  stale: '已过期 · 显示的是上一次成功的结果',
  sessionUnverifiable: '无法确认项目会话',
  contextNotRestored: '图形上下文未能恢复',
  recreateExhausted: '请返回 2D 地图后重新进入',
  previewUnavailable: '三维预览不可用',
  sessionUnverified: '正在确认项目会话…',
  previewOnly: '仅预览，不改变当前版本',
} as const;

// ---- View model ------------------------------------------------------------------------

export type BannerAction = 'retry' | 'recreate';
/** The content of the reserved one-line status strip (the strip itself is always present). */
export interface PreviewBanner {
  readonly id: string;
  readonly tone: 'info' | 'warning' | 'error';
  readonly text: string;
  /** Long content (blocker lists, safe codes) shown in an overlay popover, never inline. */
  readonly details: readonly string[];
  readonly actions: readonly BannerAction[];
}
export type OverlayId = 'loading' | 'context-lost' | 'unavailable' | 'empty';
export interface PreviewView {
  readonly banner: PreviewBanner | null;
  /** Centered text over the canvas region; it never changes the region's size. */
  readonly overlay: { readonly id: OverlayId; readonly text: string } | null;
  readonly staleTag: string | null;
  readonly canFocus: boolean;
  readonly canReset: boolean;
  readonly selectorDisabled: boolean;
}

const SAFE_CODE = /^[A-Z][A-Z0-9_]{2,63}$/;

function alive(state: HostSnapshot['rendererState']): boolean {
  return state === 'running' || state === 'paused';
}

/** Pure mapping snapshot -> what is shown. No raw exceptions, paths or database details. */
export function describePreview(s: HostSnapshot): PreviewView {
  const rendererUsable = alive(s.rendererState) && s.rendererFailure === null;
  const base = {
    canFocus: rendererUsable && s.hasTerrain && s.status !== 'gate',
    canReset: rendererUsable,
    selectorDisabled:
      s.rendererFailure !== null || s.status === 'gate' || s.status === 'no-terrain',
  };
  const staleTag = s.stale && s.hasTerrain ? TEXT.stale : null;
  // Recreate is offered only while the approved per-mount budget lasts.
  const recreate: readonly BannerAction[] = s.recreationsLeft > 0 ? ['recreate'] : [];
  const exhausted =
    s.recreationsLeft <= 0
      ? banner('RECREATE_EXHAUSTED', 'error', TEXT.recreateExhausted, [], [])
      : null;

  if (s.rendererFailure === 'WEBGL_UNAVAILABLE')
    return {
      ...base,
      banner:
        exhausted ?? banner('WEBGL_UNAVAILABLE', 'error', TEXT.webglUnavailable, [], recreate),
      overlay: null,
      staleTag: null,
    };
  if (s.rendererFailure === 'RENDERER_FAILED')
    return {
      ...base,
      banner: exhausted ?? banner('RENDERER_FAILED', 'error', TEXT.rendererFailed, [], recreate),
      overlay: null,
      staleTag: null,
    };
  if (s.status === 'gate')
    return {
      ...base,
      banner: banner(
        s.gate === 'NO_PROJECT'
          ? 'NO_PROJECT'
          : s.gate === 'UNVERIFIABLE'
            ? 'SESSION_UNVERIFIABLE'
            : 'SESSION_INVALID',
        'error',
        s.gate === 'NO_PROJECT'
          ? TEXT.noProject
          : s.gate === 'UNVERIFIABLE'
            ? TEXT.sessionUnverifiable
            : TEXT.sessionInvalid,
        [],
        ['retry'],
      ),
      overlay: { id: 'unavailable', text: TEXT.previewUnavailable },
      staleTag: null,
    };
  if (s.rendererState === 'context-lost')
    return {
      ...base,
      banner: s.contextTimedOut
        ? (exhausted ??
          banner('CONTEXT_NOT_RESTORED', 'error', TEXT.contextNotRestored, [], recreate))
        : null,
      overlay: { id: 'context-lost', text: TEXT.contextLost },
      staleTag,
    };
  if (s.status === 'starting' || s.status === 'loading')
    return {
      ...base,
      banner: banner('LOADING', 'info', TEXT.loading, [], []),
      // with a picture on screen only the strip speaks; the canvas region stays untouched
      overlay: s.hasTerrain ? null : { id: 'loading', text: TEXT.loading },
      staleTag,
    };
  if (s.status === 'no-terrain')
    return {
      ...base,
      banner: banner('NO_TERRAIN', 'info', TEXT.noTerrain, [], []),
      overlay: { id: 'empty', text: TEXT.noTerrain },
      staleTag: null,
    };
  if (s.status === 'failed') {
    const code = s.errorCode ?? '';
    const cls = classifyError(code);
    const details = [...s.requestedBlockers];
    if (cls === 'GENERIC' && SAFE_CODE.test(code)) details.push(`代码：${code}`);
    return {
      ...base,
      banner: banner(
        cls,
        cls === 'UNSUPPORTED'
          ? 'info'
          : cls === 'BUSY' || cls === 'CHANGED' || cls === 'UNVERIFIED'
            ? 'warning'
            : 'error',
        ERROR_TEXT[cls],
        details,
        cls === 'BUSY' ||
          cls === 'CHANGED' ||
          cls === 'UNVERIFIED' ||
          cls === 'GENERIC' ||
          cls === 'RENDER_FAILED'
          ? ['retry']
          : [],
      ),
      overlay: null,
      staleTag,
    };
  }
  if (s.sessionUnverified)
    return {
      ...base,
      banner: banner('SESSION_UNVERIFIED', 'warning', TEXT.sessionUnverified, [], ['retry']),
      overlay: null,
      staleTag,
    };
  return { ...base, banner: null, overlay: null, staleTag };
}

function banner(
  id: string,
  tone: PreviewBanner['tone'],
  text: string,
  details: readonly string[],
  actions: readonly BannerAction[],
): PreviewBanner {
  return { id, tone, text, details, actions };
}
