/**
 * Expression knowledge — scope, identity and projection types (IMPLEMENT-C).
 */

import type {
  Expression,
  ExpressionAU,
  ExpressionPhase,
  ExpressionPhaseType,
} from '@hairuibo/shared-types';

/**
 * SYSTEM  = Hairuibo built-in seeds from the Production Safe Pack (read-only).
 * USER    = existing user Expression store (database.db, t_expression*).
 * PROJECT = reserved; the repository has no formal project-owned Expression
 *           domain yet (see IMPLEMENT-C audit), so it is reported unavailable.
 */
export type ExpressionScope = 'SYSTEM' | 'USER' | 'PROJECT';

export const EXPRESSION_SCOPES: readonly ExpressionScope[] = ['SYSTEM', 'USER', 'PROJECT'];

/**
 * Stable identity: structured {scope, id}. IDs keep their stored value
 * (UUID for user rows, pack seed id for built-ins); no type prefix is
 * written into ID values (DEVELOPMENT_RULES entity-ID rule).
 */
export interface ExpressionRef {
  readonly scope: ExpressionScope;
  readonly id: string;
}

export type ExpressionSource = 'HAIRUIBO_BUILTIN_PACK' | 'USER_EXPRESSION_STORE';

/** AU mentioned by an expression — a knowledge reference, never canonical. */
export interface ExpressionAuReference {
  readonly auNumber: string;
  readonly canonicalStatus: 'NOT_READY';
}

/** User expression phase, projected read-only (existing ONSET/PEAK/HOLD/RECOVERY). */
export interface ExpressionPhaseView {
  readonly phaseType: ExpressionPhaseType;
  readonly orderIndex: number;
  readonly duration: number | null;
  readonly performanceNote: string | null;
  readonly overrides: Readonly<Record<string, string | number | null>>;
  readonly timeModelOrigin: 'HAIRUIBO_PROPOSED';
  readonly notFACSOfficial: true;
}

/** Unified read-only projection. Missing fields stay null — never invented. */
export interface ExpressionKnowledgeView {
  readonly ref: ExpressionRef;
  readonly id: string;
  readonly scope: ExpressionScope;
  readonly name: Readonly<Record<string, string>>;
  readonly source: ExpressionSource;
  /** Built-in evidence tier (6/6/8 classes); null for user expressions. */
  readonly tier: string | null;
  readonly semantic: Readonly<Record<string, unknown>> | null;
  readonly facial: Readonly<Record<string, unknown>> | null;
  readonly performance: Readonly<Record<string, unknown>> | null;
  readonly coordination: Readonly<Record<string, unknown>> | null;
  readonly context: Readonly<Record<string, unknown>> | null;
  readonly phases: readonly ExpressionPhaseView[] | null;
  readonly auReferences: readonly ExpressionAuReference[];
  readonly notFACSOfficial: true;
  readonly confidence: string | null;
  readonly builtIn: boolean;
  /** True only for user-owned rows; writes go through the existing ExpressionService. */
  readonly editable: boolean;
  readonly provenance: {
    readonly origin: string;
    readonly sourceIds: readonly string[];
    readonly contentVersion: string | null;
  };
}

export interface ExpressionSummary {
  readonly ref: ExpressionRef;
  readonly name: Readonly<Record<string, string>>;
  readonly tier: string | null;
  readonly builtIn: boolean;
}

/** Links only — no timing is resolved here (that is IMPLEMENT-D). */
export interface ExpressionPerformanceLinks {
  readonly ref: ExpressionRef;
  readonly auLinks: readonly {
    readonly auNumber: string;
    readonly performanceProfileId: string | null;
  }[];
  readonly timingMetadataKeys: readonly string[];
  readonly phaseTypes: readonly ExpressionPhaseType[];
}

/** Service-level clone proposal. Not persisted; create it via ExpressionService. */
export interface UserExpressionDraft {
  readonly name: string;
  readonly description: string | null;
  readonly mode: 'STATIC';
  readonly metadata: string;
  readonly auNumbers: readonly string[];
  readonly requiresIntensity: true;
  readonly derivedFromBuiltinId: string;
}

/**
 * Read-only port satisfied by the existing ExpressionService
 * (database-entry-core). Only these read methods are ever called.
 */
export interface UserExpressionSource {
  getById(id: string): Expression | null;
  list(): Expression[];
  getAUComposition(expressionId: string): ExpressionAU[];
  getPhases(expressionId: string): ExpressionPhase[];
}
