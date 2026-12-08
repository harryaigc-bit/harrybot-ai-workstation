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
  readonly intensityPercent: number | null;
  readonly laterality: string | null;
}
export interface CardAuSummary {
  readonly count: number;
  readonly items: readonly CardAuItem[];
}
export interface CardPhaseItem {
  readonly phaseType: ExpressionPhaseType;
  readonly durationSeconds: number | null;
  readonly auCount: number;
}
export interface CardPhaseSummary {
  readonly phases: readonly CardPhaseItem[];
  readonly totalDurationSeconds: number | null;
}
export interface CardPerformanceSummary {
  readonly gaze: string | null;
  readonly blink: string | null;
  readonly lips: string | null;
  readonly jaw: string | null;
  readonly actingNotes: string | null;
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
  readonly type: ExpressionMode | null;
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
