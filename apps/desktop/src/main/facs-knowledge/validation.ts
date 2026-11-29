/**
 * Request validation for the FACS Knowledge IPC boundary.
 *
 * Main never trusts the Renderer: every request is checked against an exact
 * allow-list of keys, scalar types and domain ranges, and a NEW clean object is
 * rebuilt from the validated values (the Renderer object is never forwarded).
 * Unknown keys — including anything path-like (packPath, bundleDir, file, …),
 * raw SQL, provider objects, F02 mappings or canonical-authority claims — are
 * rejected, not ignored.
 *
 * Failures throw KNOWLEDGE_INVALID_QUERY with a short, content-free context.
 */

import { FACS_KNOWLEDGE_ERROR_CODES, HairuiboError } from '@hairuibo/error-codes';
import { AU_CODE_PATTERN, SEARCH_MAX_LIMIT } from '@hairuibo/facs-knowledge-core';
import type {
  FacsAuOverrideDto,
  FacsCoordinationOverrideDto,
  FacsExpressionRefDto,
  FacsKnowledgeAuRequest,
  FacsKnowledgeExpressionIdRequest,
  FacsKnowledgeListBuiltInExpressionsRequest,
  FacsKnowledgePerformanceProfileRequest,
  FacsKnowledgeProvenanceRequest,
  FacsKnowledgeResolveRequest,
  FacsKnowledgeRuntimeCapabilityRequest,
  FacsKnowledgeSearchRequest,
  FacsLaterality,
  FacsPerformanceOverridesDto,
  FacsPhaseType,
} from '@hairuibo/ipc-contracts';

const INVALID = FACS_KNOWLEDGE_ERROR_CODES.KNOWLEDGE_INVALID_QUERY;

export const MAX_SEARCH_QUERY_LENGTH = 100;
const MAX_ID_LENGTH = 128;
const MAX_TEXT_LENGTH = 512;
const MAX_LIST_ITEMS = 64;
const MAX_NOTES = 32;
const MAX_RECORD_KEYS = 16;
const MAX_KEY_LENGTH = 64;

const SCOPES = ['SYSTEM', 'USER', 'PROJECT'] as const;
const LATERALITIES: readonly FacsLaterality[] = ['left', 'right', 'bilateral', 'unilateral'];
const PHASES: readonly FacsPhaseType[] = ['ONSET', 'PEAK', 'HOLD', 'RECOVERY'];
const COORDINATION_SLOTS = ['gaze', 'blink', 'headPose', 'jaw', 'lips', 'asymmetry'] as const;
const TIER_PATTERN = /^[A-Z][A-Z_]{0,63}$/;
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

function invalid(what: string, field?: string): never {
  throw new HairuiboError(INVALID, `Invalid ${what}`, field === undefined ? {} : { field });
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function record(value: unknown, what: string): Record<string, unknown> {
  if (!isPlainObject(value)) invalid(`${what} (object required)`);
  return value;
}

function exactKeys(value: Record<string, unknown>, allowed: readonly string[], what: string): void {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) invalid(`${what} (unknown field)`, key.slice(0, 32));
  }
}

function text(value: unknown, field: string, max = MAX_TEXT_LENGTH): string {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.length > max ||
    CONTROL_CHARS.test(value)
  )
    invalid('text value', field);
  return value;
}

function id(value: unknown, field: string): string {
  const parsed = text(value, field, MAX_ID_LENGTH);
  if (parsed.trim() !== parsed) invalid('identifier', field);
  return parsed;
}

function auCode(value: unknown, field: string): string {
  if (typeof value !== 'string' || !AU_CODE_PATTERN.test(value)) invalid('AU code', field);
  return value;
}

function finite(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) invalid('number', field);
  return value;
}

// ---- simple requests ----

export function validateSearch(request: unknown): FacsKnowledgeSearchRequest {
  const body = record(request, 'search request');
  exactKeys(body, ['query', 'limit'], 'search request');
  const raw = body['query'];
  if (typeof raw !== 'string' || CONTROL_CHARS.test(raw)) invalid('search query', 'query');
  const query = raw.trim();
  if (query.length === 0 || query.length > MAX_SEARCH_QUERY_LENGTH)
    invalid('search query', 'query');
  if (body['limit'] === undefined) return { query };
  const limit = body['limit'];
  if (
    typeof limit !== 'number' ||
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > SEARCH_MAX_LIMIT
  )
    invalid('search limit', 'limit');
  return { query, limit };
}

export function validateAuRequest(request: unknown): FacsKnowledgeAuRequest {
  const body = record(request, 'AU request');
  exactKeys(body, ['auCode'], 'AU request');
  return { auCode: auCode(body['auCode'], 'auCode') };
}

export function validateExpressionId(request: unknown): FacsKnowledgeExpressionIdRequest {
  const body = record(request, 'expression request');
  exactKeys(body, ['id'], 'expression request');
  return { id: id(body['id'], 'id') };
}

export function validateListBuiltIns(request: unknown): FacsKnowledgeListBuiltInExpressionsRequest {
  if (request === undefined || request === null) return {};
  const body = record(request, 'list request');
  exactKeys(body, ['tier'], 'list request');
  if (body['tier'] === undefined) return {};
  const tier = body['tier'];
  if (typeof tier !== 'string' || !TIER_PATTERN.test(tier)) invalid('tier', 'tier');
  return { tier };
}

export function validateProfileRequest(request: unknown): FacsKnowledgePerformanceProfileRequest {
  const body = record(request, 'profile request');
  exactKeys(body, ['profileId'], 'profile request');
  return { profileId: auCode(body['profileId'], 'profileId') };
}

export function validateRuntimeCapability(request: unknown): FacsKnowledgeRuntimeCapabilityRequest {
  if (request === undefined || request === null) return {};
  const body = record(request, 'runtime capability request');
  exactKeys(body, ['providerId'], 'runtime capability request');
  if (body['providerId'] === undefined) return {};
  return { providerId: id(body['providerId'], 'providerId') };
}

export function validateProvenanceRequest(request: unknown): FacsKnowledgeProvenanceRequest {
  const body = record(request, 'provenance request');
  exactKeys(body, ['knowledgeId'], 'provenance request');
  return { knowledgeId: id(body['knowledgeId'], 'knowledgeId') };
}

// ---- resolve ----

function expressionRef(value: unknown): FacsExpressionRefDto {
  const body = record(value, 'expression ref');
  exactKeys(body, ['scope', 'id'], 'expression ref');
  const scope = SCOPES.find((candidate) => candidate === body['scope']);
  if (scope === undefined) invalid('expression scope', 'scope');
  return { scope, id: id(body['id'], 'id') };
}

function coordination(value: unknown, field: string): FacsCoordinationOverrideDto {
  if (typeof value === 'string') return text(value, field);
  const body = record(value, field);
  const keys = Object.keys(body);
  if (keys.length === 0 || keys.length > MAX_RECORD_KEYS) invalid('override record', field);
  const out: Record<string, string | number> = {};
  for (const key of keys) {
    if (key.length === 0 || key.length > MAX_KEY_LENGTH || CONTROL_CHARS.test(key))
      invalid('override record key', field);
    const item = body[key];
    out[key] =
      typeof item === 'string' ? text(item, `${field}.${key}`) : finite(item, `${field}.${key}`);
  }
  return out;
}

function auOverride(value: unknown, index: number): FacsAuOverrideDto {
  const field = `aus[${index}]`;
  const body = record(value, field);
  exactKeys(body, ['auNumber', 'active', 'intensity', 'laterality', 'weight'], field);
  const out: {
    auNumber: string;
    active?: boolean;
    intensity?: number;
    laterality?: FacsLaterality;
    weight?: number;
  } = { auNumber: auCode(body['auNumber'], `${field}.auNumber`) };
  if (body['active'] !== undefined) {
    if (typeof body['active'] !== 'boolean') invalid('AU active flag', `${field}.active`);
    out.active = body['active'];
  }
  if (body['intensity'] !== undefined) {
    const intensity = finite(body['intensity'], `${field}.intensity`);
    if (intensity < 0 || intensity > 1) invalid('AU intensity (0.0-1.0)', `${field}.intensity`);
    out.intensity = intensity;
  }
  if (body['laterality'] !== undefined) {
    const laterality = LATERALITIES.find((candidate) => candidate === body['laterality']);
    if (laterality === undefined) invalid('AU laterality', `${field}.laterality`);
    out.laterality = laterality;
  }
  if (body['weight'] !== undefined) out.weight = finite(body['weight'], `${field}.weight`);
  return out;
}

function overrides(value: unknown): FacsPerformanceOverridesDto {
  const body = record(value, 'overrides');
  exactKeys(
    body,
    ['aus', 'timing', 'temporalProfile', 'intensityProfile', 'actingNotes', ...COORDINATION_SLOTS],
    'overrides',
  );
  const out: {
    -readonly [K in keyof FacsPerformanceOverridesDto]: FacsPerformanceOverridesDto[K];
  } = {};
  if (body['aus'] !== undefined) {
    const list = body['aus'];
    if (!Array.isArray(list) || list.length > MAX_LIST_ITEMS) invalid('AU overrides', 'aus');
    out.aus = (list as unknown[]).map((item, index) => auOverride(item, index));
  }
  if (body['timing'] !== undefined) {
    const timing = record(body['timing'], 'timing override');
    const clean: { [phase in FacsPhaseType]?: { duration: number } } = {};
    for (const key of Object.keys(timing)) {
      const phase = PHASES.find((candidate) => candidate === key);
      if (phase === undefined) invalid('phase type', key.slice(0, 16));
      const entry = record(timing[key], `timing.${key}`);
      exactKeys(entry, ['duration'], `timing.${key}`);
      const duration = finite(entry['duration'], `timing.${key}.duration`);
      if (duration <= 0) invalid('phase duration (> 0)', `timing.${key}.duration`);
      clean[phase] = { duration };
    }
    out.timing = clean;
  }
  if (body['temporalProfile'] !== undefined)
    out.temporalProfile = text(body['temporalProfile'], 'temporalProfile');
  if (body['intensityProfile'] !== undefined)
    out.intensityProfile = text(body['intensityProfile'], 'intensityProfile');
  for (const slot of COORDINATION_SLOTS) {
    if (body[slot] !== undefined) out[slot] = coordination(body[slot], slot);
  }
  if (body['actingNotes'] !== undefined) {
    const notes = body['actingNotes'];
    if (!Array.isArray(notes) || notes.length > MAX_NOTES) invalid('acting notes', 'actingNotes');
    out.actingNotes = (notes as unknown[]).map((note, index) =>
      text(note, `actingNotes[${index}]`),
    );
  }
  return out;
}

export function validateResolve(request: unknown): FacsKnowledgeResolveRequest {
  const body = record(request, 'resolve request');
  exactKeys(body, ['expression', 'performanceProfileIds', 'overrides'], 'resolve request');
  if (body['expression'] === undefined)
    invalid('resolve request (expression required)', 'expression');
  const out: {
    expression: FacsExpressionRefDto;
    performanceProfileIds?: readonly string[];
    overrides?: FacsPerformanceOverridesDto;
  } = { expression: expressionRef(body['expression']) };
  if (body['performanceProfileIds'] !== undefined) {
    const ids = body['performanceProfileIds'];
    if (!Array.isArray(ids) || ids.length > MAX_LIST_ITEMS)
      invalid('profile id list', 'performanceProfileIds');
    out.performanceProfileIds = (ids as unknown[]).map((item, index) =>
      auCode(item, `performanceProfileIds[${index}]`),
    );
  }
  if (body['overrides'] !== undefined) out.overrides = overrides(body['overrides']);
  return out;
}
