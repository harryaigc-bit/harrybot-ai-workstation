/**
 * Renderer-safe IPC rejection transport for the legacy `ipcMain.handle` modules
 * (Project, Story, Character, Database Entry / Location, Asset) — Pre-M14 G-01.
 *
 * Why this exists: Electron only carries the STRING form of a rejected handler
 * across `ipcRenderer.invoke` ("Error invoking remote method '<ch>': <err>"). The
 * legacy handlers threw the plain object produced by `serializeIpcError`, so the
 * Renderer received "[object Object]" and lost the code, the message and the context.
 *
 * `toIpcRejection` turns any caught value into an `IpcRejectionError` whose message
 * is a JSON payload `{ code, message, context? }`:
 * - `code`    — the original business code (HairuiboError identity is preserved);
 *               non-domain failures use the IPC boundary codes below.
 * - `message` — Simplified Chinese, for display. Existing Chinese messages are kept;
 *               English developer messages are replaced by a code-derived message.
 * - `context` — bounded diagnostic context: primitives only, no paths, SQL, stacks
 *               or secrets.
 * Raw SQLite / filesystem messages and stack traces never cross the boundary.
 *
 * `decodeIpcError` is the Renderer counterpart: it recovers the payload from the
 * Electron error string (or from an in-process object in tests) and always yields a
 * displayable Chinese message.
 *
 * `serializeIpcError` (M09–M13 `{ ok:false, error }` envelopes) is intentionally left
 * unchanged.
 */
import { ALL_ERROR_CODES, HairuiboError } from '@hairuibo/error-codes';

/** Codes owned by the IPC boundary itself (not domain codes). */
export const IPC_BOUNDARY_ERROR_CODES = {
  /** Any non-domain failure (internal exception, non-Error throw). */
  UNKNOWN: 'UNKNOWN_ERROR',
  /** The request argument is missing or is not an object. */
  REQUEST_INVALID: 'IPC_REQUEST_INVALID',
} as const;

/** Structured, renderer-safe error payload carried by an IPC rejection. */
export interface IpcErrorPayload {
  readonly code: string;
  readonly message: string;
  readonly context?: Readonly<Record<string, IpcContextValue>>;
}

/** A context value allowed across the boundary. */
export type IpcContextValue = string | number | boolean | null | readonly (string | number)[];

const GENERIC_MESSAGE = '操作失败，请稍后重试';
const INVALID_REQUEST_MESSAGE = '请求参数无效';
const READ_ONLY_MESSAGE = '当前项目以只读方式打开，不能修改';

/**
 * The Error thrown from a legacy handler. Its `message` is the JSON payload, which
 * is the only part Electron transports; `code` / `context` mirror it for in-process
 * callers and tests. The original value is kept as `cause` in the Main process only.
 */
export class IpcRejectionError extends Error {
  readonly code: string;
  readonly context?: Readonly<Record<string, IpcContextValue>>;
  /** Chinese display message (the same text as inside the JSON payload). */
  readonly userMessage: string;

  constructor(payload: IpcErrorPayload, cause?: unknown) {
    super(JSON.stringify(payload), cause === undefined ? undefined : { cause });
    this.name = 'IpcRejectionError';
    this.code = payload.code;
    this.userMessage = payload.message;
    if (payload.context !== undefined) this.context = payload.context;
  }

  /** The structured payload (what the Renderer decodes). */
  get payload(): IpcErrorPayload {
    return {
      code: this.code,
      message: this.userMessage,
      ...(this.context !== undefined ? { context: this.context } : {}),
    };
  }
}

// ---- Main side ------------------------------------------------------------

/**
 * Convert any value caught in a legacy IPC handler into a renderer-safe rejection.
 * Idempotent: an `IpcRejectionError` is returned unchanged.
 */
export function toIpcRejection(error: unknown): IpcRejectionError {
  if (error instanceof IpcRejectionError) return error;
  return new IpcRejectionError(normalizeIpcError(error), error);
}

/** Rejection for a request argument that is missing or not an object. */
/**
 * Pre-M14 G-01c. The M09 Prompt and M10 Portfolio handlers reject with the plain object made by
 * `serializeIpcError`, whose English `message` is pinned by sealed tests. Electron only carries the
 * `toString()` of a rejected value to the Renderer, so that object arrived as "[object Object]".
 * This keeps the object (same fields, same enumerable keys, same English `message`) and adds a
 * NON-enumerable `toString()` that returns the same JSON payload an `IpcRejectionError` carries
 * (code, Chinese message from the registered code, bounded context), which `decodeIpcError`
 * reads in the Renderer.
 */
export function withRejectionTransport<T extends object>(envelope: T): T {
  const text = JSON.stringify(normalizeIpcError(envelope));
  Object.defineProperty(envelope, 'toString', {
    value: (): string => text,
    enumerable: false,
    configurable: true,
    writable: true,
  });
  return envelope;
}

export function invalidIpcRequest(channel: string): IpcRejectionError {
  return new IpcRejectionError({
    code: IPC_BOUNDARY_ERROR_CODES.REQUEST_INVALID,
    message: INVALID_REQUEST_MESSAGE,
    context: { channel: boundString(channel) ?? '' },
  });
}

/** Normalize an unknown caught value into a renderer-safe payload. */
export function normalizeIpcError(error: unknown): IpcErrorPayload {
  if (error instanceof HairuiboError) {
    return withContext(
      error.code,
      localizeIpcErrorMessage(error.code, error.message),
      sanitizeIpcErrorContext(error.context),
    );
  }
  const sqlite = sqliteCodeOf(error);
  if (sqlite !== null) return mapSqliteError(sqlite);
  if (error instanceof Error) {
    return { code: IPC_BOUNDARY_ERROR_CODES.UNKNOWN, message: GENERIC_MESSAGE };
  }
  // An already-structured error object (e.g. a serialized error re-thrown).
  if (isRecord(error) && typeof error['code'] === 'string') {
    const code = isSafeCode(error['code']) ? error['code'] : IPC_BOUNDARY_ERROR_CODES.UNKNOWN;
    const message = typeof error['message'] === 'string' ? error['message'] : undefined;
    return withContext(
      code,
      localizeIpcErrorMessage(code, message),
      sanitizeIpcErrorContext(error['context']),
    );
  }
  return { code: IPC_BOUNDARY_ERROR_CODES.UNKNOWN, message: GENERIC_MESSAGE };
}

function withContext(
  code: string,
  message: string,
  context: Readonly<Record<string, IpcContextValue>> | undefined,
): IpcErrorPayload {
  return context === undefined ? { code, message } : { code, message, context };
}

function sqliteCodeOf(error: unknown): string | null {
  if (!isRecord(error)) return null;
  const code = error['code'];
  return typeof code === 'string' && code.startsWith('SQLITE_') ? code : null;
}

function mapSqliteError(sqliteCode: string): IpcErrorPayload {
  const db = ALL_ERROR_CODES;
  if (sqliteCode.startsWith('SQLITE_READONLY')) {
    return { code: db.PROJECT_PATH_NOT_WRITABLE, message: READ_ONLY_MESSAGE };
  }
  if (sqliteCode === 'SQLITE_CONSTRAINT_UNIQUE' || sqliteCode === 'SQLITE_CONSTRAINT_PRIMARYKEY') {
    return { code: db.RECORD_ALREADY_EXISTS, message: '数据已存在，不能重复创建' };
  }
  if (sqliteCode === 'SQLITE_CONSTRAINT_FOREIGNKEY') {
    return { code: db.INVALID_QUERY_PARAMS, message: '引用的数据不存在或不属于当前项目' };
  }
  if (sqliteCode.startsWith('SQLITE_CONSTRAINT')) {
    return { code: db.INVALID_QUERY_PARAMS, message: '提交的数据不完整或不符合要求' };
  }
  if (sqliteCode.startsWith('SQLITE_BUSY') || sqliteCode.startsWith('SQLITE_LOCKED')) {
    return { code: db.TRANSACTION_TIMEOUT, message: '数据库正忙，请稍后重试' };
  }
  if (sqliteCode.startsWith('SQLITE_CORRUPT') || sqliteCode === 'SQLITE_NOTADB') {
    return { code: db.PROJECT_DB_CORRUPT, message: '项目数据库已损坏，无法完成操作' };
  }
  return { code: db.TRANSACTION_FAILED, message: '数据库操作失败，请稍后重试' };
}

// ---- Context sanitization ------------------------------------------------

const MAX_CONTEXT_KEYS = 12;
const MAX_STRING_LENGTH = 120;
const MAX_ARRAY_ITEMS = 10;
const SAFE_KEY = /^[A-Za-z][A-Za-z0-9_]{0,47}$/;
const SENSITIVE_KEY =
  /(path|dir|root|file|stack|sql|query|table|column|constraint|secret|token|password|credential|apikey|cause|errors?$)/i;
const PATH_LIKE = /[A-Za-z]:[\\/]|^\\\\|^\/|file:\/\/|\\/i;

/**
 * Keep only bounded primitive diagnostics: safe keys, short single-line strings that
 * do not look like filesystem paths, finite numbers, booleans, null, and short
 * arrays of such strings / numbers. Returns undefined when nothing survives.
 */
export function sanitizeIpcErrorContext(
  context: unknown,
): Readonly<Record<string, IpcContextValue>> | undefined {
  if (!isRecord(context)) return undefined;
  const out: Record<string, IpcContextValue> = {};
  let kept = 0;
  for (const [key, value] of Object.entries(context)) {
    if (kept >= MAX_CONTEXT_KEYS) break;
    if (!SAFE_KEY.test(key) || SENSITIVE_KEY.test(key)) continue;
    const safe = sanitizeValue(value);
    if (safe === undefined) continue;
    out[key] = safe;
    kept += 1;
  }
  return kept === 0 ? undefined : out;
}

function sanitizeValue(value: unknown): IpcContextValue | undefined {
  if (value === null || typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  if (typeof value === 'string') return boundString(value);
  if (Array.isArray(value)) {
    const items: (string | number)[] = [];
    for (const item of value.slice(0, MAX_ARRAY_ITEMS)) {
      if (typeof item === 'number' && Number.isFinite(item)) items.push(item);
      else if (typeof item === 'string') {
        const s = boundString(item);
        if (s !== undefined) items.push(s);
      }
    }
    return items.length > 0 ? items : undefined;
  }
  return undefined;
}

function boundString(value: string): string | undefined {
  if (value.length > MAX_STRING_LENGTH || /[\r\n]/.test(value) || PATH_LIKE.test(value)) {
    return undefined;
  }
  return value;
}

// ---- Chinese messages ----------------------------------------------------

const HAS_CJK = /[一-鿿]/;
const PATH_IN_TEXT =
  /(?:(?<![A-Za-z])[A-Za-z]:[\\/](?!\/)|\\\\)(?:[^\s/\\:"'<>|,，。；：）()[\]\r\n]+(?: [^\s/\\:"'<>|,，。；：）()[\]\r\n]+)*[\\/])*[^\s/\\"'<>|,，。；：）()[\]\r\n]*|(?<![:/\w.])\/(?:[^\s/\\:"'<>|,，。；：）()[\]\r\n]+(?: [^\s/\\:"'<>|,，。；：）()[\]\r\n]+)*\/)+[^\s/\\"'<>|,，。；：）()[\]\r\n]*/g;
const READ_ONLY_TEXT = /readonly database|read-only|read only/i;
const MAX_MESSAGE_LENGTH = 200;

let codeToName: Map<string, string> | null = null;
function nameOfCode(code: string): string | undefined {
  if (codeToName === null) {
    codeToName = new Map();
    for (const [name, value] of Object.entries(ALL_ERROR_CODES)) {
      if (!codeToName.has(value)) codeToName.set(value, name);
    }
  }
  return codeToName.get(code);
}

/**
 * The Chinese display message for an error code. A message that is already Chinese
 * is kept (with any filesystem path redacted); otherwise the message is derived
 * from the code.
 */
export function localizeIpcErrorMessage(code: string, originalMessage?: string): string {
  if (originalMessage !== undefined && HAS_CJK.test(originalMessage)) {
    const cleaned = originalMessage.replace(PATH_IN_TEXT, '[路径]').replace(/[\r\n]+/g, ' ');
    return cleaned.length > MAX_MESSAGE_LENGTH ? cleaned.slice(0, MAX_MESSAGE_LENGTH) : cleaned;
  }
  if (originalMessage !== undefined && READ_ONLY_TEXT.test(originalMessage)) {
    return READ_ONLY_MESSAGE;
  }
  if (code === IPC_BOUNDARY_ERROR_CODES.REQUEST_INVALID) return INVALID_REQUEST_MESSAGE;
  const name = nameOfCode(code);
  if (name === undefined) return GENERIC_MESSAGE;
  const override = MESSAGE_OVERRIDES[name];
  if (override !== undefined) return override;
  return derivedMessage(name, code) ?? `${domainLabel(code)}操作失败，请稍后重试`;
}

/** Hand-written messages for codes where the derived wording would be unclear. */
const MESSAGE_OVERRIDES: Readonly<Record<string, string>> = {
  FACS_CANONICAL_DOWNGRADE_REFUSED: 'FACS 标准数据不能回退到较旧的版本',
  KNOWLEDGE_PACK_NOT_FOUND: '没有找到 FACS 知识包',
  KNOWLEDGE_PACK_MANIFEST_INVALID: 'FACS 知识包的清单无效',
  KNOWLEDGE_PACK_FORMAT_UNSUPPORTED: '不支持这种格式的 FACS 知识包',
  KNOWLEDGE_PACK_SCHEMA_UNSUPPORTED: '不支持这个版本的 FACS 知识包结构',
  KNOWLEDGE_PACK_CONTENT_INCOMPATIBLE: 'FACS 知识包的内容与当前程序不兼容',
  KNOWLEDGE_PACK_HASH_MISMATCH: 'FACS 知识包的校验值不匹配，文件可能已损坏',
  KNOWLEDGE_PACK_SCHEMA_VALIDATION_FAILED: 'FACS 知识包的内容未通过结构校验',
  KNOWLEDGE_PACK_REQUIRED_MODULE_MISSING: 'FACS 知识包缺少必需的模块',
  KNOWLEDGE_PACK_SOURCE_IDENTITY_MISMATCH: 'FACS 知识包的来源信息不匹配',
  KNOWLEDGE_PACK_POLICY_VIOLATION: 'FACS 知识包不符合使用规则，已拒绝加载',
  KNOWLEDGE_PACK_FILE_ACCESS_DENIED: 'FACS 知识包文件无法访问',
  KNOWLEDGE_ITEM_NOT_FOUND: '没有找到这条 FACS 知识',
  KNOWLEDGE_DOMAIN_UNAVAILABLE: '这一类 FACS 知识当前不可用',
  KNOWLEDGE_INVALID_QUERY: 'FACS 知识查询不符合要求',
  KNOWLEDGE_REPOSITORY_NOT_READY: 'FACS 知识库尚未就绪，请稍后重试',
  KNOWLEDGE_BUILTIN_READONLY: '系统内置的 FACS 知识不能修改',
  KNOWLEDGE_INTERNAL_ERROR: 'FACS 知识服务出现内部错误，请稍后重试',
  LIBRARY_CATEGORY_DEPTH_EXCEEDED: '分类最多三级',
  LIBRARY_CATEGORY_PROTECTED: '系统分类不能修改',
  LIBRARY_ENTRY_DEDICATED: '该资料库的条目请在专用页面中管理',
  LIBRARY_ENTRY_PROTECTED: '官方条目不能修改或删除',
  STORY_PROFILE_METADATA_UNREADABLE: '扩展资料的格式无法识别，未作任何修改',
  STORY_PROFILE_INVALID: '故事资料不符合要求',
  CAST_MEMBER_NOT_FOUND: '故事人物不存在',
  CAST_MEMBER_EXISTS: '该人物已在故事中',
  WORK_CATEGORY_LOCKED: '作品类别已锁定，不能再修改',
  WORK_CATEGORY_INVALID: '作品类别只能选择电影或短剧',
  WORK_COLLECTION_NAME_TAKEN: '角色库中已有同名合集，请先修改作品名称',
  CHARACTER_COLLECTION_ALREADY_EXISTS: '已有同名合集（电影台与短剧台共用合集名称），请换一个名称',
  CHARACTER_COLLECTION_NOT_EMPTY: '合集内还有角色，请先处理其中的角色',
  CHARACTER_PLATFORM_MISMATCH: '电影台与短剧台的角色互相独立，不能在两者之间移动或复制',
  CHARACTER_PROFILE_INVALID: '角色资料不符合要求',
  CHARACTER_ACTION_LINK_INVALID: '动作联动不符合要求',
  WORK_TITLE_INVALID: '作品名称不能为空，且不超过 200 个字',
  PROJECT_PATH_GRANT_REQUIRED: '请通过“选择位置”选择文件夹或文件',
  PROJECT_PATH_GRANT_INVALID: '所选位置已失效，请重新选择',
  PROJECT_ROOT_NOT_REGISTERED: '该位置不是已登记的项目，请从项目列表打开，或通过“选择位置”选择',
  WD_ENTRY_NOT_FOUND: '世界观条目不存在',
  WD_EVENT_NOT_FOUND: '故事事件不存在',
  WD_ARC_NOT_FOUND: '角色状态变化不存在',
  WD_NOTE_NOT_FOUND: '备注不存在',
  WD_LINK_NOT_FOUND: '关联不存在',
  WD_LINK_EXISTS: '该关联已存在',
  WD_TARGET_INVALID: '关联对象不属于当前作品或项目',
  WD_INVALID: '写作内容不符合要求',
  WD_AI_CANON_FORBIDDEN: '模型建议不能直接成为已确认设定，请先由作者确认',
  WD_ANCHOR_INVALID: '备注只能关联到当前作品中的一个对象',
  WD_RELATION_MISMATCH: '所选人物关系与该角色无关',
  WD_WORKSPACE_STATE_INVALID: '界面状态不符合要求',
  ACT_IMPACT_UNCONFIRMED: '这一幕 / 集下有其他资料库的内容，需要先确认影响后才能移除',
  WORK_IN_PORTFOLIO: '这个作品已在作品集中',
  WORK_BINDING_MISMATCH: '作品、角色库合集和作品集没有保持一致，这次操作已取消，没有留下半成品',
  WORK_DELETE_BLOCKED: '删除作品前需要先确认影响范围',
  WORLD_MAP_2D_IMPORT_MIME_UNSUPPORTED: '地图图片仅支持 PNG、JPEG、WEBP 格式',
  WORLD_MAP_2D_IMPORT_FORMAT_UNSUPPORTED: '地图图片仅支持 PNG、JPEG、WEBP 格式',
  WORLD_MAP_2D_IMPORT_ASSET_NOT_FOUND: '素材不存在',
  WORLD_MAP_2D_IMPORT_REFERENCE_NOT_FOUND: '地图图片引用不存在',
  WORLD_MAP_2D_IMPORT_ROLE_INVALID: '该引用是背景图，请使用“清除背景”操作',
  WORLD_MAP_2D_IMPORT_SOURCE_INVALID: '图片来源信息无效',
  WORLD_MAP_2D_IMPORT_BIND_FAILED: '设置地图图片失败',
  WORLD_MAP_2D_IMPORT_UNBIND_FAILED: '移除地图图片失败',
  WORLD_MAP_2D_IMPORT_ASSET_CROSS_PROJECT: '素材不属于当前项目',
  WORLD_MAP_2D_IMPORT_BACKGROUND_REQUIRED: '该地图没有可清除的背景图',
  WORKFLOW_CONTRACT: '工作流数据不符合要求',
  COMFYUI_CONTRACT: 'ComfyUI 返回的数据不符合要求',
  EXECUTION_CONTRACT: '生成任务数据不符合要求',
  EXECUTION_PERSISTENCE: '生成任务记录保存失败',
  EXECUTION_NOT_CANCELLABLE: '该生成任务当前不能取消',
  EXECUTION_NOT_RETRYABLE: '该生成任务当前不能重试',
  PORTFOLIO_SOURCE_GAP: '作品来源信息不完整',
  PROMPT_TRANSPORT_FAILURE: '提示词服务通信失败',
  PROMPT_PROVIDER_AUTH_REJECTED: '提示词服务拒绝了 API Key，请在“调用 API”里重新填写并测试',
  PROMPT_PROVIDER_MODEL_UNAVAILABLE:
    '提示词服务当前不提供所选模型（模型名称不对，或该 Key 无权使用 / 模型尚未开放），请在“调用 API”里检查',
  PROMPT_PROVIDER_ENDPOINT_INVALID:
    '提示词服务没有接受这次请求，常见原因是 API 地址不对，请在“调用 API”里检查 API 地址和模型',
  PROMPT_PROVIDER_QUOTA_EXCEEDED: '提示词服务提示余额或配额不足，请到服务商控制台查看',
  PROMPT_PROVIDER_UNREACHABLE: '连不上提示词服务，请检查网络或代理后重试',
  PROMPT_PROVIDER_BAD_REPLY: '提示词服务返回的内容无法识别，请重试或换一个模型',
  PROMPT_PROVIDER_TIMEOUT:
    '提示词服务在规定时间内没有返回结果，可能是模型思考很久；可以换一个模型或稍后重试',
  PROMPT_DIRECTOR_REJECTED: '导演引擎没有接受模型对创作需求的理解结果，可以重试或换一个模型',
  CLIENT_ALREADY_CONNECTED: '数据库已经连接',
  PROJECT_ALREADY_REGISTERED: '项目已经登记',
  PATH_NOT_ABSOLUTE: '位置必须是完整路径',
  PATH_NESTING_VIOLATION: '位置不能放在已有项目内部',
  PATH_NOT_DIRECTORY: '所选位置不是文件夹',
  PATH_DOES_NOT_EXIST: '所选位置不存在',
  BACKUP_MANUAL_PROTECTED: '手动备份受保护，不能自动清理',
  ARCHIVE_PATH_TRAVERSAL: '压缩包包含不安全的路径，已拒绝',
  ARCHIVE_ZIP_SLIP: '压缩包包含不安全的路径，已拒绝',
  ARCHIVE_DECOMPRESSION_BOMB: '压缩包解压后体积异常，已拒绝',
  DUPLICATE_FILE_DETECTED: '检测到重复文件',
  AI_CREDENTIAL_SECRET_IN_STORAGE: '检测到明文密钥，已拒绝保存',
  AI_NO_MODEL_AVAILABLE_FOR_TASK: '没有可用于该任务的模型',
  APP_ALREADY_RUNNING: '应用已经在运行',
  SCRIPT_SYNC_RECURSIVE_LOOP: '剧本同步出现循环引用',
  SCRIPT_CLONE_FK_INTEGRITY_VIOLATION: '复制剧本时发现数据引用不完整',
  SCRIPT_IMPORT_FK_INTEGRITY_VIOLATION: '导入剧本时发现数据引用不完整',
  LOCATION_GLOBAL_LOCAL_FORK: '该场景地点已在本项目中修改，不能直接同步',
  LOCATION_SPATIAL_SAME_AREA: '场景地点已经位于该空间区域',
  LOCATION_SPATIAL_AREA_DELETED: '关联的空间区域已被删除',
  CALIBRATION_SAME_POINT: '校准的两个点不能是同一个点',
  CALIBRATION_CUSTOM_UNIT_NO_FACTOR: '自定义单位需要提供换算系数',
  WORLD_MAP_2D_IMPORT_ASSET_NOT_IMAGE: '所选素材不是图片，不能作为地图图片',
  WORLD_MAP_2D_IMPORT_BACKGROUND_EXISTS: '该地图已设置背景图，请先清除后再设置',
  TERRAIN_NO_SOURCES: '该地图还没有绑定地形源文件',
  ROUTE_UNREACHABLE: '路线不可到达',
  ROUTE_OPERATION_NOT_ALLOWED: '当前不允许对该路线执行此操作',
  WAYPOINT_OUT_OF_EXTENT: '路径点超出了地图范围',
  PLACE_COPY_NO_LOCATION: '该地点没有关联的场景地点，无法复制',
  WORLD_MAP_NO_ACTIVE_PROJECT: '当前没有打开的项目，请先打开项目',
  TERRAIN_SOURCE_NOT_PINNABLE: '该地形源文件无法锁定版本',
  EXPRESSION_DYNAMIC_REQUIRES_PHASES: '动态表情至少需要一个阶段',
  EXPRESSION_STATIC_NO_PHASES: '静态表情不能包含阶段',
  ACTION_CONTAINS_CHARACTER_ID: '动作模板中不能包含具体角色',
  ACTION_INTERACTION_SAME_SLOT: '交互的两端不能是同一个参与位',
  ACTION_INTERACTION_CROSS_SEQUENCE: '交互不能跨越不同的动作序列',
  ACTION_INTERACTION_NEGATIVE_DISTANCE: '交互距离不能为负数',
  DIALOGUE_RESPONSE_CYCLE: '对白回应关系形成了循环',
  DIALOGUE_RESPONSE_SELF: '对白不能回应自己',
  CHAR_EXPR_SYNC_NO_UPDATE_AVAILABLE: '没有可同步的更新',
  PROJECT_LOCATION_SAVE_ASSET_NOT_GLOBALLY_LINKED: '素材尚未关联到全局库，无法保存',
  PACKAGE_UPDATE_ROLLBACK: '更新失败，已恢复到更新前的状态',
  PACKAGE_SOURCE_CHANGED_DURING_APPLY: '更新期间来源已发生变化，请重新检查后再试',
  PACKAGE_PARTIAL_UPDATE_NOT_ALLOWED: '不允许只更新部分内容',
  DELETE_GUARD_EXTERNAL_CONSUMERS: '该条目仍被其他内容使用，不能删除',
  DELETE_GUARD_OFFICIAL_ENTRY: '官方条目不能删除',
  DELETE_GUARD_BUILTIN_PROTECTED: '内置条目受保护，不能删除',
  PROJECT_NOT_OPEN: '当前没有打开的项目，请先打开项目',
  PROJECT_ALREADY_OPEN: '项目已经打开',
  PROJECT_ID_MISMATCH: '请求的项目与当前打开的项目不一致',
  PROJECT_PATH_INVALID: '项目位置无效',
  PROJECT_PATH_NOT_WRITABLE: '项目位置不可写入，不能修改',
  PROJECT_PATH_CONFLICT: '目标位置已存在同名项目文件夹',
  PROJECT_PATH_MISSING: '项目文件夹不存在或已被移动',
  PROJECT_DB_MISSING: '项目数据库文件缺失',
  PROJECT_DB_CORRUPT: '项目数据库已损坏',
  PROJECT_FORMAT_UNSUPPORTED: '项目格式不受支持',
  PROJECT_MIGRATION_REQUIRED: '项目需要升级后才能打开',
  PROJECT_OPERATION_LOCKED: '项目正在执行其他操作，请稍后重试',
  PROJECT_MANIFEST_INVALID: '项目清单文件无效',
  PROJECT_CREATE_FAILED: '创建项目失败',
  PROJECT_OPEN_FAILED: '打开项目失败',
  PROJECT_NOT_REGISTERED: '项目未登记在最近项目列表中',
  PROJECT_REQUEST_INVALID: '请求参数无效',
  PROJECT_IPC_SENDER_INVALID: '请求来源无效',
  ASSET_FILE_MISSING: '素材文件缺失',
  ASSET_FILE_CORRUPT: '素材文件已损坏',
  ASSET_INVALID_STATE: '素材当前状态不允许此操作',
  ASSET_INVALID_REFERENCE: '素材引用无效',
  ASSET_PATH_UNSAFE: '素材路径不安全',
  ASSET_FILE_TOO_LARGE: '素材文件过大',
  ASSET_VERSION_NOT_AVAILABLE: '素材版本不可用',
  ASSET_VERSION_BYTES_SESSION_EXPIRED: '项目已关闭或切换，本次素材读取已作废',
  ASSET_VERSION_BYTES_BUSY: '素材读取任务过多，请稍后重试',
  TERRAIN_SAMPLING_RECIPE_INVALID: '地形采样配方无效：参数不符合约定或超出支持范围',
  TERRAIN_SAMPLING_RECIPE_SOURCE_MISMATCH: '地形采样配方的来源与本次版本锁定的素材版本不一致',
  TERRAIN_HISTORICAL_INTEGRITY_FAILED: '历史地形记录校验失败（可能已被篡改或损坏），已拒绝使用',
  TERRAIN_VERSION_NOT_FOUND: '地形版本不存在',
  MAP_IMPORT_DEPENDENCY_UNSATISFIED:
    '地图包所需的素材无法满足：项目中没有字节完全一致（SHA-256 相同）的素材，且地图包未包含其内容',
  MAP_IMPORT_ASSET_BYTES_INVALID: '地图包内的素材内容已损坏或与声明的校验值不一致，已拒绝导入',
  MAP_IMPORT_WORK_LINK_UNRESOLVED:
    '地图所属作品需要明确处理：请选择关联到已有作品、保留现有关联或不关联',
  MAP_EXPORT_ASSET_BYTES_UNAVAILABLE: '无法把素材内容写入地图包：素材不可读取或校验失败',
  ASSET_READ_ONLY: READ_ONLY_MESSAGE,
  CHARACTER_ARCHIVED: '角色已归档',
  CHARACTER_NOT_ARCHIVED: '角色未归档',
  CHARACTER_COLLECTION_LAST_COLLECTION: '至少需要保留一个角色合集',
  STORY_INVALID_OUTLINE_PARENT: '大纲层级关系无效',
  STORY_CROSS_PROJECT_REFERENCE: '不能引用其他项目中的内容',
  LOCATION_DELETE_GUARD_BLOCKED: '场景地点仍被使用，不能删除',
  RECORD_NOT_FOUND: '数据不存在',
  RECORD_ALREADY_EXISTS: '数据已存在，不能重复创建',
  RECORD_SOFT_DELETED: '数据已被删除',
  INVALID_QUERY_PARAMS: '请求参数无效',
  TRANSACTION_FAILED: '数据库事务失败，请稍后重试',
  TRANSACTION_TIMEOUT: '数据库正忙，请稍后重试',
  CLIENT_NOT_INITIALIZED: '数据库尚未就绪，请先打开项目',
  CLIENT_DISPOSED: '数据库连接已关闭，请重新打开项目',
  NATIVE_MODULE_UNAVAILABLE:
    '数据库组件与当前运行环境不匹配（better-sqlite3 的编译版本与 Electron 不一致），工作区无法打开；你的数据没有被改动。开发环境请运行 pnpm native:electron 后重新启动，安装版请重新安装应用。',
  FS_PERMISSION_DENIED: '没有访问该文件的权限',
  FS_PATH_NOT_FOUND: '文件或文件夹不存在',
  FS_OPERATION_FAILED: '文件操作失败',
};

/** [code-name tokens, message template] — `{e}` is the entity label. */
const OUTCOME_RULES: readonly (readonly [string, string])[] = [
  ['PROJECT_MISMATCH', '{e}不属于当前项目'],
  ['CROSS_PROJECT_REFERENCE', '{e}不能引用其他项目中的内容'],
  ['CROSS_PROJECT_MOVE_BLOCKED', '{e}不能移动到其他项目'],
  ['CROSS_PROJECT', '{e}不能跨项目使用'],
  ['HAS_ACTIVE_REFERENCES', '{e}仍被引用，不能删除'],
  ['HAS_REFERENCES', '{e}仍被引用，不能删除'],
  ['REFERENCED', '{e}仍被引用，不能删除'],
  ['HAS_CHILDREN', '{e}下仍有内容，不能删除'],
  ['NOT_EMPTY', '{e}不为空，不能删除'],
  ['ALREADY_EXISTS', '{e}已存在'],
  ['ALREADY_DELETED', '{e}已被删除'],
  ['ALREADY_BOUND', '{e}已绑定'],
  ['ALREADY_LINKED', '{e}已关联'],
  ['ALREADY_RESOLVED', '{e}已处理'],
  ['NOT_BOUND', '{e}尚未绑定'],
  ['NOT_FOUND', '{e}不存在'],
  ['NOT_ACTIVE', '{e}当前不可用'],
  ['NOT_AVAILABLE', '{e}当前不可用'],
  ['UNAVAILABLE', '{e}当前不可用'],
  ['NOT_WRITABLE', '{e}不可写入'],
  ['READ_ONLY', '{e}为只读，不能修改'],
  ['NOT_ARCHIVED', '{e}未归档'],
  ['ARCHIVED', '{e}已归档'],
  ['DUPLICATE', '{e}重复'],
  ['INVALID', '{e}无效'],
  ['MISMATCH', '{e}不匹配'],
  ['CONFLICT', '{e}存在冲突'],
  ['REQUIRED', '{e}为必填项'],
  ['UNSUPPORTED', '{e}不受支持'],
  ['INCOMPATIBLE', '{e}不兼容'],
  ['STALE', '{e}已过期，请刷新后重试'],
  ['EXPIRED', '{e}已过期'],
  ['REJECTED', '{e}已被拒绝'],
  ['BLOCKED', '{e}操作被阻止'],
  ['FORBIDDEN', '{e}不被允许'],
  ['TOO_LARGE', '{e}超出大小限制'],
  ['TOO_LONG', '{e}超出长度限制'],
  ['OUT_OF_RANGE', '{e}超出允许范围'],
  ['MISSING', '{e}缺失'],
  ['CORRUPTED', '{e}已损坏'],
  ['CORRUPT', '{e}已损坏'],
  ['TIMEOUT', '{e}超时'],
  ['IN_PROGRESS', '{e}正在进行中，请稍后重试'],
  ['LOCKED', '{e}正在使用中，请稍后重试'],
  ['FAILED', '{e}失败'],
  ['NOT_SET', '{e}尚未设置'],
  ['NOT_CONFIRMED', '{e}尚未确认'],
  ['NOT_SUPPORTED', '{e}不受支持'],
  ['DISABLED', '{e}已停用'],
  ['DISCONNECTED', '{e}已断开关联'],
  ['SELF_REFERENCE', '{e}不能引用自身'],
  ['EMPTY', '{e}不能为空'],
  ['HAS', '{e}仍有关联内容，不能删除'],
];

function derivedMessage(name: string, code: string): string | undefined {
  const tokens = name.split('_');
  // An outcome at the END of the name wins ("PROJECT_DUPLICATE_FAILED" is a failure,
  // not a duplicate); among those, the longest one. Otherwise the earliest infix.
  let suffix: { index: number; template: string } | undefined;
  let infix: { index: number; template: string } | undefined;
  for (const [rule, template] of OUTCOME_RULES) {
    const ruleTokens = rule.split('_');
    for (let i = 1; i + ruleTokens.length <= tokens.length; i += 1) {
      if (!ruleTokens.every((t, k) => tokens[i + k] === t)) continue;
      if (i + ruleTokens.length === tokens.length) {
        if (suffix === undefined || i < suffix.index) suffix = { index: i, template };
      } else if (infix === undefined || i < infix.index) {
        infix = { index: i, template };
      }
    }
  }
  const best = suffix ?? infix;
  if (best === undefined) return undefined;
  const entity = entityLabel(tokens.slice(0, best.index), code);
  // "<action>失败" reads well only for an exact label ("创建项目失败"); a shortened
  // label is a noun ("剧本"), so say "剧本操作失败".
  const template = best.template === '{e}失败' && !entity.exact ? '{e}操作失败' : best.template;
  return template.replace('{e}', entity.label);
}

/** Longest known entity prefix; falls back to the domain label. */
function entityLabel(tokens: readonly string[], code: string): { label: string; exact: boolean } {
  for (let end = tokens.length; end > 0; end -= 1) {
    const label = ENTITY_LABELS[tokens.slice(0, end).join('_')];
    if (label !== undefined) return { label, exact: end === tokens.length };
  }
  return { label: domainLabel(code), exact: false };
}

const ENTITY_LABELS: Readonly<Record<string, string>> = {
  PROJECT: '项目',
  PROJECT_CREATE: '创建项目',
  PROJECT_OPEN: '打开项目',
  PROJECT_DELETE: '删除项目',
  PROJECT_RENAME: '重命名项目',
  PROJECT_DUPLICATE: '复制项目',
  PROJECT_RELOCATE: '移动项目',
  PROJECT_REBIND: '重新关联项目',
  PROJECT_ARCHIVE: '归档项目',
  PROJECT_BACKUP: '备份项目',
  PROJECT_RESTORE: '恢复项目',
  PROJECT_IMPORT: '导入项目',
  PROJECT_EXPORT: '导出项目',
  PROJECT_UUID: '项目标识',
  PROJECT_PRE_RESTORE_BACKUP: '恢复前备份',
  PROJECT_AI_SETTINGS: '项目 AI 设置',
  PROJECT_AI_MODEL: '项目 AI 模型',
  PROJECT_MANIFEST: '项目清单',
  PROJECT_FORMAT: '项目格式',
  PROJECT_MIGRATION: '项目升级',
  PROJECT_OPERATION: '项目操作',
  PROJECT_PATH: '项目位置',
  PROJECT_GUARD: '项目保护检查',
  PROJECT_GUARD_RISK_ACKNOWLEDGEMENT: '风险确认',
  PROJECT_LOCATION_SAVE: '保存场景地点',
  ASSET: '素材',
  ASSET_VERSION: '素材版本',
  ASSET_VERSION_CREATE: '创建素材版本',
  ASSET_VERSION_SWAP: '切换素材版本',
  ASSET_IMPORT: '导入素材',
  ASSET_REPLACE: '替换素材',
  ASSET_REFERENCE: '素材引用',
  ASSET_REFERENCE_ATTACH: '添加素材引用',
  ASSET_REFERENCE_DETACH: '移除素材引用',
  ASSET_LINK: '素材外部链接',
  ASSET_TAG: '素材标签',
  ASSET_TYPE: '素材类型',
  ASSET_HASH: '素材校验值',
  ASSET_HEALTH_CHECK: '素材健康检查',
  ASSET_RECYCLE: '回收素材',
  ASSET_RESTORE: '恢复素材',
  ASSET_PURGE: '彻底删除素材',
  ASSET_RELINK: '重新关联素材',
  ASSET_FORK: '分叉素材',
  ASSET_CLEANUP: '清理素材',
  ASSET_REQUEST: '素材请求',
  ASSET_IPC_SENDER: '请求来源',
  ASSET_DUPLICATE_DECISION: '重复素材处理方式',
  TEMP_ASSET: '临时结果',
  TEMP_ASSET_PROMOTION: '保存临时结果',
  CHARACTER: '角色',
  CHARACTER_NAME: '角色名称',
  CHARACTER_COLLECTION: '角色合集',
  CHARACTER_STATE: '角色状态',
  CHARACTER_STATE_NAME: '角色状态名称',
  CHARACTER_ASSET: '角色素材',
  CHARACTER_ASSET_BIND: '绑定角色素材',
  CHARACTER_ASSET_UNBIND: '解绑角色素材',
  CHARACTER_COPY: '复制角色',
  CHARACTER_MOVE: '移动角色',
  CHAR_EXPR_REF: '角色表情引用',
  CHAR_EXPR_SNAPSHOT: '角色表情快照',
  CHAR_EXPR_SYNC: '角色表情同步',
  CHAR_EXPR_CHECKSUM: '角色表情校验值',
  STORY: '故事',
  STORY_ACT: '幕',
  STORY_SEQUENCE: '序列',
  STORY_SCENE: '场景',
  STORY_BEAT: '节拍',
  STORY_BEAT_TYPE: '节拍类型',
  STORY_VERSION: '故事版本',
  STORY_OUTLINE_REORDER: '大纲排序',
  STORY_AI_PROPOSAL: '故事 AI 建议',
  SCENE_CHARACTER_REF: '场景角色',
  SCENE_ASSET: '场景素材',
  SCENE_ASSET_ROLE: '场景素材用途',
  SCENE_ASSET_BIND: '绑定场景素材',
  SCENE_ASSET_UNBIND: '解绑场景素材',
  SCENE_LOCATION: '场景地点关联',
  SCENE_LOCATION_BIND: '绑定场景地点',
  SCENE_LOCATION_UNBIND: '解绑场景地点',
  SCENE_ENVIRONMENT: '场景环境',
  SCENE_TEMPLATE_COPY: '复制场景模板',
  GLOBAL_SCENE_TEMPLATE: '全局场景模板',
  SCRIPT: '剧本',
  SCRIPT_DOCUMENT: '剧本文档',
  SCRIPT_BLOCK: '剧本段落',
  SCRIPT_SCENE: '剧本场景',
  SCRIPT_VERSION: '剧本版本',
  SCRIPT_REFERENCE: '剧本引用',
  SCRIPT_SYNC: '剧本同步',
  SCRIPT_EXPORT: '导出剧本',
  SCRIPT_IMPORT: '导入剧本',
  SCRIPT_CLONE: '复制剧本',
  SCRIPT_RESTORE: '恢复剧本',
  SCRIPT_NAVIGATOR: '剧本导航',
  SCRIPT_SCENE_UNBIND: '解绑剧本场景',
  LOCATION: '场景地点',
  LOCATION_NAME: '场景地点名称',
  LOCATION_ASSET: '场景地点素材',
  LOCATION_ASSET_BIND: '绑定场景地点素材',
  LOCATION_ASSET_UNBIND: '解绑场景地点素材',
  LOCATION_GLOBAL: '全局场景地点',
  LOCATION_GLOBAL_BIND: '绑定全局场景地点',
  LOCATION_GLOBAL_UNBIND: '解绑全局场景地点',
  LOCATION_GLOBAL_COPY: '复制全局场景地点',
  LOCATION_SPATIAL: '场景地点空间关联',
  LOCATION_SPATIAL_AREA: '场景地点空间区域',
  LOCATION_SCRIPT_REFERENCE: '场景地点剧本引用',
  LOCATION_ARCHIVE_STATUS: '场景地点归档状态',
  LOCATION_CONTEXT_RESOLUTION: '场景地点上下文',
  BLOCKING_PRESET: '站位预设',
  ENVIRONMENT_STATE: '环境状态',
  SPATIAL_ANCHOR: '空间锚点',
  SPATIAL_AREA: '空间区域',
  SPATIAL_RELATION: '空间关系',
  DB_ENTRY: '资料条目',
  DB_ENTRY_CATEGORY: '资料分类',
  DB_ENTRY_TAG: '资料标签',
  DB_ENTRY_CONTENT: '资料内容',
  DB_ENTRY_BINDING: '资料绑定',
  DB_ENTRY_BINDING_UPDATE: '更新资料绑定',
  DB_ENTRY_BINDING_FORK: '分叉资料绑定',
  DB_ENTRY_BIND: '绑定资料',
  DB_ENTRY_UNBIND: '解绑资料',
  DB_ENTRY_ASSET_REF: '资料素材引用',
  DB_ENTRY_COPY_TO_GLOBAL: '复制到全局资料库',
  DB_ENTRY_COPY_TO_PROJECT: '复制到项目资料库',
  DB_ENTRY_SOURCE_VERSION: '资料来源版本',
  DB_ENTRY_FINGERPRINT: '资料指纹',
  EXPRESSION: '表情',
  EXPRESSION_AU: '表情动作单元',
  EXPRESSION_PHASE: '表情阶段',
  EXPRESSION_ASSET: '表情素材',
  EXPRESSION_MODE: '表情模式',
  EXPRESSION_ACTION: '表情动作关联',
  EXPRESSION_EXTENSION_SET: '表情扩展集',
  FACS_UNIT: 'FACS 动作单元',
  FACS_EXTENSION_SET: 'FACS 扩展集',
  FACS_EXTENSION_ITEM: 'FACS 扩展项',
  FACS_CANONICAL: 'FACS 标准数据',
  ACTION: '动作',
  ACTION_PHASE: '动作阶段',
  ACTION_SEQUENCE: '动作序列',
  ACTION_PARTICIPANT: '动作参与者',
  ACTION_INTERACTION: '动作交互',
  ACTION_REFERENCE_ASSET: '动作参考素材',
  DIALOGUE: '对白',
  DIALOGUE_CASE: '对白案例',
  DIALOGUE_TURN: '对白轮次',
  DIALOGUE_PARTICIPANT: '对白参与者',
  DIALOGUE_SPEAKER: '对白说话人',
  DIALOGUE_ANALYSIS: '对白分析',
  DIALOGUE_ANALYSIS_PROPOSAL: '对白分析建议',
  WORKSCOPE: '作品范围',
  WORKSCOPE_REF: '作品范围引用',
  WORKSCOPE_FORK: '作品范围分叉',
  PACKAGE: '资料包',
  PACKAGE_BACKUP: '资料包备份',
  TIMELINE_EVENT: '时间线事件',
  TIMELINE_PARTICIPANT: '时间线参与者',
  RECORD: '数据',
  TRANSACTION: '数据库事务',
  MIGRATION: '数据库升级',
  CONNECTION: '数据库连接',
  REGISTRY_READ: '读取项目登记',
  REGISTRY_WRITE: '写入项目登记',
  SETTING_KEY: '设置项',
  SETTING_VALUE: '设置值',
  PATH: '路径',
  BACKUP: '备份',
  RESTORE: '恢复',
  ARCHIVE: '归档文件',
  HASH: '校验值',
  SIGNATURE: '签名',
  SIGNATURE_VERIFICATION: '签名校验',
  FS_OPERATION: '文件操作',
  FS_PATH: '文件路径',
  WORLD_MAP: '世界地图',
  WORLD_MAP_2D_IMPORT: '2D 地图导入',
  WORLD_MAP_3D_SOURCE: '3D 源文件',
  WORLD_MAP_3D_ASSET: '3D 素材',
  MAP_IMPORT: '地图导入',
  MAP_EXPORT: '地图导出',
  MAP_EDIT: '地图编辑',
  TERRAIN: '地形',
  TERRAIN_SOURCE: '地形源文件',
  TERRAIN_VERSION: '地形版本',
  TERRAIN_NORMALIZATION: '地形标准化',
  PLACE: '地点',
  REGION: '区域',
  ROUTE: '路线',
  WAYPOINT: '路径点',
  AI_PROVIDER: 'AI 服务商',
  AI_MODEL: 'AI 模型',
  AI_CREDENTIAL: 'AI 凭据',
};

const DOMAIN_LABELS: Readonly<Record<string, string>> = {
  DB: '数据库',
  AI: 'AI',
  APP: '应用',
  SYS: '文件系统',
  PROJECT: '项目',
  ASSET: '素材',
  CHARACTER: '角色',
  STORY: '故事',
  SCRIPT: '剧本',
  LOCATION: '场景地点',
  WORLDMAP: '世界地图',
  DBENTRY: '资料库',
  PRM: '提示词',
  PTF: '作品',
  WF: '工作流',
  CFY: 'ComfyUI',
  EXE: '生成执行',
};

function domainLabel(code: string): string {
  const match = /^HAIRUIBO_([A-Z]+)_[EWI]_/.exec(code);
  const label = match?.[1] !== undefined ? DOMAIN_LABELS[match[1]] : undefined;
  return label ?? '';
}

// ---- Renderer side --------------------------------------------------------

/**
 * Recover the structured error from anything an `ipcRenderer.invoke` call rejected
 * with (or an in-process rejection in tests). Always returns a displayable Chinese
 * message; never "[object Object]".
 */
export function decodeIpcError(error: unknown): IpcErrorPayload {
  if (error instanceof IpcRejectionError) return error.payload;
  const message =
    error instanceof Error ? error.message : typeof error === 'string' ? error : undefined;
  if (message !== undefined) {
    const embedded = parseEmbeddedPayload(message);
    if (embedded !== null) return embedded;
    const text = message.replace(ELECTRON_INVOKE_PREFIX, '');
    return {
      code: IPC_BOUNDARY_ERROR_CODES.UNKNOWN,
      message: HAS_CJK.test(text) ? localizeIpcErrorMessage('', text) : GENERIC_MESSAGE,
    };
  }
  if (isRecord(error) && typeof error['code'] === 'string') return normalizeIpcError(error);
  return { code: IPC_BOUNDARY_ERROR_CODES.UNKNOWN, message: GENERIC_MESSAGE };
}

/** "Error invoking remote method '<channel>': <ErrorName>: " added by Electron. */
const ELECTRON_INVOKE_PREFIX = /^Error invoking remote method '[^']*':\s*(?:[A-Za-z]*Error:\s*)?/;

function parseEmbeddedPayload(message: string): IpcErrorPayload | null {
  const start = message.indexOf('{');
  if (start < 0) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(message.slice(start));
  } catch {
    return null;
  }
  if (!isRecord(parsed) || typeof parsed['code'] !== 'string') return null;
  return normalizeIpcError(parsed);
}

// ---- helpers --------------------------------------------------------------

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isSafeCode(code: string): boolean {
  return /^[A-Z][A-Z0-9_]{0,63}$/.test(code);
}
