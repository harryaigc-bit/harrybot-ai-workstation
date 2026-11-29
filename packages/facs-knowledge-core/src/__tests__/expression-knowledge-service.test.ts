import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { FACS_KNOWLEDGE_ERROR_CODES as E, HairuiboError } from '@hairuibo/error-codes';
import { createRepositoryFromLoader } from '../repository/knowledge-repository';
import { ExpressionKnowledgeService } from '../services/expression-knowledge-service';
import { loadedFixtureLoader } from '../test-helpers/repository-fixture';
import {
  MemoryUserExpressionSource,
  userAu,
  userPhase,
  userRow,
} from '../test-helpers/services-fixture';

const USER_ID = '6f1c0b5e-1111-4a4a-9b9b-000000000001';

function setup(withUser = true): {
  service: ExpressionKnowledgeService;
  users: MemoryUserExpressionSource;
} {
  const users = new MemoryUserExpressionSource()
    .add(
      userRow(USER_ID, 'My forced smile'),
      [userAu(USER_ID, 'AU12', 0.4)],
      [
        userPhase(USER_ID, 'RECOVERY', 3),
        userPhase(USER_ID, 'ONSET', 0),
        userPhase(USER_ID, 'PEAK', 1),
        userPhase(USER_ID, 'HOLD', 2),
      ],
    )
    .add(userRow('EXP-B03', 'User row sharing a seed id'))
    .add(userRow('7a7a7a7a-2222-4b4b-8c8c-000000000002', 'Legacy store built-in row', 1));
  const repository = createRepositoryFromLoader(loadedFixtureLoader());
  const service = new ExpressionKnowledgeService(
    withUser ? { repository, userExpressions: users } : { repository },
  );
  return { service, users };
}

function codeOf(action: () => unknown): string | undefined {
  try {
    action();
    return undefined;
  } catch (error) {
    return error instanceof HairuiboError ? error.code : 'NOT_HAIRUIBO_ERROR';
  }
}

describe('ExpressionKnowledgeService — SYSTEM built-ins', () => {
  it('lists built-ins with their evidence tier preserved', () => {
    const { service } = setup();
    expect(service.listBuiltInExpressions().map((item) => [item.ref.id, item.tier])).toEqual([
      ['EXP-B03', 'EVIDENCE_BACKED_BUILTIN'],
      ['EXP-C01', 'EVIDENCE_PLUS_HAIRUIBO_INFERENCE'],
      ['EXP-C12', 'EVIDENCE_BACKED_BUILTIN'],
    ]);
    expect(service.listBuiltInExpressions('EVIDENCE_BACKED_BUILTIN')).toHaveLength(2);
    const view = service.getBuiltInExpression('EXP-C01');
    expect(view).toMatchObject({
      scope: 'SYSTEM',
      builtIn: true,
      editable: false,
      source: 'HAIRUIBO_BUILTIN_PACK',
      notFACSOfficial: true,
    });
    expect(view.provenance).toEqual({
      origin: 'HAIRUIBO_BUILTIN_PACK',
      sourceIds: ['S14'],
      contentVersion: '1.0.0',
    });
  });

  it('built-ins are read-only: frozen views, BUILTIN_READONLY, no write API', () => {
    const { service } = setup();
    const view = service.getBuiltInExpression('EXP-B03');
    expect(() => Object.assign(view, { tier: 'X' })).toThrow(TypeError);
    expect(() => (view.auReferences as unknown[]).push({})).toThrow(TypeError);
    expect(codeOf(() => service.assertWritable({ scope: 'SYSTEM', id: 'EXP-B03' }))).toBe(
      E.KNOWLEDGE_BUILTIN_READONLY,
    );
    const methods = Object.getOwnPropertyNames(ExpressionKnowledgeService.prototype);
    expect(methods.some((name) => /^(update|delete|save|set|remove)/.test(name))).toBe(false);
    expect(service.getBuiltInExpression('EXP-B03').tier).toBe('EVIDENCE_BACKED_BUILTIN');
  });

  it('clone is a non-persisted draft that records its built-in origin', () => {
    const { service } = setup();
    const draft = service.createUserDraftFromBuiltIn('EXP-C01');
    expect(draft).toMatchObject({
      name: '强颜欢笑',
      mode: 'STATIC',
      derivedFromBuiltinId: 'EXP-C01',
      requiresIntensity: true,
    });
    expect(JSON.parse(draft.metadata)).toMatchObject({
      derivedFromBuiltinId: 'EXP-C01',
      sourcePackId: 'PACK-FIXTURE',
    });
  });

  it('AU mentions are knowledge references only (no canonical escalation)', () => {
    const { service } = setup();
    const view = service.getBuiltInExpression('EXP-B03');
    expect(view.auReferences).toEqual([{ auNumber: 'AU12', canonicalStatus: 'NOT_READY' }]);
    expect(JSON.stringify(view)).not.toContain('"productionCanonical":true');
  });
});

describe('ExpressionKnowledgeService — USER / PROJECT scopes and identity', () => {
  it('reads existing user expressions without inventing research fields', () => {
    const { service } = setup();
    const view = service.getUserExpression(USER_ID);
    expect(view).toMatchObject({
      scope: 'USER',
      builtIn: false,
      editable: true,
      tier: null,
      semantic: null,
      confidence: null,
    });
    expect(view.phases?.map((phase) => phase.phaseType)).toEqual([
      'ONSET',
      'PEAK',
      'HOLD',
      'RECOVERY',
    ]);
    expect(view.phases?.[0]).toMatchObject({
      timeModelOrigin: 'HAIRUIBO_PROPOSED',
      notFACSOfficial: true,
    });
    expect(view.facial?.['auComposition']).toEqual([
      { auNumber: 'AU12', intensity: 0.4, lateralityOverride: 'left', weight: null },
    ]);
    expect(() => service.assertWritable({ scope: 'USER', id: USER_ID })).not.toThrow();
  });

  it('legacy store rows flagged is_built_in=1 stay USER scope but are not editable', () => {
    const { service } = setup();
    const ref = { scope: 'USER' as const, id: '7a7a7a7a-2222-4b4b-8c8c-000000000002' };
    expect(service.getExpression(ref)).toMatchObject({
      scope: 'USER',
      builtIn: false,
      editable: false,
    });
    expect(codeOf(() => service.assertWritable(ref))).toBe(E.KNOWLEDGE_BUILTIN_READONLY);
  });

  it('same stored id in SYSTEM and USER stays distinct via {scope, id}', () => {
    const { service } = setup();
    expect(service.getExpression({ scope: 'SYSTEM', id: 'EXP-B03' }).source).toBe(
      'HAIRUIBO_BUILTIN_PACK',
    );
    expect(service.getExpression({ scope: 'USER', id: 'EXP-B03' }).source).toBe(
      'USER_EXPRESSION_STORE',
    );
    const refs = service.listExpressions().map((item) => `${item.ref.scope}:${item.ref.id}`);
    expect(refs.filter((ref) => ref.endsWith(':EXP-B03'))).toEqual([
      'SYSTEM:EXP-B03',
      'USER:EXP-B03',
    ]);
  });

  it('PROJECT scope is reported unavailable; unknown scope is invalid', () => {
    const { service } = setup();
    expect(codeOf(() => service.getExpression({ scope: 'PROJECT', id: 'x' }))).toBe(
      E.KNOWLEDGE_DOMAIN_UNAVAILABLE,
    );
    expect(codeOf(() => service.listExpressions('PROJECT'))).toBe(E.KNOWLEDGE_DOMAIN_UNAVAILABLE);
    expect(codeOf(() => service.getExpression({ scope: 'GLOBAL' as never, id: 'x' }))).toBe(
      E.KNOWLEDGE_INVALID_QUERY,
    );
    expect(service.getAvailableScopes()).toEqual(['SYSTEM', 'USER']);
  });

  it('without a user store: USER is DOMAIN_UNAVAILABLE, SYSTEM still works', () => {
    const { service } = setup(false);
    expect(codeOf(() => service.getUserExpression(USER_ID))).toBe(E.KNOWLEDGE_DOMAIN_UNAVAILABLE);
    expect(service.listExpressions()).toHaveLength(3);
  });

  it('missing expressions raise ITEM_NOT_FOUND', () => {
    const { service } = setup();
    expect(codeOf(() => service.getBuiltInExpression('EXP-NOPE'))).toBe(E.KNOWLEDGE_ITEM_NOT_FOUND);
    expect(codeOf(() => service.getUserExpression('00000000-0000-0000-0000-000000000000'))).toBe(
      E.KNOWLEDGE_ITEM_NOT_FOUND,
    );
  });

  it('no mutation leakage from or into the user store', () => {
    const { service, users } = setup();
    const view = service.getUserExpression(USER_ID);
    expect(() => Object.assign(view.name, { default: 'hacked' })).toThrow(TypeError);
    users.rows.set(USER_ID, userRow(USER_ID, 'renamed through the real store'));
    expect(view.name['default']).toBe('My forced smile');
    expect(service.getUserExpression(USER_ID).name['default']).toBe(
      'renamed through the real store',
    );
  });

  it('performance links are references only (no resolution)', () => {
    const { service } = setup();
    expect(service.getPerformanceLinks({ scope: 'SYSTEM', id: 'EXP-B03' }).auLinks).toEqual([
      { auNumber: 'AU12', performanceProfileId: 'AU12' },
    ]);
    const userLinks = service.getPerformanceLinks({ scope: 'USER', id: USER_ID });
    expect(userLinks.phaseTypes).toEqual(['ONSET', 'PEAK', 'HOLD', 'RECOVERY']);
  });
});

describe('service source boundaries', () => {
  it('no filesystem/path access, no F02 or resolver dependency', () => {
    const dir = fileURLToPath(new URL('../services/', import.meta.url));
    for (const file of readdirSync(dir)) {
      const text = readFileSync(`${dir}${file}`, 'utf-8');
      expect(/from 'node:(fs|path)'|from '(fs|path)'/.test(text)).toBe(false);
      expect(/F02|f02Reference|getF02/.test(text)).toBe(false);
      expect(
        /ExpressionResolverService|FACSResolverService|database-entry-core/.test(
          text.replace(/\/\*[\s\S]*?\*\//g, ''),
        ),
      ).toBe(false);
    }
  });
});
