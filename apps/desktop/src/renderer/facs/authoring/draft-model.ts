/**
 * Expression Draft (FACS Authoring) — the editable, in-memory state of one expression.
 *
 * Pure data + pure operations. No IPC, no React. The draft is edited freely in the
 * Renderer and only crosses to Main as one typed `ExpressionDraftContentDto` on save.
 *
 * Value policy:
 * - `intensity` is the DOMAIN value 0.0–1.0 (what is persisted). The UI shows whole
 *   percent; `toPercent` / `fromPercent` are display conversions only.
 * - `laterality` is an Expression-INSTANCE value (never a Canonical AU definition).
 * - Phase types reuse the existing ONSET → PEAK → HOLD → RECOVERY model.
 *
 * Persisted vs draft-only (see FIELD_PERSISTENCE):
 * - `enabled` (mute for preview) is draft-only: muted AUs are NOT saved.
 * - independent left/right values persist; head pose has no domain field.
 */

import {
  AU_NUMBER_PATTERN,
  EXPRESSION_LATERALITIES,
  EXPRESSION_PHASE_TYPES,
} from '@hairuibo/ipc-contracts';
import type { ExpressionLibraryFields } from '@hairuibo/shared-types';

import type {
  ExpressionDraftAuDto,
  ExpressionDraftContentDto,
  ExpressionDraftPerformanceDto,
  ExpressionDraftRecordDto,
  ExpressionLaterality,
  FacsBuiltInExpressionDto,
  JsonRecordDto,
  JsonValue,
} from '@hairuibo/ipc-contracts';
import type { ExpressionMode, ExpressionPhaseType } from '@hairuibo/shared-types';

export { EXPRESSION_LATERALITIES, EXPRESSION_PHASE_TYPES };

// ---- Draft types ----

export interface DraftAu {
  /** Both set: independent L/R; absent: legacy intensity/laterality mode. */
  readonly leftValue?: number;
  readonly rightValue?: number;
  readonly auNumber: string;
  /** Domain value 0.0–1.0. */
  readonly intensity: number;
  readonly laterality: ExpressionLaterality | null;
  /** Draft-only preview mute. Muted AUs are excluded from save. */
  readonly enabled: boolean;
  /** Stored by the domain but not edited here; preserved across load / save. */
  readonly weight: number | null;
  readonly notes: string | null;
}

export interface DraftPhase {
  readonly phaseType: ExpressionPhaseType;
  readonly duration: number | null;
  readonly performanceNote: string | null;
  readonly aus: readonly DraftAu[];
}

export interface ExpressionDraft extends ExpressionLibraryFields {
  readonly name: string;
  readonly description: string;
  readonly category: string;
  readonly mode: ExpressionMode;
  readonly emotionContext: string;
  readonly narrativeContext: string;
  /** The workspace's "acting notes" (persisted as performanceDescription). */
  readonly actingNotes: string;
  readonly promptDescription: string;
  /** Opaque JSON text preserved from the stored record (e.g. derived-from-built-in marker). */
  readonly metadata: string | null;
  readonly performance: ExpressionDraftPerformanceDto;
  readonly aus: readonly DraftAu[];
  readonly phases: readonly DraftPhase[];
}

export type FieldPersistence = 'persisted' | 'draft-only' | 'future';

/** What is saved, what only lives in the draft, and what is reserved (reported in AUTHORING-A). */
export const FIELD_PERSISTENCE: Readonly<Record<string, FieldPersistence>> = {
  name: 'persisted',
  description: 'persisted',
  category: 'persisted',
  mode: 'persisted',
  'aus.auNumber': 'persisted',
  'aus.intensity': 'persisted',
  'aus.laterality': 'persisted',
  'aus.enabled': 'draft-only',
  'phases.phaseType': 'persisted',
  'phases.duration': 'persisted',
  'phases.performanceNote': 'persisted',
  'phases.aus': 'persisted',
  gaze: 'persisted',
  blink: 'persisted',
  lips: 'persisted',
  jaw: 'persisted',
  actingNotes: 'persisted',
  emotionContext: 'persisted',
  narrativeContext: 'persisted',
  headPose: 'future',
  'aus.leftValue': 'persisted',
  'aus.rightValue': 'persisted',
  facialRegion: 'persisted',
  tags: 'persisted',
  references: 'persisted',
};

// ---- Display conversions (UI ↔ domain) ----

/** Domain 0–1 → whole percent for display. */
export function toPercent(intensity: number): number {
  return Math.round(intensity * 100);
}

/** Whole percent from the UI → domain 0–1 (clamped, 0.01 steps). */
export function fromPercent(percent: number): number {
  if (!Number.isFinite(percent)) return 0;
  return Math.min(100, Math.max(0, Math.round(percent))) / 100;
}

// ---- Construction ----

export const EMPTY_PERFORMANCE: ExpressionDraftPerformanceDto = {
  gazeDirection: null,
  gazeIntensity: null,
  gazeNotes: null,
  blinkMode: null,
  blinkRate: null,
  blinkNotes: null,
  lipsState: null,
  lipsIntensity: null,
  lipsNotes: null,
  jawState: null,
  jawIntensity: null,
  jawNotes: null,
};

export function createEmptyDraft(): ExpressionDraft {
  return {
    name: '',
    description: '',
    category: '',
    mode: 'STATIC',
    emotionContext: '',
    narrativeContext: '',
    actingNotes: '',
    promptDescription: '',
    metadata: null,
    performance: EMPTY_PERFORMANCE,
    aus: [],
    phases: [],
  };
}

function auFromDto(dto: ExpressionDraftAuDto): DraftAu {
  const laterality = EXPRESSION_LATERALITIES.find((value) => value === dto.laterality) ?? null;
  return {
    auNumber: dto.auNumber,
    intensity: dto.intensity,
    ...(dto.leftValue !== undefined && dto.rightValue !== undefined
      ? { leftValue: dto.leftValue, rightValue: dto.rightValue }
      : {}),
    laterality,
    enabled: true,
    weight: dto.weight,
    notes: dto.notes,
  };
}

/** Build a draft from a stored record (the authoritative persisted state). */
export function draftFromRecord(record: ExpressionDraftRecordDto): ExpressionDraft {
  const c = record.content;
  return {
    ...(c.facialRegion !== undefined ? { facialRegion: c.facialRegion } : {}),
    ...(c.tags !== undefined ? { tags: c.tags } : {}),
    ...(c.references !== undefined ? { references: c.references } : {}),
    name: c.name,
    description: c.description ?? '',
    category: c.category ?? '',
    mode: c.mode,
    emotionContext: c.emotionContext ?? '',
    narrativeContext: c.narrativeContext ?? '',
    actingNotes: c.performanceDescription ?? '',
    promptDescription: c.promptDescription ?? '',
    metadata: c.metadata,
    performance: c.performance,
    aus: c.aus.map(auFromDto),
    phases: c.phases.map((phase) => ({
      phaseType: phase.phaseType,
      duration: phase.duration,
      performanceNote: phase.performanceNote,
      aus: phase.aus.map(auFromDto),
    })),
  };
}

const blankToNull = (value: string): string | null => (value.trim().length === 0 ? null : value);

function auToDto(au: DraftAu): ExpressionDraftAuDto {
  return {
    auNumber: au.auNumber,
    intensity: au.intensity,
    ...(au.leftValue !== undefined && au.rightValue !== undefined
      ? { leftValue: au.leftValue, rightValue: au.rightValue }
      : {}),
    laterality: au.laterality,
    weight: au.weight,
    notes: au.notes,
  };
}

/**
 * Draft → the typed save payload. Muted AUs are excluded; phases are included only for DYNAMIC
 * expressions and only in canonical order (the domain order is fixed, not user-ordered).
 */
export function toSaveContent(draft: ExpressionDraft): ExpressionDraftContentDto {
  const phases =
    draft.mode === 'DYNAMIC'
      ? [...draft.phases]
          .sort(
            (left, right) =>
              EXPRESSION_PHASE_TYPES.indexOf(left.phaseType) -
              EXPRESSION_PHASE_TYPES.indexOf(right.phaseType),
          )
          .map((phase) => ({
            phaseType: phase.phaseType,
            duration: phase.duration,
            performanceNote: blankToNull(phase.performanceNote ?? ''),
            aus: phase.aus.filter((au) => au.enabled).map(auToDto),
          }))
      : [];
  return {
    ...(draft.facialRegion !== undefined ? { facialRegion: draft.facialRegion } : {}),
    ...(draft.tags !== undefined ? { tags: draft.tags } : {}),
    ...(draft.references !== undefined ? { references: draft.references } : {}),
    name: draft.name.trim(),
    description: blankToNull(draft.description),
    category: blankToNull(draft.category),
    mode: draft.mode,
    emotionContext: blankToNull(draft.emotionContext),
    narrativeContext: blankToNull(draft.narrativeContext),
    performanceDescription: blankToNull(draft.actingNotes),
    promptDescription: blankToNull(draft.promptDescription),
    metadata: draft.metadata,
    performance: draft.performance,
    aus: draft.aus.filter((au) => au.enabled).map(auToDto),
    phases,
  };
}

// ---- Change tracking ----

/** Value equality of two drafts (drives the DIRTY state). */
export function draftsEqual(left: ExpressionDraft, right: ExpressionDraft): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

/** Number of AUs (base + phase) that are muted and therefore will NOT be saved. */
export function countMutedAus(draft: ExpressionDraft): number {
  const base = draft.aus.filter((au) => !au.enabled).length;
  const phases = draft.phases.reduce(
    (sum, phase) => sum + phase.aus.filter((au) => !au.enabled).length,
    0,
  );
  return base + phases;
}

// ---- AU operations (pure, return a new draft or an error code) ----

export type DraftOpError = 'AU_CODE_INVALID' | 'AU_DUPLICATE' | 'PHASE_EXISTS' | 'PHASE_MISSING';
export type DraftOpResult =
  | { readonly ok: true; readonly draft: ExpressionDraft }
  | { readonly ok: false; readonly error: DraftOpError };

/** Starting intensity for a newly added AU (a user-editable runtime value, not evidence). */
export const DEFAULT_AU_INTENSITY = 0.5;

function newAu(auNumber: string, intensity = DEFAULT_AU_INTENSITY): DraftAu {
  return {
    auNumber,
    intensity,
    laterality: ['AU36', 'AU46'].includes(auNumber) ? 'left' : null,
    enabled: true,
    weight: null,
    notes: null,
  };
}

const byAuNumber = (left: DraftAu, right: DraftAu): number =>
  Number(left.auNumber.slice(2)) - Number(right.auNumber.slice(2));

export function addAu(draft: ExpressionDraft, auNumber: string): DraftOpResult {
  if (!AU_NUMBER_PATTERN.test(auNumber)) return { ok: false, error: 'AU_CODE_INVALID' };
  if (draft.aus.some((au) => au.auNumber === auNumber)) return { ok: false, error: 'AU_DUPLICATE' };
  return { ok: true, draft: { ...draft, aus: [...draft.aus, newAu(auNumber)].sort(byAuNumber) } };
}

export function removeAu(draft: ExpressionDraft, auNumber: string): ExpressionDraft {
  return { ...draft, aus: draft.aus.filter((au) => au.auNumber !== auNumber) };
}

export type AuPatch = Partial<Pick<DraftAu, 'intensity' | 'laterality' | 'enabled'>>;

function patchAu(list: readonly DraftAu[], auNumber: string, patch: AuPatch): DraftAu[] {
  return list.map((au) =>
    au.auNumber === auNumber
      ? {
          ...au,
          ...(patch.intensity !== undefined || patch.laterality !== undefined
            ? { leftValue: undefined, rightValue: undefined }
            : {}),
          ...patch,
        }
      : au,
  );
}

export function updateAu(
  draft: ExpressionDraft,
  auNumber: string,
  patch: AuPatch,
): ExpressionDraft {
  return { ...draft, aus: patchAu(draft.aus, auNumber, patch) };
}

export function setMode(draft: ExpressionDraft, mode: ExpressionMode): ExpressionDraft {
  return { ...draft, mode };
}

// ---- Phase operations ----

const sortPhases = (phases: readonly DraftPhase[]): DraftPhase[] =>
  [...phases].sort(
    (left, right) =>
      EXPRESSION_PHASE_TYPES.indexOf(left.phaseType) -
      EXPRESSION_PHASE_TYPES.indexOf(right.phaseType),
  );

export function addPhase(draft: ExpressionDraft, phaseType: ExpressionPhaseType): DraftOpResult {
  if (draft.phases.some((phase) => phase.phaseType === phaseType))
    return { ok: false, error: 'PHASE_EXISTS' };
  const phase: DraftPhase = { phaseType, duration: null, performanceNote: null, aus: [] };
  return { ok: true, draft: { ...draft, phases: sortPhases([...draft.phases, phase]) } };
}

export function removePhase(
  draft: ExpressionDraft,
  phaseType: ExpressionPhaseType,
): ExpressionDraft {
  return { ...draft, phases: draft.phases.filter((phase) => phase.phaseType !== phaseType) };
}

export interface PhasePatch {
  readonly duration?: number | null;
  readonly performanceNote?: string | null;
}

export function updatePhase(
  draft: ExpressionDraft,
  phaseType: ExpressionPhaseType,
  patch: PhasePatch,
): ExpressionDraft {
  return {
    ...draft,
    phases: draft.phases.map((phase) =>
      phase.phaseType === phaseType ? { ...phase, ...patch } : phase,
    ),
  };
}

function mapPhase(
  draft: ExpressionDraft,
  phaseType: ExpressionPhaseType,
  fn: (phase: DraftPhase) => DraftPhase,
): ExpressionDraft {
  return {
    ...draft,
    phases: draft.phases.map((phase) => (phase.phaseType === phaseType ? fn(phase) : phase)),
  };
}

/** Add a phase AU override; starts from the base AU's intensity when it exists. */
export function addPhaseAu(
  draft: ExpressionDraft,
  phaseType: ExpressionPhaseType,
  auNumber: string,
): DraftOpResult {
  const phase = draft.phases.find((candidate) => candidate.phaseType === phaseType);
  if (phase === undefined) return { ok: false, error: 'PHASE_MISSING' };
  if (!AU_NUMBER_PATTERN.test(auNumber)) return { ok: false, error: 'AU_CODE_INVALID' };
  if (phase.aus.some((au) => au.auNumber === auNumber)) return { ok: false, error: 'AU_DUPLICATE' };
  const base = draft.aus.find((au) => au.auNumber === auNumber);
  const created: DraftAu = {
    ...newAu(auNumber, base?.intensity ?? DEFAULT_AU_INTENSITY),
    laterality: base?.laterality ?? null,
    ...(base?.leftValue !== undefined && base.rightValue !== undefined
      ? { leftValue: base.leftValue, rightValue: base.rightValue }
      : {}),
  };
  return {
    ok: true,
    draft: mapPhase(draft, phaseType, (current) => ({
      ...current,
      aus: [...current.aus, created].sort(byAuNumber),
    })),
  };
}

export function updatePhaseAu(
  draft: ExpressionDraft,
  phaseType: ExpressionPhaseType,
  auNumber: string,
  patch: AuPatch,
): ExpressionDraft {
  return mapPhase(draft, phaseType, (phase) => ({
    ...phase,
    aus: patchAu(phase.aus, auNumber, patch),
  }));
}

export function removePhaseAu(
  draft: ExpressionDraft,
  phaseType: ExpressionPhaseType,
  auNumber: string,
): ExpressionDraft {
  return mapPhase(draft, phaseType, (phase) => ({
    ...phase,
    aus: phase.aus.filter((au) => au.auNumber !== auNumber),
  }));
}

// ---- Performance coordination ----

export function setPerformance(
  draft: ExpressionDraft,
  patch: Partial<ExpressionDraftPerformanceDto>,
): ExpressionDraft {
  return { ...draft, performance: { ...draft.performance, ...patch } };
}

// ---- Built-in → user copy ----

export interface BuiltInCopy {
  readonly draft: ExpressionDraft;
  /** Pack descriptors that are not a single plain AU code (e.g. "AU6|AU7"); not copied. */
  readonly skippedDescriptors: readonly string[];
}

/** `value` strings of a seed's descriptor list (e.g. facial.primaryAUs); other shapes are ignored. */
export function listDescriptors(record: JsonRecordDto | null, key: string): string[] {
  const list = record?.[key];
  if (!Array.isArray(list)) return [];
  const out: string[] = [];
  for (const item of list as readonly JsonValue[]) {
    if (typeof item === 'object' && item !== null && !Array.isArray(item)) {
      const value = (item as JsonRecordDto)['value'];
      if (typeof value === 'string') out.push(value);
    }
  }
  return out;
}

function pickText(record: Readonly<Record<string, unknown>> | null, key: string): string {
  const value = record?.[key];
  return typeof value === 'string' ? value : '';
}

/**
 * A NEW user draft pre-filled from a built-in seed ("Create user copy"). Only plain `AU<n>`
 * primary AUs are copied; intensities start at the editable default. The link back to the seed is
 * kept in the expression metadata (same marker ExpressionKnowledgeService uses).
 */
export function draftFromBuiltIn(view: FacsBuiltInExpressionDto): BuiltInCopy {
  const skipped: string[] = [];
  let draft: ExpressionDraft = createEmptyDraft();
  for (const value of listDescriptors(view.facial, 'primaryAUs')) {
    const added = addAu(draft, value);
    if (added.ok) draft = added.draft;
    else if (added.error === 'AU_CODE_INVALID') skipped.push(value);
  }
  const baseName = view.name['zh'] ?? view.name['en'] ?? view.id;
  return {
    draft: {
      ...draft,
      name: `${baseName} (copy)`,
      description: pickText(view.semantic, 'literalMeaning'),
      emotionContext: pickText(view.semantic, 'emotionalMeaning'),
      metadata: JSON.stringify({
        derivedFromBuiltinId: view.id,
        builtinContentVersion: view.provenance.contentVersion,
        notFACSOfficial: true,
      }),
    },
    skippedDescriptors: skipped,
  };
}
