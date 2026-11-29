import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
vi.mock('electron', async () => {
  const { electronMock, harness } = await import('../ipc/native-harness');
  Object.assign(harness.sender, { send: vi.fn() });
  return {
    ...electronMock,
    nativeImage: {
      createFromBuffer: (bytes: Buffer) => ({
        isEmpty: () => bytes.length === 0,
        toPNG: () => bytes,
      }),
    },
  };
});
import {
  CHARACTER_CHANNELS as C,
  CHARACTER_RELATION_CHANNELS as R,
  PROJECT_CHANNELS,
} from '@hairuibo/ipc-contracts';
import { registerProjectHandlers } from '../ipc/project-handlers';
import { registerCharacterHandlers } from '../ipc/character-handlers';
import { registerCharacterRelationHandlers } from '../ipc/character-relation-handlers';
import { getSharedProjectSession } from '../ipc/project-session-access';
import { call, createProject, newBase, usePaths } from '../ipc/native-harness';
import { readAgentCharacter, characterVisualDescription } from './character-context';
import { randomUUID } from 'node:crypto';
import { StoryRepository } from '@hairuibo/story-engine';
import { AssetReferenceService } from '@hairuibo/asset-core';
import { CharacterAssetService } from '@hairuibo/character-core';
import { createDesktopAgentServices } from './desktop-services';
import type { AgentSettings } from './settings';

describe('agent character context from real project services', () => {
  const base = newBase('agent-character');
  let projectId: string;
  let characterId: string;
  let stateId: string;
  let otherState: string;
  beforeAll(async () => {
    const { parent } = usePaths(base);
    registerProjectHandlers();
    registerCharacterHandlers();
    registerCharacterRelationHandlers();
    ({ projectId } = await createProject(parent, 'Agent 角色上下文', 'MOVIE'));
    const collectionId = (
      await call(C.COLLECTION_CREATE, { projectId, name: '角色合集', platform: 'MOVIE' })
    ).collection.id as string;
    const character = await call(C.CHARACTER_CREATE, { projectId, collectionId, name: '沈砚' });
    characterId = character.character.id as string;
    stateId = character.defaultState.id as string;
    const other = await call(C.CHARACTER_CREATE, { projectId, collectionId, name: '林知夏' });
    otherState = other.defaultState.id as string;
    await call(C.STATE_UPDATE, {
      projectId,
      stateId,
      ageLabel: '28岁',
      coreBiographyOverride: '建筑师，共同修复老建筑。',
      visualMetadata: '{"outfit":"灰T恤，黑长裤"}',
      profileFields: { gender: '中性', height: '175 cm' },
    });
    await call(R.CREATE, {
      projectId,
      fromCharacterId: characterId,
      toCharacterId: other.character.id,
      label: '搭档',
      note: '共同修复建筑',
    });
    const event = await call(C.TIMELINE_CREATE, {
      projectId,
      eventType: 'CAREER',
      title: '修复老建筑',
    });
    await call(C.TIMELINE_ADD_PARTICIPANT, {
      projectId,
      eventId: event.event.id,
      characterId,
      participantRole: '建筑师',
    });
  });
  afterAll(async () => {
    await call(PROJECT_CHANNELS.CLOSE).catch(() => undefined);
  });
  it('returns actual profile fields, collection, named relations and associated timeline rather than just IDs', () => {
    const context = readAgentCharacter(getSharedProjectSession().getDb(), projectId, {
      characterId,
      stateId,
    });
    expect(context?.profile).toMatchObject({
      characterName: '沈砚',
      ageLabel: '28岁',
      profileFields: { height: '175 cm' },
    });
    expect(context?.collection.name).toBe('角色合集');
    expect(context?.relations.outgoing[0]).toMatchObject({ toName: '林知夏', label: '搭档' });
    expect(context?.timeline.map((event) => event.title)).toEqual(['修复老建筑']);
    expect(context?.assets).toEqual([]);
    if (!context) throw new Error('Character context missing');
    expect(characterVisualDescription(context)).toContain('灰T恤');
  });
  it('rejects a state belonging to a different character or project and never guesses a target', () => {
    const db = getSharedProjectSession().getDb();
    expect(() => readAgentCharacter(db, projectId, { characterId, stateId: otherState })).toThrow();
    expect(() => readAgentCharacter(db, randomUUID(), { stateId })).toThrow();
    expect(readAgentCharacter(db, projectId, {})).toBeNull();
  });
  it('a new costume inherits the same character face reference while another character cannot read that reference', async () => {
    const db = getSharedProjectSession().getDb(),
      services = createDesktopAgentServices({} as AgentSettings),
      signal = new AbortController().signal;
    const saved = await services.saveGeneratedImage(
      projectId,
      {
        bytes: Buffer.from(
          'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+afo0AAAAASUVORK5CYII=',
          'base64',
        ),
        extension: 'png',
      },
      { name: '固定面部' },
      signal,
    );
    new CharacterAssetService(db, new AssetReferenceService(db)).bindAssetToState(
      projectId,
      saved.assetId,
      stateId,
      'FACE_CLOSEUP',
    );
    const look = await call(C.STATE_CREATE, {
      projectId,
      characterId,
      name: '雨夜服装',
      profileFields: { topWear: '黑色外套' },
    });
    const context = readAgentCharacter(db, projectId, { stateId: look.state.id });
    expect(context?.assets).toEqual([]);
    expect(context?.identityAssets).toMatchObject([
      { assetId: saved.assetId, role: 'FACE_CLOSEUP' },
    ]);
    expect(context?.profile.profileFields).toMatchObject({ height: '175 cm', topWear: '黑色外套' });
    await expect(
      services.readReference(projectId, look.state.id, saved.assetId, signal),
    ).resolves.toBeDefined();
    await expect(
      services.readReference(projectId, otherState, saved.assetId, signal),
    ).rejects.toMatchObject({ code: 'REFERENCE_FORBIDDEN' });
  });

  it('imports generated artwork and attaches one cover without a file selector', async () => {
    const db = getSharedProjectSession().getDb();
    const story = new StoryRepository(db).create({ projectId, title: '海报验证' });
    const services = createDesktopAgentServices({} as AgentSettings);
    const signal = new AbortController().signal;
    const image = {
      bytes: Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+afo0AAAAASUVORK5CYII=',
        'base64',
      ),
      extension: 'png' as const,
    };
    const results = await services.saveGeneratedImage(projectId, image, { name: '参考图' }, signal);
    expect(results).toMatchObject({ saved: true });
    await expect(
      services.saveGeneratedImage(projectId, image, { storyId: randomUUID() }, signal),
    ).rejects.toMatchObject({ code: 'STORY_NOT_FOUND' });
    const saved = await services.saveGeneratedImage(
      projectId,
      image,
      { storyId: story.id },
      signal,
    );
    expect(saved).toEqual({ saved: true, assetId: results.assetId, storyId: story.id });
    await services.saveGeneratedImage(projectId, image, { storyId: story.id }, signal);
    expect(
      new AssetReferenceService(db).list(projectId, undefined, 'STORY', story.id, 'POSTER')
        .references,
    ).toMatchObject([{ assetId: results.assetId }]);
  });
});
