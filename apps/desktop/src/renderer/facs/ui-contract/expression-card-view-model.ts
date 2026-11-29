/**
 * ExpressionCardViewModel — one shape for every Expression Asset Card (compact and expanded).
 *
 * Built only from fields the real domain has:
 *   Expression row            (listExpressions)                → detail 'row'
 *   ExpressionDraftRecordDto  (expressionAuthoringLoad)        → detail 'full'
 *   FacsExpressionSummaryDto  (facsKnowledgeListBuiltIn…)      → detail 'summary'
 *   FacsBuiltInExpressionDto  (facsKnowledgeGetBuiltIn…)       → detail 'full'
 *
 * Anything a source cannot provide is `null` — never an invented value. `tags` is always null:
 * the Expression domain has no tag field (FACS_DOMAIN_GAPS: EXPRESSION_TAGS).
 *
 * The card's events are decoupled: clicking a card only EXPANDS it (a Renderer-only visual
 * state); entering FACS editing is a separate, explicit `onEdit` / `onCreateCopy`.
 */

import type {
  ExpressionDraftRecordDto,
  FacsBuiltInExpressionDto,
  FacsExpressionSummaryDto,
} from '@hairuibo/ipc-contracts';
import type { Expression, ExpressionMode, ExpressionPhaseType } from '@hairuibo/shared-types';
import { listDescriptors, toPercent } from '../authoring/draft-model';
import type { AuthoringTarget } from '../authoring/authoring-target';
import type { FACSAuthoringCapabilities } from './capabilities';
import { resolveExpressionPermissions } from './permissions';
import type { ExpressionPermissions, ExpressionSource } from './permissions';

export type ExpressionScope = 'SYSTEM' | 'USER';
export type CardDetailLevel = 'row' | 'summary' | 'full';

export interface CardAuItem {
  readonly code: string;
  /** Whole percent of the stored 0–1 intensity; null when the source carries no intensity. */
  readonly intensityPercent: number | null;
  readonly laterality: string | null;
}

export interface CardAuSummary {
  readonly count: number;
  readonly items: readonly CardAuItem[];
}

export interface CardPhaseItem {
  readonly phaseType: ExpressionPhaseType;
  /** The stored duration, read as seconds (the UI contract's unit). */
  readonly durationSeconds: number | null;
  readonly auCount: number;
}

export interface CardPhaseSummary {
  readonly phases: readonly CardPhaseItem[];
  /** Sum of the known durations; null when no phase has one. */
  readonly totalDurationSeconds: number | null;
}

export interface CardPerformanceSummary {
  readonly gaze: string | null;
  readonly blink: string | null;
  readonly lips: string | null;
  readonly jaw: string | null;
  readonly actingNotes: string | null;
  /** True when every field above is null (the UI shows an empty state or hides the group). */
  readonly isEmpty: boolean;
}

export interface ExpressionCardViewModel {
  readonly id: string;
  readonly scope: ExpressionScope;
  readonly source: ExpressionSource;
  readonly isBuiltIn: boolean;
  readonly name: string;
  readonly description: string | null;
  readonly category: string | null;
  /** STATIC / DYNAMIC; null when the source does not say (built-in summaries). */
  readonly type: ExpressionMode | null;
  /** Always null: no tag field exists in the domain. */
  readonly tags: null;
  readonly auSummary: CardAuSummary | null;
  readonly phaseSummary: CardPhaseSummary | null;
  readonly performanceSummary: CardPerformanceSummary | null;
  readonly readonly: boolean;
  readonly editable: boolean;
  readonly copyable: boolean;
  readonly deletable: boolean;
  readonly detailLevel: CardDetailLevel;
}

type CapabilitySubset = Pick<
  FACSAuthoringCapabilities,
  'supportsBuiltInCopy' | 'supportsUserDelete'
>;

// ---- builders ----

function summarizePerformance(parts: {
  readonly gaze: string | null;
  readonly blink: string | null;
  readonly lips: string | null;
  readonly jaw: string | null;
  readonly actingNotes: string | null;
}): CardPerformanceSummary {
  const clean = (value: string | null): string | null =>
    value === null || value.trim() === '' ? null : value;
  const gaze = clean(parts.gaze);
  const blink = clean(parts.blink);
  const lips = clean(parts.lips);
  const jaw = clean(parts.jaw);
  const actingNotes = clean(parts.actingNotes);
  return {
    gaze,
    blink,
    lips,
    jaw,
    actingNotes,
    isEmpty: [gaze, blink, lips, jaw, actingNotes].every((value) => value === null),
  };
}

function permissionsFor(
  isBuiltIn: boolean,
  source: ExpressionSource,
  capabilities: CapabilitySubset,
): ExpressionPermissions {
  return resolveExpressionPermissions({ isBuiltIn, source }, capabilities);
}

/** A row from `listExpressions` (no AU / phase detail loaded). */
export function cardFromExpressionRow(
  row: Expression,
  capabilities: CapabilitySubset,
): ExpressionCardViewModel {
  const isBuiltIn = row.isBuiltIn === 1;
  const source: ExpressionSource = 'expression-row';
  return {
    id: row.id,
    scope: isBuiltIn ? 'SYSTEM' : 'USER',
    source,
    isBuiltIn,
    name: row.name,
    description: row.description,
    category: row.category,
    type: row.mode,
    tags: null,
    auSummary: null,
    phaseSummary: null,
    performanceSummary: summarizePerformance({
      gaze: row.gazeDirection,
      blink: row.blinkMode,
      lips: row.lipsState,
      jaw: row.jawState,
      actingNotes: row.performanceDescription,
    }),
    ...permissionsFor(isBuiltIn, source, capabilities),
    detailLevel: 'row',
  };
}

/** A fully loaded stored expression (the AUTHORING-A load record). */
export function cardFromRecord(
  record: ExpressionDraftRecordDto,
  capabilities: CapabilitySubset,
): ExpressionCardViewModel {
  const c = record.content;
  const source: ExpressionSource = 'expression-row';
  const p = c.performance;
  const durations = c.phases
    .map((phase) => phase.duration)
    .filter((value): value is number => value !== null);
  return {
    id: record.id,
    scope: record.isBuiltIn ? 'SYSTEM' : 'USER',
    source,
    isBuiltIn: record.isBuiltIn,
    name: c.name,
    description: c.description,
    category: c.category,
    type: c.mode,
    tags: null,
    auSummary: {
      count: c.aus.length,
      items: c.aus.map((au) => ({
        code: au.auNumber,
        intensityPercent: toPercent(au.intensity),
        laterality: au.laterality,
      })),
    },
    phaseSummary:
      c.mode === 'DYNAMIC'
        ? {
            phases: c.phases.map((phase) => ({
              phaseType: phase.phaseType,
              durationSeconds: phase.duration,
              auCount: phase.aus.length,
            })),
            totalDurationSeconds:
              durations.length === 0 ? null : durations.reduce((sum, value) => sum + value, 0),
          }
        : null,
    performanceSummary: summarizePerformance({
      gaze: p.gazeDirection,
      blink: p.blinkMode,
      lips: p.lipsState,
      jaw: p.jawState,
      actingNotes: c.performanceDescription,
    }),
    ...permissionsFor(record.isBuiltIn, source, capabilities),
    detailLevel: 'full',
  };
}

export function builtInDisplayName(
  name: { readonly [language: string]: string },
  id: string,
): string {
  return name['zh'] ?? name['en'] ?? id;
}

/** A Knowledge-pack seed as listed (name only). */
export function cardFromBuiltInSummary(
  summary: FacsExpressionSummaryDto,
  capabilities: CapabilitySubset,
): ExpressionCardViewModel {
  const source: ExpressionSource = 'knowledge-seed';
  return {
    id: summary.ref.id,
    scope: 'SYSTEM',
    source,
    isBuiltIn: true,
    name: builtInDisplayName(summary.name, summary.ref.id),
    description: null,
    category: null,
    type: null,
    tags: null,
    auSummary: null,
    phaseSummary: null,
    performanceSummary: null,
    ...permissionsFor(true, source, capabilities),
    detailLevel: 'summary',
  };
}

/**
 * A Knowledge-pack seed in full. Only plain `AU<n>` descriptors become AU items, and no intensity
 * is invented for them. The seed's meaning text is its description.
 */
export function cardFromBuiltInDetail(
  seed: FacsBuiltInExpressionDto,
  capabilities: CapabilitySubset,
): ExpressionCardViewModel {
  const source: ExpressionSource = 'knowledge-seed';
  const literal = seed.semantic?.['literalMeaning'];
  const codes = listDescriptors(seed.facial, 'primaryAUs').filter((value) =>
    /^AU[1-9][0-9]*$/.test(value),
  );
  return {
    id: seed.id,
    scope: 'SYSTEM',
    source,
    isBuiltIn: true,
    name: builtInDisplayName(seed.name, seed.id),
    description: typeof literal === 'string' && literal !== '' ? literal : null,
    category: null,
    type: null,
    tags: null,
    auSummary: {
      count: codes.length,
      items: codes.map((code) => ({ code, intensityPercent: null, laterality: null })),
    },
    phaseSummary: null,
    performanceSummary: null,
    ...permissionsFor(true, source, capabilities),
    detailLevel: 'full',
  };
}

// ---- events (decoupled) ----

/**
 * Card events. A click on the card body raises `onExpand` only; it never raises `onEdit` and
 * never navigates. `onOpen` is an explicit "show the full record" request (e.g. load detail).
 */
export interface ExpressionCardEvents {
  readonly onOpen: (card: ExpressionCardViewModel) => void;
  readonly onExpand: (card: ExpressionCardViewModel) => void;
  readonly onCollapse: (card: ExpressionCardViewModel) => void;
  readonly onEdit: (card: ExpressionCardViewModel) => void;
  readonly onCreateCopy: (card: ExpressionCardViewModel) => void;
  readonly onDelete: (card: ExpressionCardViewModel) => void;
}

export type CardAction = 'edit' | 'create-copy' | 'delete';

export type CardActionPlan =
  | {
      readonly kind: 'authoring';
      readonly target: AuthoringTarget;
      readonly intent: 'edit' | 'create-copy';
    }
  | { readonly kind: 'delete'; readonly expressionId: string }
  | { readonly kind: 'denied'; readonly reason: 'READ_ONLY' | 'NOT_COPYABLE' | 'NOT_DELETABLE' };

/**
 * What a card action means for the shell. Built-ins can never `edit` or `delete`; copying one
 * opens the seed so the Authoring workspace can start a NEW user draft from it.
 */
export function planCardAction(card: ExpressionCardViewModel, action: CardAction): CardActionPlan {
  switch (action) {
    case 'edit':
      return card.editable
        ? { kind: 'authoring', target: { kind: 'user', id: card.id }, intent: 'edit' }
        : { kind: 'denied', reason: 'READ_ONLY' };
    case 'create-copy':
      return card.copyable
        ? { kind: 'authoring', target: { kind: 'builtin', id: card.id }, intent: 'create-copy' }
        : { kind: 'denied', reason: 'NOT_COPYABLE' };
    case 'delete':
      return card.deletable
        ? { kind: 'delete', expressionId: card.id }
        : { kind: 'denied', reason: 'NOT_DELETABLE' };
  }
}
