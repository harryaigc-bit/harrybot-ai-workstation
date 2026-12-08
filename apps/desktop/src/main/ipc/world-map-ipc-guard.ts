import { HairuiboError, WORLD_MAP_ERROR_CODES } from '@hairuibo/error-codes';
import { normalizeIpcError } from '@hairuibo/ipc-contracts';
import {
  MAP_EDIT_REQUEST_KINDS,
  MAP_IMPORT_ACTIONS,
  TRANSPORT_MODES,
} from '@hairuibo/shared-types';
export interface ActiveProjectRef {
  readonly projectId: string;
  readonly sessionId: string;
  readonly readOnly?: boolean;
  readonly projectRoot?: string;
}
function invalid(message: string, context: Record<string, unknown> = {}): HairuiboError {
  return new HairuiboError(WORLD_MAP_ERROR_CODES.WORLD_MAP_IPC_REQUEST_INVALID, message, context);
}
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
export function requireRequestObject(request: unknown, channel: string): Record<string, unknown> {
  if (!isRecord(request)) {
    throw invalid(`${channel}: request must be an object`, { channel });
  }
  return request;
}
export function requireStringField(
  request: Record<string, unknown>,
  field: string,
  channel: string,
): string {
  const value = request[field];
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw invalid(`${channel}: "${field}" must be a non-empty string`, { channel, field });
  }
  return value;
}
export function requireObjectField(
  request: Record<string, unknown>,
  field: string,
  channel: string,
): Record<string, unknown> {
  const value = request[field];
  if (!isRecord(value)) {
    throw invalid(`${channel}: "${field}" must be an object`, { channel, field });
  }
  return value;
}
export function requireActiveProjectRequest(
  request: unknown,
  channel: string,
  active: ActiveProjectRef | null,
): Record<string, unknown> {
  const record = requireRequestObject(request, channel);
  const projectId = requireStringField(record, 'projectId', channel);
  if (active === null) {
    throw new HairuiboError(
      WORLD_MAP_ERROR_CODES.WORLD_MAP_NO_ACTIVE_PROJECT,
      'No project is open: open a project before using the World Map',
      { channel },
    );
  }
  if (projectId !== active.projectId) {
    throw new HairuiboError(
      WORLD_MAP_ERROR_CODES.WORLD_MAP_CROSS_PROJECT_REFERENCE,
      `Request targets project ${projectId} but the active project is ${active.projectId}`,
      { channel, requested: projectId, active: active.projectId },
    );
  }
  return record;
}
export function validateWorldMapRequestShape(
  channel: string,
  record: Record<string, unknown>,
): void {
  const needsMap = [
    'get',
    'place-list',
    'route-list',
    'terrain-regions',
    'edit-state',
    'edit-apply',
    'edit-undo',
    'edit-redo',
    'edit-reset',
    'export',
  ];
  const action = channel.split(':')[2] ?? '';
  if (needsMap.includes(action)) requireStringField(record, 'worldMapId', channel);
  switch (action) {
    case 'route-get':
      requireStringField(record, 'routeId', channel);
      break;
    case 'create':
      requireStringField(record, 'name', channel);
      break;
    case 'transport-set':
      requireStringField(record, 'transportMode', channel);
      if (typeof record['speedMetersPerSecond'] !== 'number') {
        throw invalid(`${channel}: "speedMetersPerSecond" must be a number`, { channel });
      }
      break;
    case 'transport-reset': {
      const mode = requireStringField(record, 'transportMode', channel);
      if (!(TRANSPORT_MODES as readonly string[]).includes(mode)) {
        throw invalid(`${channel}: unknown transport mode`, { channel, mode });
      }
      break;
    }
    case 'edit-apply': {
      const edit = requireObjectField(record, 'edit', channel);
      const kind = edit['kind'];
      if (
        typeof kind !== 'string' ||
        !(MAP_EDIT_REQUEST_KINDS as readonly string[]).includes(kind)
      ) {
        throw invalid(`${channel}: unknown edit kind`, { channel, kind });
      }
      break;
    }
    case 'export':
      if (
        record['includeAssetBytes'] !== undefined &&
        typeof record['includeAssetBytes'] !== 'boolean'
      ) {
        throw invalid(`${channel}: "includeAssetBytes" must be a boolean`, { channel });
      }
      break;
    case 'import-stage':
      if (typeof record['packageJson'] !== 'string') {
        throw invalid(`${channel}: "packageJson" must be a string`, { channel });
      }
      break;
    case 'import-confirm-overwrite':
    case 'import-cancel':
      requireStringField(record, 'stagingId', channel);
      break;
    case 'backup-save':
      if (typeof record['packageJson'] !== 'string' || record['packageJson'].length === 0) {
        throw invalid(`${channel}: "packageJson" must be a non-empty string`, { channel });
      }
      break;
    case 'import-commit': {
      requireStringField(record, 'stagingId', channel);
      const decision = requireObjectField(record, 'decision', channel);
      const kind = decision['action'];
      if (typeof kind !== 'string' || !(MAP_IMPORT_ACTIONS as readonly string[]).includes(kind)) {
        throw invalid(`${channel}: unknown import action`, { channel, action: kind });
      }
      const workLink = decision['workLink'];
      if (workLink !== undefined) {
        if (typeof workLink !== 'object' || workLink === null || Array.isArray(workLink)) {
          throw invalid(`${channel}: "workLink" must be an object`, { channel });
        }
        const link = workLink as Record<string, unknown>;
        if (
          typeof link['mode'] !== 'string' ||
          !['PACKAGE', 'LINK', 'NONE', 'KEEP_EXISTING'].includes(link['mode'])
        ) {
          throw invalid(`${channel}: unknown workLink mode`, { channel, mode: link['mode'] });
        }
        if (
          link['mode'] === 'LINK' &&
          !(typeof link['workId'] === 'string' && link['workId'].length > 0)
        ) {
          throw invalid(`${channel}: workLink LINK needs a "workId"`, { channel });
        }
      }
      break;
    }
    case 'place-copy-to-global':
      requireStringField(record, 'placeId', channel);
      break;
    case 'place-copy-from-global': {
      requireStringField(record, 'worldMapId', channel);
      requireStringField(record, 'templateId', channel);
      const target = requireObjectField(record, 'target', channel);
      if (target['kind'] !== 'NEW_PLACE' && target['kind'] !== 'EXISTING_PLACE') {
        throw invalid(`${channel}: unknown copy target`, { channel, kind: target['kind'] });
      }
      if (target['kind'] === 'EXISTING_PLACE') requireStringField(target, 'placeId', channel);
      break;
    }
    default:
      break;
  }
}
function invalidZh(
  channel: string,
  message: string,
  context: Record<string, unknown> = {},
): HairuiboError {
  return new HairuiboError(WORLD_MAP_ERROR_CODES.WORLD_MAP_IPC_REQUEST_INVALID, message, {
    channel,
    ...context,
  });
}
function requireIdZh(record: Record<string, unknown>, field: string, channel: string): void {
  const value = record[field];
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw invalidZh(channel, `请求无效：缺少字段 ${field}`, { field });
  }
}
export function requireTrustedSender(trusted: boolean, channel: string): void {
  if (!trusted) {
    throw new HairuiboError(WORLD_MAP_ERROR_CODES.WORLD_MAP_IPC_SENDER_INVALID, '请求来源无效', {
      channel,
    });
  }
}
export function requireWritableProject(active: ActiveProjectRef, channel: string): void {
  if (active.readOnly === true) {
    throw new HairuiboError(
      WORLD_MAP_ERROR_CODES.WORLD_MAP_READ_ONLY,
      '当前项目为只读，无法修改世界地图',
      {
        channel,
      },
    );
  }
}
const ELEVATION_MAPPING_KEYS = [
  'minElevationMeters',
  'maxElevationMeters',
  'heightmapMinValue',
  'heightmapMaxValue',
];
const SAMPLING_AUTHORING_KEYS = [
  'sampleSemantics',
  'spacingX',
  'spacingZ',
  'origin',
  'rowAxis',
  'elevationMapping',
  'expectedSource',
];
function validateSamplingRecipeAuthoring(channel: string, value: unknown): void {
  if (!isRecord(value)) {
    throw invalidZh(channel, '请求无效：samplingRecipe 必须是对象', { field: 'samplingRecipe' });
  }
  for (const key of Object.keys(value)) {
    if (!SAMPLING_AUTHORING_KEYS.includes(key)) {
      throw invalidZh(channel, `请求无效：samplingRecipe 包含未知字段 ${key.slice(0, 40)}`, {
        field: 'samplingRecipe',
      });
    }
  }
  const origin = value['origin'];
  const mapping = value['elevationMapping'];
  if (!isRecord(origin) || !isRecord(mapping)) {
    throw invalidZh(channel, '请求无效：samplingRecipe 缺少 origin 或 elevationMapping', {
      field: 'samplingRecipe',
    });
  }
  const expected = value['expectedSource'];
  if (expected !== undefined && !isRecord(expected)) {
    throw invalidZh(channel, '请求无效：expectedSource 必须是对象', { field: 'expectedSource' });
  }
}
export function validateWorldMapIntegrationRequest(
  channel: string,
  record: Record<string, unknown>,
): void {
  const action = channel.split(':')[2] ?? '';
  switch (action) {
    case 'spatial-load':
    case 'renderer-load':
    case 'terrain-validate':
    case 'work-link-clear':
      requireIdZh(record, 'worldMapId', channel);
      break;
    case 'terrain-get': {
      requireIdZh(record, 'terrainId', channel);
      const mode = record['viewMode'];
      const versionId = record['terrainVersionId'];
      if (mode !== undefined && mode !== 'CURRENT_LIVE' && mode !== 'HISTORICAL_VERSION') {
        throw invalidZh(channel, '请求无效：viewMode 只能是 CURRENT_LIVE 或 HISTORICAL_VERSION', {
          field: 'viewMode',
        });
      }
      if (mode === 'HISTORICAL_VERSION') {
        requireIdZh(record, 'terrainVersionId', channel);
      } else if (versionId !== undefined) {
        throw invalidZh(channel, '请求无效：只有历史版本视图才能指定 terrainVersionId', {
          field: 'terrainVersionId',
        });
      }
      break;
    }
    case 'terrain-placement-set': {
      requireIdZh(record, 'terrainId', channel);
      const placement = record['placement'];
      if (placement !== null && !isRecord(placement)) {
        throw invalidZh(channel, '请求无效：placement 必须是对象或 null', { field: 'placement' });
      }
      break;
    }
    case 'spatial-save': {
      requireIdZh(record, 'worldMapId', channel);
      const revision = record['expectedRevision'];
      if (typeof revision !== 'number' || !Number.isInteger(revision) || revision < 0) {
        throw invalidZh(channel, '请求无效：expectedRevision 必须是非负整数', {
          field: 'expectedRevision',
        });
      }
      const objects = record['objects'];
      if (!Array.isArray(objects) || objects.length > 5000 || !objects.every(isRecord)) {
        throw invalidZh(channel, '请求无效：objects 必须是不超过 5000 个对象的数组', {
          field: 'objects',
        });
      }
      break;
    }
    case 'feature-resolve':
      requireIdZh(record, 'featureId', channel);
      break;
    case 'location-transform':
      requireIdZh(record, 'locationId', channel);
      break;
    case 'work-link-set':
      requireIdZh(record, 'worldMapId', channel);
      requireIdZh(record, 'workId', channel);
      break;
    case 'list-by-work':
      requireIdZh(record, 'workId', channel);
      break;
    case 'source-inspect':
      requireIdZh(record, 'assetId', channel);
      break;
    case 'source-bind':
      requireIdZh(record, 'worldMapId', channel);
      requireIdZh(record, 'assetId', channel);
      break;
    case 'source-unbind':
      requireIdZh(record, 'referenceId', channel);
      break;
    case 'source-list':
      requireIdZh(record, 'worldMapId', channel);
      break;
    case 'elevation-mapping-get':
    case 'elevation-mapping-clear':
      requireIdZh(record, 'terrainId', channel);
      break;
    case 'elevation-mapping-set': {
      requireIdZh(record, 'terrainId', channel);
      const mapping = record['mapping'];
      if (!isRecord(mapping)) {
        throw invalidZh(channel, '请求无效：mapping 必须是对象', { field: 'mapping' });
      }
      for (const key of Object.keys(mapping)) {
        if (!ELEVATION_MAPPING_KEYS.includes(key)) {
          throw invalidZh(channel, '请求无效：mapping 包含不支持的字段', { field: 'mapping' });
        }
      }
      for (const key of ELEVATION_MAPPING_KEYS) {
        const value = mapping[key];
        if (typeof value !== 'number' || !Number.isFinite(value)) {
          throw invalidZh(channel, `请求无效：mapping.${key} 必须是有限数字`, { field: key });
        }
      }
      break;
    }
    case 'background-get':
    case 'background-clear':
    case 'reference-list':
      requireIdZh(record, 'worldMapId', channel);
      break;
    case 'background-set':
    case 'reference-add':
      requireIdZh(record, 'worldMapId', channel);
      requireIdZh(record, 'assetId', channel);
      break;
    case 'reference-remove':
      requireIdZh(record, 'referenceId', channel);
      break;
    case 'terrain-normalize': {
      requireIdZh(record, 'worldMapId', channel);
      const expected = record['expectedCurrentVersionId'];
      if (
        expected !== undefined &&
        expected !== null &&
        (typeof expected !== 'string' || expected.trim().length === 0)
      ) {
        throw invalidZh(channel, '请求无效：expectedCurrentVersionId 必须是字符串或 null', {
          field: 'expectedCurrentVersionId',
        });
      }
      if (record['samplingRecipe'] !== undefined)
        validateSamplingRecipeAuthoring(channel, record['samplingRecipe']);
      break;
    }
    default:
      throw invalidZh(channel, '请求无效：未知的世界地图集成通道');
  }
}
export interface SerializedWorldMapError {
  code: string;
  message: string;
  context?: Record<string, unknown>;
}
export function serializeWorldMapError(error: unknown): SerializedWorldMapError {
  const payload = normalizeIpcError(error);
  return payload.context === undefined
    ? { code: payload.code, message: payload.message }
    : { code: payload.code, message: payload.message, context: { ...payload.context } };
}
export class WorldMapIpcError extends Error {
  readonly code: string;
  readonly context: Record<string, unknown> | undefined;
  constructor(payload: SerializedWorldMapError) {
    super(WorldMapIpcError.encode(payload));
    this.name = 'WorldMapIpcError';
    this.code = payload.code;
    this.context = payload.context;
  }
  private static encode(payload: SerializedWorldMapError): string {
    try {
      return JSON.stringify(payload);
    } catch {
      return JSON.stringify({ code: payload.code, message: payload.message });
    }
  }
}
export function toWorldMapIpcError(error: unknown): WorldMapIpcError {
  return new WorldMapIpcError(serializeWorldMapError(error));
}
