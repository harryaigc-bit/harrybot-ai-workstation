/**
 * Pre-M14 G-12 — Character AI proposal integrity (native, real handlers + real project)
 *
 * No proposal may ever be reported as applied while nothing was persisted. The three
 * channels answer an explicit Chinese "unavailable" state, and character data is untouched.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
vi.mock('electron', async () => (await import('./native-harness')).electronMock);

import { CHARACTER_CHANNELS, PROJECT_CHANNELS } from '@hairuibo/ipc-contracts';
import { CHARACTER_ERROR_CODES } from '@hairuibo/error-codes';
import { registerProjectHandlers } from './project-handlers';
import { registerCharacterHandlers } from './character-handlers';
import { CHARACTER_AI_UNAVAILABLE_MESSAGE } from '@hairuibo/character-core';
import { call, createProject, expectNoLeaks, fail, newBase, usePaths } from './native-harness';

describe('Pre-M14 G-12 character AI proposal integrity (native)', () => {
  const base = newBase('g12');
  let projectId: string;

  beforeAll(async () => {
    const paths = usePaths(base);
    registerProjectHandlers();
    registerCharacterHandlers();
    ({ projectId } = await createProject(paths.parent, '角色 AI 完整性', 'SHORT_DRAMA'));
  });
  afterAll(async () => {
    await call(PROJECT_CHANNELS.CLOSE).catch(() => undefined);
    expectNoLeaks(base);
  });

  it('request / apply never fabricate a proposal or report success, and data is untouched', async () => {
    const collection = await call(CHARACTER_CHANNELS.COLLECTION_CREATE, {
      projectId,
      name: '主角组',
    });
    const created = await call(CHARACTER_CHANNELS.CHARACTER_CREATE, {
      projectId,
      collectionId: collection.collection.id,
      name: '林夏',
    });
    const before = await call(CHARACTER_CHANNELS.CHARACTER_GET, {
      projectId,
      characterId: created.character.id,
    });

    for (const [channel, request] of [
      [
        CHARACTER_CHANNELS.AI_PROPOSAL_REQUEST,
        { projectId, characterId: created.character.id, proposalType: 'REFINE' },
      ],
      [CHARACTER_CHANNELS.AI_PROPOSAL_APPLY, { projectId, proposalId: 'p-1' }],
    ] as const) {
      const error = await fail(channel, call(channel, request));
      expect(error).toMatchObject({
        code: CHARACTER_ERROR_CODES.AI_CAPABILITY_UNAVAILABLE,
        message: CHARACTER_AI_UNAVAILABLE_MESSAGE,
      });
    }
    expect(
      await call(CHARACTER_CHANNELS.AI_PROPOSAL_REJECT, { projectId, proposalId: 'p-1' }),
    ).toEqual({ rejected: false });

    const after = await call(CHARACTER_CHANNELS.CHARACTER_GET, {
      projectId,
      characterId: created.character.id,
    });
    expect(after).toEqual(before);
  });
});
