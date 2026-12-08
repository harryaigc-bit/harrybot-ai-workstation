import type { ExpressionPhaseType } from '@hairuibo/shared-types';
import { HairuiboError, FACS_KNOWLEDGE_ERROR_CODES } from '@hairuibo/error-codes';
import { deepFreeze } from '../bundle.utils';
import type { FACSKnowledgeRepository } from '../repository/knowledge-repository';
import { assertIdQuery } from '../repository/au-code';
import type {
  ExpressionKnowledgeView,
  ExpressionPerformanceLinks,
  ExpressionRef,
  ExpressionScope,
  ExpressionSummary,
  UserExpressionDraft,
  UserExpressionSource,
} from './expression-knowledge.types';
import { EXPRESSION_SCOPES } from './expression-knowledge.types';
import { collectAuCodes, projectBuiltIn, projectUser } from './expression-projections';
const E = FACS_KNOWLEDGE_ERROR_CODES;
export interface ExpressionKnowledgeServiceDeps {
  readonly repository: FACSKnowledgeRepository;
  readonly userExpressions?: UserExpressionSource;
}
export class ExpressionKnowledgeService {
  private readonly repository: FACSKnowledgeRepository;
  private readonly userExpressions: UserExpressionSource | null;
  constructor(deps: ExpressionKnowledgeServiceDeps) {
    this.repository = deps.repository;
    this.userExpressions = deps.userExpressions ?? null;
  }
  getAvailableScopes(): readonly ExpressionScope[] {
    const scopes: ExpressionScope[] = [];
    if (this.repository.isDomainAvailable('expression')) scopes.push('SYSTEM');
    if (this.userExpressions) scopes.push('USER');
    return Object.freeze(scopes);
  }
  getBuiltInExpression(id: string): ExpressionKnowledgeView {
    const seed = this.repository.getExpressionById(id);
    return projectBuiltIn(seed, this.repository.generation.contentVersion);
  }
  listBuiltInExpressions(tier?: string): readonly ExpressionSummary[] {
    const list = this.repository
      .listBuiltInExpressions()
      .filter((seed) => tier === undefined || seed.tier === tier)
      .map((seed) => ({
        ref: { scope: 'SYSTEM' as const, id: seed.expressionId },
        name: seed.name,
        tier: seed.tier,
        builtIn: true,
      }));
    return deepFreeze(list);
  }
  getUserExpression(id: string): ExpressionKnowledgeView {
    assertIdQuery(id, 'expression id');
    const source = this.requireUserSource();
    const row = source.getById(id);
    if (!row)
      throw new HairuiboError(E.KNOWLEDGE_ITEM_NOT_FOUND, 'User expression not found', {
        id: id.slice(0, 64),
      });
    return projectUser(row, source.getAUComposition(id), source.getPhases(id));
  }
  listUserExpressions(): readonly ExpressionSummary[] {
    const list = this.requireUserSource()
      .list()
      .map((row) => ({
        ref: { scope: 'USER' as const, id: row.id },
        name: { default: row.name },
        tier: null,
        builtIn: false,
      }));
    return deepFreeze(list);
  }
  getProjectExpression(id: string): never {
    throw new HairuiboError(
      E.KNOWLEDGE_DOMAIN_UNAVAILABLE,
      'No formal project-scoped Expression domain exists',
      {
        scope: 'PROJECT',
        id: id.slice(0, 64),
      },
    );
  }
  getExpression(ref: ExpressionRef): ExpressionKnowledgeView {
    switch (this.assertScope(ref.scope)) {
      case 'SYSTEM':
        return this.getBuiltInExpression(ref.id);
      case 'USER':
        return this.getUserExpression(ref.id);
      case 'PROJECT':
        return this.getProjectExpression(ref.id);
    }
  }
  listExpressions(scope?: ExpressionScope): readonly ExpressionSummary[] {
    if (scope !== undefined) {
      const checked = this.assertScope(scope);
      if (checked === 'SYSTEM') return this.listBuiltInExpressions();
      if (checked === 'USER') return this.listUserExpressions();
      return this.getProjectExpression('*');
    }
    const all = [
      ...this.listBuiltInExpressions(),
      ...(this.userExpressions ? this.listUserExpressions() : []),
    ];
    return deepFreeze(all);
  }
  getPerformanceLinks(ref: ExpressionRef): ExpressionPerformanceLinks {
    const view = this.getExpression(ref);
    const codes = view.builtIn
      ? collectAuCodes(view.facial)
      : new Set(view.auReferences.map((au) => au.auNumber));
    const profileIds = this.repository.isDomainAvailable('performance')
      ? new Set(this.repository.listPerformanceProfileIds())
      : new Set<string>();
    const phaseTypes: ExpressionPhaseType[] = (view.phases ?? []).map((phase) => phase.phaseType);
    return deepFreeze({
      ref: view.ref,
      auLinks: [...codes].sort().map((auNumber) => ({
        auNumber,
        performanceProfileId: profileIds.has(auNumber) ? auNumber : null,
      })),
      timingMetadataKeys: Object.keys(view.performance ?? {}).sort(),
      phaseTypes,
    });
  }
  assertWritable(ref: ExpressionRef): void {
    const view = this.getExpression(ref);
    if (!view.editable) {
      throw new HairuiboError(
        E.KNOWLEDGE_BUILTIN_READONLY,
        'Built-in expression knowledge is read-only; clone it instead',
        {
          scope: ref.scope,
          id: ref.id.slice(0, 64),
        },
      );
    }
  }
  createUserDraftFromBuiltIn(id: string): UserExpressionDraft {
    const view = this.getBuiltInExpression(id);
    const generation = this.repository.generation;
    return deepFreeze({
      name: view.name['zh'] ?? view.name['en'] ?? view.id,
      description:
        typeof view.semantic?.['literalMeaning'] === 'string'
          ? view.semantic['literalMeaning']
          : null,
      mode: 'STATIC',
      metadata: JSON.stringify({
        derivedFromBuiltinId: view.id,
        builtinContentVersion: generation.contentVersion,
        sourcePackId: generation.sourcePackId,
        notFACSOfficial: true,
      }),
      auNumbers: view.auReferences.map((au) => au.auNumber),
      requiresIntensity: true,
      derivedFromBuiltinId: view.id,
    });
  }
  private requireUserSource(): UserExpressionSource {
    if (!this.userExpressions) {
      throw new HairuiboError(
        E.KNOWLEDGE_DOMAIN_UNAVAILABLE,
        'User expression store not configured',
        { scope: 'USER' },
      );
    }
    return this.userExpressions;
  }
  private assertScope(scope: string): ExpressionScope {
    const found = EXPRESSION_SCOPES.find((candidate) => candidate === scope);
    if (!found)
      throw new HairuiboError(E.KNOWLEDGE_INVALID_QUERY, 'Unknown expression scope', {
        scope: String(scope).slice(0, 16),
      });
    return found;
  }
}
