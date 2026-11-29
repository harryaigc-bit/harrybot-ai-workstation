/**
 * Pre-M14 DEC-01 + G-11 — Writing Desk domain against REAL services (native)
 *
 * Real handlers, real Project databases (production migrations incl. the Writing Desk migration),
 * a Movie and a Short Drama project, real imported Assets and the production clone / export →
 * import lifecycle. Covers world entries, story events, character state changes, notes with Asset
 * attachments, the computed overview and the read-only Director Core context.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
vi.mock('electron', async () => (await import('./native-harness')).electronMock);

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  ASSET_CHANNELS,
  CHARACTER_CHANNELS,
  CHARACTER_RELATION_CHANNELS,
  LOCATION_CHANNELS,
  PROJECT_CHANNELS,
  SCREENPLAY_SERVED_CHANNELS,
  STORY_CHANNELS,
  WORK_CHANNELS,
  WRITING_CHANNELS as W,
  WRITING_WRITE_CHANNELS,
} from '@hairuibo/ipc-contracts';
import { PROJECT_ERROR_CODES, STORY_ERROR_CODES, ASSET_ERROR_CODES } from '@hairuibo/error-codes';
import {
  WritingArcService,
  WritingDeskContextService,
  WritingEventService,
  WritingNoteService,
  WritingWorldService,
} from '@hairuibo/story-engine';
import { registerProjectHandlers } from './project-handlers';
import { registerStoryHandlers } from './story-handlers';
import { registerCharacterHandlers } from './character-handlers';
import { registerCharacterRelationHandlers } from './character-relation-handlers';
import { registerAssetHandlers } from './asset-handlers';
import { registerDatabaseEntryHandlers } from './database-entry-handlers';
import { registerWorkHandlers } from './work-handlers';
import { registerWritingHandlers } from './writing-handlers';
import { registerScreenplayHandlers } from './screenplay-handlers';
import { getSharedProjectSession } from './project-session-access';
import {
  call,
  callAs,
  chooseFile,
  createProject,
  expectNoLeaks,
  fail,
  harness,
  newBase,
  usePaths,
} from './native-harness';

const S = SCREENPLAY_SERVED_CHANNELS;

function stl(header: string): Buffer {
  const bytes = Buffer.alloc(134);
  bytes.write(header, 0, 'ascii');
  bytes.writeUInt32LE(1, 80);
  [0, 1, 0, 0, 0, 0, 10, 0, 0, 0, 0, 10].forEach((f, i) => bytes.writeFloatLE(f, 84 + i * 4));
  return bytes;
}

interface Fixture {
  projectId: string;
  storyId: string;
  otherStoryId: string;
  scenes: string[];
  beatId: string;
  lin: string;
  zhou: string;
  linState: string;
  zhouState: string;
  relationId: string;
  locationId: string;
  documentId: string;
}

describe('Pre-M14 Writing Desk domain → real services (native)', () => {
  const base = newBase('writing-desk');
  let parent: string;
  let external: string;
  let M: Fixture; // Movie
  let D: Fixture; // Short Drama
  let assetId: string;
  const db = () => getSharedProjectSession().getDb();

  async function build(name: string, type: 'MOVIE' | 'SHORT_DRAMA'): Promise<Fixture> {
    const { projectId } = await createProject(parent, name, type);
    await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId });
    const work = await call(WORK_CHANNELS.CREATE, { projectId, title: `${name}·作品` });
    await call(WORK_CHANNELS.SET_CATEGORY, { projectId, storyId: work.storyId, category: type });
    const other = await call(WORK_CHANNELS.CREATE, { projectId, title: `${name}·另一部` });
    const act = (
      await call(STORY_CHANNELS.ACT_CREATE, { projectId, storyId: work.storyId, title: '第一幕' })
    ).act;
    const sequence = (
      await call(STORY_CHANNELS.SEQUENCE_CREATE, { projectId, actId: act.id, title: '序列' })
    ).sequence;
    const scenes: string[] = [];
    for (const title of ['码头', '仓库', '灯塔']) {
      scenes.push(
        (await call(STORY_CHANNELS.SCENE_CREATE, { projectId, sequenceId: sequence.id, title }))
          .scene.id,
      );
    }
    const beatId = (
      await call(STORY_CHANNELS.BEAT_CREATE, {
        projectId,
        sceneId: scenes[0],
        beatType: 'ACTION',
        content: '船靠岸',
      })
    ).beat.id;
    const otherAct = (
      await call(STORY_CHANNELS.ACT_CREATE, { projectId, storyId: other.storyId, title: '幕' })
    ).act;
    const otherSequence = (
      await call(STORY_CHANNELS.SEQUENCE_CREATE, { projectId, actId: otherAct.id, title: '序' })
    ).sequence;
    const foreignScene = (
      await call(STORY_CHANNELS.SCENE_CREATE, {
        projectId,
        sequenceId: otherSequence.id,
        title: '别的作品的场',
      })
    ).scene.id;
    const collection = (
      await call(CHARACTER_CHANNELS.COLLECTION_CREATE, { projectId, name: '角色' })
    ).collection.id;
    const make = async (characterName: string) =>
      (
        await call(CHARACTER_CHANNELS.CHARACTER_CREATE, {
          projectId,
          collectionId: collection,
          name: characterName,
        })
      ).character;
    const lin = await make('林夏');
    const zhou = await make('周叙');
    const relation = await call(CHARACTER_RELATION_CHANNELS.CREATE, {
      projectId,
      fromCharacterId: lin.id,
      toCharacterId: zhou.id,
      label: '旧识',
    });
    const location = await call(LOCATION_CHANNELS.LOCATION_CREATE, { projectId, name: '灯塔岛' });
    const document = await call(S.DOCUMENT_CREATE, {
      projectId,
      storyId: work.storyId,
      title: '主剧本',
    });
    const fixture: Fixture = {
      projectId,
      storyId: work.storyId,
      otherStoryId: other.storyId,
      scenes: [...scenes, foreignScene],
      beatId,
      lin: lin.id,
      zhou: zhou.id,
      linState: lin.defaultStateId,
      zhouState: zhou.defaultStateId,
      relationId: relation.id,
      locationId: location.id,
      documentId: document.id,
    };
    return fixture;
  }

  beforeAll(async () => {
    const paths = usePaths(base);
    parent = paths.parent;
    external = join(base, 'user-files');
    mkdirSync(external, { recursive: true });
    registerProjectHandlers();
    registerStoryHandlers();
    registerCharacterHandlers();
    registerCharacterRelationHandlers();
    registerAssetHandlers();
    registerDatabaseEntryHandlers();
    registerWorkHandlers();
    registerWritingHandlers();
    registerScreenplayHandlers();
    M = await build('电影写作台', 'MOVIE');
    chooseFile(
      (() => {
        const file = join(external, 'reference.stl');
        writeFileSync(file, stl('writing desk reference'));
        return file;
      })(),
    );
    const imported = await call(ASSET_CHANNELS.IMPORT, { projectId: M.projectId });
    expect(imported.status).toBe('IMPORTED');
    assetId = imported.assetId;
    await call(PROJECT_CHANNELS.CLOSE);
    D = await build('短剧写作台', 'SHORT_DRAMA');
    await call(PROJECT_CHANNELS.CLOSE);
    await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: M.projectId });
  });
  afterAll(async () => {
    await call(PROJECT_CHANNELS.CLOSE).catch(() => undefined);
    expectNoLeaks(base);
  });

  // ------------------------------------------------------------------------------------------
  it('world: rules, factions with members and places, settings; superseded entries are history', async () => {
    const { projectId, storyId } = M;
    expect(await call(W.WORLD_LIST, { projectId, storyId })).toEqual({ records: [] });
    const rule = await call(W.WORLD_CREATE, {
      projectId,
      storyId,
      kind: 'RULE',
      title: ' 雾中不能点灯 ',
      body: '违者会被港务局带走',
    });
    expect(rule).toMatchObject({
      kind: 'RULE',
      title: '雾中不能点灯',
      status: 'CANONICAL',
      origin: 'USER',
      links: [],
    });
    expect(rule.confirmedAt).toEqual(expect.any(String));
    const faction = await call(W.WORLD_CREATE, {
      projectId,
      storyId,
      kind: 'FACTION',
      title: '港务局',
      subtype: '官方机构',
    });
    const setting = await call(W.WORLD_CREATE, {
      projectId,
      storyId,
      kind: 'SETTING',
      title: '1998 年的雾港',
      subtype: '历史',
      status: 'DRAFT',
    });
    expect(setting).toMatchObject({ status: 'DRAFT', confirmedAt: null });

    // members (characters, with a role) and places (locations), once each
    const withMember = await call(W.WORLD_LINK_ADD, {
      projectId,
      entryId: faction.id,
      characterId: M.lin,
      role: '首领',
    });
    expect(withMember.links).toMatchObject([
      { characterId: M.lin, characterName: '林夏', role: '首领' },
    ]);
    const withPlace = await call(W.WORLD_LINK_ADD, {
      projectId,
      entryId: faction.id,
      locationId: M.locationId,
    });
    expect(withPlace.links.map((l: any) => l.locationName ?? l.characterName)).toEqual([
      '林夏',
      '灯塔岛',
    ]);
    for (const body of [{ characterId: M.lin }, { locationId: M.locationId }]) {
      expect(
        await fail(
          W.WORLD_LINK_ADD,
          call(W.WORLD_LINK_ADD, { projectId, entryId: faction.id, ...body }),
        ),
      ).toMatchObject({ code: STORY_ERROR_CODES.WD_LINK_EXISTS, message: '该关联已存在' });
    }
    for (const body of [{}, { characterId: M.zhou, locationId: M.locationId }]) {
      expect(
        (
          await fail(
            W.WORLD_LINK_ADD,
            call(W.WORLD_LINK_ADD, { projectId, entryId: faction.id, ...body }),
          )
        ).code,
      ).toBe(STORY_ERROR_CODES.WD_INVALID);
    }
    // a character of another project can not be linked
    expect(
      await fail(
        W.WORLD_LINK_ADD,
        call(W.WORLD_LINK_ADD, { projectId, entryId: faction.id, characterId: D.lin }),
      ),
    ).toMatchObject({ code: STORY_ERROR_CODES.WD_TARGET_INVALID });

    // filters and the history rule
    const all = (await call(W.WORLD_LIST, { projectId, storyId })).records as any[];
    expect(all.map((e) => e.kind)).toEqual(['FACTION', 'RULE', 'SETTING']);
    expect(
      ((await call(W.WORLD_LIST, { projectId, storyId, kind: 'RULE' })).records as any[]).length,
    ).toBe(1);
    const superseded = await call(W.WORLD_UPDATE, {
      projectId,
      entryId: rule.id,
      status: 'SUPERSEDED',
    });
    expect(superseded.status).toBe('SUPERSEDED');
    expect(
      ((await call(W.WORLD_LIST, { projectId, storyId })).records as any[]).map((e) => e.id),
    ).not.toContain(rule.id);
    expect(
      ((await call(W.WORLD_LIST, { projectId, storyId, includeSuperseded: true })).records as any[])
        .length,
    ).toBe(3);
    // update keeps untouched fields, null clears text
    const edited = await call(W.WORLD_UPDATE, {
      projectId,
      entryId: faction.id,
      body: '负责港口秩序',
      subtype: null,
    });
    expect(edited).toMatchObject({ body: '负责港口秩序', subtype: null, title: '港务局' });
    // remove a link, delete an entry (its links go with it)
    const linkId = withPlace.links[0].id;
    expect((await call(W.WORLD_LINK_REMOVE, { projectId, linkId })).links).toHaveLength(1);
    expect(
      await fail(W.WORLD_LINK_REMOVE, call(W.WORLD_LINK_REMOVE, { projectId, linkId })),
    ).toMatchObject({
      code: STORY_ERROR_CODES.WD_LINK_NOT_FOUND,
    });
    expect(await call(W.WORLD_DELETE, { projectId, entryId: setting.id })).toEqual({
      removed: true,
    });
    expect(
      (
        await fail(
          W.WORLD_UPDATE,
          call(W.WORLD_UPDATE, { projectId, entryId: setting.id, title: 'x' }),
        )
      ).code,
    ).toBe(STORY_ERROR_CODES.WD_ENTRY_NOT_FOUND);
    // validation: kind, empty / over-long title never reach a row
    for (const body of [
      { kind: 'WEAPON', title: 'x' },
      { kind: 'RULE', title: '   ' },
    ]) {
      expect(
        (await fail(W.WORLD_CREATE, call(W.WORLD_CREATE, { projectId, storyId, ...body }))).code,
      ).toBe(PROJECT_ERROR_CODES.PROJECT_REQUEST_INVALID);
    }
    expect(
      (
        await fail(
          W.WORLD_CREATE,
          call(W.WORLD_CREATE, { projectId, storyId, kind: 'RULE', title: 'x'.repeat(201) }),
        )
      ).code,
    ).toBe(STORY_ERROR_CODES.WD_INVALID);
  });

  // ------------------------------------------------------------------------------------------
  it('canon and origin: the Renderer can not set origin; a model suggestion can only be a draft until the author confirms', async () => {
    const { projectId, storyId } = M;
    // schema: origin is not an accepted field on any write channel
    for (const [channel, body] of [
      [W.WORLD_CREATE, { storyId, kind: 'RULE', title: 'x', origin: 'AI_SUGGESTION' }],
      [W.EVENT_CREATE, { storyId, title: 'x', origin: 'AI_SUGGESTION' }],
      [W.ARC_CREATE, { storyId, characterId: M.lin, label: 'x', origin: 'AI_SUGGESTION' }],
      [W.NOTE_CREATE, { storyId, kind: 'NOTE', body: 'x', origin: 'AI_SUGGESTION' }],
    ] as const) {
      expect((await fail(channel, call(channel, { projectId, ...body }))).code).toBe(
        PROJECT_ERROR_CODES.PROJECT_REQUEST_INVALID,
      );
    }
    // service level (what a future adapter would use)
    const worldService = new WritingWorldService(db());
    const suggestion = worldService.create(projectId, storyId, {
      kind: 'RULE',
      title: '模型建议：灯塔每晚熄灯',
      origin: 'AI_SUGGESTION',
    });
    expect(suggestion).toMatchObject({
      status: 'DRAFT',
      origin: 'AI_SUGGESTION',
      confirmedAt: null,
    });
    expect(() =>
      worldService.create(projectId, storyId, {
        kind: 'RULE',
        title: '直接成为设定',
        origin: 'AI_SUGGESTION',
        status: 'CANONICAL',
      }),
    ).toThrowError(expect.objectContaining({ code: STORY_ERROR_CODES.WD_AI_CANON_FORBIDDEN }));
    // the database refuses it too
    expect(() =>
      db()
        .prepare(
          `INSERT INTO t_wd_world_entry (id, project_id, story_id, kind, title, status, origin, created_at, updated_at)
           VALUES ('raw', ?, ?, 'RULE', 'x', 'CANONICAL', 'AI_SUGGESTION', 'n', 'n')`,
        )
        .run(projectId, storyId),
    ).toThrow(/CHECK/);
    // the author promotes it explicitly: canon with a confirmation time, origin stays visible
    const promoted = await call(W.WORLD_UPDATE, {
      projectId,
      entryId: suggestion.id,
      status: 'CANONICAL',
    });
    expect(promoted).toMatchObject({ status: 'CANONICAL', origin: 'AI_SUGGESTION' });
    expect(promoted.confirmedAt).toEqual(expect.any(String));
    // canon → draft clears the confirmation; draft → canon stamps it again
    const demoted = await call(W.WORLD_UPDATE, {
      projectId,
      entryId: suggestion.id,
      status: 'DRAFT',
    });
    expect(demoted.confirmedAt).toBeNull();
    await call(W.WORLD_DELETE, { projectId, entryId: suggestion.id });
  });

  // ------------------------------------------------------------------------------------------
  it('events: chronological order is authored, narrative order is derived from the outline; links are checked', async () => {
    const { projectId, storyId, scenes } = M;
    expect(await call(W.EVENT_LIST, { projectId, storyId })).toEqual({ records: [] });
    const early = await call(W.EVENT_CREATE, {
      projectId,
      storyId,
      title: '三年前：灯塔事故',
      timeLabel: '三年前',
      consequences: '哥哥失踪',
    });
    const late = await call(W.EVENT_CREATE, {
      projectId,
      storyId,
      title: '今夜：船靠岸',
      timeLabel: '第一天夜',
    });
    expect(early.chronoOrder).toBeLessThan(late.chronoOrder);
    // the flashback is shown LATE in the outline (scene 3) but happened FIRST
    await call(W.EVENT_LINK_ADD, { projectId, eventId: early.id, sceneId: scenes[2] });
    const afterLate = await call(W.EVENT_LINK_ADD, {
      projectId,
      eventId: late.id,
      sceneId: scenes[0],
    });
    expect(afterLate.narrativeOrder).toBe(1);
    const listed = (await call(W.EVENT_LIST, { projectId, storyId })).records as any[];
    expect(listed.map((e) => [e.title, e.chronoOrder < 100, e.narrativeOrder])).toEqual([
      ['三年前：灯塔事故', true, 3],
      ['今夜：船靠岸', true, 1],
    ]);
    // a beat counts through its scene, a character is a participant
    const withBeat = await call(W.EVENT_LINK_ADD, {
      projectId,
      eventId: early.id,
      beatId: M.beatId,
    });
    expect(withBeat.narrativeOrder).toBe(1);
    const withCharacter = await call(W.EVENT_LINK_ADD, {
      projectId,
      eventId: early.id,
      characterId: M.zhou,
    });
    expect(withCharacter.links.map((l: any) => l.characterName ?? l.sceneTitle ?? 'beat')).toEqual([
      '灯塔',
      'beat',
      '周叙',
    ]);
    // order is author controlled
    await call(W.EVENT_UPDATE, { projectId, eventId: late.id, chronoOrder: 0 });
    await call(W.EVENT_UPDATE, { projectId, eventId: early.id, chronoOrder: 5 });
    expect(
      ((await call(W.EVENT_LIST, { projectId, storyId })).records as any[]).map((e) => e.title),
    ).toEqual(['今夜：船靠岸', '三年前：灯塔事故']);
    // refusals
    expect(
      await fail(
        W.EVENT_LINK_ADD,
        call(W.EVENT_LINK_ADD, { projectId, eventId: early.id, sceneId: scenes[2] }),
      ),
    ).toMatchObject({ code: STORY_ERROR_CODES.WD_LINK_EXISTS });
    expect(
      await fail(
        W.EVENT_LINK_ADD,
        call(W.EVENT_LINK_ADD, { projectId, eventId: early.id, sceneId: scenes[3] }),
      ),
    ).toMatchObject({ code: STORY_ERROR_CODES.WD_TARGET_INVALID }); // a scene of the other 作品
    expect(
      (
        await fail(
          W.EVENT_LINK_ADD,
          call(W.EVENT_LINK_ADD, { projectId, eventId: early.id, sceneId: 'x', beatId: 'y' }),
        )
      ).code,
    ).toBe(STORY_ERROR_CODES.WD_INVALID);
    expect(
      await fail(
        W.EVENT_LINK_ADD,
        call(W.EVENT_LINK_ADD, { projectId, eventId: early.id, characterId: D.lin }),
      ),
    ).toMatchObject({ code: STORY_ERROR_CODES.WD_TARGET_INVALID });
    // remove a link; a draft event stays out of the canonical list only when superseded
    const linkId = withCharacter.links[2].id;
    expect((await call(W.EVENT_LINK_REMOVE, { projectId, linkId })).links).toHaveLength(2);
    const draft = await call(W.EVENT_CREATE, {
      projectId,
      storyId,
      title: '设想：港口爆炸',
      status: 'DRAFT',
    });
    expect(((await call(W.EVENT_LIST, { projectId, storyId })).records as any[]).length).toBe(3);
    await call(W.EVENT_UPDATE, { projectId, eventId: draft.id, status: 'SUPERSEDED' });
    expect(((await call(W.EVENT_LIST, { projectId, storyId })).records as any[]).length).toBe(2);
    expect(await call(W.EVENT_DELETE, { projectId, eventId: draft.id })).toEqual({ removed: true });
  });

  // ------------------------------------------------------------------------------------------
  it('character state changes: lanes per character, event / scene / relation / state references are checked', async () => {
    const { projectId, storyId, scenes } = M;
    const events = (await call(W.EVENT_LIST, { projectId, storyId })).records as any[];
    const eventId = events.find((e) => e.title === '今夜：船靠岸').id;
    expect(await call(W.ARC_LIST, { projectId, storyId })).toEqual({ records: [] });
    const first = await call(W.ARC_CREATE, {
      projectId,
      storyId,
      characterId: M.lin,
      label: '信任周叙',
      dimension: 'RELATIONSHIP',
      sceneId: scenes[0],
      relationId: M.relationId,
      characterStateId: M.linState,
    });
    expect(first).toMatchObject({
      characterName: '林夏',
      dimension: 'RELATIONSHIP',
      ordinal: 0,
      narrativeOrder: 1,
      status: 'CANONICAL',
      origin: 'USER',
    });
    const second = await call(W.ARC_CREATE, {
      projectId,
      storyId,
      characterId: M.lin,
      label: '开始怀疑',
      eventId,
    });
    expect(second.ordinal).toBe(1);
    expect(second.narrativeOrder).toBe(1); // taken from the event's linked scene
    const other = await call(W.ARC_CREATE, {
      projectId,
      storyId,
      characterId: M.zhou,
      label: '隐瞒真相',
      dimension: 'GOAL',
    });
    expect(other.ordinal).toBe(0); // its own lane
    expect(
      ((await call(W.ARC_LIST, { projectId, storyId })).records as any[]).map((a) => [
        a.characterName,
        a.label,
      ]),
    ).toEqual([
      ['林夏', '信任周叙'],
      ['林夏', '开始怀疑'],
      ['周叙', '隐瞒真相'],
    ]);
    expect(
      ((await call(W.ARC_LIST, { projectId, storyId, characterId: M.zhou })).records as any[])
        .length,
    ).toBe(1);
    // reference checks
    const bad = (extra: object) =>
      fail(
        W.ARC_CREATE,
        call(W.ARC_CREATE, { projectId, storyId, characterId: M.lin, label: 'x', ...extra }),
      );
    expect(await bad({ relationId: 'missing' })).toMatchObject({
      code: STORY_ERROR_CODES.WD_TARGET_INVALID,
    });
    expect(await bad({ characterStateId: M.zhouState })).toMatchObject({
      code: STORY_ERROR_CODES.WD_TARGET_INVALID,
    });
    expect(await bad({ sceneId: scenes[3] })).toMatchObject({
      code: STORY_ERROR_CODES.WD_TARGET_INVALID,
    });
    expect(await bad({ eventId: 'missing' })).toMatchObject({
      code: STORY_ERROR_CODES.WD_TARGET_INVALID,
    });
    expect(await bad({ dimension: 'MOOD' })).toMatchObject({
      code: PROJECT_ERROR_CODES.PROJECT_REQUEST_INVALID,
    });
    // a relation that does not involve the character
    const outsider = (
      await call(CHARACTER_CHANNELS.CHARACTER_CREATE, {
        projectId,
        collectionId: (await call(CHARACTER_CHANNELS.COLLECTION_LIST, { projectId })).collections[0]
          .id,
        name: '路人',
      })
    ).character;
    expect(
      await fail(
        W.ARC_CREATE,
        call(W.ARC_CREATE, {
          projectId,
          storyId,
          characterId: outsider.id,
          label: 'x',
          relationId: M.relationId,
        }),
      ),
    ).toMatchObject({
      code: STORY_ERROR_CODES.WD_RELATION_MISMATCH,
      message: '所选人物关系与该角色无关',
    });
    // update: clear references with null, change order; unknown character
    const cleared = await call(W.ARC_UPDATE, {
      projectId,
      arcId: first.id,
      relationId: null,
      characterStateId: null,
      sceneId: null,
      ordinal: 5,
    });
    expect(cleared).toMatchObject({
      relationId: null,
      characterStateId: null,
      sceneId: null,
      ordinal: 5,
      narrativeOrder: null,
    });
    expect(
      (
        await fail(
          W.ARC_CREATE,
          call(W.ARC_CREATE, { projectId, storyId, characterId: D.lin, label: 'x' }),
        )
      ).code,
    ).toBe(STORY_ERROR_CODES.WD_TARGET_INVALID);
    // deleting the event keeps the point (reference falls back to none); deleting the character removes its lane
    await call(W.EVENT_DELETE, { projectId, eventId });
    expect(
      (await call(W.ARC_LIST, { projectId, storyId, characterId: M.lin })).records.find(
        (a: any) => a.id === second.id,
      ),
    ).toMatchObject({ eventId: null, narrativeOrder: null });
    await call(CHARACTER_CHANNELS.CHARACTER_DELETE, {
      projectId,
      characterId: outsider.id,
      force: true,
    });
    await call(W.ARC_DELETE, { projectId, arcId: other.id });
    expect(
      await fail(W.ARC_DELETE, call(W.ARC_DELETE, { projectId, arcId: other.id })),
    ).toMatchObject({
      code: STORY_ERROR_CODES.WD_ARC_NOT_FOUND,
    });
  });

  // ------------------------------------------------------------------------------------------
  it('notes: research with Asset attachments, comments anchored to the outline, analysis kept apart from the computed overview', async () => {
    const { projectId, storyId, scenes } = M;
    expect(await call(W.NOTE_LIST, { projectId, storyId })).toEqual({ records: [] });
    const research = await call(W.NOTE_CREATE, {
      projectId,
      storyId,
      kind: 'RESEARCH',
      title: '港口历史照片',
    });
    expect(research).toMatchObject({
      kind: 'RESEARCH',
      body: '',
      anchorType: 'STORY',
      attachments: [],
    });
    const attached = await call(W.NOTE_ATTACH_ASSET, { projectId, noteId: research.id, assetId });
    expect(attached.attachments).toMatchObject([
      { assetId, role: 'REFERENCE', mimeType: expect.any(String) },
    ]);
    expect(
      await fail(
        W.NOTE_ATTACH_ASSET,
        call(W.NOTE_ATTACH_ASSET, { projectId, noteId: research.id, assetId }),
      ),
    ).toMatchObject({
      code: STORY_ERROR_CODES.WD_LINK_EXISTS,
    });
    expect(
      await fail(
        W.NOTE_ATTACH_ASSET,
        call(W.NOTE_ATTACH_ASSET, { projectId, noteId: research.id, assetId: 'missing' }),
      ),
    ).toMatchObject({ code: ASSET_ERROR_CODES.ASSET_NOT_FOUND });
    // the same Asset also attached by a note of the other Project is impossible
    expect(
      await fail(
        W.NOTE_ATTACH_ASSET,
        call(W.NOTE_ATTACH_ASSET, { projectId: D.projectId, noteId: research.id, assetId }),
      ),
    ).toMatchObject({ code: PROJECT_ERROR_CODES.PROJECT_ID_MISMATCH });

    const comment = await call(W.NOTE_CREATE, {
      projectId,
      storyId,
      kind: 'COMMENT',
      body: '名单要和角色库一致',
      sceneId: scenes[1],
    });
    expect(comment).toMatchObject({ anchorType: 'SCENE', anchorId: scenes[1], resolvedAt: null });
    const resolved = await call(W.NOTE_UPDATE, { projectId, noteId: comment.id, resolved: true });
    expect(resolved.resolvedAt).toEqual(expect.any(String));
    expect(
      (await call(W.NOTE_UPDATE, { projectId, noteId: comment.id, resolved: false })).resolvedAt,
    ).toBeNull();
    const authorNote = await call(W.NOTE_CREATE, {
      projectId,
      storyId,
      kind: 'NOTE',
      body: '林夏的动机：找哥哥',
      characterId: M.lin,
    });
    expect(authorNote.anchorType).toBe('CHARACTER');
    await call(W.NOTE_CREATE, {
      projectId,
      storyId,
      kind: 'CONTINUITY',
      body: '第二场雨已经停了',
      beatId: M.beatId,
    });
    await call(W.NOTE_CREATE, {
      projectId,
      storyId,
      kind: 'ANALYSIS',
      title: '节奏',
      body: '中段偏慢',
      scriptDocumentId: M.documentId,
    });

    // filters
    const kinds = async (filter: object) =>
      ((await call(W.NOTE_LIST, { projectId, storyId, ...filter })).records as any[]).map(
        (n) => n.kind,
      );
    expect(await kinds({})).toEqual(['RESEARCH', 'COMMENT', 'NOTE', 'CONTINUITY', 'ANALYSIS']);
    expect(await kinds({ kind: 'COMMENT' })).toEqual(['COMMENT']);
    expect(await kinds({ sceneId: scenes[1] })).toEqual(['COMMENT']);
    expect(await kinds({ characterId: M.lin })).toEqual(['NOTE']);
    expect(await kinds({ scriptDocumentId: M.documentId })).toEqual(['ANALYSIS']);
    expect(await kinds({ resolved: false })).toEqual([
      'RESEARCH',
      'COMMENT',
      'NOTE',
      'CONTINUITY',
      'ANALYSIS',
    ]);

    // refusals: two anchors, foreign anchors, body rules, resolving a kind that is not a remark
    expect(
      await fail(
        W.NOTE_CREATE,
        call(W.NOTE_CREATE, {
          projectId,
          storyId,
          kind: 'NOTE',
          body: 'x',
          sceneId: scenes[0],
          characterId: M.lin,
        }),
      ),
    ).toMatchObject({ code: STORY_ERROR_CODES.WD_ANCHOR_INVALID });
    for (const anchor of [
      { sceneId: scenes[3] },
      { characterId: D.lin },
      { eventId: 'missing' },
      { scriptDocumentId: D.documentId },
    ]) {
      expect(
        (
          await fail(
            W.NOTE_CREATE,
            call(W.NOTE_CREATE, { projectId, storyId, kind: 'NOTE', body: 'x', ...anchor }),
          )
        ).code,
      ).toBe(STORY_ERROR_CODES.WD_TARGET_INVALID);
    }
    expect(
      (await fail(W.NOTE_CREATE, call(W.NOTE_CREATE, { projectId, storyId, kind: 'NOTE' }))).code,
    ).toBe(STORY_ERROR_CODES.WD_INVALID);
    expect(
      (
        await fail(
          W.NOTE_UPDATE,
          call(W.NOTE_UPDATE, { projectId, noteId: authorNote.id, resolved: true }),
        )
      ).code,
    ).toBe(STORY_ERROR_CODES.WD_INVALID);

    // detach keeps the Asset; delete removes the note and its references only
    const detached = await call(W.NOTE_DETACH_ASSET, {
      projectId,
      referenceId: attached.attachments[0].referenceId,
    });
    expect(detached.attachments).toEqual([]);
    expect((await call(ASSET_CHANNELS.GET, { projectId, assetId })).asset?.id ?? assetId).toBe(
      assetId,
    );
    await call(W.NOTE_ATTACH_ASSET, {
      projectId,
      noteId: research.id,
      assetId,
      role: 'ATTACHMENT',
    });
    expect(await call(W.NOTE_DELETE, { projectId, noteId: research.id })).toEqual({
      removed: true,
    });
    expect(
      db()
        .prepare(
          "SELECT COUNT(*) AS n FROM t_asset_reference WHERE target_type = 'STORY_NOTE' AND target_id = ?",
        )
        .get(research.id),
    ).toEqual({ n: 0 });
    expect((await call(ASSET_CHANNELS.GET, { projectId, assetId })).asset?.id ?? assetId).toBe(
      assetId,
    );
    // keep one research note with an attachment for the lifecycle test
    const kept = await call(W.NOTE_CREATE, {
      projectId,
      storyId,
      kind: 'RESEARCH',
      title: '参考模型',
    });
    await call(W.NOTE_ATTACH_ASSET, { projectId, noteId: kept.id, assetId });
  });

  // ------------------------------------------------------------------------------------------
  it('an outline object that was soft-deleted disappears from links and anchors; the content survives', async () => {
    const { projectId, storyId } = M;
    const act =
      (await call(STORY_CHANNELS.ACT_LIST, { projectId, storyId })).records?.[0] ??
      (await call(STORY_CHANNELS.ACT_LIST, { projectId, storyId })).acts[0];
    const sequence = await call(STORY_CHANNELS.SEQUENCE_LIST, { projectId, actId: act.id });
    const sequenceId = (sequence.records ?? sequence.sequences)[0].id;
    const scene = (
      await call(STORY_CHANNELS.SCENE_CREATE, { projectId, sequenceId, title: '将被删除的场' })
    ).scene.id;
    const event = await call(W.EVENT_CREATE, { projectId, storyId, title: '短暂事件' });
    await call(W.EVENT_LINK_ADD, { projectId, eventId: event.id, sceneId: scene });
    const arc = await call(W.ARC_CREATE, {
      projectId,
      storyId,
      characterId: M.lin,
      label: '临时',
      sceneId: scene,
    });
    const note = await call(W.NOTE_CREATE, {
      projectId,
      storyId,
      kind: 'NOTE',
      body: '挂在被删场上的备注',
      sceneId: scene,
    });
    await call(STORY_CHANNELS.SCENE_DELETE, { projectId, sceneId: scene });
    const events = (await call(W.EVENT_LIST, { projectId, storyId })).records as any[];
    expect(events.find((e) => e.id === event.id)).toMatchObject({
      links: [],
      narrativeOrder: null,
    });
    expect(
      (await call(W.ARC_LIST, { projectId, storyId, characterId: M.lin })).records.find(
        (a: any) => a.id === arc.id,
      ),
    ).toMatchObject({ sceneId: null, narrativeOrder: null });
    expect(
      (await call(W.NOTE_LIST, { projectId, storyId })).records.find((n: any) => n.id === note.id),
    ).toMatchObject({
      anchorType: 'STORY',
      anchorId: null,
      body: '挂在被删场上的备注',
    });
    await call(W.EVENT_DELETE, { projectId, eventId: event.id });
    await call(W.ARC_DELETE, { projectId, arcId: arc.id });
    await call(W.NOTE_DELETE, { projectId, noteId: note.id });
  });

  // ------------------------------------------------------------------------------------------
  it('overview: computed from canonical data, never stored; superseded content is not counted', async () => {
    const { projectId, storyId } = M;
    const before = await call(W.OVERVIEW_GET, { projectId, storyId });
    expect(before).toMatchObject({
      storyId,
      acts: 1,
      sequences: 1,
      scenes: 3,
      beats: 1,
      cast: 0,
      worldRules: 0, // the only rule was superseded
      factions: 1,
      settings: 0,
      research: 1,
      scriptCharacters: 0,
    });
    // a screenplay block changes the count; the overview table does not exist
    await call(S.BLOCK_ADD, {
      projectId,
      documentId: M.documentId,
      index: 0,
      type: 'ACTION',
      text: '雾 从 海面 漫上来。',
    });
    expect((await call(W.OVERVIEW_GET, { projectId, storyId })).scriptCharacters).toBe(8);
    expect(
      db()
        .prepare(
          "SELECT name FROM sqlite_master WHERE name LIKE '%overview%' OR name LIKE '%analysis%'",
        )
        .all(),
    ).toEqual([]);
    expect(
      (
        await fail(
          W.OVERVIEW_GET,
          call(W.OVERVIEW_GET, { projectId, storyId: M.otherStoryId.replace(/.$/, 'x') }),
        )
      ).code,
    ).toBe(STORY_ERROR_CODES.STORY_NOT_FOUND);
  });

  // ------------------------------------------------------------------------------------------
  it('Director Core context: read-only, provenance on every item, drafts / suggestions only on request, deterministic', async () => {
    const { projectId, storyId } = M;
    const world = new WritingWorldService(db());
    const events = new WritingEventService(db());
    const arcs = new WritingArcService(db());
    const notes = new WritingNoteService(db());
    const context = new WritingDeskContextService(db());
    const countRows = (): number =>
      ['t_wd_world_entry', 't_wd_event', 't_wd_arc_point', 't_wd_note', 't_story'].reduce(
        (sum, table) =>
          sum + (db().prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n,
        0,
      );

    const draft = world.create(projectId, storyId, {
      kind: 'SETTING',
      title: '草稿：港口外的暗礁',
      status: 'DRAFT',
    });
    const suggestion = world.create(projectId, storyId, {
      kind: 'RULE',
      title: '建议：灯塔不能熄灭',
      origin: 'AI_SUGGESTION',
    });
    const aiEvent = events.create(projectId, storyId, {
      title: '建议：港口夜袭',
      origin: 'AI_SUGGESTION',
    });
    const aiArc = arcs.create(projectId, storyId, {
      characterId: M.zhou,
      label: '建议：转投港务局',
      origin: 'AI_SUGGESTION',
    });
    notes.create(projectId, storyId, { kind: 'NOTE', body: '作者备注' });
    notes.create(projectId, storyId, { kind: 'ANALYSIS', body: '保存的分析' });
    notes.create(projectId, storyId, { kind: 'NOTE', body: '模型备注', origin: 'AI_SUGGESTION' });
    const rowsBefore = countRows();

    const plain = context.build(projectId, storyId);
    expect(countRows()).toBe(rowsBefore); // reading writes nothing
    expect(plain.schemaVersion).toBe('hairuibo-writing-desk-context/1');
    expect(plain.workCategory).toBe('MOVIE');
    expect(plain.story.provenance).toBe('CANONICAL_FACT');
    expect(plain.story.data).toMatchObject({ title: '电影写作台·作品' });
    const titles = (items: readonly { data: Record<string, unknown> }[]) =>
      items.map((i) => i.data['title'] ?? i.data['label']);
    expect(titles(plain.world)).toEqual(['港务局']); // only confirmed canon; superseded / draft / suggestion are absent
    expect(plain.world.every((i) => i.provenance === 'CANONICAL_FACT')).toBe(true);
    expect(plain.notes).toEqual([]); // notes only on request
    expect(plain.outline.map((i) => i.data['type'])).toEqual([
      'ACT',
      'SEQUENCE',
      'SCENE',
      'BEAT',
      'SCENE',
      'SCENE',
    ]);
    expect(plain.outline[3]?.data).toMatchObject({ content: '船靠岸' });
    expect(plain.scriptDocuments).toHaveLength(1);
    expect(plain.gaps).toEqual([]);

    const withDrafts = context.build(projectId, storyId, { includeDrafts: true });
    expect(withDrafts.world.map((i) => [i.data['title'], i.provenance])).toEqual([
      ['港务局', 'CANONICAL_FACT'],
      ['草稿：港口外的暗礁', 'DRAFT_CONTENT'],
    ]);
    const full = context.build(projectId, storyId, {
      includeDrafts: true,
      includeSuggestions: true,
      includeNotes: true,
    });
    expect(full.world.find((i) => i.data['title'] === '建议：灯塔不能熄灭')?.provenance).toBe(
      'AI_SUGGESTION',
    );
    expect(full.events.find((i) => i.data['title'] === '建议：港口夜袭')?.provenance).toBe(
      'AI_SUGGESTION',
    );
    expect(full.arcPoints.find((i) => i.data['label'] === '建议：转投港务局')?.provenance).toBe(
      'AI_SUGGESTION',
    );
    expect(full.notes.map((i) => [i.data['body'], i.provenance])).toEqual(
      expect.arrayContaining([
        ['作者备注', 'USER_NOTE'],
        ['保存的分析', 'ANALYSIS_RESULT'],
        ['模型备注', 'AI_SUGGESTION'],
      ]),
    );
    // no suggestion is ever reported as a canonical fact
    for (const list of [full.world, full.events, full.arcPoints, full.notes]) {
      for (const entry of list) {
        if (entry.data['origin'] === 'AI_SUGGESTION')
          expect(entry.provenance).not.toBe('CANONICAL_FACT');
      }
    }

    // deterministic: same data → same fingerprint; confirming a suggestion changes it and its provenance
    expect(context.build(projectId, storyId).fingerprint).toBe(plain.fingerprint);
    await call(W.WORLD_UPDATE, { projectId, entryId: suggestion.id, status: 'CANONICAL' });
    const confirmed = context.build(projectId, storyId);
    expect(confirmed.fingerprint).not.toBe(plain.fingerprint);
    expect(confirmed.world.find((i) => i.data['title'] === '建议：灯塔不能熄灭')).toMatchObject({
      provenance: 'CANONICAL_FACT',
      data: { origin: 'AI_SUGGESTION', status: 'CANONICAL' },
    });
    // a story of another project is not visible
    expect(() => context.build(D.projectId, storyId)).toThrowError(
      expect.objectContaining({ code: STORY_ERROR_CODES.STORY_NOT_FOUND }),
    );
    for (const id of [draft.id, suggestion.id]) world.delete(projectId, id);
    events.delete(projectId, aiEvent.id);
    arcs.delete(projectId, aiArc.id);
    for (const note of notes.list(projectId, storyId, { kind: 'NOTE' }))
      notes.delete(projectId, note.id);
    for (const note of notes.list(projectId, storyId, { kind: 'ANALYSIS' }))
      notes.delete(projectId, note.id);
  });

  // ------------------------------------------------------------------------------------------
  it('guards: foreign sender, another project, no project, read-only', async () => {
    const { projectId, storyId } = M;
    const entry = ((await call(W.WORLD_LIST, { projectId, storyId })).records as any[])[0];
    const samples: Array<[string, object]> = [
      [W.WORLD_LIST, { projectId, storyId }],
      [W.WORLD_CREATE, { projectId, storyId, kind: 'RULE', title: '外部' }],
      [W.WORLD_UPDATE, { projectId, entryId: entry.id, title: '外部' }],
      [W.WORLD_DELETE, { projectId, entryId: entry.id }],
      [W.WORLD_LINK_ADD, { projectId, entryId: entry.id, characterId: M.zhou }],
      [W.WORLD_LINK_REMOVE, { projectId, linkId: 'x' }],
      [W.EVENT_LIST, { projectId, storyId }],
      [W.EVENT_CREATE, { projectId, storyId, title: '外部' }],
      [W.EVENT_UPDATE, { projectId, eventId: 'x', title: '外部' }],
      [W.EVENT_DELETE, { projectId, eventId: 'x' }],
      [W.EVENT_LINK_ADD, { projectId, eventId: 'x', characterId: M.lin }],
      [W.EVENT_LINK_REMOVE, { projectId, linkId: 'x' }],
      [W.ARC_LIST, { projectId, storyId }],
      [W.ARC_CREATE, { projectId, storyId, characterId: M.lin, label: '外部' }],
      [W.ARC_UPDATE, { projectId, arcId: 'x', label: '外部' }],
      [W.ARC_DELETE, { projectId, arcId: 'x' }],
      [W.NOTE_LIST, { projectId, storyId }],
      [W.NOTE_CREATE, { projectId, storyId, kind: 'NOTE', body: '外部' }],
      [W.NOTE_UPDATE, { projectId, noteId: 'x', body: '外部' }],
      [W.NOTE_DELETE, { projectId, noteId: 'x' }],
      [W.NOTE_ATTACH_ASSET, { projectId, noteId: 'x', assetId }],
      [W.NOTE_DETACH_ASSET, { projectId, referenceId: 'x' }],
      [W.OVERVIEW_GET, { projectId, storyId }],
    ];
    expect(samples.map(([channel]) => channel).sort()).toEqual(Object.values(W).sort());
    const worldCount = (
      (await call(W.WORLD_LIST, { projectId, storyId, includeSuperseded: true })).records as any[]
    ).length;
    for (const [channel, body] of samples) {
      expect(await fail(channel, callAs(harness.untrusted, channel, body))).toMatchObject({
        code: PROJECT_ERROR_CODES.PROJECT_IPC_SENDER_INVALID,
      });
      expect(await fail(channel, call(channel, { ...body, projectId: D.projectId }))).toMatchObject(
        {
          code: PROJECT_ERROR_CODES.PROJECT_ID_MISMATCH,
        },
      );
    }
    expect(
      ((await call(W.WORLD_LIST, { projectId, storyId, includeSuperseded: true })).records as any[])
        .length,
    ).toBe(worldCount);

    await call(PROJECT_CHANNELS.CLOSE);
    expect(await fail(W.WORLD_LIST, call(W.WORLD_LIST, { projectId, storyId }))).toMatchObject({
      code: PROJECT_ERROR_CODES.PROJECT_NOT_OPEN,
    });
    await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId, readOnly: true });
    // reads work, every write is refused in Chinese
    expect(
      ((await call(W.WORLD_LIST, { projectId, storyId })).records as any[]).length,
    ).toBeGreaterThan(0);
    expect((await call(W.OVERVIEW_GET, { projectId, storyId })).acts).toBe(1);
    for (const channel of WRITING_WRITE_CHANNELS) {
      const body = samples.find(([c]) => c === channel)![1];
      expect(await fail(channel, call(channel, body))).toMatchObject({
        code: PROJECT_ERROR_CODES.PROJECT_PATH_NOT_WRITABLE,
        message: '当前项目以只读方式打开，不能修改',
      });
    }
    await call(PROJECT_CHANNELS.CLOSE);
    await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId });
  });

  // ------------------------------------------------------------------------------------------
  it('Short Drama: the same Writing Desk on its own story; nothing is shared with the Movie', async () => {
    await call(PROJECT_CHANNELS.CLOSE);
    await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: D.projectId });
    const { projectId, storyId, scenes } = D;
    expect(await call(W.WORLD_LIST, { projectId, storyId })).toEqual({ records: [] });
    expect(await call(W.EVENT_LIST, { projectId, storyId })).toEqual({ records: [] });
    expect(await call(W.NOTE_LIST, { projectId, storyId })).toEqual({ records: [] });
    const rule = await call(W.WORLD_CREATE, {
      projectId,
      storyId,
      kind: 'RULE',
      title: '地铁里不许说话',
    });
    const event = await call(W.EVENT_CREATE, {
      projectId,
      storyId,
      title: '第一集：初遇',
      timeLabel: '周一早高峰',
    });
    await call(W.EVENT_LINK_ADD, { projectId, eventId: event.id, sceneId: scenes[1] });
    await call(W.ARC_CREATE, {
      projectId,
      storyId,
      characterId: D.lin,
      label: '防备',
      eventId: event.id,
    });
    await call(W.NOTE_CREATE, {
      projectId,
      storyId,
      kind: 'COMMENT',
      body: '集尾要有钩子',
      sceneId: scenes[2],
    });
    expect(await call(W.OVERVIEW_GET, { projectId, storyId })).toMatchObject({
      worldRules: 1,
      events: 1,
      arcPoints: 1,
      scenes: 3,
      openRemarks: 1,
    });
    // the Movie's story id is not a story here
    expect(
      (await fail(W.WORLD_LIST, call(W.WORLD_LIST, { projectId, storyId: M.storyId }))).code,
    ).toBe(STORY_ERROR_CODES.STORY_NOT_FOUND);
    // a world entry of the Movie can not be edited from here
    expect(
      (
        await fail(
          W.WORLD_UPDATE,
          call(W.WORLD_UPDATE, { projectId, entryId: 'not-mine', title: 'x' }),
        )
      ).code,
    ).toBe(STORY_ERROR_CODES.WD_ENTRY_NOT_FOUND);
    expect((await call(W.WORLD_LIST, { projectId, storyId })).records[0].id).toBe(rule.id);
    await call(PROJECT_CHANNELS.CLOSE);
    await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: M.projectId });
  });

  // ------------------------------------------------------------------------------------------
  it('lifecycle: close / reopen keeps everything; clone and export → import remap every reference', async () => {
    const { projectId, storyId } = M;
    const snapshot = async (project: string, story: string) => ({
      world: (
        (await call(W.WORLD_LIST, { projectId: project, storyId: story, includeSuperseded: true }))
          .records as any[]
      ).map((e) => [
        e.kind,
        e.title,
        e.status,
        e.links.map((l: any) => l.characterName ?? l.locationName),
      ]),
      events: (
        (await call(W.EVENT_LIST, { projectId: project, storyId: story, includeSuperseded: true }))
          .records as any[]
      ).map((e) => [
        e.title,
        e.timeLabel,
        e.narrativeOrder,
        e.links.map((l: any) => l.characterName ?? l.sceneTitle ?? 'beat'),
      ]),
      arcs: ((await call(W.ARC_LIST, { projectId: project, storyId: story })).records as any[]).map(
        (a) => [
          a.characterName,
          a.label,
          a.ordinal,
          a.relationId === null,
          a.characterStateId === null,
        ],
      ),
      notes: (
        (await call(W.NOTE_LIST, { projectId: project, storyId: story })).records as any[]
      ).map((n) => [
        n.kind,
        n.title,
        n.body,
        n.anchorType,
        n.attachments.map((a: any) => a.assetName),
      ]),
    });
    // give the arc points references that must be remapped
    await call(W.ARC_CREATE, {
      projectId,
      storyId,
      characterId: M.lin,
      label: '复盘',
      relationId: M.relationId,
      characterStateId: M.linState,
      sceneId: M.scenes[0],
    });
    const source = await snapshot(projectId, storyId);
    const contextTitles = (built: ReturnType<WritingDeskContextService['build']>) => [
      ...built.world.map((i) => i.data['title']),
      ...built.events.map((i) => i.data['title']),
      ...built.arcPoints.map((i) => i.data['label']),
      ...built.outline.map((i) => i.data['title'] ?? i.data['content']),
    ];
    const sourceTitles = contextTitles(
      new WritingDeskContextService(db()).build(projectId, storyId),
    );
    expect(source.world.length).toBeGreaterThan(0);
    expect(source.events.length).toBeGreaterThan(0);
    expect(source.notes.flatMap((n) => n[4] as string[]).length).toBeGreaterThan(0);

    // close / reopen
    await call(PROJECT_CHANNELS.CLOSE);
    await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId });
    expect(await snapshot(projectId, storyId)).toEqual(source);

    // clone and export → import
    await call(PROJECT_CHANNELS.CLOSE);
    const root = (await call(PROJECT_CHANNELS.RESOLVE_ROOT, { projectId })) as string;
    const clones = join(base, 'clones');
    const exports = join(base, 'exports');
    const imports = join(base, 'imports');
    for (const dir of [clones, exports, imports]) mkdirSync(dir, { recursive: true });
    const clone = await call(PROJECT_CHANNELS.DUPLICATE, {
      sourceProjectId: projectId,
      sourceProjectRoot: root,
      newName: '写作台 副本',
      targetParent: clones,
    });
    const exported = await call(PROJECT_CHANNELS.EXPORT, {
      projectRoot: root,
      outputDir: exports,
      appVersion: '0.0.0-test',
    });
    const imported = await call(PROJECT_CHANNELS.IMPORT, {
      archivePath: exported.exportPath,
      targetParent: imports,
      newName: '写作台 导入',
      appVersion: '0.0.0-test',
    });
    for (const copy of [clone, imported]) {
      await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: copy.projectId });
      const works = (await call(WORK_CHANNELS.LIST, { projectId: copy.projectId }))
        .records as any[];
      const copied = works.find((w) => w.title === `${'电影写作台'}·作品`);
      expect(copied.storyId).not.toBe(storyId);
      expect(await snapshot(copy.projectId, copied.storyId)).toEqual(source);
      // every reference points at the copy's own rows
      const raw = getSharedProjectSession().getDb();
      const foreign = raw
        .prepare(
          `SELECT COUNT(*) AS n FROM t_wd_arc_point a
           WHERE a.project_id = ? AND (
             a.character_id NOT IN (SELECT id FROM t_character WHERE project_id = ?)
             OR (a.relation_id IS NOT NULL AND a.relation_id NOT IN (SELECT id FROM t_char_relation WHERE project_id = ?))
             OR (a.character_state_id IS NOT NULL AND a.character_state_id NOT IN (SELECT id FROM t_character_state WHERE project_id = ?))
             OR (a.scene_id IS NOT NULL AND a.scene_id NOT IN (SELECT id FROM t_story_scene WHERE project_id = ?)))`,
        )
        .get(copy.projectId, copy.projectId, copy.projectId, copy.projectId, copy.projectId) as {
        n: number;
      };
      expect(foreign.n).toBe(0);
      const attachments = raw
        .prepare(
          `SELECT COUNT(*) AS n FROM t_asset_reference r
           WHERE r.project_id = ? AND r.target_type = 'STORY_NOTE' AND r.target_id IN (SELECT id FROM t_wd_note)`,
        )
        .get(copy.projectId) as { n: number };
      expect(attachments.n).toBeGreaterThan(0);
      expect(
        (
          raw
            .prepare('SELECT COUNT(*) AS n FROM t_wd_note WHERE project_id <> ?')
            .get(copy.projectId) as { n: number }
        ).n,
      ).toBe(0);
      // the Director context of the copy carries the same story content
      const copiedContext = new WritingDeskContextService(raw).build(
        copy.projectId,
        copied.storyId,
      );
      expect(contextTitles(copiedContext)).toEqual(sourceTitles);
      await call(PROJECT_CHANNELS.CLOSE);
    }
    await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId });
    expect(await snapshot(projectId, storyId)).toEqual(source);
  });

  // ------------------------------------------------------------------------------------------
  it('backup → damage → restore: the Writing Desk data comes back whole and every reference stays valid', async () => {
    const { projectId, storyId } = M;
    const countAll = async () => ({
      world: (
        (await call(W.WORLD_LIST, { projectId, storyId, includeSuperseded: true })).records as any[]
      ).length,
      events: (
        (await call(W.EVENT_LIST, { projectId, storyId, includeSuperseded: true })).records as any[]
      ).length,
      arcs: ((await call(W.ARC_LIST, { projectId, storyId })).records as any[]).length,
      notes: ((await call(W.NOTE_LIST, { projectId, storyId })).records as any[]).length,
      attachments: ((await call(W.NOTE_LIST, { projectId, storyId })).records as any[]).flatMap(
        (note) => note.attachments,
      ).length,
    });
    const before = await countAll();
    expect(before.world).toBeGreaterThan(0);
    expect(before.attachments).toBeGreaterThan(0);
    await call(PROJECT_CHANNELS.CLOSE);
    const root = (await call(PROJECT_CHANNELS.RESOLVE_ROOT, { projectId })) as string;
    const backups = join(base, 'backups');
    mkdirSync(backups, { recursive: true });
    const backup = await call(PROJECT_CHANNELS.BACKUP, {
      projectId,
      projectRoot: root,
      outputDir: backups,
      appVersion: '0.0.0-test',
    });
    // damage: remove everything the Writing Desk holds
    await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId });
    for (const entry of (await call(W.WORLD_LIST, { projectId, storyId, includeSuperseded: true }))
      .records as any[]) {
      await call(W.WORLD_DELETE, { projectId, entryId: entry.id });
    }
    for (const note of (await call(W.NOTE_LIST, { projectId, storyId })).records as any[]) {
      await call(W.NOTE_DELETE, { projectId, noteId: note.id });
    }
    expect((await countAll()).world).toBe(0);
    await call(PROJECT_CHANNELS.CLOSE);
    const restored = await call(PROJECT_CHANNELS.RESTORE, {
      archivePath: backup.backupPath,
      targetProjectRoot: root,
      expectedProjectId: projectId,
      createPreRestoreBackup: false,
      appVersion: '0.0.0-test',
    });
    expect(restored.projectId).toBe(projectId);
    await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId });
    expect(await countAll()).toEqual(before);
    const raw = getSharedProjectSession().getDb();
    expect(raw.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    expect(
      raw
        .prepare(
          `SELECT COUNT(*) AS n FROM t_asset_reference r WHERE r.target_type = 'STORY_NOTE'
             AND r.target_id NOT IN (SELECT id FROM t_wd_note)`,
        )
        .get(),
    ).toEqual({ n: 0 });
  });
});
