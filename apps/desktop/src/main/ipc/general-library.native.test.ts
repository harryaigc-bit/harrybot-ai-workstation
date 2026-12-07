/**
 * 通用角色库 (M14) — the global character store, against REAL services (native).
 *
 * Real handlers (project, character, asset, story), real project databases and the real general-library database.
 * What must hold: a request that names GENERAL_LIBRARY_PROJECT_ID is answered from the general store — with no
 * 作品 open and with one open — and never touches the open 作品; a 作品's own calls are unchanged; the general
 * library serves only the character and asset channels; it can hold pictures like a 作品 does.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
vi.mock('electron', async () => (await import('./native-harness')).electronMock);

import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import {
  ASSET_CHANNELS,
  CHARACTER_CHANNELS as C,
  CHARACTER_WRITE_CHANNELS,
  GENERAL_LIBRARY_PROJECT_ID as G,
  PROJECT_CHANNELS,
  STORY_CHANNELS,
} from '@hairuibo/ipc-contracts';
import { PROJECT_ERROR_CODES } from '@hairuibo/error-codes';
import { AssetImportService, AssetReferenceService } from '@hairuibo/asset-core';
import { CharacterAssetService, CharacterService } from '@hairuibo/character-core';
import { WorkLinkService } from '@hairuibo/portfolio-production';
import { StoryCastService, StoryService } from '@hairuibo/story-engine';
import { ScriptService } from '@hairuibo/screenplay-engine';
import {
  readArchivedLegacyLook,
  readCharacterIpAppearances,
  readCharacterIpOrigin,
  characterBehaviors,
  withCharacterBehaviors,
  characterLookNotes,
  characterLookScenes,
  withCharacterLookScenes,
} from '@hairuibo/shared-types';
import { cleanLegacyGeneralLibraryIfNeeded } from './general-library-clean';
import { readExchangeSnapshot } from '../exchange/export-creative-pack';
import { configureLegacyIpcGuard } from './legacy-ipc-boundary';
import { getSharedProjectSession } from './project-session-access';
import { registerProjectHandlers } from './project-handlers';
import { registerStoryHandlers } from './story-handlers';
import { registerCharacterHandlers } from './character-handlers';
import { registerAssetHandlers } from './asset-handlers';
import { registerAssetFileHandlers } from './asset-file-handlers';
import {
  closeGeneralLibrary,
  configureGeneralLibraryRoot,
  getGeneralLibrary,
} from './general-library';
import {
  call,
  chooseFile,
  createProject,
  fail,
  harness,
  newBase,
  usePaths,
} from './native-harness';

function png(width: number): Uint8Array {
  const bytes = new Uint8Array(33);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  new DataView(bytes.buffer).setUint32(16, width);
  new DataView(bytes.buffer).setUint32(20, 10);
  return bytes;
}

describe('通用角色库 (native)', () => {
  const base = newBase('general-library');
  let parent: string;
  let P: string;
  let disposeFiles: () => void;

  beforeAll(async () => {
    parent = usePaths(base).parent;
    configureGeneralLibraryRoot(() => join(base, 'general-library'));
    // the guard the application configures at startup: a named projectId must be the OPEN project
    configureLegacyIpcGuard({
      isTrustedSender: (sender) => sender === harness.sender,
      getActiveProjectId: () => getSharedProjectSession().getCurrentProjectId(),
      isWriteChannel: (channel) => CHARACTER_WRITE_CHANNELS.includes(channel),
      isActiveProjectReadOnly: () => getSharedProjectSession().getCurrentContext()?.readOnly === true,
    });
    registerProjectHandlers();
    registerStoryHandlers();
    registerCharacterHandlers();
    registerAssetHandlers();
    disposeFiles = registerAssetFileHandlers();
    ({ projectId: P } = await createProject(parent, '作品甲', 'MOVIE'));
    await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: P });
  });
  afterAll(async () => {
    disposeFiles();
    configureLegacyIpcGuard(null);
    await call(PROJECT_CHANNELS.CLOSE).catch(() => undefined);
    closeGeneralLibrary();
  });

  const collectionsOf = async (projectId: string): Promise<{ id: string; name: string }[]> =>
    (await call(C.COLLECTION_LIST, { projectId })).collections;
  const charactersOf = async (projectId: string): Promise<{ id: string; name: string }[]> =>
    (await call(C.CHARACTER_LIST_BY_PROJECT, { projectId })).characters;

  it('lives beside the databases, with its own schema, and is never a registered 作品', async () => {
    const general = getGeneralLibrary();
    expect(general.root).toBe(join(base, 'general-library'));
    expect(general.db.prepare('SELECT id FROM t_project').all()).toEqual([{ id: G }]);
    const listed = await call(PROJECT_CHANNELS.LIST, { limit: 50 });
    expect(JSON.stringify(listed)).not.toContain(G);
  });

  it('answers character calls from its own store while a 作品 is open, leaving the 作品 untouched', async () => {
    const own = await call(C.COLLECTION_CREATE, {
      projectId: P,
      name: '甲的合集',
      platform: 'MOVIE',
    });
    const made = await call(C.COLLECTION_CREATE, {
      projectId: G,
      name: '通用角色',
      platform: 'MOVIE',
    });
    const general = made.collection ?? made;
    expect((await collectionsOf(G)).map((item) => item.name)).toEqual(['通用角色']);
    expect((await collectionsOf(P)).map((item) => item.name)).toEqual(['甲的合集']);

    const hero = await call(C.CHARACTER_CREATE, {
      projectId: G,
      collectionId: general.id,
      name: '沈昭',
      roleLabel: '女主',
    });
    expect((await charactersOf(G)).map((item) => item.name)).toEqual(['沈昭']);
    expect(await charactersOf(P)).toEqual([]);
    // the same call for the 作品 is answered by the 作品, as before
    const mine = await call(C.CHARACTER_CREATE, {
      projectId: P,
      collectionId: (own.collection ?? own).id,
      name: '顾远',
    });
    expect((await charactersOf(P)).map((item) => item.name)).toEqual(['顾远']);
    expect((await charactersOf(G)).map((item) => item.name)).toEqual(['沈昭']);
    // the whole character form is served: states, profile, effective profile
    const character = (hero.character ?? hero).id;
    const states = await call(C.STATE_LIST, { projectId: G, characterId: character });
    expect((states.states ?? states).length).toBeGreaterThan(0);
    expect(mine).toBeDefined();
  });

  it('the stored data is in the general database file, not in the 作品’s', async () => {
    const general = getGeneralLibrary();
    const inGeneral = general.db.prepare('SELECT name FROM t_character').all() as {
      name: string;
    }[];
    expect(inGeneral.map((row) => row.name)).toEqual(['沈昭']);
  });

  it('works with no 作品 open at all', async () => {
    await call(PROJECT_CHANNELS.CLOSE);
    try {
      expect((await charactersOf(G)).map((item) => item.name)).toEqual(['沈昭']);
      const [collection] = await collectionsOf(G);
      await call(C.CHARACTER_CREATE, {
        projectId: G,
        collectionId: collection?.id,
        name: '路人甲',
      });
      expect((await charactersOf(G)).map((item) => item.name).sort()).toEqual(['沈昭', '路人甲']);
      // a 作品's own id still needs that 作品 to be open
      expect(
        (
          await fail(
            C.CHARACTER_LIST_BY_PROJECT,
            call(C.CHARACTER_LIST_BY_PROJECT, { projectId: P }),
          )
        ).code,
      ).toBe(PROJECT_ERROR_CODES.PROJECT_NOT_OPEN);
    } finally {
      await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: P });
    }
  });

  it('serves only the character and asset channels: nothing else about a 作品 answers for its id', async () => {
    const refused = await fail(
      STORY_CHANNELS.STORY_LIST,
      call(STORY_CHANNELS.STORY_LIST, { projectId: G }),
    );
    expect(refused.code).toBe(PROJECT_ERROR_CODES.PROJECT_ID_MISMATCH);
  });

  it('holds pictures like a 作品 does: an imported file is attached to a general character and read back', async () => {
    const [collection] = await collectionsOf(G);
    const created = await call(C.CHARACTER_CREATE, {
      projectId: G,
      collectionId: collection?.id,
      name: '有图角色',
    });
    const character = created.character ?? created;
    const stateId = (created.defaultState ?? { id: character.defaultStateId }).id;
    const external = join(base, 'external');
    mkdirSync(external, { recursive: true });
    const file = join(external, '正面.png');
    writeFileSync(file, png(40));
    chooseFile(file);
    const imported = await call(ASSET_CHANNELS.IMPORT, { projectId: G, accept: 'IMAGE' });
    expect(imported).toMatchObject({ status: 'IMPORTED', type: 'IMAGE' });
    await call(ASSET_CHANNELS.ATTACH_REFERENCE, {
      projectId: G,
      assetId: imported.assetId,
      domainType: 'CHARACTER',
      targetType: 'CHARACTER_STATE',
      targetId: stateId,
      role: 'PORTRAIT',
    });
    const references = await call(C.QUERY_STATE_REFERENCES, { projectId: G, stateId });
    expect(JSON.stringify(references)).toContain(imported.assetId);
    // the file is stored under the general library, and the 作品 has no such asset
    const general = getGeneralLibrary();
    expect(general.db.prepare('SELECT COUNT(*) AS n FROM t_asset').get()).toEqual({ n: 1 });
    expect((await call(ASSET_CHANNELS.LIST, { projectId: P })).total).toBe(0);
    const version = await call('hairuibo:asset:get', { projectId: G, assetId: imported.assetId });
    expect(version.storagePath.startsWith('assets/')).toBe(true);
  });

  it('closing and reopening keeps what the general library holds', async () => {
    closeGeneralLibrary();
    expect((await charactersOf(G)).map((item) => item.name).sort()).toEqual([
      '有图角色',
      '沈昭',
      '路人甲',
    ]);
    expect(harness.messages.join('\n')).not.toContain(base);
  });

  it('hydrates legacy sequel characters into editable local roles through the normal character list', async () => {
    const db = getSharedProjectSession().getDb();
    const works = new WorkLinkService(db);
    const characters = new CharacterService(db);
    const cast = new StoryCastService(db);
    const first = works.createWithCategory(P, '旧系列：第01部·灯', 'MOVIE');
    const second = works.createWithCategory(P, '续作改名', 'MOVIE');
    const third = works.createWithCategory(P, '另一部', 'MOVIE');
    const source = characters.createCharacter({ projectId: P, collectionId: first.collectionId!, name: '旧版顾远' }).character;
    const look = characters.createState({ projectId: P, characterId: source.id, name: '雨衣' });
    const firstOnlyLook = characters.createState({ projectId: P, characterId: source.id, name: '前作专属外套' });
    characters.updateState(P, look.id, { profileFields: { topWear: '藏青雨衣' } });
    characters.updateState(P, firstOnlyLook.id, { profileFields: { topWear: '第一部旧大衣' } });
    const local = characters.createCharacter({ projectId: P, collectionId: third.collectionId!, name: source.name }).character;
    characters.updateState(P, local.defaultStateId, { backgroundStoryOverride: '此部独立档案' });
    cast.add(P, second.storyId, source.id, { positioning: '新任巡夜人', goal: '找回失踪账册' });
    cast.add(P, third.storyId, source.id, { goal: '找齐线索' });
    const stories = new StoryService(db);
    const act = stories.createAct({ projectId: P, storyId: second.storyId });
    const sequence = stories.createSequence({ projectId: P, actId: act.id });
    const scene = stories.createScene({ projectId: P, sequenceId: sequence.id, title: '夜渡' });
    stories.addCharacterToScene({ projectId: P, sceneId: scene.id, characterId: source.id, note: '原有场次批注' }, characters);
    const scripts = new ScriptService(db);
    const script = scripts.createDocument({ projectId: P, title: '续作改名', storyId: second.storyId, documentType: 'MAIN' });
    const heading = scripts.addBlock(P, { documentId: script.id, index: 0, type: 'SCENE_HEADING', sceneId: scene.id, text: '外景 渡口 夜' });
    const binding = { scriptId: script.id, headingBlockId: heading.id };
    characters.updateState(P, look.id, { metadata: withCharacterLookScenes(null, [binding]) });
    const list = await call(C.CHARACTER_LIST_BY_PROJECT, { projectId: P });
    const actors = list.characters as { id: string; name: string; collectionId: string }[];
    const promoted = actors.find((actor) => actor.collectionId === second.collectionId && actor.name === source.name)!;
    expect(promoted.id).not.toBe(source.id);
    expect(cast.list(P, second.storyId)).toMatchObject([{ characterId: promoted.id, goal: '找回失踪账册', positioning: '新任巡夜人' }]);
    expect(cast.list(P, third.storyId)).toMatchObject([{ characterId: local.id, goal: '找齐线索' }]);
    expect(characters.getState(P, local.defaultStateId).backgroundStoryOverride).toBe('此部独立档案');
    const copiedLook = characters.listStates(P, promoted.id).find(({ name }) => name === '雨衣')!;
    expect(characters.listStates(P, promoted.id).map(({ name }) => name)).not.toContain('前作专属外套');
    expect(copiedLook.id).not.toBe(look.id);
    expect(copiedLook.profileFields?.['topWear']).toBe('藏青雨衣');
    expect(characterLookScenes(copiedLook.metadata)).toEqual([binding]);
    expect(stories.listSceneCharacterReferences({ projectId: P, sceneId: scene.id }).records)
      .toMatchObject([{ characterId: promoted.id, note: '原有场次批注' }]);
    characters.updateState(P, copiedLook.id, { profileFields: { topWear: '赤色雨衣' } });
    characters.createState({ projectId: P, characterId: promoted.id, name: '续作便服' });
    expect(characters.getState(P, look.id).profileFields?.['topWear']).toBe('藏青雨衣');
    expect(characters.listStates(P, source.id).map(({ name }) => name)).not.toContain('续作便服');
    expect((await call(C.CHARACTER_LIST_BY_PROJECT, { projectId: P })).characters
      .filter(({ name }: { name: string }) => name === source.name)).toHaveLength(3);
  });

  it('prunes previously cloned unbound series looks once without touching bound, asset-backed, reused, or local looks', async () => {
    const db = getSharedProjectSession().getDb();
    const works = new WorkLinkService(db);
    const characters = new CharacterService(db);
    const stories = new StoryService(db);
    const scripts = new ScriptService(db);
    const first = works.createWithCategory(P, '裁剪验证：第01部', 'MOVIE');
    const second = works.createWithCategory(P, '裁剪验证：第02部', 'MOVIE');
    const source = characters.createCharacter({ projectId: P, collectionId: first.collectionId!, name: '沈清' }).character;
    for (const label of ['前作旧衣', '前作有图旧衣', '复用老衣', '本部场次装']) {
      characters.createState({ projectId: P, characterId: source.id, name: label });
    }
    const sequel = characters.createCharacter({ projectId: P, collectionId: second.collectionId!, name: '沈清' }).character;
    const redundant = characters.createState({ projectId: P, characterId: sequel.id, name: '前作旧衣' });
    const withImage = characters.createState({ projectId: P, characterId: sequel.id, name: '前作有图旧衣' });
    const explicitlyReused = characters.createState({ projectId: P, characterId: sequel.id, name: '复用老衣' });
    const boundLook = characters.createState({ projectId: P, characterId: sequel.id, name: '本部场次装' });
    characters.createState({ projectId: P, characterId: sequel.id, name: '本部草稿装' });

    const external = join(base, 'prune-asset');
    mkdirSync(external, { recursive: true });
    const imgFile = join(external, 'look.png');
    writeFileSync(imgFile, png(42));
    chooseFile(imgFile);
    const imported = await call(ASSET_CHANNELS.IMPORT, { projectId: P, accept: 'IMAGE' });
    expect(imported).toMatchObject({ status: 'IMPORTED', type: 'IMAGE' });
    new CharacterAssetService(db, new AssetReferenceService(db))
      .bindAssetToState(P, imported.assetId, withImage.id, 'PORTRAIT');

    characters.updateState(P, explicitlyReused.id, {
      metadata: JSON.stringify({ lookReuseOrigin: { source: 'work', stateId: 'dummy', stateName: '复用老衣', characterName: '沈清', workTitle: first.title, importedAt: new Date().toISOString() } }),
    });
    const act = stories.createAct({ projectId: P, storyId: second.storyId });
    const seq = stories.createSequence({ projectId: P, actId: act.id });
    const scene = stories.createScene({ projectId: P, sequenceId: seq.id, title: '雨港' });
    const script = scripts.createDocument({ projectId: P, title: '裁剪验证：第02部', storyId: second.storyId, documentType: 'MAIN' });
    const heading = scripts.addBlock(P, { documentId: script.id, index: 0, type: 'SCENE_HEADING', sceneId: scene.id, text: '外景 港' });
    characters.updateState(P, boundLook.id, { metadata: withCharacterLookScenes(null, [{ scriptId: script.id, headingBlockId: heading.id }]) });

    const tl = characters.createTimelineEvent({ projectId: P, title: '夜港节点', eventType: 'PLOT_EVENT' });
    const participant = characters.addTimelineParticipant({
      projectId: P, eventId: tl.id, characterId: sequel.id, resultingStateId: redundant.id,
    });
    characters.updateState(P, sequel.defaultStateId, {
      metadata: withCharacterBehaviors(JSON.stringify({ seriesSourceCharacterIds: [source.id] }), [{
        id: 'beh-1', kind: 'HABIT_ACTION', name: '拢袖', triggers: ['冷风'], videoPrompt: '轻拢袖口',
        targetStateId: redundant.id, lookBinding: { mode: 'SPECIFIC', stateIds: [redundant.id] },
      }]),
    });

    await call(C.CHARACTER_LIST_BY_PROJECT, { projectId: P });

    const remainingNames = characters.listStates(P, sequel.id).map(({ name }) => name);
    expect(remainingNames).not.toContain('前作旧衣');
    expect(remainingNames).toEqual(expect.arrayContaining(['前作有图旧衣', '复用老衣', '本部场次装', '本部草稿装']));
    expect(characters.listStates(P, source.id).map(({ name }) => name)).toContain('前作旧衣');
    expect(characters.getTimelineParticipantRepository().findById(participant.id)?.resultingStateId).toBeNull();
    const updatedDefault = characters.getState(P, sequel.defaultStateId);
    expect(JSON.parse(updatedDefault.metadata!).seriesUnboundLooksPruned).toBe(true);
    expect(characterBehaviors(updatedDefault.metadata)[0]).toMatchObject({
      targetStateId: null, lookBinding: { mode: 'SPECIFIC', stateIds: [sequel.defaultStateId] },
    });

    const beforeSecondRead = db.prepare('SELECT total_changes() AS total').get();
    await call(C.CHARACTER_LIST_BY_PROJECT, { projectId: P });
    expect(db.prepare('SELECT total_changes() AS total').get()).toEqual(beforeSecondRead);
  });

  it('fills legacy character basics on writable reads only and does no work on repeated reads', async () => {
    const db = getSharedProjectSession().getDb();
    const characters = new CharacterService(db);
    const work = new WorkLinkService(db).createWithCategory(P, '老档案回填验证', 'MOVIE');
    const actor = characters.createCharacter({ projectId: P, collectionId: work.collectionId!, name: '记录员' }).character;
    const first = characters.createState({ projectId: P, characterId: actor.id, name: '后排列的旧造型' });
    const second = characters.createState({ projectId: P, characterId: actor.id, name: '先排列的新造型' });
    characters.updateState(P, first.id, {
      profileFields: { face: '旧造型瘦脸', topWear: '旧西服' },
      metadata: withCharacterBehaviors(JSON.stringify({ geminiExchangeLook: { visualPromptZh: '雨夜左颊沾泥' } }), [{
        id: 'legacy-habit', kind: 'HABIT_ACTION', name: '抖伞', triggers: ['进门前'], videoPrompt: '甩落伞沿的水。',
      }, { id: 'legacy-expression', kind: 'MICRO_EXPRESSION', name: '皱眉', triggers: ['闻到烟味'], videoPrompt: '眉峰向下。' }]),
    });
    characters.updateState(P, second.id, { profileFields: { topWear: '后做夹克', shoes: '布鞋' } });
    characters.updateState(P, actor.defaultStateId, {
      baseBehaviorHabitsOverride: '手写习惯',
      profileFields: { face: '手写面部', signatureActions: '手写招牌动作' },
    });
    db.prepare('UPDATE t_character_state SET created_at=? WHERE id=?').run('2025-01-01T00:00:00.000Z', first.id);
    db.prepare('UPDATE t_character_state SET created_at=? WHERE id=?').run('2025-01-02T00:00:00.000Z', second.id);
    await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: P, readOnly: true });
    const query = { projectId: P, stateId: actor.defaultStateId };
    try {
      const readonlyState = (await call(C.STATE_GET, query)).state;
      expect(readonlyState.profileFields.topWear ?? null).toBeNull();
      expect(readonlyState.profileFields.emotionActions ?? null).toBeNull();
    } finally {
      await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: P, readOnly: false });
    }
    const state = (await call(C.STATE_GET, query)).state;
    expect(state).toMatchObject({ baseBehaviorHabitsOverride: '手写习惯', profileFields: {
      face: '手写面部', topWear: '旧西服', shoes: '布鞋', emotionActions: '皱眉：闻到烟味，眉峰向下。',
      signatureActions: '手写招牌动作',
    } });
    expect(characterLookNotes(state.metadata)).toBe('雨夜左颊沾泥');
    const readDb = getSharedProjectSession().getDb();
    const before = readDb.prepare('SELECT total_changes() AS total').get();
    await call(C.CHARACTER_GET_WITH_STATES, { projectId: P, characterId: actor.id });
    await call(C.CHARACTER_LIST_BY_PROJECT, { projectId: P });
    expect((await call(C.STATE_GET, query)).state).toEqual(state);
    expect(readDb.prepare('SELECT total_changes() AS total').get()).toEqual(before);
  });

  it('casts an IP with independent files, looks, voice samples and behavior in each work', async () => {
    const { db: generalDb, root: generalRoot } = getGeneralLibrary();
    const general = new CharacterService(generalDb);
    const workDb = getSharedProjectSession().getDb();
    const workActors = new CharacterService(workDb);
    const works = new WorkLinkService(workDb);
    const [collection] = await collectionsOf(G);
    const { character } = general.createCharacter({ projectId: G, collectionId: collection!.id, name: '演员林宁' });
    const look = general.createState({ projectId: G, characterId: character.id, name: '便装' });
    const event = general.createTimelineEvent({ projectId: G, title: '离乡', eventType: 'LIFE_EVENT' });
    general.addTimelineParticipant({ projectId: G, eventId: event.id, characterId: character.id, resultingStateId: look.id });
    const external = join(base, 'ip-source');
    mkdirSync(external, { recursive: true });
    const wav = Buffer.alloc(46);
    wav.write('RIFF', 0); wav.writeUInt32LE(38, 4); wav.write('WAVEfmt ', 8);
    wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
    wav.writeUInt32LE(8_000, 24); wav.writeUInt32LE(16_000, 28); wav.writeUInt16LE(2, 32);
    wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(2, 40);
    const sources = new CharacterAssetService(generalDb, new AssetReferenceService(generalDb));
    let voiceCard: string | undefined;
    for (const [index, role] of ['PORTRAIT', 'FULL_BODY', 'BACK_VIEW', 'SIDE_VIEW', 'VOICEPRINT', 'VOICE_SAMPLE'].entries()) {
      const voice = role === 'VOICE_SAMPLE';
      const filename = join(external, 'fixture-' + index + (voice ? '.wav' : '.png'));
      writeFileSync(filename, voice ? wav : png(index + 20));
      const asset = await new AssetImportService(generalDb, { projectRoot: generalRoot }).importFile(G, filename);
      expect(asset.status).toBe('IMPORTED');
      if (asset.status !== 'IMPORTED') throw new Error('Test fixture failed to import');
      if (voice) generalDb.prepare('UPDATE t_asset SET duration_ms=120 WHERE id=?').run(asset.assetId);
      const ref = sources.bindAssetToState(G, asset.assetId, character.defaultStateId, role);
      if (role === 'VOICEPRINT') voiceCard = ref.referenceId;
    }
    general.updateState(G, character.defaultStateId, {
      backgroundStoryOverride: '母版原故事',
      profileFields: { face: '窄脸', identity: '原作记者' },
      metadata: withCharacterBehaviors(JSON.stringify({
        relatedAssetCards: [{ id: 'voice', role: 'VOICEPRINT', referenceId: voiceCard }],
      }), [{
        id: 'habit-1', kind: 'HABIT_ACTION', name: '收起袖口', triggers: ['紧张'], videoPrompt: '轻拉袖口',
        targetStateId: look.id, lookBinding: { mode: 'SPECIFIC', stateIds: [look.id] },
      }]),
    });
    const first = works.createWithCategory(P, '河岸：第一部·归来', 'MOVIE');
    const second = works.createWithCategory(P, '河岸：第二部·风起', 'MOVIE');
    const third = works.createWithCategory(P, '独立骨架', 'SHORT_DRAMA');
    const request = {
      projectId: P, direction: 'to_work', characterId: character.id, targetCollectionIds: [first.collectionId, second.collectionId],
    };
    const { copies } = await call(C.CHARACTER_IP_TRANSFER, request);
    expect(copies).toHaveLength(2);
    expect((await call(C.CHARACTER_IP_TRANSFER, request)).copies).toEqual(copies);
    const targets = copies.map((copy: { characterId: string }) => workActors.getCharacter(P, copy.characterId));
    const defaults = targets.map((target: { defaultStateId: string }) => workActors.getState(P, target.defaultStateId));
    function assets(stateId: string) {
      return workDb.prepare(
        'SELECT a.id,a.storage_path,a.duration_ms,r.id AS reference_id,r.role FROM t_asset_reference r JOIN t_asset a ON a.id=r.asset_id WHERE r.target_id=? ORDER BY r.role',
      ).all(stateId) as { id: string; storage_path: string; role: string; reference_id: string; duration_ms: number | null }[];
    }
    const media = defaults.map((state: { id: string }) => assets(state.id));
    expect(media[0].map(({ role }: { role: string }) => role))
      .toEqual(['BACK_VIEW', 'FULL_BODY', 'PORTRAIT', 'SIDE_VIEW', 'VOICEPRINT', 'VOICE_SAMPLE']);
    expect(media[0].at(-1)?.duration_ms).toBe(120);
    expect(new Set(media.flatMap((rows: ReturnType<typeof assets>) => rows.map(({ storage_path }) => storage_path))).size).toBe(12);
    expect(JSON.parse(defaults[0].metadata).relatedAssetCards[0].referenceId)
      .toBe(media[0].find(({ role }: { role: string }) => role === 'VOICEPRINT').reference_id);
    const copiedLook = workActors.listStates(P, targets[0].id).find((state) => state.name === '便装')!;
    expect(characterBehaviors(defaults[0].metadata)[0]).toMatchObject({
      targetStateId: copiedLook.id, lookBinding: { mode: 'SPECIFIC', stateIds: [copiedLook.id] },
    });
    expect(readExchangeSnapshot(workDb, P, first.storyId).snapshot.characters.formal[0]).toMatchObject({
      characterId: targets[0].id, ipOrigin: { generalCharacterId: character.id, mode: 'full_copy' },
    });
    workActors.updateState(P, defaults[0].id, { backgroundStoryOverride: '仅第一部改稿' });
    expect(workActors.getState(P, defaults[1].id).backgroundStoryOverride).toBe('母版原故事');
    expect(general.getState(G, character.defaultStateId).backgroundStoryOverride).toBe('母版原故事');
    workActors.updateState(P, copiedLook.id, { profileFields: { topWear: '第一部墨色长衫' } });
    const options = await call(C.LOOK_REUSE_OPTIONS, { projectId: P, target: 'work', characterId: targets[1].id });
    expect(options.options).toEqual(expect.arrayContaining([
      expect.objectContaining({ source: 'ip', stateId: character.defaultStateId }),
      expect.objectContaining({ source: 'work', stateId: copiedLook.id, workTitle: first.title }),
    ]));
    const fromWork = (await call(C.LOOK_REUSE, {
      projectId: P, target: 'work', characterId: targets[1].id, source: 'work', sourceStateId: copiedLook.id,
    })).state;
    expect(fromWork.name).toBe('便装（复用）');
    expect(fromWork.characterId).toBe(targets[1].id);
    expect(fromWork.profileFields.topWear).toBe('第一部墨色长衫');
    expect(characterLookScenes(fromWork.metadata)).toEqual([]);
    workActors.updateState(P, fromWork.id, { profileFields: { topWear: '第二部银纹长衫' } });
    expect(workActors.getState(P, copiedLook.id).profileFields?.['topWear']).toBe('第一部墨色长衫');
    const archivedLook = (await call(C.LOOK_REUSE, {
      projectId: P, target: 'ip', characterId: character.id, source: 'work', sourceStateId: fromWork.id,
    })).state;
    expect(archivedLook.characterId).toBe(character.id);
    expect(archivedLook.profileFields.topWear).toBe('第二部银纹长衫');
    const fromIp = (await call(C.LOOK_REUSE, {
      projectId: P, target: 'work', characterId: targets[0].id, source: 'ip', sourceStateId: archivedLook.id,
    })).state;
    expect(fromIp.characterId).toBe(targets[0].id);
    expect(fromIp.profileFields.topWear).toBe('第二部银纹长衫');
    expect(assets(fromIp.id).some(({ role }) => role === 'PORTRAIT')).toBe(true);
    expect(assets(fromIp.id).some(({ role }) => role === 'VOICE_SAMPLE' || role === 'VOICEPRINT')).toBe(false);

    const skeleton = (await call(C.CHARACTER_IP_TRANSFER, {
      ...request, mode: 'skeleton_link', targetCollectionIds: [third.collectionId],
    })).copies[0];
    const skeletonActor = workActors.getCharacter(P, skeleton.characterId);
    const skeletonState = workActors.getState(P, skeletonActor.defaultStateId);
    expect(skeletonState.profileFields?.['face']).toBe('窄脸');
    expect(skeletonState.profileFields?.['identity']).toBeUndefined();
    expect(skeletonState.backgroundStoryOverride).toBeNull();
    expect(characterBehaviors(skeletonState.metadata)).toEqual([]);
    expect(readCharacterIpOrigin(skeletonState.metadata)?.mode).toBe('skeleton_link');
    expect(assets(skeletonState.id).map(({ role }) => role)).toEqual([
      'BACK_VIEW',
      'FULL_BODY',
      'PORTRAIT',
      'SIDE_VIEW',
      'VOICEPRINT',
      'VOICE_SAMPLE',
    ]);
    expect(readCharacterIpAppearances(general.getState(G, character.defaultStateId).metadata).map(({ storyId }) => storyId))
      .toEqual([first.storyId, second.storyId, third.storyId]);
    await call(C.CHARACTER_DELETE, { projectId: P, characterId: skeletonActor.id, force: true });
    expect(readCharacterIpAppearances(general.getState(G, character.defaultStateId).metadata)).toHaveLength(2);

    const promoted = workActors.createCharacter({
      projectId: P,
      collectionId: third.collectionId!,
      name: '新演员',
      roleLabel: '女主',
    }).character;
    workActors.updateState(P, promoted.defaultStateId, {
      coreBiographyOverride: '剧情线小传',
      corePersonalityOverride: '外冷内热',
      backgroundStoryOverride: '孤儿院成长',
      profileFields: {
        face: '鹅蛋脸，眉梢微挑',
        voiceTimbre: '清冷女中音',
        features: '左食指佩戴银戒',
        identity: '卧底探员',
        weaknesses: '容易冲动',
        motives: '追查真相',
      },
      metadata: JSON.stringify({ appearanceNotes: '第1天·雨夜潜伏' }),
    });
    workActors.createState({
      projectId: P,
      characterId: promoted.id,
      name: '第1夜·黑风衣控场态',
    });
    const save = {
      projectId: P,
      direction: 'to_general',
      characterId: promoted.id,
      targetCollectionIds: [collection!.id],
      mode: 'skeleton_link',
    };
    const masterCopy = (await call(C.CHARACTER_IP_TRANSFER, save)).copies[0];
    expect((await call(C.CHARACTER_IP_TRANSFER, save)).copies).toEqual([masterCopy]);
    expect(readCharacterIpOrigin(workActors.getState(P, promoted.defaultStateId).metadata)?.generalCharacterId).toBe(masterCopy.characterId);
    const promotedMaster = general.getCharacter(G, masterCopy.characterId);
    expect(promotedMaster.roleLabel).toBeNull();
    expect(general.listStates(G, promotedMaster.id)).toHaveLength(1);
    const masterState = general.getState(G, promotedMaster.defaultStateId);
    expect(Boolean(masterState.coreBiographyOverride)).toBe(false);
    expect(Boolean(masterState.corePersonalityOverride)).toBe(false);
    expect(Boolean(masterState.backgroundStoryOverride)).toBe(false);
    expect(masterState.profileFields).toMatchObject({ face: '鹅蛋脸，眉梢微挑', voiceTimbre: '清冷女中音' });
    expect(masterState.profileFields?.['features']).toBeUndefined();
    expect(characterLookNotes(masterState.metadata)).toBeNull();
    expect(masterState.profileFields?.['identity']).toBeUndefined();
    expect(masterState.profileFields?.['weaknesses']).toBeUndefined();
    expect(masterState.profileFields?.['motives']).toBeUndefined();
    expect(readCharacterIpAppearances(masterState.metadata))
      .toMatchObject([{ storyId: third.storyId, characterId: promoted.id }]);

    const secondWorkActor = workActors.createCharacter({
      projectId: P,
      collectionId: first.collectionId!,
      name: '新演员',
      roleLabel: '反派',
    }).character;
    const mergedCopy = (await call(C.CHARACTER_IP_TRANSFER, {
      projectId: P,
      direction: 'to_general',
      characterId: secondWorkActor.id,
      targetCollectionIds: [collection!.id],
    })).copies[0];
    expect(mergedCopy.characterId).toBe(masterCopy.characterId);
    expect(general.getCharacter(G, mergedCopy.characterId).name).toBe('新演员');
    expect(readCharacterIpAppearances(general.getState(G, promotedMaster.defaultStateId).metadata)).toHaveLength(2);

    const independent = await call(C.CHARACTER_COPY, { projectId: G, sourceCharacterId: character.id });
    expect(readCharacterIpAppearances(general.getState(G, independent.defaultStateId).metadata)).toEqual([]);

    const { projectId: anotherId } = await createProject(parent, '系列外作品');
    await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: anotherId });
    const otherWork = new WorkLinkService(getSharedProjectSession().getDb())
      .createWithCategory(anotherId, '远行', 'MOVIE');
    const another = (await call(C.CHARACTER_IP_TRANSFER, {
      ...request, projectId: anotherId, targetCollectionIds: [otherWork.collectionId],
    })).copies[0];
    expect(another.characterId).not.toBe(targets[0].id);
    expect(readCharacterIpAppearances(general.getState(G, character.defaultStateId).metadata))
      .toContainEqual(expect.objectContaining({ projectId: anotherId, storyId: otherWork.storyId, characterId: another.characterId }));

    const otherService = new CharacterService(getSharedProjectSession().getDb());
    const otherLook = otherService.createState({ projectId: anotherId, characterId: another.characterId, name: '远行礼服' });
    otherService.updateState(anotherId, otherLook.id, { profileFields: { topWear: '旅途礼服' } });
    await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: anotherId, readOnly: true });
    expect(getSharedProjectSession().getCurrentContext()?.readOnly).toBe(true);
    await expect(call(C.LOOK_REUSE, {
      projectId: anotherId, target: 'work', characterId: another.characterId, source: 'ip', sourceStateId: archivedLook.id,
    })).rejects.toThrow('只读');
    const collected = await call(C.LOOK_REUSE, {
      projectId: anotherId, target: 'ip', characterId: character.id, source: 'work', sourceStateId: otherLook.id,
    });
    expect(collected.state).toMatchObject({ name: '远行礼服', characterId: character.id, profileFields: { topWear: '旅途礼服' } });
  });

  it('strips roleLabel on general library writes and supports stage casting, same-name linking, innate-only sync, cross-work look copy, and lossless legacy cleanup', async () => {
    await call(PROJECT_CHANNELS.OPEN_BY_ID, { projectId: P, readOnly: false });
    const { db: generalDb, root: generalRoot } = getGeneralLibrary();
    const general = new CharacterService(generalDb);
    const workDb = getSharedProjectSession().getDb();
    const workActors = new CharacterService(workDb);
    const works = new WorkLinkService(workDb);
    const [collection] = await collectionsOf(G);

    const createdMaster = await call(C.CHARACTER_CREATE, {
      projectId: G,
      collectionId: collection!.id,
      name: '沈渡',
      roleLabel: '男主',
    });
    const masterId = createdMaster.character.id as string;
    expect(createdMaster.character.roleLabel).toBeNull();

    const updatedMaster = await call(C.CHARACTER_UPDATE, {
      projectId: G,
      characterId: masterId,
      roleLabel: '反派',
    });
    expect(updatedMaster.character.roleLabel).toBeNull();

    const teenStage = general.createState({ projectId: G, characterId: masterId, name: '少年期' });
    general.updateState(G, createdMaster.character.defaultStateId, {
      ageLabel: '28岁',
      profileFields: { face: '冷峻轮廓', height: '183cm', voiceTimbre: '低沉男声', topWear: '常服风衣' },
    });
    general.updateState(G, teenStage.id, {
      ageLabel: '16岁',
      profileFields: { face: '清瘦少年眉眼', height: '172cm', hairStyle: '碎发' },
    });

    const stageExternal = join(base, 'v2-stage-assets');
    mkdirSync(stageExternal, { recursive: true });
    const teenImg = join(stageExternal, 'teen.png');
    writeFileSync(teenImg, png(55));
    const importedTeenImg = await new AssetImportService(generalDb, { projectRoot: generalRoot }).importFile(G, teenImg);
    if (importedTeenImg.status !== 'IMPORTED') throw new Error('Failed to import test image');
    new CharacterAssetService(generalDb, new AssetReferenceService(generalDb)).bindAssetToState(
      G,
      importedTeenImg.assetId,
      teenStage.id,
      'PORTRAIT',
    );

    const workOne = works.createWithCategory(P, '雾港：第01部', 'MOVIE');
    const workTwo = works.createWithCategory(P, '雾港：第02部', 'MOVIE');

    const preExisting = workActors.createCharacter({
      projectId: P,
      collectionId: workOne.collectionId!,
      name: '沈渡',
      roleLabel: '领衔主演',
    }).character;
    workActors.updateState(P, preExisting.defaultStateId, {
      coreBiographyOverride: '原有独立剧情小传',
      profileFields: { topWear: '黑色雨衣', identity: '电讯科长' },
    });

    const castRes = await call(C.CHARACTER_IP_TRANSFER, {
      projectId: P,
      direction: 'to_work',
      characterId: masterId,
      targetCollectionIds: [workOne.collectionId!, workTwo.collectionId!],
      mode: 'skeleton_link',
      sourceGeneralStateId: teenStage.id,
      inWorkRoleLabel: '特邀出演',
      onExistingSameName: 'LINK_AND_SYNC',
    });
    expect(castRes.copies).toHaveLength(2);
    expect(castRes.copies[0].characterId).toBe(preExisting.id);
    expect(workActors.listCharacters(P, { collectionId: workOne.collectionId! }).filter((c) => c.name === '沈渡')).toHaveLength(1);
    const linkedFirst = workActors.getCharacter(P, preExisting.id);
    expect(linkedFirst.roleLabel).toBe('领衔主演');
    const linkedFirstState = workActors.getState(P, linkedFirst.defaultStateId);
    expect(linkedFirstState.coreBiographyOverride).toBe('原有独立剧情小传');
    expect(linkedFirstState.profileFields).toMatchObject({
      face: '清瘦少年眉眼',
      height: '172cm',
      voiceTimbre: '低沉男声',
      topWear: '黑色雨衣',
      identity: '电讯科长',
    });
    expect(readCharacterIpOrigin(linkedFirstState.metadata)?.sourceGeneralStateId).toBe(teenStage.id);

    const castSecond = workActors.getCharacter(P, castRes.copies[1].characterId);
    expect(castSecond.roleLabel).toBe('特邀出演');

    general.updateState(G, teenStage.id, {
      profileFields: { face: '锐利剑眉', hairStyle: '母版短发' },
    });
    const syncRes = await call(C.CHARACTER_IP_SYNC_APPEARANCE, {
      projectId: P,
      generalCharacterId: masterId,
      generalStateId: teenStage.id,
      workCharacterId: preExisting.id,
      direction: 'master_to_work',
      includeStyling: false,
      includeAssets: true,
    });
    expect(syncRes.updatedFields).toContain('face');
    const afterInnateSync = workActors.getState(P, linkedFirst.defaultStateId);
    expect(afterInnateSync.profileFields?.['face']).toBe('锐利剑眉');
    expect(afterInnateSync.profileFields?.['topWear']).toBe('黑色雨衣');

    const syncStylingRes = await call(C.CHARACTER_IP_SYNC_APPEARANCE, {
      projectId: P,
      generalCharacterId: masterId,
      generalStateId: teenStage.id,
      workCharacterId: preExisting.id,
      direction: 'master_to_work',
      includeStyling: true,
      includeAssets: false,
    });
    expect(syncStylingRes.updatedFields).toContain('hairStyle');
    expect(workActors.getState(P, linkedFirst.defaultStateId).profileFields?.['hairStyle']).toBe('母版短发');

    const lookOnFirst = workActors.createState({
      projectId: P,
      characterId: preExisting.id,
      name: '雨夜潜伏装',
    });
    workActors.updateState(P, lookOnFirst.id, { profileFields: { topWear: '深灰风衣' } });
    const workImg = join(stageExternal, 'work-look.png');
    writeFileSync(workImg, png(64));
    const importedWorkImg = await new AssetImportService(workDb, {
      projectRoot: getSharedProjectSession().getCurrentContext()!.projectRoot,
    }).importFile(P, workImg);
    if (importedWorkImg.status !== 'IMPORTED') throw new Error('Failed to import work look image');
    new CharacterAssetService(workDb, new AssetReferenceService(workDb)).bindAssetToState(
      P,
      importedWorkImg.assetId,
      lookOnFirst.id,
      'PORTRAIT',
    );

    const copiedAcross = await call(C.CHARACTER_IP_COPY_LOOK_ACROSS_WORKS, {
      projectId: P,
      sourceWorkCharacterId: preExisting.id,
      sourceStateId: lookOnFirst.id,
      targetWorkCharacterIds: [castSecond.id],
    });
    expect(copiedAcross.createdStates).toHaveLength(1);
    const copiedStateOnSecond = workActors.getState(P, copiedAcross.createdStates[0].stateId);
    expect(copiedStateOnSecond.profileFields?.['topWear']).toBe('深灰风衣');

    const crossList = await call(C.CHARACTER_IP_CROSS_PROJECT_APPEARANCES, {
      projectId: G,
      generalCharacterId: masterId,
    });
    expect(
      crossList.appearances.some(
        (item: { characterId: string; isCurrentProject: boolean }) =>
          item.characterId === preExisting.id && item.isCurrentProject,
      ),
    ).toBe(true);

    // Verify one-time lossless cleanup on legacy general library data
    const legacyCleanDir = join(base, 'legacy-clean-root');
    mkdirSync(legacyCleanDir, { recursive: true });
    const cleanMarker = join(legacyCleanDir, '.general-v2-clean.json');
    const cleanDbPath = join(legacyCleanDir, 'project.db');
    const legacyTestDb = new Database(cleanDbPath);
    try {
      legacyTestDb.exec(`
        CREATE TABLE t_character (id TEXT PRIMARY KEY, project_id TEXT, role_label TEXT, default_state_id TEXT, updated_at TEXT);
        CREATE TABLE t_character_state (id TEXT PRIMARY KEY, character_id TEXT, name TEXT, age_label TEXT, metadata TEXT, updated_at TEXT);
      `);
      legacyTestDb.prepare('INSERT INTO t_character VALUES (?, ?, ?, ?, ?)').run('mc1', G, '男主', 'ms1', '2026-01-01');
      legacyTestDb.prepare('INSERT INTO t_character_state VALUES (?, ?, ?, ?, ?, ?)').run('ms1', 'mc1', '默认形象', '25岁', '{}', '2026-01-01');
      legacyTestDb.prepare('INSERT INTO t_character_state VALUES (?, ?, ?, ?, ?, ?)').run('ms2', 'mc1', '第1夜·雨中风衣态', null, '{}', '2026-01-01');
      legacyTestDb.prepare('INSERT INTO t_character_state VALUES (?, ?, ?, ?, ?, ?)').run('ms3', 'mc1', '少年16岁', '16岁', '{}', '2026-01-01');

      const cleanResult = cleanLegacyGeneralLibraryIfNeeded(legacyTestDb, legacyCleanDir);
      expect(cleanResult.cleanedRoles).toBe(1);
      expect(cleanResult.archivedLegacyStates).toBe(1);
      expect(existsSync(join(legacyCleanDir, 'project.pre-v2-clean.db'))).toBe(true);
      expect(existsSync(cleanMarker)).toBe(true);

      const cleanedRole = legacyTestDb.prepare('SELECT role_label FROM t_character WHERE id = ?').get('mc1') as { role_label: string | null };
      expect(cleanedRole.role_label).toBeNull();
      const s2Row = legacyTestDb.prepare('SELECT metadata FROM t_character_state WHERE id = ?').get('ms2') as { metadata: string };
      const s3Row = legacyTestDb.prepare('SELECT metadata FROM t_character_state WHERE id = ?').get('ms3') as { metadata: string };
      expect(readArchivedLegacyLook(s2Row.metadata)).toBe(true);
      expect(readArchivedLegacyLook(s3Row.metadata)).toBe(false);
    } finally {
      legacyTestDb.close();
    }
  });
});
