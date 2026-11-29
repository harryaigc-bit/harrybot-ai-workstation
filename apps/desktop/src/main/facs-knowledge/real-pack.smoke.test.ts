/**
 * Opt-in Main-level smoke on the REAL sealed PACK-v001 runtime bundle:
 *   bundle → Loader (pinned sealed pack) → Repository → Services → Resolver
 *   → FacsKnowledgeIpcService (the facade behind every IPC handler).
 * Runs against the sealed bundle shipped in the application resources
 * (apps/desktop/resources/facs-knowledge/runtime-bundle); HAIRUIBO_FACS_KNOWLEDGE_BUNDLE_DIR may point at another
 * bundle. It is skipped only when no bundle exists at all.
 */

import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createDirectoryPackSource } from '@hairuibo/facs-knowledge-core';
import { FACS_KNOWLEDGE_CHANNELS } from '@hairuibo/ipc-contracts';
import type { FacsKnowledgeResponse, FacsResolvedPerformanceDto } from '@hairuibo/ipc-contracts';
import { FACS_KNOWLEDGE_BUNDLE_DIR_ENV } from './pack-location';
import { FacsKnowledgeRuntime } from './runtime';
import { FacsKnowledgeIpcService } from './service';
import { createUserDb } from './test-support';
import type { UserDb } from './test-support';

const SHIPPED_BUNDLE = resolve(__dirname, '../../../resources/facs-knowledge/runtime-bundle');
const override = process.env[FACS_KNOWLEDGE_BUNDLE_DIR_ENV];
const bundleDir =
  override !== undefined && override.length > 0
    ? override
    : existsSync(SHIPPED_BUNDLE)
      ? SHIPPED_BUNDLE
      : undefined;

let userDb: UserDb | null = null;
afterEach(() => {
  userDb?.close();
  userDb = null;
});

function data<T>(response: FacsKnowledgeResponse<T>): T {
  if (!response.ok) throw new Error(`expected ok, got ${response.error.code}`);
  return response.data;
}

describe.skipIf(!bundleDir)('real PACK-v001 through the Main runtime and IPC facade', () => {
  it('is READY, lists 20 built-ins (6/6/8), resolves SYSTEM and USER, canonical NOT_READY, no F02', async () => {
    userDb = await createUserDb();
    const db = userDb.db;
    const service = new FacsKnowledgeIpcService(
      new FacsKnowledgeRuntime({
        createPackSource: () => createDirectoryPackSource(bundleDir ?? ''),
        getGlobalDb: () => Promise.resolve(db),
      }),
    );

    const status = data(await service.handle(FACS_KNOWLEDGE_CHANNELS.GET_STATUS, undefined));
    expect(status).toMatchObject({
      state: 'READY',
      sourcePackId: 'PACK-v001',
      contentVersion: '1.0.0',
      canonicalStatus: 'NOT_READY',
      errorCode: null,
    });
    expect(status.availableDomains).not.toContain('f02-reference');

    const list = data(
      await service.handle(FACS_KNOWLEDGE_CHANNELS.LIST_BUILTIN_EXPRESSIONS, undefined),
    );
    expect(list).toHaveLength(20);
    const tiers: Record<string, number> = {};
    for (const seed of list) tiers[seed.tier ?? 'null'] = (tiers[seed.tier ?? 'null'] ?? 0) + 1;
    expect(tiers).toEqual({
      EVIDENCE_BACKED_BUILTIN: 6,
      EVIDENCE_PLUS_HAIRUIBO_INFERENCE: 6,
      HAIRUIBO_CREATIVE_PRESET: 8,
    });

    const resolve = async (
      request: unknown,
    ): Promise<FacsKnowledgeResponse<FacsResolvedPerformanceDto>> =>
      service.handle(FACS_KNOWLEDGE_CHANNELS.RESOLVE_PERFORMANCE, request);
    const system: Record<string, string> = {};
    for (const id of ['EXP-B01', 'EXP-C01', 'EXP-C06']) {
      const result = data(await resolve({ expression: { scope: 'SYSTEM', id } }));
      system[id] = result.expression.classification ?? 'null';
      expect(result.canonicalStatus).toBe('NOT_READY');
      expect(result.notFACSOfficial).toBe(true);
      expect(result.optionalAUs.every((au) => !au.active)).toBe(true);
    }
    expect(system).toEqual({
      'EXP-B01': 'EVIDENCE_BACKED_BUILTIN',
      'EXP-C01': 'EVIDENCE_PLUS_HAIRUIBO_INFERENCE',
      'EXP-C06': 'HAIRUIBO_CREATIVE_PRESET',
    });

    const created = userDb.store.create({ name: 'Smoke user expression', mode: 'DYNAMIC' }, [
      { expressionId: '', auNumber: 'AU12', intensity: 0.5 },
    ]);
    userDb.store.setPhases(created.id, [
      { expressionId: created.id, phaseType: 'ONSET', orderIndex: 0, duration: 0.3 },
    ]);
    const user = data(await resolve({ expression: { scope: 'USER', id: created.id } }));
    expect(user.expression).toMatchObject({ scope: 'USER', source: 'USER_EXPRESSION_STORE' });
    expect(user.auComposition[0]?.intensity).toBe(0.5);
    expect(user.canonicalStatus).toBe('NOT_READY');

    const text = JSON.stringify([status, list, user]);
    expect(text).not.toMatch(/[A-Za-z]:\\|\\\\|f02-reference|morph/i);
    expect(text).not.toContain(bundleDir ?? '\u0000');
  });
});
