/** Character timeline IPC contracts and atomic participant linkage against migrated native SQLite. */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
vi.mock('electron', async () => (await import('./native-harness')).electronMock);

import {
  CHARACTER_CHANNELS as C,
  PROJECT_CHANNELS,
  type CharacterTimelineCreateRequest,
} from '@hairuibo/ipc-contracts';
import { CHARACTER_ERROR_CODES, PROJECT_ERROR_CODES } from '@hairuibo/error-codes';
import { registerProjectHandlers } from './project-handlers';
import { registerCharacterHandlers } from './character-handlers';
import { getSharedProjectSession } from './project-session-access';
import { configureLegacyIpcGuard } from './legacy-ipc-boundary';
import {
  call,
  createProject,
  expectNoLeaks,
  fail,
  harness,
  newBase,
  usePaths,
} from './native-harness';

describe('M14 character timeline integrity (native)', () => {
  it('creates look fields atomically and leaves no orphan state when initial profile validation rejects', async () => {
    const before = await call(C.STATE_LIST, { projectId, characterId });
    await fail(
      C.STATE_CREATE,
      call(C.STATE_CREATE, {
        projectId,
        characterId,
        name: '不应残留',
        profileFields: { unknownField: 'invalid' },
      }),
    );
    expect(await call(C.STATE_LIST, { projectId, characterId })).toEqual(before);
    const created = await call(C.STATE_CREATE, {
      projectId,
      characterId,
      name: '夜戏雨衣',
      profileFields: { topWear: '深蓝雨衣' },
      generalNotesOverride: '衣服被雨淋湿',
      metadata: JSON.stringify({ sceneLooks: [] }),
    });
    expect(created.state.profileFields).toMatchObject({ topWear: '深蓝雨衣' });
    expect(created.state.generalNotesOverride).toBe('衣服被雨淋湿');
  });
  const base = newBase('m14-character-timeline');
  let projectId: string;
  let otherProjectId: string;
  let characterId: string;
  let otherCharacterId: string;
  let foreignCharacterId: string;

  beforeAll(async () => {
    const { parent } = usePaths(base);
    configureLegacyIpcGuard({
      isTrustedSender: (sender) => sender === harness.sender,
      getActiveProjectId: () => getSharedProjectSession().getCurrentProjectId(),
    });
    registerProjectHandlers();
    registerCharacterHandlers();
    ({ projectId } = await createProject(parent, '时间线项目', 'MOVIE'));
    const { collection } = await call(C.COLLECTION_CREATE, {
      projectId,
      name: '主角',
      platform: 'MOVIE',
    });
    ({
      character: { id: characterId },
    } = await call(C.CHARACTER_CREATE, {
      projectId,
      collectionId: collection.id,
      name: '林见月',
    }));
    ({
      character: { id: otherCharacterId },
    } = await call(C.CHARACTER_CREATE, {
      projectId,
      collectionId: collection.id,
      name: '陆沉舟',
    }));
    ({ projectId: otherProjectId } = await createProject(parent, '另一时间线项目', 'MOVIE'));
    const otherCollection = await call(C.COLLECTION_CREATE, {
      projectId: otherProjectId,
      name: '外部角色',
      platform: 'MOVIE',
    });
    ({
      character: { id: foreignCharacterId },
    } = await call(C.CHARACTER_CREATE, {
      projectId: otherProjectId,
      collectionId: otherCollection.collection.id,
      name: '外人',
    }));
    await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId });
  });

  afterAll(async () => {
    configureLegacyIpcGuard(null);
    await call(PROJECT_CHANNELS.CLOSE).catch(() => undefined);
    expectNoLeaks(base);
  });

  it('new character events immediately appear only in that character timeline', async () => {
    const request = {
      projectId,
      characterId,
      eventType: 'STORY',
      title: '重逢',
      description: '车站相遇',
      storyTimeLabel: '第三幕',
      exactDate: '2026-11-15',
      orderIndex: 7,
      metadata: { source: 'character-editor' },
    } satisfies CharacterTimelineCreateRequest;
    const { event } = await call(C.TIMELINE_CREATE, request);
    expect(event).toMatchObject({
      projectId,
      eventType: 'STORY',
      title: '重逢',
      description: '车站相遇',
      storyTimeLabel: '第三幕',
      exactDate: '2026-11-15',
      orderIndex: 7,
      metadata: '{"source":"character-editor"}',
    });
    expect((await call(C.TIMELINE_LIST, { projectId, characterId })).events).toEqual([event]);
    expect(
      (await call(C.TIMELINE_LIST, { projectId, characterId: otherCharacterId })).events,
    ).toEqual([]);
  });

  it('GET exposes shared participants so removing one character preserves the shared event', async () => {
    const { event } = await call(C.TIMELINE_CREATE, {
      projectId,
      characterId,
      eventType: 'STORY',
      title: '共同事件',
    });
    const { participant: otherParticipant } = await call(C.TIMELINE_ADD_PARTICIPANT, {
      projectId,
      eventId: event.id,
      characterId: otherCharacterId,
    });
    const result = await call(C.TIMELINE_GET, { projectId, eventId: event.id });
    expect(result.event).toEqual(event);
    expect(result.participants).toHaveLength(2);
    expect(result.participants).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ projectId, eventId: event.id, characterId }),
        otherParticipant,
      ]),
    );
    const ownParticipant = result.participants.find(
      (participant: { characterId: string }) => participant.characterId === characterId,
    );
    expect(
      await call(C.TIMELINE_REMOVE_PARTICIPANT, {
        projectId,
        participantId: ownParticipant.id,
      }),
    ).toEqual({ removed: true });
    expect(await call(C.TIMELINE_GET, { projectId, eventId: event.id })).toEqual({
      event,
      participants: [otherParticipant],
    });
    expect(
      (await call(C.TIMELINE_LIST, { projectId, characterId: otherCharacterId })).events,
    ).toEqual([event]);
    expect((await call(C.TIMELINE_LIST, { projectId, characterId })).events).not.toEqual(
      expect.arrayContaining([event]),
    );
  });

  it('preserves project-wide creation when characterId is omitted', async () => {
    const request: CharacterTimelineCreateRequest = {
      projectId,
      eventType: 'STORY',
      title: '项目事件',
    };
    const { event } = await call(C.TIMELINE_CREATE, request);
    expect((await call(C.TIMELINE_LIST, { projectId })).events).toContainEqual(event);
    expect((await call(C.TIMELINE_LIST, { projectId, characterId })).events).not.toContainEqual(
      event,
    );
    expect(await call(C.TIMELINE_GET, { projectId, eventId: event.id })).toEqual({
      event,
      participants: [],
    });
  });

  it.each(['missing', 'foreign', 'empty'] as const)(
    'rejects a %s character without leaving an event',
    async (kind) => {
      const before = await call(C.TIMELINE_LIST, { projectId });
      const invalidCharacterId =
        kind === 'foreign' ? foreignCharacterId : kind === 'empty' ? '' : 'missing-character';
      const refused = await fail(
        C.TIMELINE_CREATE,
        call(C.TIMELINE_CREATE, {
          projectId,
          characterId: invalidCharacterId,
          eventType: 'STORY',
          title: '不能保存',
        }),
      );
      expect(refused.code).toBe(CHARACTER_ERROR_CODES.CHARACTER_NOT_FOUND);
      expect(await call(C.TIMELINE_LIST, { projectId })).toEqual(before);
    },
  );

  it('rolls back the event if SQLite refuses participant insertion', async () => {
    const db = getSharedProjectSession().getDb();
    const before = await call(C.TIMELINE_LIST, { projectId });
    db.exec(`CREATE TEMP TRIGGER reject_timeline_participant
      BEFORE INSERT ON t_character_timeline_event_participant
      BEGIN SELECT RAISE(ABORT, 'participant write refused'); END`);
    try {
      await fail(
        C.TIMELINE_CREATE,
        call(C.TIMELINE_CREATE, {
          projectId,
          characterId,
          eventType: 'STORY',
          title: '写入失败',
        }),
      );
      expect(await call(C.TIMELINE_LIST, { projectId })).toEqual(before);
    } finally {
      db.exec('DROP TRIGGER reject_timeline_participant');
    }
  });

  it('refuses creation and GET when the request names another project', async () => {
    const { event } = await call(C.TIMELINE_CREATE, {
      projectId,
      eventType: 'STORY',
      title: '作用域检查',
    });
    for (const [channel, request] of [
      [
        C.TIMELINE_CREATE,
        { projectId: otherProjectId, characterId, eventType: 'STORY', title: '越界' },
      ],
      [C.TIMELINE_GET, { projectId: otherProjectId, eventId: event.id }],
    ] as const) {
      expect((await fail(channel, call(channel, request))).code).toBe(
        PROJECT_ERROR_CODES.PROJECT_ID_MISMATCH,
      );
    }
    await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: otherProjectId });
    try {
      expect(
        (
          await fail(
            C.TIMELINE_GET,
            call(C.TIMELINE_GET, {
              projectId: otherProjectId,
              eventId: event.id,
            }),
          )
        ).code,
      ).toBe(CHARACTER_ERROR_CODES.TIMELINE_EVENT_NOT_FOUND);
    } finally {
      await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId });
    }
  });
});
