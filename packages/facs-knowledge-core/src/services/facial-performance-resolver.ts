/**
 * FacialPerformanceResolver (IMPLEMENT-D) — "normalize one chosen Expression".
 *
 *   ExpressionKnowledgeService   what the Expression is      (read)
 *   PerformanceKnowledgeService  what performance knowledge  (read)
 *   UserExpressionResolutionSource  existing ExpressionResolverService for
 *                                USER phase inheritance / phase AU overrides
 *   → ResolvedPerformance (deep-frozen, deterministic, never persisted)
 *
 * Not an expression selector, emotion/scene reasoner, director or 3D driver.
 * Pure: no writes, no filesystem, no clock, no randomness, no morph mapping.
 * Unspecified fields stay absent. Canonical status is always NOT_READY.
 */

import type { ExpressionPhaseType, ResolvedExpressionPerformance } from '@hairuibo/shared-types';
import { HairuiboError, FACS_KNOWLEDGE_ERROR_CODES } from '@hairuibo/error-codes';
import { deepFreeze, isJsonObject } from '../bundle.utils';
import { assertAuCodeQuery } from '../repository/au-code';
import type { ExpressionKnowledgeService } from './expression-knowledge-service';
import type { ExpressionKnowledgeView } from './expression-knowledge.types';
import { collectAuCodes } from './expression-projections';
import type { PerformanceKnowledgeService } from './performance-knowledge-service';
import { EXPRESSION_PHASE_ORDER } from './performance-knowledge-service';
import type {
  AuOverride,
  CoordinationOverrideValue,
  FacialPerformanceOverrides,
  FacialPerformanceResolveInput,
  HairuiboRuleCandidate,
  ResolutionOrigin,
  ResolutionWarning,
  ResolvedActingNote,
  ResolvedAuEntry,
  ResolvedAuRole,
  ResolvedField,
  ResolvedPerformance,
  ResolvedPerformanceEvidence,
  ResolvedPhaseTiming,
  ResolvedTiming,
  ResolvedValue,
  UserExpressionResolutionSource,
} from './facial-performance-resolver.types';

const E = FACS_KNOWLEDGE_ERROR_CODES;

export interface FacialPerformanceResolverDeps {
  readonly expressions: ExpressionKnowledgeService;
  readonly performance?: PerformanceKnowledgeService;
  /** Existing ExpressionResolverService (database-entry-core); required for USER scope. */
  readonly userResolution?: UserExpressionResolutionSource;
}

type SlotName = 'gaze' | 'blink' | 'headPose' | 'jaw' | 'lips' | 'asymmetry';
type ProfileSlot = SlotName | 'temporalProfile' | 'intensityProfile';
type Slots = Partial<Record<ProfileSlot, ResolvedField>>;

const SLOT_NAMES: readonly SlotName[] = ['gaze', 'blink', 'headPose', 'jaw', 'lips', 'asymmetry'];
const OVERRIDE_KEYS: ReadonlySet<string> = new Set([
  'aus',
  'timing',
  'temporalProfile',
  'intensityProfile',
  ...SLOT_NAMES,
  'actingNotes',
]);
const AU_OVERRIDE_KEYS: ReadonlySet<string> = new Set([
  'auNumber',
  'active',
  'intensity',
  'laterality',
  'weight',
]);
type PhaseKey = 'onset' | 'peak' | 'hold' | 'recovery';
const TIMING_KEY: Readonly<Record<ExpressionPhaseType, PhaseKey>> = {
  ONSET: 'onset',
  PEAK: 'peak',
  HOLD: 'hold',
  RECOVERY: 'recovery',
};
/** HAIRUIBO_PROPOSED profile evidence field prefix → slot it may fill. */
const PROFILE_FIELD_SLOTS: readonly (readonly [string, ProfileSlot])[] = [
  ['temporal', 'temporalProfile'],
  ['intensity', 'intensityProfile'],
  ['asymmetry', 'asymmetry'],
  ['gaze', 'gaze'],
  ['blink', 'blink'],
  ['headPose', 'headPose'],
  ['jaw', 'jaw'],
];
const MAX_TEXT = 512;

// ---------------------------------------------------------------- helpers

/** Shape check that does not narrow the typed input to Record<string, unknown>. */
function isObject(value: unknown): boolean {
  return isJsonObject(value);
}

function invalid(message: string, context: Record<string, unknown> = {}): never {
  throw new HairuiboError(E.KNOWLEDGE_INVALID_QUERY, message, context);
}

function field(
  value: ResolvedValue,
  origin: ResolutionOrigin,
  fieldOrigin: string | null = null,
  evidenceState: string | null = null,
  provenanceRefs: readonly string[] = [],
): ResolvedField {
  return {
    value,
    origin,
    fieldOrigin,
    evidenceState,
    provenanceRefs: [...provenanceRefs],
    notFACSOfficial: true,
  };
}

function str(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function strings(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : [];
}

/** Pack evidence item {value, fieldOrigin, evidenceState, provenanceRefs} → field. */
function packField(item: unknown): ResolvedField | undefined {
  if (!isJsonObject(item)) return undefined;
  const value = item['value'];
  if (typeof value !== 'string' || value.length === 0) return undefined;
  return field(
    value,
    'EXPRESSION',
    str(item['fieldOrigin']),
    str(item['evidenceState']),
    strings(item['provenanceRefs']),
  );
}

/** Non-null scalar entries only; null/empty → absent. */
function compact(record: Readonly<Record<string, unknown>>): Record<string, string | number> {
  const out: Record<string, string | number> = {};
  for (const [key, value] of Object.entries(record)) {
    if (typeof value === 'string' || typeof value === 'number') out[key] = value;
  }
  return out;
}

function userSlot(record: Readonly<Record<string, unknown>>): ResolvedField | undefined {
  const values = compact(record);
  return Object.keys(values).length > 0 ? field(values, 'EXPRESSION') : undefined;
}

function checkText(value: unknown, path: string): string {
  if (typeof value !== 'string' || value.length === 0 || value.length > MAX_TEXT)
    invalid('Override text must be a non-empty string', { field: path });
  return value;
}

function checkUnit(value: unknown, path: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1)
    invalid('Override intensity must be a finite number in 0.0–1.0', { field: path });
  return value;
}

function checkCoordination(value: unknown, path: string): CoordinationOverrideValue {
  if (typeof value === 'string') return checkText(value, path);
  if (!isJsonObject(value) || Object.keys(value).length === 0)
    invalid('Override value must be text or a non-empty flat record', { field: path });
  for (const [key, item] of Object.entries(value)) {
    if (typeof item === 'number' ? !Number.isFinite(item) : typeof item !== 'string')
      invalid('Override record values must be strings or finite numbers', {
        field: `${path}.${key}`.slice(0, 64),
      });
  }
  return value as Readonly<Record<string, string | number>>;
}

// ---------------------------------------------------------------- input

function validateOverrides(overrides: FacialPerformanceOverrides | undefined): void {
  if (overrides === undefined) return;
  if (!isObject(overrides)) invalid('overrides must be an object');
  for (const key of Object.keys(overrides))
    if (!OVERRIDE_KEYS.has(key)) invalid('Unknown override field', { field: key.slice(0, 32) });

  const seen = new Set<string>();
  for (const au of overrides.aus ?? []) {
    if (!isObject(au)) invalid('AU override must be an object');
    for (const key of Object.keys(au))
      if (!AU_OVERRIDE_KEYS.has(key))
        invalid('Unknown AU override field', { field: key.slice(0, 32) });
    if (typeof au.auNumber !== 'string') invalid('AU override requires auNumber');
    assertAuCodeQuery(au.auNumber);
    if (seen.has(au.auNumber))
      invalid('Duplicate AU override; give each AU once', { auNumber: au.auNumber });
    seen.add(au.auNumber);
    if (au.active !== undefined && typeof au.active !== 'boolean')
      invalid('AU override active must be boolean', { auNumber: au.auNumber });
    if (au.intensity !== undefined) checkUnit(au.intensity, `aus.${au.auNumber}.intensity`);
    if (au.laterality !== undefined) checkText(au.laterality, `aus.${au.auNumber}.laterality`);
    if (au.weight !== undefined && (typeof au.weight !== 'number' || !Number.isFinite(au.weight)))
      invalid('AU override weight must be a finite number', { auNumber: au.auNumber });
  }

  if (overrides.timing !== undefined) {
    if (!isObject(overrides.timing)) invalid('timing override must be an object');
    for (const [phase, value] of Object.entries(overrides.timing)) {
      if (!EXPRESSION_PHASE_ORDER.includes(phase as ExpressionPhaseType))
        invalid('Unknown phase in timing override', { phase: phase.slice(0, 16) });
      const duration: unknown = isJsonObject(value) ? value['duration'] : undefined;
      if (typeof duration !== 'number' || !Number.isFinite(duration) || duration <= 0)
        invalid('Phase duration override must be a finite number > 0', { phase });
    }
  }
  if (overrides.temporalProfile !== undefined)
    checkText(overrides.temporalProfile, 'temporalProfile');
  if (overrides.intensityProfile !== undefined)
    checkText(overrides.intensityProfile, 'intensityProfile');
  for (const slot of SLOT_NAMES)
    if (overrides[slot] !== undefined) checkCoordination(overrides[slot], slot);
  if (overrides.actingNotes !== undefined) {
    if (!Array.isArray(overrides.actingNotes)) invalid('actingNotes override must be an array');
    overrides.actingNotes.forEach((note, index) => checkText(note, `actingNotes[${index}]`));
  }
}

function validateProfileIds(ids: readonly string[] | undefined): readonly string[] | undefined {
  if (ids === undefined) return undefined;
  if (!Array.isArray(ids)) invalid('performanceProfileIds must be an array');
  for (const id of ids) {
    if (typeof id !== 'string') invalid('performanceProfileIds must contain strings');
    assertAuCodeQuery(id);
  }
  return [...new Set<string>(ids)].sort(compareCodes);
}

function compareCodes(left: string, right: string): number {
  const a = Number(left.slice(2));
  const b = Number(right.slice(2));
  return a !== b ? a - b : left < right ? -1 : left > right ? 1 : 0;
}

// ---------------------------------------------------------------- AUs

function auEntry(
  descriptor: string,
  role: ResolvedAuRole,
  origin: ResolutionOrigin,
  extra: Partial<ResolvedAuEntry> = {},
): ResolvedAuEntry {
  return {
    descriptor,
    auCodes: [...collectAuCodes(descriptor)],
    role,
    active: role === 'PRIMARY',
    origin,
    intensity: null,
    intensitySource: null,
    laterality: null,
    weight: null,
    overriddenFields: [],
    fieldOrigin: null,
    evidenceState: null,
    provenanceRefs: [],
    canonicalStatus: 'NOT_READY',
    ...extra,
  };
}

function packAus(
  facial: Readonly<Record<string, unknown>>,
  key: string,
  role: ResolvedAuRole,
): ResolvedAuEntry[] {
  const items = Array.isArray(facial[key]) ? (facial[key] as unknown[]) : [];
  const out: ResolvedAuEntry[] = [];
  for (const item of items) {
    if (!isJsonObject(item) || typeof item['value'] !== 'string') continue;
    out.push(
      auEntry(item['value'], role, 'EXPRESSION', {
        fieldOrigin: str(item['fieldOrigin']),
        evidenceState: str(item['evidenceState']),
        provenanceRefs: strings(item['provenanceRefs']),
      }),
    );
  }
  return out;
}

/** Deterministic AU merge: one entry per single-code match, PRIMARY before OPTIONAL. */
function applyAuOverrides(entries: ResolvedAuEntry[], overrides: readonly AuOverride[]): void {
  const sorted = [...overrides].sort((a, b) => compareCodes(a.auNumber, b.auNumber));
  for (const override of sorted) {
    const matches = (role: ResolvedAuRole): number =>
      entries.findIndex(
        (entry) =>
          entry.role === role &&
          entry.auCodes.length === 1 &&
          entry.auCodes[0] === override.auNumber,
      );
    let index = matches('PRIMARY');
    if (index < 0) index = matches('OPTIONAL');
    const changed: string[] = [];
    const patch: { -readonly [K in keyof ResolvedAuEntry]?: ResolvedAuEntry[K] } = {};
    if (override.active !== undefined) {
      patch.active = override.active;
      changed.push('active');
    }
    if (override.intensity !== undefined) {
      patch.intensity = override.intensity;
      patch.intensitySource = 'EXPLICIT_OVERRIDE';
      changed.push('intensity');
    }
    if (override.laterality !== undefined) {
      patch.laterality = override.laterality;
      changed.push('laterality');
    }
    if (override.weight !== undefined) {
      patch.weight = override.weight;
      changed.push('weight');
    }
    if (index >= 0) {
      const current = entries[index] as ResolvedAuEntry;
      entries[index] = {
        ...current,
        ...patch,
        overriddenFields: [...new Set([...current.overriddenFields, ...changed])].sort(),
      };
    } else {
      entries.push(
        auEntry(override.auNumber, 'PRIMARY', 'EXPLICIT_OVERRIDE', {
          ...patch,
          active: override.active ?? true,
          overriddenFields: changed.sort(),
        }),
      );
    }
  }
}

// ---------------------------------------------------------------- resolver

interface Base {
  view: ExpressionKnowledgeView;
  aus: ResolvedAuEntry[];
  slots: Slots;
  phases: ResolvedPhaseTiming[];
  notes: ResolvedActingNote[];
}

export class FacialPerformanceResolver {
  private readonly expressions: ExpressionKnowledgeService;
  private readonly performance: PerformanceKnowledgeService | null;
  private readonly userResolution: UserExpressionResolutionSource | null;

  constructor(deps: FacialPerformanceResolverDeps) {
    this.expressions = deps.expressions;
    this.performance = deps.performance ?? null;
    this.userResolution = deps.userResolution ?? null;
  }

  resolve(input: FacialPerformanceResolveInput): ResolvedPerformance {
    if (!isObject(input) || !isObject(input.expression))
      invalid('resolve input requires an explicit expression ref');
    if (typeof input.expression.id !== 'string') invalid('expression id must be a string');
    validateOverrides(input.overrides);
    const requestedProfiles = validateProfileIds(input.performanceProfileIds);

    // Scope checks, PROJECT → KNOWLEDGE_DOMAIN_UNAVAILABLE, not found → ITEM_NOT_FOUND.
    const view = this.expressions.getExpression(input.expression);
    const base = view.scope === 'USER' ? this.baseFromUser(view) : this.baseFromSystem(view);
    const overrides = input.overrides ?? {};
    const fieldOrigins: Record<string, ResolutionOrigin> = {};
    const overrideFields: string[] = [];

    // 1. AU composition (explicit override > expression)
    if (overrides.aus && overrides.aus.length > 0) {
      applyAuOverrides(base.aus, overrides.aus);
      for (const au of overrides.aus) overrideFields.push(`aus.${au.auNumber}`);
    }

    // 2. Timing phases (explicit override > expression; nothing invented)
    const phases = new Map(base.phases.map((phase) => [phase.phaseType, phase]));
    for (const phaseType of EXPRESSION_PHASE_ORDER) {
      const timing = overrides.timing?.[phaseType];
      if (!timing) continue;
      const current = phases.get(phaseType);
      phases.set(
        phaseType,
        current
          ? { ...current, duration: timing.duration, durationOrigin: 'EXPLICIT_OVERRIDE' }
          : {
              phaseType,
              orderIndex: EXPRESSION_PHASE_ORDER.indexOf(phaseType),
              duration: timing.duration,
              durationOrigin: 'EXPLICIT_OVERRIDE',
              origin: 'EXPLICIT_OVERRIDE',
              auComposition: [],
              coordination: {},
              performanceNote: null,
              timeModelOrigin: 'HAIRUIBO_PROPOSED',
              notFACSOfficial: true,
            },
      );
      overrideFields.push(`timing.${TIMING_KEY[phaseType]}.duration`);
    }

    // 3. Descriptive slots: override > expression > HAIRUIBO_PROPOSED profile
    const slots: Slots = { ...base.slots };
    if (overrides.temporalProfile !== undefined)
      slots.temporalProfile = field(overrides.temporalProfile, 'EXPLICIT_OVERRIDE');
    if (overrides.intensityProfile !== undefined)
      slots.intensityProfile = field(overrides.intensityProfile, 'EXPLICIT_OVERRIDE');
    for (const slot of SLOT_NAMES) {
      const value = overrides[slot];
      if (value !== undefined) slots[slot] = field(value, 'EXPLICIT_OVERRIDE');
    }
    for (const key of ['temporalProfile', 'intensityProfile', ...SLOT_NAMES] as const)
      if (overrides[key] !== undefined) overrideFields.push(key);

    // 4. Performance knowledge (evidence = metadata; only HAIRUIBO_PROPOSED may fill gaps)
    const active = base.aus.filter((entry) => entry.active);
    const profileIds = this.selectProfiles(requestedProfiles, active);
    const evidence: ResolvedPerformanceEvidence[] = [];
    const notes = [...base.notes];
    const conflicts: string[] = [];
    for (const profileId of profileIds) {
      for (const item of this.requirePerformance().getPerformanceProfile(profileId).evidence) {
        let appliedTo: string | null = null;
        if (item.researchStatus === 'HAIRUIBO_PROPOSED') {
          const slot = PROFILE_FIELD_SLOTS.find(([prefix]) => item.field.startsWith(prefix))?.[1];
          const text = typeof item.finding === 'string' ? item.finding : null;
          if (slot && text && slots[slot] === undefined) {
            slots[slot] = field(
              text,
              'PERFORMANCE_PROFILE',
              'hairuiboProposed',
              'HAIRUIBO_PROPOSED',
              item.provenanceRefs,
            );
            appliedTo = slot;
          } else if (!slot && text) {
            notes.push({
              text,
              origin: 'PERFORMANCE_PROFILE',
              sourceField: `${profileId}:${item.field}`,
              fieldOrigin: 'hairuiboProposed',
              evidenceState: 'HAIRUIBO_PROPOSED',
              provenanceRefs: [...item.provenanceRefs],
            });
            appliedTo = 'actingNotes';
          }
        } else if (item.researchStatus === 'CONTEXT_DEPENDENT_CONFLICT') {
          conflicts.push(`${profileId}:${item.field}`);
        }
        evidence.push({
          profileId,
          field: item.field,
          finding: item.finding,
          evidenceClass: item.evidenceClass,
          researchStatus: item.researchStatus,
          universal: item.universal,
          provenanceRefs: [...item.provenanceRefs],
          applied: appliedTo !== null,
          appliedTo,
        });
      }
    }

    // 5. Acting notes from explicit caller input
    for (const text of overrides.actingNotes ?? []) {
      notes.push({
        text,
        origin: 'EXPLICIT_OVERRIDE',
        sourceField: 'override',
        fieldOrigin: null,
        evidenceState: null,
        provenanceRefs: [],
      });
    }
    if (overrides.actingNotes !== undefined) overrideFields.push('actingNotes');

    // ---- assemble ----
    const timing: { -readonly [K in keyof ResolvedTiming]?: ResolvedTiming[K] } = {};
    for (const phaseType of EXPRESSION_PHASE_ORDER) {
      const phase = phases.get(phaseType);
      if (!phase) continue;
      timing[TIMING_KEY[phaseType]] = phase;
      if (phase.durationOrigin)
        fieldOrigins[`timing.${TIMING_KEY[phaseType]}.duration`] = phase.durationOrigin;
    }
    if (slots.temporalProfile) timing.temporalProfile = slots.temporalProfile;

    const hairuiboProposedFields: string[] = [];
    const researchBackedFields: string[] = [];
    const classify = (path: string, entry: { fieldOrigin: string | null }): void => {
      if (entry.fieldOrigin === 'hairuiboProposed') hairuiboProposedFields.push(path);
      if (entry.fieldOrigin === 'sourceBacked') researchBackedFields.push(path);
    };
    const slotOut: Slots = {};
    for (const key of ['intensityProfile', 'temporalProfile', ...SLOT_NAMES] as const) {
      const value = slots[key];
      if (!value) continue;
      const path = key === 'temporalProfile' ? 'timing.temporalProfile' : key;
      if (key !== 'temporalProfile') slotOut[key] = value;
      fieldOrigins[path] = value.origin;
      classify(path, value);
    }
    for (const entry of base.aus) {
      const path = `au:${entry.role}:${entry.descriptor}`;
      fieldOrigins[path] = entry.overriddenFields.length > 0 ? 'EXPLICIT_OVERRIDE' : entry.origin;
      classify(path, entry);
    }

    const auComposition = base.aus.filter((entry) => entry.active);
    const optionalAUs = base.aus.filter((entry) => entry.role === 'OPTIONAL' && !entry.active);
    const suppressingAUs = base.aus.filter((entry) => entry.role === 'SUPPRESSING');
    const deactivatedAUs = base.aus.filter((entry) => entry.role === 'PRIMARY' && !entry.active);

    const warnings: ResolutionWarning[] = [];
    if (base.aus.length > 0)
      warnings.push({
        code: 'CANONICAL_NOT_READY',
        message: 'AU references are knowledge references; Hairuibo Canonical FACS is not ready',
        details: [],
      });
    if (optionalAUs.length > 0)
      warnings.push({
        code: 'OPTIONAL_AU_NOT_ACTIVATED',
        message: 'Optional AUs are listed but not active; activate them with an explicit override',
        details: optionalAUs.map((entry) => entry.descriptor),
      });
    if (conflicts.length > 0)
      warnings.push({
        code: 'PERFORMANCE_CONFLICT_NOT_APPLIED',
        message: 'Context-dependent conflicting evidence is reported but never applied',
        details: conflicts,
      });

    const { view: v } = base;
    const result: ResolvedPerformance = {
      expression: {
        ref: { scope: v.ref.scope, id: v.ref.id },
        id: v.id,
        scope: v.scope,
        source: v.source,
        classification: v.tier,
        name: v.name,
        builtIn: v.builtIn,
        semantic: v.semantic,
        context: v.context,
        notFACSOfficial: true,
      },
      auComposition,
      optionalAUs,
      suppressingAUs,
      deactivatedAUs,
      ...slotOut,
      timing,
      actingNotes: notes,
      performanceEvidence: evidence,
      hairuiboRuleCandidates: this.ruleCandidates(),
      confidence: v.confidence,
      canonicalStatus: 'NOT_READY',
      notFACSOfficial: true,
      provenanceSummary: {
        expressionOrigin: v.provenance.origin,
        expressionSourceIds: [...v.provenance.sourceIds],
        contentVersion: v.provenance.contentVersion,
        performanceProfileIds: profileIds,
        fieldOrigins,
        overrideFields: [...new Set(overrideFields)].sort(),
        hairuiboProposedFields: hairuiboProposedFields.sort(),
        researchBackedFields: researchBackedFields.sort(),
      },
      warnings,
    };
    return deepFreeze(result);
  }

  // ---- SYSTEM: built-in seed (ExpressionKnowledgeService view) ----

  private baseFromSystem(view: ExpressionKnowledgeView): Base {
    const facial = view.facial ?? {};
    const performance = view.performance ?? {};
    const coordination = view.coordination ?? {};
    const slots: Slots = {};
    const assign = (key: ProfileSlot, item: unknown): void => {
      const value = packField(item);
      if (value) slots[key] = value;
    };
    assign('temporalProfile', performance['temporalProfile']);
    assign('intensityProfile', performance['intensityProfile']);
    assign('gaze', coordination['gaze']);
    assign('blink', coordination['blink']);
    assign('headPose', coordination['headPose']);
    assign('jaw', coordination['jaw']);
    assign('asymmetry', facial['asymmetry']);

    const notes: ResolvedActingNote[] = [];
    for (const key of ['masking', 'suppression', 'exaggeration']) {
      const value = packField(performance[key]);
      if (value && typeof value.value === 'string')
        notes.push({
          text: value.value,
          origin: 'EXPRESSION',
          sourceField: `performance.${key}`,
          fieldOrigin: value.fieldOrigin,
          evidenceState: value.evidenceState,
          provenanceRefs: value.provenanceRefs,
        });
    }
    return {
      view,
      aus: [
        ...packAus(facial, 'primaryAUs', 'PRIMARY'),
        ...packAus(facial, 'optionalAUs', 'OPTIONAL'),
        ...packAus(facial, 'suppressingAUs', 'SUPPRESSING'),
      ],
      slots,
      phases: [],
      notes,
    };
  }

  // ---- USER: existing store via ExpressionKnowledgeService + UserExpressionResolutionSource ----

  private baseFromUser(view: ExpressionKnowledgeView): Base {
    if (!this.userResolution)
      throw new HairuiboError(
        E.KNOWLEDGE_DOMAIN_UNAVAILABLE,
        'User expression resolution source not configured',
        { scope: 'USER' },
      );
    const resolved: ResolvedExpressionPerformance = this.userResolution.resolve(view.id);
    const aus = resolved.auComposition.map((au) =>
      auEntry(au.auNumber, 'PRIMARY', 'EXPRESSION', {
        intensity: au.intensity,
        intensitySource: 'USER_EXPRESSION',
        laterality: au.laterality,
        weight: au.weight,
      }),
    );
    const slots: Slots = {};
    const put = (key: SlotName, record: Readonly<Record<string, unknown>>): void => {
      const value = userSlot(record);
      if (value) slots[key] = value;
    };
    put('gaze', {
      direction: resolved.gazeDirection,
      intensity: resolved.gazeIntensity,
      notes: resolved.gazeNotes,
    });
    put('blink', {
      mode: resolved.blinkMode,
      rate: resolved.blinkRate,
      notes: resolved.blinkNotes,
    });
    put('lips', {
      state: resolved.lipsState,
      intensity: resolved.lipsIntensity,
      notes: resolved.lipsNotes,
    });
    put('jaw', {
      state: resolved.jawState,
      intensity: resolved.jawIntensity,
      notes: resolved.jawNotes,
    });

    const phases: ResolvedPhaseTiming[] = [...resolved.phases]
      .sort((left, right) => left.orderIndex - right.orderIndex)
      .map((phase) => ({
        phaseType: phase.phaseType,
        orderIndex: phase.orderIndex,
        duration: phase.duration,
        durationOrigin: phase.duration === null ? null : 'EXPRESSION',
        origin: 'EXPRESSION',
        auComposition: phase.auComposition.map((au) => ({
          auNumber: au.auNumber,
          intensity: au.intensity,
          laterality: au.laterality,
          weight: au.weight,
          source: au.source,
        })),
        coordination: compact({
          gazeDirection: phase.gazeDirection,
          gazeIntensity: phase.gazeIntensity,
          blinkMode: phase.blinkMode,
          blinkRate: phase.blinkRate,
          lipsState: phase.lipsState,
          lipsIntensity: phase.lipsIntensity,
          jawState: phase.jawState,
          jawIntensity: phase.jawIntensity,
        }),
        performanceNote: phase.performanceNote,
        timeModelOrigin: 'HAIRUIBO_PROPOSED',
        notFACSOfficial: true,
      }));

    const notes: ResolvedActingNote[] = [];
    if (resolved.performanceDescription)
      notes.push({
        text: resolved.performanceDescription,
        origin: 'EXPRESSION',
        sourceField: 'performanceDescription',
        fieldOrigin: null,
        evidenceState: null,
        provenanceRefs: [],
      });
    return { view, aus, slots, phases, notes };
  }

  // ---- performance ----

  private requirePerformance(): PerformanceKnowledgeService {
    if (!this.performance)
      throw new HairuiboError(
        E.KNOWLEDGE_DOMAIN_UNAVAILABLE,
        'Performance knowledge service not configured',
        { domain: 'performance' },
      );
    return this.performance;
  }

  private selectProfiles(
    requested: readonly string[] | undefined,
    active: readonly ResolvedAuEntry[],
  ): readonly string[] {
    if (requested !== undefined) {
      if (requested.length > 0) this.requirePerformance();
      return requested;
    }
    if (!this.performance) return [];
    const available = new Set(this.safe(() => this.performance?.listPerformanceProfiles() ?? []));
    const codes = new Set(active.flatMap((entry) => entry.auCodes));
    return [...codes].filter((code) => available.has(code)).sort(compareCodes);
  }

  private ruleCandidates(): HairuiboRuleCandidate[] {
    if (!this.performance) return [];
    const performance = this.performance;
    const model = this.safe(() => [performance.getTemporalModel()]);
    const rules = model[0]?.rules ?? [];
    const out: HairuiboRuleCandidate[] = [];
    for (const rule of rules) {
      if (!isJsonObject(rule) || rule['origin'] !== 'HAIRUIBO_PROPOSED') continue;
      if (typeof rule['id'] !== 'string') continue;
      out.push({
        id: rule['id'],
        rule: str(rule['rule']),
        origin: 'HAIRUIBO_PROPOSED',
        notFACSOfficial: true,
        basedOnSources: strings(rule['basedOnSources']),
        applied: false,
      });
    }
    return out;
  }

  /** Performance domain missing from the pack → treated as "no layer", not an error. */
  private safe<T>(read: () => readonly T[]): readonly T[] {
    try {
      return read();
    } catch (error) {
      if (error instanceof HairuiboError && error.code === E.KNOWLEDGE_DOMAIN_UNAVAILABLE)
        return [];
      throw error;
    }
  }
}
