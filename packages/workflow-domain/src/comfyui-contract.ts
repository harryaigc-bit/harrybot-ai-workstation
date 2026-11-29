/**
 * M12 ComfyUI mirror and import-bridge contracts.
 *
 * Ownership: ComfyUI keeps its own graph, tabs, queue, history and login state. The workstation
 * only holds a session-scoped endpoint, the mirror/overlay view geometry and per-import outcomes.
 * Nothing here is persisted.
 */
import { WorkflowContractError } from './validation';

export type ComfyEndpointSource = 'ENVIRONMENT' | 'SESSION';
export interface ComfyEndpoint {
  /** `scheme://host[:port]` used for origin checks. */
  origin: string;
  /** Normalized base URL ending in `/`; never contains credentials, query or fragment. */
  baseUrl: string;
  /** Short form for display (host + path), never containing secrets. */
  display: string;
}

export type ComfyConnectionStatus =
  'UNCONFIGURED' | 'CONNECTING' | 'CONNECTED' | 'UNREACHABLE' | 'ACCESS_DENIED';
export interface ComfyConnectionView {
  status: ComfyConnectionStatus;
  /** Display form of the configured endpoint, or null when unconfigured. */
  endpoint: string | null;
  source: ComfyEndpointSource | null;
  /** Increments on every endpoint or load-cycle change; stale imports compare it. */
  revision: number;
  /** True only after the real ComfyUI frontend app object was detected in the mirror page. */
  frontendReady: boolean;
  /** `window.__COMFYUI_FRONTEND_VERSION__` reported by the page, when available. */
  frontendVersion: string | null;
  /** Chinese explanation for the card, or null when connected. */
  message: string | null;
}

export interface ComfyRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type ComfyImportKind = 'JSON' | 'PACKAGE';
export type ComfyImportStep = 'PREPARING' | 'VERIFYING' | 'UPLOADING' | 'LOADING';
export type ComfyImportFailureCode =
  | 'NOT_CONNECTED'
  | 'IMPORT_BUSY'
  | 'FILE_UNREADABLE'
  | 'INVALID_JSON'
  | 'NOT_COMFYUI'
  | 'API_FORMAT_UNSUPPORTED'
  | 'UNSAFE_CONTENT'
  | 'MANIFEST_MISSING'
  | 'PACKAGE_INTEGRITY'
  | 'PACKAGE_UNSUPPORTED'
  | 'MEDIA_MISSING'
  | 'NODES_MISSING'
  | 'UPLOAD_FAILED'
  | 'TARGET_CHANGED'
  | 'TARGET_LOAD_UNSUPPORTED'
  | 'MULTI_OPEN_UNSUPPORTED'
  | 'TARGET_LOAD_FAILED'
  | 'CANCELLED';
export type ComfyImportStatus = 'CANCELLED' | 'SUCCEEDED' | 'PARTIAL' | 'FAILED';
export interface ComfyImportUnitResult {
  /** Zero-based source order (package `segments.json` order, or 0 for a single JSON). */
  order: number;
  /** Chinese display label; never a workstation absolute path. */
  label: string;
  generationSegmentId: string | null;
  /** OPENED only after read-back from the real ComfyUI frontend confirms the graph. */
  state: 'OPENED' | 'FAILED' | 'NOT_ATTEMPTED';
  failureCode: ComfyImportFailureCode | null;
  message: string | null;
  /** Non-blocking Chinese warning for an opened graph (for example missing node types). */
  warning?: string | null;
}
export interface ComfyImportOutcome {
  kind: ComfyImportKind;
  status: ComfyImportStatus;
  failureCode: ComfyImportFailureCode | null;
  message: string;
  detail: string | null;
  units: ComfyImportUnitResult[];
  openedCount: number;
  failedCount: number;
}
export interface ComfyImportProgress {
  kind: ComfyImportKind;
  step: ComfyImportStep;
  /** One-based step number for the progress pill. */
  stepNumber: number;
  stepCount: number;
}

export const COMFY_CONNECTION_MESSAGES: Record<
  Exclude<ComfyConnectionStatus, 'CONNECTED'>,
  string
> = {
  UNCONFIGURED: '尚未配置 ComfyUI',
  CONNECTING: '正在连接 ComfyUI…',
  UNREACHABLE: '无法连接到 ComfyUI',
  ACCESS_DENIED: 'ComfyUI 拒绝了访问',
};

export const COMFY_IMPORT_MESSAGES: Record<ComfyImportFailureCode, string> = {
  NOT_CONNECTED: '未连接 ComfyUI，暂时无法导入',
  IMPORT_BUSY: '正在导入，请稍候',
  FILE_UNREADABLE: '无法读取所选文件。',
  INVALID_JSON: '工作流文件无效，请检查 JSON 格式。',
  NOT_COMFYUI: '文件不是 ComfyUI 工作流。',
  API_FORMAT_UNSUPPORTED:
    '该文件是 ComfyUI 接口格式（API）工作流，暂不支持在 ComfyUI 界面中直接打开。',
  UNSAFE_CONTENT: '工作流包含危险字段或凭据，请移除后再导入。',
  MANIFEST_MISSING: '所选文件夹中没有 manifest.json，不是完整的工作流包。',
  PACKAGE_INTEGRITY: '工作流包文件缺失、已被修改或校验信息无效，无法导入。',
  PACKAGE_UNSUPPORTED:
    '该工作流包的格式或生成模式暂不支持导入（当前仅支持 MiniMax H3 文生视频、图生视频界面格式）。',
  MEDIA_MISSING: '缺少必需参考素材，无法导入。',
  NODES_MISSING: '当前 ComfyUI 缺少工作流所需的节点，未打开任何工作流。',
  UPLOAD_FAILED: '素材上传到 ComfyUI 失败，未打开任何工作流。',
  TARGET_CHANGED: 'ComfyUI 连接已变化，本次导入已停止。',
  TARGET_LOAD_UNSUPPORTED: '当前 ComfyUI 版本无法可靠地加载工作流，已停止导入。',
  MULTI_OPEN_UNSUPPORTED: '当前 ComfyUI 版本不能可靠地同时打开多个工作流，已停止导入。',
  TARGET_LOAD_FAILED: '当前 ComfyUI 实例无法加载该工作流。',
  CANCELLED: '导入已取消。',
};

export const COMFY_IMPORT_STEPS: Record<ComfyImportKind, ComfyImportStep[]> = {
  JSON: ['PREPARING', 'VERIFYING', 'LOADING'],
  PACKAGE: ['PREPARING', 'VERIFYING', 'UPLOADING', 'LOADING'],
};

function endpointError(message: string): never {
  throw new WorkflowContractError('COMFY_ENDPOINT', message);
}

function isPrivateHost(hostname: string): boolean {
  const host = hostname.replace(/^\[|\]$/gu, '').toLowerCase();
  if (host === 'localhost' || host.endsWith('.localhost') || host === '::1') return true;
  const octets = host.split('.').map(Number);
  if (octets.length !== 4 || octets.some((octet) => !Number.isInteger(octet) || octet > 255))
    return false;
  const [first, second] = octets as [number, number, number, number];
  return (
    first === 127 ||
    first === 10 ||
    (first === 172 && second >= 16 && second <= 31) ||
    (first === 192 && second === 168) ||
    (first === 169 && second === 254)
  );
}

/**
 * Normalize a user- or environment-supplied ComfyUI address.
 * Plain http is accepted only for loopback and private-network hosts.
 */
export function normalizeComfyEndpoint(raw: string): ComfyEndpoint {
  if (typeof raw !== 'string' || !raw.trim()) endpointError('请输入 ComfyUI 地址。');
  const text = raw.trim();
  if (
    text.length > 2048 ||
    /\s/u.test(text) ||
    Array.from(text).some(
      (character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127,
    )
  )
    endpointError('ComfyUI 地址格式无效。');
  let url: InstanceType<typeof globalThis.URL>;
  try {
    url = new globalThis.URL(/^[a-z][a-z\d+.-]*:\/\//iu.test(text) ? text : `http://${text}`);
  } catch {
    endpointError('ComfyUI 地址格式无效。');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:')
    endpointError('仅支持 http 或 https 开头的 ComfyUI 地址。');
  if (url.username || url.password) endpointError('ComfyUI 地址中不能包含用户名或密码。');
  if (url.search || url.hash || text.includes('?') || text.includes('#'))
    endpointError('ComfyUI 地址中不能包含查询参数或片段。');
  if (!url.hostname) endpointError('ComfyUI 地址格式无效。');
  if (url.protocol === 'http:' && !isPrivateHost(url.hostname))
    endpointError('公网 ComfyUI 地址必须使用 https。');
  const pathname = url.pathname.endsWith('/') ? url.pathname : `${url.pathname}/`;
  return {
    origin: url.origin,
    baseUrl: `${url.origin}${pathname}`,
    display: `${url.host}${pathname === '/' ? '' : pathname}`,
  };
}

/** Endpoint from the documented `HAIRUIBO_COMFYUI_HOST` / `HAIRUIBO_COMFYUI_PORT` convention. */
export function comfyEndpointFromEnvironment(
  host: string | undefined,
  port: string | undefined,
): ComfyEndpoint | null {
  if (!host?.trim() || !port?.trim()) return null;
  if (!/^\d{1,5}$/u.test(port.trim()) || Number(port) < 1 || Number(port) > 65535)
    endpointError('ComfyUI 端口无效。');
  const trimmedHost = host.trim();
  const formattedHost =
    trimmedHost.includes(':') && !trimmedHost.startsWith('[') ? `[${trimmedHost}]` : trimmedHost;
  return normalizeComfyEndpoint(`http://${formattedHost}:${port.trim()}`);
}

/** True only for http(s) URLs on exactly the endpoint origin. */
export function isComfyOriginUrl(endpoint: ComfyEndpoint, candidate: string): boolean {
  try {
    const url = new globalThis.URL(candidate);
    return (
      (url.protocol === 'http:' || url.protocol === 'https:') && url.origin === endpoint.origin
    );
  } catch {
    return false;
  }
}

/** Build a truthful outcome. SUCCEEDED requires every unit to be read-back confirmed. */
export function summarizeComfyImport(
  kind: ComfyImportKind,
  units: ComfyImportUnitResult[],
  failure: { code: ComfyImportFailureCode; detail?: string } | null = null,
): ComfyImportOutcome {
  const ordered = [...units].sort((left, right) => left.order - right.order);
  const openedCount = ordered.filter((unit) => unit.state === 'OPENED').length;
  const failedCount = ordered.length - openedCount;
  const base = { kind, units: ordered, openedCount, failedCount };
  if (failure?.code === 'CANCELLED')
    return {
      ...base,
      status: 'CANCELLED',
      failureCode: 'CANCELLED',
      message: COMFY_IMPORT_MESSAGES.CANCELLED,
      detail: openedCount ? `已打开 ${openedCount} 个，未完成 ${failedCount} 个` : null,
    };
  if (openedCount > 0 && failedCount > 0)
    return {
      ...base,
      status: 'PARTIAL',
      failureCode: failure?.code ?? null,
      message: '部分工作流未成功打开，请查看失败原因。',
      detail: `已打开 ${openedCount} 个，失败 ${failedCount} 个`,
    };
  if (ordered.length > 0 && failedCount === 0)
    return {
      ...base,
      status: 'SUCCEEDED',
      failureCode: null,
      message: `导入成功 · 已在 ComfyUI 中打开 ${openedCount} 个工作流，请在 ComfyUI 的工作流标签中切换。`,
      detail:
        ordered
          .map((unit) => unit.warning)
          .filter((warning): warning is string => !!warning)
          .join('；') || null,
    };
  const code =
    failure?.code ?? ordered.find((unit) => unit.failureCode)?.failureCode ?? 'TARGET_LOAD_FAILED';
  return {
    ...base,
    status: 'FAILED',
    failureCode: code,
    message: COMFY_IMPORT_MESSAGES[code],
    detail: failure?.detail ?? null,
  };
}

/** Clamp a rectangle inside bounds with a safety margin; it never grows beyond the bounds. */
export function clampComfyRect(rect: ComfyRect, bounds: ComfyRect, margin = 16): ComfyRect {
  const values = [
    rect.x,
    rect.y,
    rect.width,
    rect.height,
    bounds.x,
    bounds.y,
    bounds.width,
    bounds.height,
  ];
  if (values.some((value) => !Number.isFinite(value)) || rect.width < 0 || rect.height < 0)
    throw new WorkflowContractError('COMFY_GEOMETRY', '界面尺寸无效。');
  const inset = Math.max(0, Math.min(margin, bounds.width / 2, bounds.height / 2));
  const width = Math.min(rect.width, Math.max(0, bounds.width - inset * 2));
  const height = Math.min(rect.height, Math.max(0, bounds.height - inset * 2));
  const minX = bounds.x + inset;
  const minY = bounds.y + inset;
  const maxX = bounds.x + bounds.width - inset - width;
  const maxY = bounds.y + bounds.height - inset - height;
  return {
    x: Math.round(Math.min(Math.max(rect.x, minX), maxX)),
    y: Math.round(Math.min(Math.max(rect.y, minY), maxY)),
    width: Math.round(width),
    height: Math.round(height),
  };
}

/**
 * Place a popup next to the ball: above when there is room, otherwise below; right-aligned when
 * the ball is in the right half. The result is clamped inside bounds.
 */
export function placeComfyPopup(
  ball: ComfyRect,
  popup: { width: number; height: number },
  bounds: ComfyRect,
  margin = 16,
  gap = 8,
): ComfyRect & { placement: 'ABOVE' | 'BELOW'; align: 'LEFT' | 'RIGHT' } {
  const placement = ball.y - gap - popup.height >= bounds.y + margin ? 'ABOVE' : 'BELOW';
  const align = ball.x + ball.width / 2 > bounds.x + bounds.width / 2 ? 'RIGHT' : 'LEFT';
  const rect = clampComfyRect(
    {
      x: align === 'RIGHT' ? ball.x + ball.width - popup.width : ball.x,
      y: placement === 'ABOVE' ? ball.y - gap - popup.height : ball.y + ball.height + gap,
      width: popup.width,
      height: popup.height,
    },
    bounds,
    margin,
  );
  return { ...rect, placement, align };
}
