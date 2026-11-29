/**
 * Projections from built-in seeds and existing user Expression rows into
 * ExpressionKnowledgeView. Always builds new deep-frozen objects, so callers
 * can never reach the repository or the database through a view.
 */

import type { Expression, ExpressionAU, ExpressionPhase } from '@hairuibo/shared-types';
import { deepFreeze } from '../bundle.utils';
import type { BuiltInExpression } from '../repository/knowledge-repository.types';
import type {
  ExpressionAuReference,
  ExpressionKnowledgeView,
  ExpressionPhaseView,
} from './expression-knowledge.types';

const AU_IN_TEXT = /\bAU[1-9][0-9]*\b/g;

/** AU codes mentioned in any string value (e.g. "AU6|AU7", "AU43 partial"). */
export function collectAuCodes(value: unknown, into: Set<string> = new Set()): Set<string> {
  if (typeof value === 'string') for (const match of value.match(AU_IN_TEXT) ?? []) into.add(match);
  else if (Array.isArray(value)) for (const item of value) collectAuCodes(item, into);
  else if (value !== null && typeof value === 'object') {
    for (const item of Object.values(value as Record<string, unknown>)) collectAuCodes(item, into);
  }
  return into;
}

function auRefs(codes: Iterable<string>): ExpressionAuReference[] {
  return [...codes].sort().map((auNumber) => ({ auNumber, canonicalStatus: 'NOT_READY' }));
}

export function projectBuiltIn(
  seed: BuiltInExpression,
  contentVersion: string,
): ExpressionKnowledgeView {
  return deepFreeze({
    ref: { scope: 'SYSTEM', id: seed.expressionId },
    id: seed.expressionId,
    scope: 'SYSTEM',
    name: { ...seed.name },
    source: 'HAIRUIBO_BUILTIN_PACK',
    tier: seed.tier,
    semantic: seed.semantic,
    facial: seed.facial,
    performance: seed.performance,
    coordination: seed.coordination,
    context: seed.context,
    phases: null,
    auReferences: auRefs(collectAuCodes(seed.facial)),
    notFACSOfficial: true,
    confidence: seed.confidence,
    builtIn: true,
    editable: false,
    provenance: {
      origin: 'HAIRUIBO_BUILTIN_PACK',
      sourceIds: [...seed.provenanceRefs],
      contentVersion,
    },
  });
}

function phaseView(phase: ExpressionPhase): ExpressionPhaseView {
  return {
    phaseType: phase.phaseType,
    orderIndex: phase.orderIndex,
    duration: phase.duration,
    performanceNote: phase.performanceNote,
    overrides: {
      gazeDirection: phase.gazeDirectionOverride,
      gazeIntensity: phase.gazeIntensityOverride,
      blinkMode: phase.blinkModeOverride,
      blinkRate: phase.blinkRateOverride,
      lipsState: phase.lipsStateOverride,
      lipsIntensity: phase.lipsIntensityOverride,
      jawState: phase.jawStateOverride,
      jawIntensity: phase.jawIntensityOverride,
    },
    timeModelOrigin: 'HAIRUIBO_PROPOSED',
    notFACSOfficial: true,
  };
}

/**
 * Existing user rows carry only what the user entered. Research-only fields
 * (semantic layers, evidence tier, confidence) stay null — never invented.
 */
export function projectUser(
  row: Expression,
  composition: readonly ExpressionAU[],
  phases: readonly ExpressionPhase[],
): ExpressionKnowledgeView {
  const storeBuiltIn = row.isBuiltIn === 1;
  return deepFreeze({
    ref: { scope: 'USER', id: row.id },
    id: row.id,
    scope: 'USER',
    name: { default: row.name },
    source: 'USER_EXPRESSION_STORE',
    tier: null,
    semantic: null,
    facial: {
      mode: row.mode,
      facialRegion: row.facialRegion,
      extensionSetId: row.extensionSetId,
      auComposition: composition.map((au) => ({
        auNumber: au.auNumber,
        intensity: au.intensity,
        lateralityOverride: au.lateralityOverride,
        weight: au.weight,
      })),
    },
    performance: { performanceDescription: row.performanceDescription, mode: row.mode },
    coordination: {
      gaze: { direction: row.gazeDirection, intensity: row.gazeIntensity, notes: row.gazeNotes },
      blink: { mode: row.blinkMode, rate: row.blinkRate, notes: row.blinkNotes },
      lips: { state: row.lipsState, intensity: row.lipsIntensity, notes: row.lipsNotes },
      jaw: { state: row.jawState, intensity: row.jawIntensity, notes: row.jawNotes },
    },
    context: { emotionContext: row.emotionContext, narrativeContext: row.narrativeContext },
    phases: [...phases].sort((left, right) => left.orderIndex - right.orderIndex).map(phaseView),
    auReferences: auRefs(new Set(composition.map((au) => au.auNumber))),
    notFACSOfficial: true,
    confidence: null,
    builtIn: false,
    editable: !storeBuiltIn,
    provenance: {
      origin: storeBuiltIn ? 'USER_STORE_BUILTIN_ROW' : 'USER_AUTHORED',
      sourceIds: [],
      contentVersion: null,
    },
  });
}
