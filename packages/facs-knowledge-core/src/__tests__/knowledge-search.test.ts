import { describe, expect, it } from 'vitest';
import { FACS_KNOWLEDGE_ERROR_CODES as E, HairuiboError } from '@hairuibo/error-codes';
import { createRepositoryFromLoader } from '../repository/knowledge-repository';
import { loadedFixtureLoader } from '../test-helpers/repository-fixture';

const repository = createRepositoryFromLoader(loadedFixtureLoader());
const brief = (query: string): string[] =>
  repository
    .searchKnowledge(query)
    .map((hit) => `${hit.domain}:${hit.id}:${hit.matchField}:${hit.score}`);

describe('searchKnowledge — deterministic', () => {
  it('AU code (exact, case-insensitive)', () => {
    expect(brief('AU12')[0]).toBe('anatomy:AU12:auCode:3');
    expect(brief('au12')[0]).toBe('anatomy:AU12:auCode:3');
  });

  it('expression name (Chinese substring)', () => {
    expect(brief('笑')).toEqual([
      'expression:EXP-B03:expressionName:1',
      'expression:EXP-C01:expressionName:1',
    ]);
    expect(brief('强颜欢笑')).toEqual(['expression:EXP-C01:expressionName:3']);
  });

  it('semantic keyword, muscle, region', () => {
    expect(brief('masked')).toEqual(['expression:EXP-C01:semantic:2']);
    expect(brief('zygomaticus')).toEqual(['anatomy:AU12:muscle:2']);
    expect(brief('upper')).toEqual(['anatomy:AU1:region:3']);
  });

  it('results carry id, domain, label, matchField, score, summary', () => {
    expect(repository.searchKnowledge('Forced')[0]).toEqual({
      id: 'EXP-C01',
      domain: 'expression',
      label: '强颜欢笑',
      matchField: 'expressionName',
      score: 2,
      summary: 'masked negative state',
    });
  });

  it('ordering is stable across repeated calls and repository rebuilds', () => {
    const other = createRepositoryFromLoader(loadedFixtureLoader());
    for (const query of ['a', 'e', '笑', 'AU1']) {
      const first = brief(query);
      expect(brief(query)).toEqual(first);
      expect(
        other
          .searchKnowledge(query)
          .map((hit) => `${hit.domain}:${hit.id}:${hit.matchField}:${hit.score}`),
      ).toEqual(first);
    }
  });

  it('respects limit and rejects invalid queries', () => {
    expect(repository.searchKnowledge('e', 2)).toHaveLength(2);
    for (const [query, limit] of [
      ['', 20],
      ['   ', 20],
      ['x', 0],
      ['x', 101],
    ] as const) {
      let code: string | undefined;
      try {
        repository.searchKnowledge(query, limit);
      } catch (error) {
        code = error instanceof HairuiboError ? error.code : undefined;
      }
      expect(code).toBe(E.KNOWLEDGE_INVALID_QUERY);
    }
  });
});
