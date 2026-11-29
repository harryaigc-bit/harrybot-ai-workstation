/**
 * Deterministic in-memory search (no fuzzy/AI/embedding/network).
 *
 * Indexed terms: AU code, expression name, expression semantic text,
 * anatomy muscle, anatomy region. Matching is on NFKC + lowercase text:
 * exact (score 3) > prefix (2) > substring (1).
 * Ordering: score desc → domain order → matchField order → id → label
 * (plain code-unit comparison, locale-independent).
 */

import { HairuiboError, FACS_KNOWLEDGE_ERROR_CODES } from '@hairuibo/error-codes';
import type {
  AnatomyProfile,
  BuiltInExpression,
  KnowledgeDomain,
  KnowledgeSearchResult,
  SearchMatchField,
} from './knowledge-repository.types';

interface IndexTerm {
  readonly id: string;
  readonly domain: KnowledgeDomain;
  readonly label: string;
  readonly matchField: SearchMatchField;
  readonly text: string;
  readonly summary: string;
}

const DOMAIN_ORDER: readonly KnowledgeDomain[] = ['anatomy', 'expression'];
const FIELD_ORDER: readonly SearchMatchField[] = [
  'auCode',
  'expressionName',
  'muscle',
  'region',
  'semantic',
];
export const SEARCH_DEFAULT_LIMIT = 20;
export const SEARCH_MAX_LIMIT = 100;

const norm = (value: string): string => value.normalize('NFKC').toLowerCase().trim();
const cmp = (left: string, right: string): number => (left < right ? -1 : left > right ? 1 : 0);

export function buildSearchTerms(
  anatomy: readonly AnatomyProfile[],
  expressions: readonly BuiltInExpression[],
): IndexTerm[] {
  const terms: IndexTerm[] = [];
  for (const profile of anatomy) {
    const summary = profile.observableSummary ?? '';
    const push = (matchField: SearchMatchField, text: string): void => {
      if (text.length > 0)
        terms.push({
          id: profile.auCode,
          domain: 'anatomy',
          label: profile.auCode,
          matchField,
          text: norm(text),
          summary,
        });
    };
    push('auCode', profile.auCode);
    for (const muscle of profile.muscles) push('muscle', muscle);
    if (profile.primaryRegion) push('region', profile.primaryRegion);
    for (const region of profile.secondaryRegions) push('region', region);
  }
  for (const expression of expressions) {
    const label = expression.name['zh'] ?? expression.name['en'] ?? expression.expressionId;
    const summary =
      typeof expression.semantic['emotionalMeaning'] === 'string'
        ? expression.semantic['emotionalMeaning']
        : '';
    const push = (matchField: SearchMatchField, text: string): void => {
      if (text.length > 0)
        terms.push({
          id: expression.expressionId,
          domain: 'expression',
          label,
          matchField,
          text: norm(text),
          summary,
        });
    };
    for (const name of Object.values(expression.name)) push('expressionName', name);
    for (const key of ['literalMeaning', 'emotionalMeaning', 'socialMeaning', 'dramaticMeaning']) {
      const value = expression.semantic[key];
      if (typeof value === 'string') push('semantic', value);
    }
  }
  return terms;
}

function scoreOf(text: string, query: string): number {
  if (text === query) return 3;
  if (text.startsWith(query)) return 2;
  return text.includes(query) ? 1 : 0;
}

export function searchTerms(
  terms: readonly IndexTerm[],
  rawQuery: string,
  limit = SEARCH_DEFAULT_LIMIT,
): KnowledgeSearchResult[] {
  const query = norm(rawQuery);
  if (
    query.length === 0 ||
    query.length > 100 ||
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > SEARCH_MAX_LIMIT
  ) {
    throw new HairuiboError(
      FACS_KNOWLEDGE_ERROR_CODES.KNOWLEDGE_INVALID_QUERY,
      'Invalid search query or limit',
      {
        queryLength: query.length,
        limit,
      },
    );
  }
  // Best match per (domain, id): highest score, then earliest field order.
  const best = new Map<string, KnowledgeSearchResult>();
  for (const term of terms) {
    const score = scoreOf(term.text, query);
    if (score === 0) continue;
    const key = `${term.domain}\u0000${term.id}`;
    const current = best.get(key);
    const better =
      !current ||
      score > current.score ||
      (score === current.score &&
        FIELD_ORDER.indexOf(term.matchField) < FIELD_ORDER.indexOf(current.matchField));
    if (better) {
      best.set(key, {
        id: term.id,
        domain: term.domain,
        label: term.label,
        matchField: term.matchField,
        score,
        summary: term.summary,
      });
    }
  }
  return [...best.values()]
    .sort(
      (left, right) =>
        right.score - left.score ||
        DOMAIN_ORDER.indexOf(left.domain) - DOMAIN_ORDER.indexOf(right.domain) ||
        FIELD_ORDER.indexOf(left.matchField) - FIELD_ORDER.indexOf(right.matchField) ||
        cmp(left.id, right.id) ||
        cmp(left.label, right.label),
    )
    .slice(0, limit);
}
