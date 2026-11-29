/**
 * Expression Authoring IPC contract (FACS AUTHORING-A).
 *
 * One atomic load / save pair for the FACS Authoring Workspace, in the existing
 * `dbentry` domain (it is an Expression write path, so it is NOT part of the
 * read-only `facsknowledge` domain). Main re-validates every request with the
 * same pure validator the Renderer uses for inline feedback, then writes
 * through the existing ExpressionService.
 *
 * Values are DOMAIN values: intensities are 0.0–1.0 (the UI may show 0–100 %,
 * conversion is a display concern only), laterality is an Expression-instance
 * value (never a Canonical AU definition), phase types reuse the existing
 * ONSET → PEAK → HOLD → RECOVERY model.
 *
 * Responses are a stable envelope — `{ ok: true, data }` or `{ ok: false, error }`
 * — so validation issues reach the Renderer intact instead of being flattened by
 * Electron's error wrapping.
 */

import type { ExpressionLibraryFields } from '@hairuibo/shared-types';

import type {
  BlinkMode,
  ExpressionMode,
  ExpressionPhaseType,
  GazeDirection,
  JawState,
  LipsState,
} from '@hairuibo/shared-types';
import type { DATABASE_ENTRY_CHANNELS } from './channels';

// ---- Domain value sets (typed against shared-types so they cannot drift) ----

export const EXPRESSION_MODES = ['STATIC', 'DYNAMIC'] as const satisfies readonly ExpressionMode[];
export const EXPRESSION_PHASE_TYPES = [
  'ONSET',
  'PEAK',
  'HOLD',
  'RECOVERY',
] as const satisfies readonly ExpressionPhaseType[];
/** Expression-instance laterality (same set the Knowledge resolver accepts). */
export const EXPRESSION_LATERALITIES = ['left', 'right', 'bilateral', 'unilateral'] as const;
export type ExpressionLaterality = (typeof EXPRESSION_LATERALITIES)[number];

export const GAZE_DIRECTIONS = [
  'FORWARD',
  'LEFT',
  'RIGHT',
  'UP',
  'DOWN',
  'TARGET',
  'AVERTED',
  'CUSTOM',
] as const satisfies readonly GazeDirection[];
export const BLINK_MODES = [
  'NONE',
  'NORMAL',
  'INCREASED',
  'SUPPRESSED',
  'CUSTOM',
] as const satisfies readonly BlinkMode[];
export const LIPS_STATES = [
  'NEUTRAL',
  'PRESSED',
  'PARTED',
  'PURSED',
  'TREMBLING',
  'SMILING',
  'CUSTOM',
] as const satisfies readonly LipsState[];
export const JAW_STATES = [
  'RELAXED',
  'TIGHT',
  'DROPPED',
  'SHIFTED',
  'CUSTOM',
] as const satisfies readonly JawState[];

export const EXPRESSION_AUTHORING_LIMITS = {
  nameMax: 120,
  textMax: 2000,
  noteMax: 500,
  metadataMax: 4000,
  maxAus: 64,
} as const;

export const AU_NUMBER_PATTERN = /^AU[1-9][0-9]*$/;

// ---- Channels (declared in DATABASE_ENTRY_CHANNELS / IPC_CHANNELS) ----

export type ExpressionAuthoringChannel =
  | (typeof DATABASE_ENTRY_CHANNELS)['EXPRESSION_AUTHORING_LOAD']
  | (typeof DATABASE_ENTRY_CHANNELS)['EXPRESSION_AUTHORING_SAVE'];

// ---- Content DTOs ----

export interface ExpressionDraftAuDto {
  /** Both set: independent L/R; absent: legacy intensity/laterality mode. */
  readonly leftValue?: number;
  readonly rightValue?: number;
  /** Canonical-form AU code `AU<n>` (no leading zeros, no normalization). */
  readonly auNumber: string;
  /** Domain value 0.0–1.0. */
  readonly intensity: number;
  /** One of EXPRESSION_LATERALITIES on save (validated); plain text on read (free-text column). */
  readonly laterality: string | null;
  /** Stored, not edited by the workspace; preserved across load/save. */
  readonly weight: number | null;
  readonly notes: string | null;
}

export interface ExpressionDraftPhaseDto {
  readonly phaseType: ExpressionPhaseType;
  /** Duration in seconds, stored as REAL; > 0 when set. */
  readonly duration: number | null;
  readonly performanceNote: string | null;
  /** Phase AU overrides (same AU may also exist in the base composition). */
  readonly aus: readonly ExpressionDraftAuDto[];
}

/**
 * State fields are the domain's enumerations on SAVE (validated) but plain text on READ: the
 * column is free text, so a record written elsewhere may carry a value outside the list.
 */
export interface ExpressionDraftPerformanceDto {
  readonly gazeDirection: string | null;
  readonly gazeIntensity: number | null;
  readonly gazeNotes: string | null;
  readonly blinkMode: string | null;
  readonly blinkRate: number | null;
  readonly blinkNotes: string | null;
  readonly lipsState: string | null;
  readonly lipsIntensity: number | null;
  readonly lipsNotes: string | null;
  readonly jawState: string | null;
  readonly jawIntensity: number | null;
  readonly jawNotes: string | null;
}

export interface ExpressionDraftContentDto extends ExpressionLibraryFields {
  readonly name: string;
  readonly description: string | null;
  readonly category: string | null;
  readonly mode: ExpressionMode;
  readonly emotionContext: string | null;
  readonly narrativeContext: string | null;
  /** The workspace's "acting notes". */
  readonly performanceDescription: string | null;
  readonly promptDescription: string | null;
  /** Opaque JSON text, preserved (e.g. the "derived from built-in" marker). */
  readonly metadata: string | null;
  readonly performance: ExpressionDraftPerformanceDto;
  readonly aus: readonly ExpressionDraftAuDto[];
  /** Saved only for DYNAMIC expressions; canonical order on read. */
  readonly phases: readonly ExpressionDraftPhaseDto[];
}

// ---- Requests / records ----

export interface LoadExpressionDraftRequest {
  readonly expressionId: string;
}

export interface SaveExpressionDraftRequest {
  /** null → create a new User Expression; otherwise update that User Expression. */
  readonly expressionId: string | null;
  readonly content: ExpressionDraftContentDto;
}

export interface ExpressionDraftRecordDto {
  readonly id: string;
  readonly isBuiltIn: boolean;
  /** False for built-in rows: they can be viewed and copied, never updated or deleted. */
  readonly editable: boolean;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly content: ExpressionDraftContentDto;
}

// ---- Validation ----

export type DraftIssueCode =
  | 'NAME_REQUIRED'
  | 'FIELD_TOO_LONG'
  | 'MODE_INVALID'
  | 'AU_CODE_INVALID'
  | 'AU_DUPLICATE'
  | 'AU_INTENSITY_RANGE'
  | 'AU_LATERALITY_INVALID'
  | 'AU_LIMIT'
  | 'PHASE_TYPE_INVALID'
  | 'PHASE_DUPLICATE'
  | 'PHASE_DURATION_INVALID'
  | 'VALUE_INVALID'
  | 'SHAPE_INVALID';

export interface DraftIssue {
  /** Field path, e.g. `aus[1].intensity` or `phases[0].aus[0].auNumber`. */
  readonly path: string;
  readonly code: DraftIssueCode;
  readonly message: string;
}

export type DraftValidationResult =
  | { readonly ok: true; readonly value: ExpressionDraftContentDto }
  | { readonly ok: false; readonly issues: readonly DraftIssue[] };

type Raw = Record<string, unknown>;

function isRaw(value: unknown): value is Raw {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

class Collector {
  readonly issues: DraftIssue[] = [];
  add(path: string, code: DraftIssueCode, message: string): void {
    this.issues.push({ path, code, message });
  }
}

function nullableText(
  raw: Raw,
  key: string,
  path: string,
  max: number,
  issues: Collector,
): string | null {
  const value = raw[key];
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') {
    issues.add(`${path}${key}`, 'VALUE_INVALID', `${key} must be text`);
    return null;
  }
  if (value.length > max) {
    issues.add(`${path}${key}`, 'FIELD_TOO_LONG', `${key} is longer than ${max} characters`);
    return null;
  }
  return value.length === 0 ? null : value;
}

function nullableNumber(
  raw: Raw,
  key: string,
  path: string,
  issues: Collector,
  range?: { readonly min: number; readonly max: number; readonly minExclusive?: boolean },
): number | null {
  const value = raw[key];
  if (value === undefined || value === null) return null;
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    issues.add(`${path}${key}`, 'VALUE_INVALID', `${key} must be a finite number`);
    return null;
  }
  if (range) {
    const below = range.minExclusive ? value <= range.min : value < range.min;
    if (below || value > range.max) {
      issues.add(`${path}${key}`, 'VALUE_INVALID', `${key} is out of range`);
      return null;
    }
  }
  return value;
}

function nullableEnum<T extends string>(
  raw: Raw,
  key: string,
  path: string,
  allowed: readonly T[],
  issues: Collector,
): T | null {
  const value = raw[key];
  if (value === undefined || value === null) return null;
  const found = allowed.find((candidate) => candidate === value);
  if (found === undefined) {
    issues.add(`${path}${key}`, 'VALUE_INVALID', `${key} is not a supported value`);
    return null;
  }
  return found;
}

function parseAus(
  value: unknown,
  path: string,
  issues: Collector,
  limit: number,
): ExpressionDraftAuDto[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    issues.add(path, 'SHAPE_INVALID', 'AU list must be an array');
    return [];
  }
  if (value.length > limit) {
    issues.add(path, 'AU_LIMIT', `at most ${limit} AUs are allowed`);
    return [];
  }
  const seen = new Set<string>();
  const out: ExpressionDraftAuDto[] = [];
  value.forEach((entry: unknown, index) => {
    const at = `${path}[${index}]`;
    if (!isRaw(entry)) {
      issues.add(at, 'SHAPE_INVALID', 'AU entry must be an object');
      return;
    }
    const code = entry['auNumber'];
    if (typeof code !== 'string' || !AU_NUMBER_PATTERN.test(code)) {
      issues.add(
        `${at}.auNumber`,
        'AU_CODE_INVALID',
        'AU code must look like AU12 (no leading zeros)',
      );
      return;
    }
    if (seen.has(code)) {
      issues.add(`${at}.auNumber`, 'AU_DUPLICATE', `${code} is already in the list`);
      return;
    }
    seen.add(code);
    const intensity = entry['intensity'];
    if (
      typeof intensity !== 'number' ||
      !Number.isFinite(intensity) ||
      intensity < 0 ||
      intensity > 1
    ) {
      issues.add(`${at}.intensity`, 'AU_INTENSITY_RANGE', 'intensity must be between 0 and 1');
      return;
    }
    let laterality: ExpressionLaterality | null = null;
    if (entry['laterality'] !== undefined && entry['laterality'] !== null) {
      const found = EXPRESSION_LATERALITIES.find((candidate) => candidate === entry['laterality']);
      if (found === undefined) {
        issues.add(`${at}.laterality`, 'AU_LATERALITY_INVALID', 'laterality is not supported');
        return;
      }
      laterality = found;
    }
    const leftValue = entry['leftValue'];
    const rightValue = entry['rightValue'];
    const sided = leftValue !== undefined || rightValue !== undefined;
    if (
      sided &&
      ![leftValue, rightValue].every(
        (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1,
      )
    ) {
      issues.add(
        at,
        'AU_INTENSITY_RANGE',
        'Both leftValue and rightValue must be finite intensities in [0,1]',
      );
      return;
    }
    out.push({
      ...(sided ? { leftValue: leftValue as number, rightValue: rightValue as number } : {}),
      auNumber: code,
      intensity,
      laterality,
      weight: nullableNumber(entry, 'weight', `${at}.`, issues),
      notes: nullableText(entry, 'notes', `${at}.`, EXPRESSION_AUTHORING_LIMITS.noteMax, issues),
    });
  });
  return out;
}

function parsePerformance(value: unknown, issues: Collector): ExpressionDraftPerformanceDto {
  const raw: Raw = isRaw(value) ? value : {};
  if (value !== undefined && value !== null && !isRaw(value))
    issues.add('performance', 'SHAPE_INVALID', 'performance must be an object');
  const p = 'performance.';
  const unit = { min: 0, max: 1 } as const;
  const note = EXPRESSION_AUTHORING_LIMITS.noteMax;
  return {
    gazeDirection: nullableEnum(raw, 'gazeDirection', p, GAZE_DIRECTIONS, issues),
    gazeIntensity: nullableNumber(raw, 'gazeIntensity', p, issues, unit),
    gazeNotes: nullableText(raw, 'gazeNotes', p, note, issues),
    blinkMode: nullableEnum(raw, 'blinkMode', p, BLINK_MODES, issues),
    blinkRate: nullableNumber(raw, 'blinkRate', p, issues, { min: 0, max: 1000 }),
    blinkNotes: nullableText(raw, 'blinkNotes', p, note, issues),
    lipsState: nullableEnum(raw, 'lipsState', p, LIPS_STATES, issues),
    lipsIntensity: nullableNumber(raw, 'lipsIntensity', p, issues, unit),
    lipsNotes: nullableText(raw, 'lipsNotes', p, note, issues),
    jawState: nullableEnum(raw, 'jawState', p, JAW_STATES, issues),
    jawIntensity: nullableNumber(raw, 'jawIntensity', p, issues, unit),
    jawNotes: nullableText(raw, 'jawNotes', p, note, issues),
  };
}

function parsePhases(value: unknown, issues: Collector): ExpressionDraftPhaseDto[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    issues.add('phases', 'SHAPE_INVALID', 'phases must be an array');
    return [];
  }
  const seen = new Set<string>();
  const out: ExpressionDraftPhaseDto[] = [];
  value.forEach((entry: unknown, index) => {
    const at = `phases[${index}]`;
    if (!isRaw(entry)) {
      issues.add(at, 'SHAPE_INVALID', 'phase must be an object');
      return;
    }
    const phaseType = EXPRESSION_PHASE_TYPES.find((candidate) => candidate === entry['phaseType']);
    if (phaseType === undefined) {
      issues.add(
        `${at}.phaseType`,
        'PHASE_TYPE_INVALID',
        'phase must be ONSET, PEAK, HOLD or RECOVERY',
      );
      return;
    }
    if (seen.has(phaseType)) {
      issues.add(`${at}.phaseType`, 'PHASE_DUPLICATE', `${phaseType} appears more than once`);
      return;
    }
    seen.add(phaseType);
    const rawDuration = entry['duration'];
    let duration: number | null = null;
    if (rawDuration !== undefined && rawDuration !== null) {
      if (typeof rawDuration !== 'number' || !Number.isFinite(rawDuration) || rawDuration <= 0) {
        issues.add(`${at}.duration`, 'PHASE_DURATION_INVALID', 'duration must be greater than 0');
        return;
      }
      duration = rawDuration;
    }
    out.push({
      phaseType,
      duration,
      performanceNote: nullableText(
        entry,
        'performanceNote',
        `${at}.`,
        EXPRESSION_AUTHORING_LIMITS.noteMax,
        issues,
      ),
      aus: parseAus(entry['aus'], `${at}.aus`, issues, EXPRESSION_AUTHORING_LIMITS.maxAus),
    });
  });
  return out;
}

/** Optional detail fields extend the existing atomic authoring write path. */
function parseLibraryFields(input: Raw, issues: Collector): ExpressionLibraryFields {
  const out: {
    facialRegion?: string | null;
    tags?: { tag: string; namespace: string }[];
    references?: {
      assetId: string;
      role: 'FACE_REFERENCE' | 'PERFORMANCE_VIDEO' | 'OTHER';
      notes: string | null;
    }[];
  } = {};
  if (input['facialRegion'] !== undefined)
    out.facialRegion = nullableText(input, 'facialRegion', '', 120, issues);
  if (input['tags'] !== undefined) {
    const tags = input['tags'];
    if (!Array.isArray(tags) || tags.length > 64)
      issues.add('tags', 'SHAPE_INVALID', 'Expected up to 64 tags');
    else {
      out.tags = [];
      const seen = new Set<string>();
      for (const raw of tags as unknown[]) {
        if (
          !isRaw(raw) ||
          typeof raw['tag'] !== 'string' ||
          !raw['tag'].trim() ||
          raw['tag'].length > 120 ||
          typeof raw['namespace'] !== 'string' ||
          !raw['namespace'].trim() ||
          raw['namespace'].length > 120
        ) {
          issues.add('tags', 'VALUE_INVALID', 'Invalid tag');
          continue;
        }
        const key = JSON.stringify([raw['tag'], raw['namespace']]);
        if (seen.has(key)) {
          issues.add('tags', 'VALUE_INVALID', 'Duplicate tag');
          continue;
        }
        seen.add(key);
        out.tags.push({ tag: raw['tag'], namespace: raw['namespace'] });
      }
    }
  }
  if (input['references'] !== undefined) {
    const refs = input['references'];
    if (!Array.isArray(refs) || refs.length > 64)
      issues.add('references', 'SHAPE_INVALID', 'Expected up to 64 asset references');
    else {
      out.references = [];
      for (const raw of refs as unknown[]) {
        if (
          !isRaw(raw) ||
          typeof raw['assetId'] !== 'string' ||
          !/^[a-zA-Z0-9_-]{1,128}$/.test(raw['assetId'])
        ) {
          issues.add('references', 'VALUE_INVALID', 'Asset ID required (no path or media bytes)');
          continue;
        }
        const role = (['FACE_REFERENCE', 'PERFORMANCE_VIDEO', 'OTHER'] as const).find(
          (value) => value === raw['role'],
        );
        if (!role) {
          issues.add('references', 'VALUE_INVALID', 'Invalid asset role');
          continue;
        }
        out.references.push({
          assetId: raw['assetId'],
          role,
          notes: nullableText(raw, 'notes', 'references.', 500, issues),
        });
      }
    }
  }
  return out;
}

/**
 * Validate AND normalize a draft content object. Used by the Renderer for inline feedback and by
 * Main as the trust boundary (Main rebuilds a clean object from the validated values). Unknown
 * keys are ignored by the rebuild, never forwarded.
 */
export function validateExpressionDraftContent(input: unknown): DraftValidationResult {
  const issues = new Collector();
  if (!isRaw(input)) {
    return {
      ok: false,
      issues: [{ path: '', code: 'SHAPE_INVALID', message: 'draft must be an object' }],
    };
  }
  const limits = EXPRESSION_AUTHORING_LIMITS;
  const name = typeof input['name'] === 'string' ? input['name'].trim() : '';
  if (name.length === 0) issues.add('name', 'NAME_REQUIRED', 'name is required');
  else if (name.length > limits.nameMax)
    issues.add('name', 'FIELD_TOO_LONG', `name is longer than ${limits.nameMax} characters`);

  const mode = EXPRESSION_MODES.find((candidate) => candidate === input['mode']);
  if (mode === undefined) issues.add('mode', 'MODE_INVALID', 'mode must be STATIC or DYNAMIC');

  const content = {
    ...parseLibraryFields(input, issues),
    name,
    description: nullableText(input, 'description', '', limits.textMax, issues),
    category: nullableText(input, 'category', '', limits.nameMax, issues),
    mode: mode ?? 'STATIC',
    emotionContext: nullableText(input, 'emotionContext', '', limits.textMax, issues),
    narrativeContext: nullableText(input, 'narrativeContext', '', limits.textMax, issues),
    performanceDescription: nullableText(
      input,
      'performanceDescription',
      '',
      limits.textMax,
      issues,
    ),
    promptDescription: nullableText(input, 'promptDescription', '', limits.textMax, issues),
    metadata: nullableText(input, 'metadata', '', limits.metadataMax, issues),
    performance: parsePerformance(input['performance'], issues),
    aus: parseAus(input['aus'], 'aus', issues, limits.maxAus),
    phases: parsePhases(input['phases'], issues),
  } satisfies ExpressionDraftContentDto;

  if (issues.issues.length > 0) return { ok: false, issues: issues.issues };
  return { ok: true, value: content };
}

// ---- Response envelope ----

export type ExpressionAuthoringErrorCategory =
  'INVALID_INPUT' | 'NOT_FOUND' | 'FORBIDDEN' | 'UNAVAILABLE' | 'INTERNAL';

export interface ExpressionAuthoringErrorDto {
  readonly code: string;
  readonly message: string;
  readonly category: ExpressionAuthoringErrorCategory;
  /** Present for INVALID_INPUT produced by draft validation. */
  readonly issues?: readonly DraftIssue[];
}

export type ExpressionAuthoringResponse<TData> =
  | { readonly ok: true; readonly data: TData }
  | { readonly ok: false; readonly error: ExpressionAuthoringErrorDto };

export interface ExpressionAuthoringRequestMap {
  readonly 'hairuibo:dbentry:expression-authoring-load': LoadExpressionDraftRequest;
  readonly 'hairuibo:dbentry:expression-authoring-save': SaveExpressionDraftRequest;
}

export interface ExpressionAuthoringResponseMap {
  readonly 'hairuibo:dbentry:expression-authoring-load': ExpressionAuthoringResponse<ExpressionDraftRecordDto>;
  readonly 'hairuibo:dbentry:expression-authoring-save': ExpressionAuthoringResponse<ExpressionDraftRecordDto>;
}
