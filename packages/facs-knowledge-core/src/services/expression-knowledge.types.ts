import type {
  Expression,
  ExpressionAU,
  ExpressionPhase,
  ExpressionPhaseType,
} from '@hairuibo/shared-types';
export type ExpressionScope = 'SYSTEM' | 'USER' | 'PROJECT';
export const EXPRESSION_SCOPES: readonly ExpressionScope[] = ['SYSTEM', 'USER', 'PROJECT'];
export interface ExpressionRef {
  readonly scope: ExpressionScope;
  readonly id: string;
}
export type ExpressionSource = 'HAIRUIBO_BUILTIN_PACK' | 'USER_EXPRESSION_STORE';
export interface ExpressionAuReference {
  readonly auNumber: string;
  readonly canonicalStatus: 'NOT_READY';
}
export interface ExpressionPhaseView {
  readonly phaseType: ExpressionPhaseType;
  readonly orderIndex: number;
  readonly duration: number | null;
  readonly performanceNote: string | null;
  readonly overrides: Readonly<Record<string, string | number | null>>;
  readonly timeModelOrigin: 'HAIRUIBO_PROPOSED';
  readonly notFACSOfficial: true;
}
export interface ExpressionKnowledgeView {
  readonly ref: ExpressionRef;
  readonly id: string;
  readonly scope: ExpressionScope;
  readonly name: Readonly<Record<string, string>>;
  readonly source: ExpressionSource;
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
export interface ExpressionPerformanceLinks {
  readonly ref: ExpressionRef;
  readonly auLinks: readonly {
    readonly auNumber: string;
    readonly performanceProfileId: string | null;
  }[];
  readonly timingMetadataKeys: readonly string[];
  readonly phaseTypes: readonly ExpressionPhaseType[];
}
export interface UserExpressionDraft {
  readonly name: string;
  readonly description: string | null;
  readonly mode: 'STATIC';
  readonly metadata: string;
  readonly auNumbers: readonly string[];
  readonly requiresIntensity: true;
  readonly derivedFromBuiltinId: string;
}
export interface UserExpressionSource {
  getById(id: string): Expression | null;
  list(): Expression[];
  getAUComposition(expressionId: string): ExpressionAU[];
  getPhases(expressionId: string): ExpressionPhase[];
}
