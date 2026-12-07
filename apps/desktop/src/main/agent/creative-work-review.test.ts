import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { CharacterService } from '@hairuibo/character-core';
import { ScriptService } from '@hairuibo/screenplay-engine';
import { characterBehaviors, characterLookScenes } from '@hairuibo/shared-types';
import { StoryCastService, StoryService, WritingNoteService } from '@hairuibo/story-engine';
import { describe, expect, it } from 'vitest';
import { useWorkspaceFixture } from '../../../../../packages/prompt-workspace/src/testing/workspace-fixture';
import { applySavedCreativeCandidate, previewSavedCreativeCandidate } from '../exchange/exchange-review';
import { readExchangeSnapshot } from '../exchange/export-creative-pack';
import { creativeMcpCallRules } from '../exchange/creative-knowledge';
import { creativeWorkDefinitions, invokeCreativeWork } from './creative-work';
import { GeminiMcpActivityLog } from './gemini-mcp-activity';
import { AgentError } from './contracts';
import type { AgentPrincipal } from './settings';

interface WorkResult {
  storyId: string;
  revision: number;
  documentId: string;
  scenes: Record<string, string>;
  revisionId: string;
}

const outlineScene = {
  op: 'upsert', sceneId: null, tempSceneKey: 'opening', parentContainerRef: 'act-one',
  sceneCode: '1', title: '渡口', location: '渡口', intExt: '外', timeOfDay: '夜',
  summary: '', purpose: '', beats: [],
};

describe('creative saves and archived revisions', () => {
  const work = useWorkspaceFixture();
  const owner = randomUUID();
  const invoke = (tool: string, input: Record<string, unknown>) =>
    invokeCreativeWork(work.db, work.projectId, owner, false, tool, input) as WorkResult;

  function initial() {
    return invoke('save_creative_work', {
      operationId: randomUUID(), target: { kind: 'new', title: '测试渡口', platform: 'MOVIE' },
      patches: {
        briefPatch: { synopsis: '原作者梗概。' },
        outlinePatch: {
          containers: [{ op: 'upsert', containerType: 'ACT', containerId: null, tempContainerKey: 'act-one', index: 1, title: '第一幕' }],
          scenes: [outlineScene],
        },
      },
    });
  }

  function existing(storyId: string) {
    return { kind: 'existing', storyId, expectedRevision: invoke('get_creative_work', { storyId }).revision };
  }

  it('rejects a scene with an unregistered cast and binds all actors when retried with the formal character', () => {
    const { storyId, scenes } = initial();
    const sceneId = scenes['opening']!;
    const input = {
      operationId: randomUUID(), target: existing(storyId),
      patches: { screenplayPatches: [{
        op: 'upsert', sceneId, slugline: '外景 渡口 夜', castList: ['无咎'], rawFormattedText: '无咎推开渡口木门。',
      }] },
    };
    expect(() => invoke('save_creative_work', input)).toThrow(/无咎.*正式角色/u);
    expect(new ScriptService(work.db).listDocumentsByStory(work.projectId, storyId)).toEqual([]);
    const saved = invoke('save_creative_work', {
      ...input,
      patches: {
        ...input.patches,
        characterPatches: [{ op: 'upsert', characterId: null, tempCharacterKey: 'wujiao', stage: 'formal_archive', name: '无咎' }],
      },
    });
    expect(saved).toMatchObject({ saved: true });
    const cast = new StoryService(work.db).listSceneCharacterReferences({ projectId: work.projectId, sceneId }).records;
    expect(cast).toHaveLength(1);
  });

  it('keeps the sequel revision independent of source looks and recovers a scene save after a local unbound look', () => {
    const { db, projectId } = work;
    const source = invoke('save_creative_work', {
      operationId: randomUUID(), target: { kind: 'new', title: '系列测试：第01部·前作', platform: 'MOVIE' },
      patches: { characterPatches: [{ op: 'upsert', characterId: null, tempCharacterKey: 'actor',
        stage: 'formal_archive', name: '许望' }] },
    });
    const actor = new StoryCastService(db).list(projectId, source.storyId)[0]!;
    const sequel = invoke('save_creative_work', {
      operationId: randomUUID(), target: { kind: 'new', title: '系列测试：第02部·续作', platform: 'MOVIE' },
      patches: { outlinePatch: {
        containers: [{ op: 'upsert', containerType: 'ACT', containerId: null, tempContainerKey: 'act-one',
          index: 1, title: '第一幕' }],
        scenes: [outlineScene],
      } },
    });
    const linked = invoke('save_creative_work', {
      operationId: randomUUID(), target: existing(sequel.storyId), patches: {},
      characterLinks: [{ sourceStoryId: source.storyId, characterId: actor.characterId }],
    });
    const service = new CharacterService(db);
    const sourceProfile = service.getCharacter(projectId, actor.characterId);
    service.createState({ projectId, characterId: sourceProfile.id, name: '前作专属形象' });
    expect(invoke('get_creative_work', { storyId: sequel.storyId }).revision).toBe(linked.revision);
    const localActor = new StoryCastService(db).list(projectId, sequel.storyId)[0]!;
    const profile = service.getCharacter(projectId, localActor.characterId);
    const look = service.createState({
      projectId, characterId: localActor.characterId, copyFromStateId: profile.defaultStateId, name: '雨夜急救态',
    });
    const sceneId = sequel.scenes['opening']!;
    const request = {
      operationId: randomUUID(), target: { kind: 'existing', storyId: sequel.storyId, expectedRevision: linked.revision },
      patches: { screenplayPatches: [{ op: 'upsert', sceneId, slugline: '外景 渡口 夜',
        castList: ['许望'], rawFormattedText: '许望挽起袖口，给伤者包扎。' }] },
    };
    expect(() => invokeCreativeWork(db, projectId, randomUUID(), false, 'save_creative_work', request))
      .toThrow(/作品修订已经变化/u);
    expect(() => invoke('save_creative_work', {
      ...request, patches: { ...request.patches, briefPatch: { synopsis: '这批同时修改简介。' } },
    })).toThrow(/作品修订已经变化/u);
    const saved = invoke('save_creative_work', request);
    expect(saved).toMatchObject({ saved: true });
    expect(saved.revision).not.toBe(linked.revision);
    expect(invoke('save_creative_work', request)).toMatchObject({ saved: true, reused: true });
    expect(service.getState(projectId, look.id).name).toBe('雨夜急救态');
    expect(new ScriptService(db).listBlocks(saved.documentId))
      .toContainEqual(expect.objectContaining({ sceneId, text: '许望挽起袖口，给伤者包扎。' }));
  });

  it('preserves the author’s edit and rejects a stale scene save even when a new look was also added', () => {
    const { db, projectId } = work;
    const { storyId, scenes } = initial();
    const sceneId = scenes['opening']!;
    const original = invoke('save_creative_work', {
      operationId: randomUUID(), target: existing(storyId),
      patches: {
        characterPatches: [{ op: 'upsert', characterId: null, tempCharacterKey: 'actor',
          stage: 'formal_archive', name: '许望' }],
        screenplayPatches: [{ op: 'upsert', sceneId, slugline: '外景 渡口 夜',
          castList: ['许望'], rawFormattedText: '许望走到渡口。' }],
      },
    });
    const target = existing(storyId);
    const scripts = new ScriptService(db);
    const action = scripts.listBlocks(original.documentId).find(({ type }) => type === 'ACTION')!;
    scripts.updateBlock(action.id, projectId, { text: '作者手改：许望留在船上。' });
    const service = new CharacterService(db);
    const actor = service.listCharacters(projectId).find(({ name }) => name === '许望')!;
    service.createState({ projectId, characterId: actor.id, name: '雨夜急救态' });
    expect(() => invoke('save_creative_work', {
      operationId: randomUUID(), target,
      patches: { screenplayPatches: [{ op: 'upsert', sceneId, slugline: '外景 渡口 夜',
        castList: ['许望'], rawFormattedText: '许望下船。' }] },
    })).toThrow(/作品修订已经变化/u);
    expect(scripts.listBlocks(original.documentId))
      .toContainEqual(expect.objectContaining({ id: action.id, text: '作者手改：许望留在船上。' }));
  });

  it('writes the first narrative into a heading-only scene and retains the author’s notes', () => {
    const { storyId, scenes } = initial();
    const scripts = new ScriptService(work.db);
    const projectId = work.projectId;
    const document = scripts.createDocument({ projectId, storyId, title: '测试渡口', documentType: 'MAIN' });
    const sceneId = scenes['opening']!;
    const title = scripts.addBlock(projectId, {
      documentId: document.id, index: 0, sceneId, type: 'SCENE_HEADING', text: '外景 渡口 夜',
    });
    const note = scripts.addBlock(projectId, {
      documentId: document.id, index: 1, sceneId, type: 'NOTE', text: '作者现场记录',
    });
    const result = invoke('save_creative_work', {
      operationId: randomUUID(), target: existing(storyId),
      patches: { screenplayPatches: [{
        op: 'upsert', sceneId, slugline: '外景 渡口 夜', castList: [], rawFormattedText: '船灯在黑暗中熄灭。',
      }] },
    });
    expect(result).toMatchObject({ saved: true });
    expect(result).not.toHaveProperty('candidateId');
    expect(scripts.listBlocks(document.id)).toEqual([
      expect.objectContaining({ id: title.id }),
      expect.objectContaining({ id: note.id, text: '作者现场记录' }),
      expect.objectContaining({ type: 'ACTION', text: '船灯在黑暗中熄灭。' }),
    ]);
  });

  it('replaces generated names and wardrobe in scene one and saves scene two in its own archived operation', () => {
    const { storyId, scenes } = initial();
    const sceneOne = scenes['opening']!;
    const { db, projectId } = work;
    const actId = new StoryService(db).getStorySnapshot(storyId, projectId).acts[0]!.act.id;
    const continuityState = { dayIndex: 1, weatherState: '雨', damageState: '无', injuryState: '无' };
    const starting = invoke('save_creative_work', {
      operationId: randomUUID(), target: existing(storyId),
      patches: {
        outlinePatch: { scenes: [{
          ...outlineScene, parentContainerRef: actId, title: '仓门', tempSceneKey: 'second', sceneCode: '2',
        }] },
        characterPatches: [{
          op: 'upsert', characterId: null, tempCharacterKey: 'boatman', stage: 'formal_archive', name: '旧名',
          sceneLooks: [
            { lookKey: 'coat', label: '灰外套', visualPromptZh: '灰布', boundSceneRefs: [sceneOne], continuityState },
            { lookKey: 'robe', label: '深蓝外衣', visualPromptZh: '蓝布', boundSceneRefs: [], continuityState },
          ],
        }],
        screenplayPatches: [{
          op: 'upsert', sceneId: sceneOne, slugline: '第01场：外景 渡口 夜',
          castList: ['旧名'], wardrobeBindings: ['旧名 · 灰外套'], rawFormattedText: '旧名从船上走下来。',
        }],
      },
    });
    const scripts = new ScriptService(db);
    const documentId = starting.documentId;
    const sceneTwo = starting.scenes['second']!;
    const firstBlocks = scripts.listBlocks(documentId);
    const placeholder = scripts.addBlock(projectId, {
      documentId, index: firstBlocks.length, sceneId: sceneTwo, type: 'SCENE_HEADING', text: '第02场·仓门',
    });
    scripts.addBlock(projectId, { documentId, index: firstBlocks.length + 1, sceneId: sceneTwo, type: 'ACTION', text: '' });
    for (const block of firstBlocks.filter(({ type }) => type === 'NOTE')) {
      // Simulate production notes created by an older build before provenance markers existed.
      scripts.updateBlock(block.id, projectId, { metadataJson: null });
    }
    const hand = scripts.addBlock(projectId, {
      documentId, index: 2, sceneId: sceneOne, type: 'NOTE', text: '服装绑定：手写批注，外衣由作者另做。',
    });
    const notes = new WritingNoteService(db);
    const handWardrobe = notes.create(projectId, storyId, {
      kind: 'NOTE', origin: 'USER', anchor: { sceneId: sceneOne },
      title: '服装绑定：备用方案', body: '备用方案',
    });
    const characters = new CharacterService(db);
    const [person] = characters.listCharacters(projectId);
    const looks = characters.listStates(projectId, person!.id);
    const oldLook = looks.find(({ name }) => name === '灰外套')!;
    const newLook = looks.find(({ name }) => name === '深蓝外衣')!;
    const first = {
      op: 'upsert', sceneId: sceneOne, slugline: '第01场：外景 渡口 夜',
      castList: ['新名'], wardrobeBindings: ['新名:' + newLook.id],
    };
    const second = {
      op: 'upsert', sceneId: sceneTwo, slugline: '第02场：内景 仓门 夜',
      castList: ['新名'], rawFormattedText: '## **第二场 · 内景 仓门 夜**\n新名循着渡口的钟声推开仓门。',
    };
    const target = existing(storyId);
    const invalidId = randomUUID();
    expect(() => invoke('save_creative_work', {
      operationId: invalidId, target, patches: { screenplayPatches: [{
        ...first, rawFormattedText: '### 第一场 · 外景 渡口 夜\n新名踏上岸。\n## 第02场：仓门',
      }] },
    })).toThrow(/第 3 行.*第02场：仓门|第 3 行.*第02场:仓门/u);
    expect(() => invoke('save_creative_work', {
      operationId: invalidId, target, patches: { screenplayPatches: [{ ...first, rawFormattedText: '新名踏上岸。' }, second, second, second] },
    })).toThrow();
    expect(existing(storyId).expectedRevision).toBe(target.expectedRevision);
    const revised = invoke('save_creative_work', {
      operationId: randomUUID(), target, patches: {
        characterPatches: [{ op: 'upsert', characterId: person!.id, stage: 'formal_archive', name: '新名' }],
        screenplayPatches: [{ ...first, rawFormattedText: '### **第一场 · 外景 渡口 夜**\n新名踏上岸。' }],
      },
    });
    expect(revised).toMatchObject({ saved: true, savedPatchIds: ['characters', 'screenplay'] });
    expect(revised).not.toHaveProperty('candidateId');
    const continued = invoke('save_creative_work', {
      operationId: randomUUID(), target: existing(storyId), patches: { screenplayPatches: [second] },
    });
    expect(continued).toMatchObject({ saved: true, savedPatchIds: ['screenplay'] });
    expect(continued).not.toHaveProperty('candidateId');

    const one = scripts.listBlocks(documentId).filter(({ sceneId }) => sceneId === sceneOne);
    const two = scripts.listBlocks(documentId).filter(({ sceneId }) => sceneId === sceneTwo);
    expect(one.filter(({ type }) => type === 'SCENE_HEADING')).toHaveLength(1);
    expect(one.filter(({ type }) => type === 'NOTE')).toEqual([
      expect.objectContaining({ id: hand.id, text: hand.text }),
      expect.objectContaining({ text: '出场人物：新名' }),
    ]);
    expect(two.filter(({ type }) => type === 'SCENE_HEADING')).toEqual([expect.objectContaining({ id: placeholder.id })]);
    expect(two).toContainEqual(expect.objectContaining({ text: '新名循着渡口的钟声推开仓门。' }));
    expect(characterLookScenes(characters.getState(projectId, oldLook.id).metadata)).toEqual([]);
    expect(characterLookScenes(characters.getState(projectId, newLook.id).metadata)).toEqual([
      { scriptId: documentId, headingBlockId: firstBlocks[0]!.id },
    ]);
    expect(notes.list(projectId, storyId, { anchor: { sceneId: sceneOne } })).toEqual([
      expect.objectContaining({ id: handWardrobe.id }),
      expect.objectContaining({ title: '服装绑定：新名 · 深蓝外衣' }),
    ]);
    expect(previewSavedCreativeCandidate(db, projectId, storyId, revised.revisionId)).toMatchObject({
      archivedRevision: true, items: expect.arrayContaining([expect.objectContaining({
        id: 'screenplay', before: expect.stringContaining('旧名从船上走下来'), after: expect.stringContaining('新名踏上岸'),
      })]),
    });
    expect(previewSavedCreativeCandidate(db, projectId, storyId, continued.revisionId)).toMatchObject({
      archivedRevision: true, items: [{ id: 'screenplay', after: expect.stringContaining('新名循着渡口的钟声推开仓门') }],
    });
    const wardrobeOnly = invoke('save_creative_work', {
      operationId: randomUUID(), target: existing(storyId),
      patches: { screenplayPatches: [{ ...second, wardrobeBindings: ['新名:' + newLook.id] }] },
    });
    expect(wardrobeOnly).toMatchObject({ saved: true });
    expect(previewSavedCreativeCandidate(db, projectId, storyId, wardrobeOnly.revisionId)).toMatchObject({
      items: [{ id: 'screenplay', after: expect.stringContaining('新名 · 深蓝外衣') }],
    });
  });

  it('saves additions and revisions together and archives the committed diff once', () => {
    const { storyId } = initial();
    const request = {
      operationId: randomUUID(), target: existing(storyId),
      patches: {
        briefPatch: { synopsis: '直接写入的新梗概。', logline: '新增一句话简介。' },
        worldBiblePatch: { spacetimeBackground: '夏日河港' },
      },
    };
    const result = invoke('save_creative_work', request);
    expect(result).toMatchObject({ saved: true, revisionId: expect.any(String) });
    const story = new StoryService(work.db).getStory(storyId, work.projectId);
    expect(story).toMatchObject({ synopsis: '直接写入的新梗概。', logline: '新增一句话简介。' });
    const archived = previewSavedCreativeCandidate(work.db, work.projectId, storyId, result.revisionId);
    expect(archived).toMatchObject({ archivedRevision: true, items: [
      { id: 'brief', before: expect.stringContaining('原作者梗概。'), after: expect.stringContaining('直接写入的新梗概。') },
      { id: 'world' },
    ] });
    expect(invoke('save_creative_work', request)).toMatchObject({
      saved: true, reused: true, revision: result.revision, revisionId: result.revisionId,
    });
    const entries = new GeminiMcpActivityLog(() => {}).entries(work.db, work.projectId, owner);
    expect(entries.filter(({ id }) => id === storyId + ':' + request.operationId)).toEqual([
      expect.objectContaining({
        status: 'saved', revisionId: result.revisionId,
      }),
    ]);
    expect(() => applySavedCreativeCandidate(work.db, work.projectId, storyId, result.revisionId)).toThrow(/候选稿/);
    invoke('save_creative_work', {
      operationId: randomUUID(), target: existing(storyId), patches: { briefPatch: { synopsis: '后续梗概' } },
    });
    expect(previewSavedCreativeCandidate(work.db, work.projectId, storyId, result.revisionId)).toEqual(archived);
  });

  it('saves a new scene when the same outline patch only fills empty fields on an existing scene', () => {
    const { storyId, scenes } = initial();
    const outline = new StoryService(work.db).getStorySnapshot(storyId, work.projectId);
    const actId = outline.acts[0]!.act.id;
    const result = invoke('save_creative_work', {
      operationId: randomUUID(), target: existing(storyId),
      patches: { outlinePatch: { scenes: [
        { ...outlineScene, sceneId: scenes['opening'], tempSceneKey: undefined, parentContainerRef: actId,
          summary: '有人忘了灭灯。', purpose: '引出疑问', beats: ['船夫等待。'] },
        { ...outlineScene, tempSceneKey: 'next', parentContainerRef: actId, sceneCode: '2', title: '棚屋' },
      ] } },
    });
    expect(result).toMatchObject({ saved: true, scenes: { next: expect.any(String) } });
    expect(result).not.toHaveProperty('candidateId');
    expect(new StoryService(work.db).getScene(scenes['opening']!, work.projectId).summary).toBe('有人忘了灭灯。');
  });

  it('saves a dependent script with its scene outline revision and retains the provided summary', () => {
    const { storyId, scenes } = initial();
    const sceneId = scenes['opening']!;
    const actId = new StoryService(work.db).getStorySnapshot(storyId, work.projectId).acts[0]!.act.id;
    const result = invoke('save_creative_work', {
      operationId: randomUUID(), target: existing(storyId),
      reviewRevision: { summary: '改写片头及其场次说明' },
      patches: {
        briefPatch: { logline: '远处有人等待一条消息。' },
        outlinePatch: { scenes: [{
          ...outlineScene, sceneId, tempSceneKey: undefined, parentContainerRef: actId, title: '水边棚屋',
        }] },
        screenplayPatches: [{
          op: 'upsert', sceneId, slugline: '外景 水边棚屋 夜', castList: [], rawFormattedText: '门中透出一束光。',
        }],
      },
    });
    expect(result).toMatchObject({ saved: true, documentId: expect.any(String) });
    expect(previewSavedCreativeCandidate(work.db, work.projectId, storyId, result.revisionId)).toMatchObject({
      items: [{ id: 'brief' }, { id: 'outline' }, { id: 'screenplay', after: expect.stringContaining('门中透出一束光') }],
      summary: '改写片头及其场次说明',
    });
  });

  it('keeps the stored look when Gemini renames a formal character and archives the saved profile', () => {
    const { storyId, scenes } = initial();
    const sceneId = scenes['opening']!;
    const look = {
      lookKey: 'lin-windbreaker', label: '米灰风衣', visualPromptZh: '湿风衣',
      continuityState: { dayIndex: 1, weatherState: '雾', damageState: '无', injuryState: '无' },
      boundSceneRefs: [sceneId],
    };
    const seeded = invoke('save_creative_work', {
      operationId: randomUUID(), target: existing(storyId),
      patches: {
        characterPatches: [{
          op: 'upsert', characterId: null, tempCharacterKey: 'lin', stage: 'formal_archive', name: '林知夏',
          sceneLooks: [look],
        }],
        screenplayPatches: [{
          op: 'upsert', sceneId, slugline: '外景 渡口 夜', castList: ['林知夏'], rawFormattedText: '林知夏走进雨中。',
        }],
      },
    });
    const { projectId, db } = work;
    const characters = new CharacterService(db);
    const [person] = characters.listCharacters(projectId);
    const original = characters.listStates(projectId, person!.id).find(({ name }) => name === look.label)!;
    const rename = (name: string, key: string) => ({
      characterPatches: [{
        op: 'upsert', characterId: person!.id, stage: 'formal_archive', name,
        sceneLooks: [{ ...look, lookKey: key }],
        characterBehaviors: [{
          behaviorKey: 'check-coat', displayName: '拢紧衣襟', triggerContext: '雾气逼近',
          visualAction: '收拢风衣领口', applicableLookKeys: [key],
        }],
      }],
    });
    const revised = invoke('save_creative_work', {
      operationId: randomUUID(), target: existing(storyId),
      patches: rename('许望', 'xu-windbreaker'), reviewRevision: { summary: '沿用造型并修改姓名' },
    });
    expect(characters.getCharacter(projectId, person!.id).name).toBe('许望');
    expect(previewSavedCreativeCandidate(db, projectId, storyId, revised.revisionId)).toMatchObject({
      items: [{ id: 'characters', before: expect.stringContaining('林知夏'), after: expect.stringContaining('许望') }],
    });

    const operation = { operationId: randomUUID(), applyRevision: true, patches: rename('闻弦', 'wen-windbreaker') };
    expect(() => invoke('save_creative_work', {
      ...operation, target: { kind: 'existing', storyId, expectedRevision: seeded.revision },
    })).toThrow(/作品修订已经变化/);
    const response = invoke('save_creative_work', { ...operation, target: existing(storyId) });
    expect(response).toMatchObject({ saved: true, savedPatchIds: ['characters'] });
    expect(response).not.toHaveProperty('candidateId');
    expect(characters.getCharacter(projectId, person!.id).name).toBe('闻弦');
    const states = characters.listStates(projectId, person!.id);
    expect(states.filter(({ name }) => name === look.label).map(({ id }) => id)).toEqual([original.id]);
    const saved = characters.getState(projectId, original.id);
    expect(JSON.parse(saved.metadata!).geminiExchangeLook.lookKey).toBe(look.lookKey);
    expect(characterLookScenes(saved.metadata)).toEqual(characterLookScenes(original.metadata));
    const identity = characters.getState(projectId, person!.defaultStateId);
    expect(characterBehaviors(identity.metadata)[0]?.lookBinding).toEqual({ mode: 'SPECIFIC', stateIds: [original.id] });
  });

  it('creates sequel-specific roles, pinpoints bad fields, and links earlier recurring roles without changing their profiles', () => {
    const { db, projectId } = work;
    const cast = new StoryCastService(db);
    const person = (name: string, key: string) => ({
      op: 'upsert', characterId: null, tempCharacterKey: key, stage: 'formal_archive', name,
    });
    const source = invoke('save_creative_work', {
      operationId: randomUUID(), target: { kind: 'new', title: '渡口三部曲：第01部·渡口初遇', platform: 'MOVIE' },
      patches: { characterPatches: [
        { ...person('纪朔', 'ji'), identity: '前作的司契人', coreGoal: '守住前作契约' },
        person('崔仰止', 'cui'),
      ] },
    });
    const sequel = invoke('save_creative_work', {
      operationId: randomUUID(), target: { kind: 'new', title: '渡口三部曲：第二部·水门疑云', platform: 'MOVIE' },
      patches: { briefPatch: { synopsis: '守住水门。' } },
    });
    const other = invoke('save_creative_work', {
      operationId: randomUUID(), target: { kind: 'new', title: '另一系列：第01部·水门', platform: 'MOVIE' },
      patches: { characterPatches: [person('外作角色', 'outside')] },
    });
    const savedSource = readExchangeSnapshot(db, projectId, source.storyId).snapshot;
    const ji = savedSource.characters.formal.find(({ name }) => name === '纪朔')!;
    const cui = savedSource.characters.formal.find(({ name }) => name === '崔仰止')!;
    const stray = cast.list(projectId, other.storyId)[0]!;
    const target = () => existing(sequel.storyId);
    const save = (patches: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
      invoke('save_creative_work', { operationId: randomUUID(), target: target(), patches, ...extra });
    const wuwang = person('无妄', 'wuwang');
    const fengkun = person('冯坤', 'fengkun');
    expect(() => save({ characterPatches: [wuwang, { ...person('纪朔', 'ji'), characterId: ji.characterId }] }))
      .toThrow(/characterPatches\[1\]\.characterId.*纪朔.*characterLinks/u);
    expect(() => save({ characterPatches: [wuwang, { ...fengkun, tempCharacterKey: 'wuwang' }] }))
      .toThrow(/characterPatches\[1\]\.tempCharacterKey.*冯坤/u);
    expect(() => save({ characterPatches: [
      { ...wuwang, relationships: [{ targetName: '纪朔', relation: '旧识' }] },
    ] })).toThrow(/characterPatches\[0\]\.relationships\[0\]\.targetName.*无妄.*纪朔/u);
    expect(() => save({ characterPatches: [{ ...wuwang, sceneLooks: [{
      lookKey: 'look-one', label: '值守装', visualPromptZh: '深色布衣',
      continuityState: { dayIndex: 1, weatherState: '雨', damageState: '无', injuryState: '无' },
      boundSceneRefs: ['wrong-series-scene'],
    }] }] })).toThrow(/characterPatches\[0\]\.sceneLooks\[0\]\.boundSceneRefs\[0\].*无妄/u);
    expect(cast.list(projectId, sequel.storyId)).toEqual([]);
    expect(save({ characterPatches: [wuwang, fengkun] })).toMatchObject({ saved: true, savedPatchIds: ['characters'] });
    expect(cast.list(projectId, sequel.storyId).map(({ name }) => name)).toEqual(['无妄', '冯坤']);
    expect(invoke('get_creative_work', { storyId: sequel.storyId })).toMatchObject({
      seriesSources: [{ storyId: source.storyId, ordinal: 1 }],
      work: { characters: { formal: expect.arrayContaining([expect.objectContaining({ characterId: expect.any(String), name: '无妄', role: null })]) } },
    });

    const explicitJi = { sourceStoryId: source.storyId, characterId: ji.characterId, positioning: '本部的审约人', goal: '查清水门疑云' };
    expect(() => save({}, { characterLinks: [explicitJi, { sourceStoryId: other.storyId, characterId: stray.characterId }] }))
      .toThrow(/characterLinks\[1\]\.sourceStoryId.*同系列/u);
    expect(cast.list(projectId, sequel.storyId).map(({ name }) => name)).toEqual(['无妄', '冯坤']);
    const links = [explicitJi, { sourceStoryId: source.storyId, characterId: cui.characterId }];
    const request = { operationId: randomUUID(), target: target(), patches: {}, characterLinks: links };
    const linked = invoke('save_creative_work', request);
    expect(linked).toMatchObject({ saved: true, savedPatchIds: ['characters'], revisionId: expect.any(String) });
    expect(invoke('save_creative_work', request)).toMatchObject({ saved: true, reused: true, revisionId: linked.revisionId });
    expect(save({}, { characterLinks: links })).toMatchObject({ saved: false, noChanges: true });
    const sequelCast = cast.list(projectId, sequel.storyId);
    const sequelJi = sequelCast.find(({ name }) => name === '纪朔')!;
    const sequelCui = sequelCast.find(({ name }) => name === '崔仰止')!;
    expect(sequelJi.characterId).not.toBe(ji.characterId);
    expect(sequelCui.characterId).not.toBe(cui.characterId);
    expect(invoke('get_creative_work', { storyId: sequel.storyId })).toMatchObject({
      work: { characters: { formal: expect.arrayContaining([
        expect.objectContaining({ name: '无妄', profileEditableInWork: true, sourceStoryId: null }),
        expect.objectContaining({ characterId: sequelJi.characterId, profileEditableInWork: true, sourceStoryId: null }),
        expect.objectContaining({ characterId: sequelCui.characterId, profileEditableInWork: true, sourceStoryId: null }),
      ]) } },
    });
    const stateBatch = (characterIds: string[]) => invokeCreativeWork(
      db, projectId, owner, true, 'list_work_character_states', { storyId: sequel.storyId, characterIds },
    );
    const idsInOrder = sequelCast.map(({ characterId }) => characterId).reverse();
    expect(stateBatch(idsInOrder)).toMatchObject({ storyId: sequel.storyId,
      characters: idsInOrder.map((characterId) => ({ characterId, states: [{ isDefault: true }] })) });
    expect(() => stateBatch([sequelJi.characterId, ji.characterId]))
      .toThrow(expect.objectContaining({ code: 'CREATIVE_CHARACTER_SCOPE' }));
    expect(sequelCast).toHaveLength(4);
    expect(sequelCast).toEqual(expect.arrayContaining([
      expect.objectContaining({ characterId: sequelJi.characterId, name: '纪朔', goal: '查清水门疑云' }),
      expect.objectContaining({ characterId: sequelCui.characterId, name: '崔仰止' }),
    ]));
    expect(() => save({ characterPatches: [{ ...person('纪朔', 'ji'), characterId: ji.characterId }] }))
      .toThrow(/characterPatches\[0\]\.characterId.*前作.*characterLinks/u);
    expect(save({ characterPatches: [{ ...person('纪朔', 'ji-copy'), characterId: sequelJi.characterId, background: '续作的独立经历' }] }))
      .toMatchObject({ saved: true });
    const localRole = sequelCast.find(({ name }) => name === '无妄')!;
    const scene = save({
      outlinePatch: {
        containers: [{ op: 'upsert', containerType: 'ACT', containerId: null, tempContainerKey: 'act-one', index: 1, title: '第一幕' }],
        scenes: [outlineScene],
      },
      characterPatches: [{ ...wuwang, characterId: localRole.characterId,
        relationships: [{ targetName: '纪朔', relation: '同守水门' }] }],
      screenplayPatches: [{
        op: 'upsert', sceneId: null, tempSceneKey: 'opening', slugline: '外景 渡口 夜',
        castList: ['纪朔', '无妄'], rawFormattedText: '无妄举灯，纪朔打开水闸。',
      }],
    });
    expect(scene).toMatchObject({ saved: true });
    expect(new StoryService(db).listSceneCharacterReferences({
      projectId, sceneId: scene.scenes['opening']!,
    }).records.map(({ characterId }) => characterId)).toEqual(expect.arrayContaining([sequelJi.characterId, localRole.characterId]));
    expect(readExchangeSnapshot(db, projectId, sequel.storyId).snapshot.characters.formal
      .find(({ characterId }) => characterId === localRole.characterId)?.relationships)
      .toContainEqual({ targetCharacterId: sequelJi.characterId, relation: '同守水门' });
    expect(readExchangeSnapshot(db, projectId, source.storyId).snapshot).toEqual(savedSource);
    expect(previewSavedCreativeCandidate(db, projectId, sequel.storyId, linked.revisionId)).toMatchObject({
      archivedRevision: true, items: [{ id: 'characters', after: expect.stringContaining('纪朔') }],
    });
  });

  it('allows explicit writes past an obsolete creative task while protecting a current task', () => {
    const { storyId, revision } = initial();
    const runId = randomUUID();
    const state = { id: runId, storyId, status: 'active', revision };
    work.db.prepare('INSERT INTO t_gemini_creative_run VALUES (?, ?, ?, ?)')
      .run(runId, work.projectId, JSON.stringify(state), new Date().toISOString());
    const request = {
      operationId: randomUUID(), target: existing(storyId), applyRevision: true,
      patches: { briefPatch: { synopsis: '直接更新已有梗概。' } },
    };
    expect(() => invoke('save_creative_work', request)).toThrow(/正在按网页创作任务续写/);
    work.db.prepare('UPDATE t_gemini_creative_run SET state_json = ? WHERE id = ?')
      .run(JSON.stringify({ ...state, revision: 0 }), runId);
    expect(invoke('save_creative_work', request)).toMatchObject({ saved: true, savedPatchIds: ['brief'] });
  });

  it('saves a planned look before its scene has a script and binds it when the script is saved', () => {
    const { storyId, scenes } = initial();
    const sceneId = scenes['opening']!;
    const { projectId, db } = work;
    invoke('save_creative_work', {
      operationId: randomUUID(), target: existing(storyId),
      patches: { characterPatches: [{
        op: 'upsert', characterId: null, tempCharacterKey: 'ferryman', stage: 'formal_archive', name: '船夫',
        sceneLooks: [{
          lookKey: 'raincoat', label: '蓑衣', visualPromptZh: '蓑衣湿透', boundSceneRefs: [sceneId],
          continuityState: { dayIndex: 1, weatherState: '雨', damageState: '无', injuryState: '无' },
        }],
      }] },
    });
    const characters = new CharacterService(db);
    const [person] = characters.listCharacters(projectId);
    const look = characters.listStates(projectId, person!.id).find(({ name }) => name === '蓑衣')!;
    expect(characterLookScenes(look.metadata)).toEqual([]);
    const input = { storyId, characterIds: [person!.id] };
    const scoped = invoke('list_work_character_states', input);
    expect(scoped).toMatchObject({ characters: [{ states: expect.arrayContaining([{
      stateId: look.id, name: '蓑衣', isDefault: false, lookKey: 'raincoat', dayIndex: 1,
      updatedAt: expect.any(String),
    }]) }] });
    expect(JSON.stringify(scoped)).not.toMatch(/蓑衣湿透|profileFields|metadata/);
    expect(invoke('list_work_character_states', { ...input, includeDetails: true })).toMatchObject({
      characters: [{ states: expect.arrayContaining([expect.objectContaining({
        stateId: look.id, appearanceNotes: expect.stringContaining('蓑衣湿透'), visualPromptZh: '蓑衣湿透',
        continuityState: expect.objectContaining({ weatherState: '雨' }), boundSceneRefs: [sceneId],
      })]) }],
    });
    const receipt = invoke('save_creative_work', {
      operationId: randomUUID(), target: existing(storyId),
      patches: { screenplayPatches: [{
        op: 'upsert', sceneId, slugline: '外景 渡口 夜', castList: ['船夫'], rawFormattedText: '船夫踏上岸。',
      }] },
    });
    const [heading] = new ScriptService(db).listBlocks(receipt.documentId);
    const savedLook = characters.getState(projectId, look.id);
    expect(characterLookScenes(savedLook.metadata)).toEqual([{ scriptId: receipt.documentId, headingBlockId: heading!.id }]);
    expect(JSON.parse(savedLook.metadata!).geminiExchangeLook.pendingSceneRefs).toEqual([]);
  });

  it('retains bounded failed call evidence across restarts within the authorized project and owner', async () => {
    const auditDirectory = join(work.root, 'application-audit');
    const activity = new GeminiMcpActivityLog(() => {}, auditDirectory);
    const principal: AgentPrincipal = { id: owner, projectId: work.projectId, tools: ['save_creative_work'] };
    const tracked = activity.track(async () => {
      throw new AgentError('CREATIVE_AUTHOR_EDIT', '原稿需由作者审核。');
    });
    await expect(tracked(principal, 'save_creative_work', {}, new AbortController().signal)).rejects.toThrow('原稿需由作者审核。');
    const reopened = new GeminiMcpActivityLog(() => {}, auditDirectory);
    expect(reopened.entries(work.db, work.projectId, owner)).toMatchObject([
      { status: 'failed', details: ['原稿需由作者审核。'] },
    ]);
    expect(reopened.entries(work.db, work.projectId, randomUUID())).toEqual([]);
    expect(reopened.entries(work.db, work.otherId, owner)).toEqual([]);
  });

  it('batches multiple characters and up to three screenplay scenes in a single save_creative_work call', () => {
    const { db, projectId } = work;
    const saved = invoke('save_creative_work', {
      operationId: randomUUID(),
      target: { kind: 'new', title: '批量保存合写', platform: 'MOVIE' },
      patches: {
        briefPatch: { synopsis: '二人合查渡口失物。' },
        characterPatches: [
          { op: 'upsert', characterId: null, tempCharacterKey: 'jia', stage: 'formal_archive', name: '甲' },
          { op: 'upsert', characterId: null, tempCharacterKey: 'yi', stage: 'formal_archive', name: '乙' },
        ],
        outlinePatch: {
          containers: [{ op: 'upsert', containerType: 'ACT', containerId: null, tempContainerKey: 'act-one', index: 1, title: '第一幕' }],
          scenes: ['s1', 's2', 's3'].map((key, index) => ({
            ...outlineScene, tempSceneKey: key, sceneCode: String(index + 1), title: `第${index + 1}场`,
          })),
        },
        screenplayPatches: ['s1', 's2', 's3'].map((key, index) => ({
          op: 'upsert', sceneId: null, tempSceneKey: key,
          slugline: `第0${index + 1}场：外景 渡口 夜`, castList: ['甲', '乙'],
          rawFormattedText: `第${index + 1}场正文：甲与乙核对账册。`,
        })),
      },
    });
    expect(saved).toMatchObject({
      saved: true,
      scenes: { s1: expect.any(String), s2: expect.any(String), s3: expect.any(String) },
    });
    expect(new StoryCastService(db).list(projectId, saved.storyId).map(({ name }) => name)).toEqual(expect.arrayContaining(['甲', '乙']));
    const blocks = new ScriptService(db).listBlocks(saved.documentId);
    for (const key of ['s1', 's2', 's3'] as const) {
      expect(blocks.some((block) => block.sceneId === saved.scenes[key] && block.type !== 'SCENE_HEADING')).toBe(true);
    }

    const extraScene = {
      op: 'upsert', sceneId: saved.scenes['s1']!, slugline: '第01场：外景 渡口 夜',
      castList: ['甲'], rawFormattedText: '超出三场限制。',
    };
    expect(() => invoke('save_creative_work', {
      operationId: randomUUID(), target: existing(saved.storyId),
      patches: { screenplayPatches: [extraScene, extraScene, extraScene, extraScene] },
    })).toThrow();
    expect(creativeWorkDefinitions.save_creative_work.readOnly).toBe(false);
    expect(creativeMcpCallRules).toContain('最多 3 场');
  });

  it('infers target.kind when omitted or aliased and still rejects invalid discriminators', () => {
    const created = invoke('save_creative_work', {
      operationId: randomUUID(),
      target: { title: '缺省类型新作', platform: 'MOVIE' },
      patches: { briefPatch: { synopsis: '由标题推断新建。' } },
    });
    expect(created).toMatchObject({ saved: true, storyId: expect.any(String) });
    const updated = invoke('save_creative_work', {
      operationId: randomUUID(),
      target: { storyId: created.storyId, expectedRevision: created.revision },
      patches: { briefPatch: { tone: '冷峻' } },
    });
    expect(updated).toMatchObject({ saved: true });
    const legacyTarget = invoke('save_creative_work', {
      operationId: randomUUID(),
      target: { kind: 'existing_story', storyId: created.storyId, expectedRevision: updated.revision },
      patches: { briefPatch: { tone: '克制' } },
    });
    expect(legacyTarget).toMatchObject({ saved: true, storyId: created.storyId });
    expect(() => invoke('save_creative_work', {
      operationId: randomUUID(),
      target: { kind: 'existing_story', storyId: created.storyId, expectedRevision: updated.revision },
      patches: { briefPatch: { tone: '旧版本不能覆盖' } },
    })).toThrow(expect.objectContaining({ code: 'CREATIVE_REVISION_CONFLICT' }));
    const aliasedCreate = invoke('save_creative_work', {
      operationId: randomUUID(),
      target: { kind: 'create', title: '别名新建', platform: 'SHORT_DRAMA' },
      patches: { briefPatch: { synopsis: '别名创建。' } },
    });
    expect(aliasedCreate).toMatchObject({ saved: true });
    const aliasedUpdate = invoke('save_creative_work', {
      operationId: randomUUID(),
      target: { kind: 'update', storyId: aliasedCreate.storyId, expectedRevision: aliasedCreate.revision },
      patches: { briefPatch: { tone: '悬疑' } },
    });
    expect(aliasedUpdate).toMatchObject({ saved: true });
    expect(() => invoke('save_creative_work', {
      operationId: randomUUID(),
      target: { kind: 'bogus', storyId: created.storyId, expectedRevision: updated.revision },
      patches: { briefPatch: { tone: '无效' } },
    })).toThrow();
  });

  it('returns lightweight character summaries by default and full profiles on demand', () => {
    const created = invoke('save_creative_work', {
      operationId: randomUUID(),
      target: { kind: 'new', title: '按需读档测试', platform: 'MOVIE' },
      patches: {
        characterPatches: [
          {
            op: 'upsert',
            characterId: null,
            tempCharacterKey: 'lead',
            stage: 'formal_archive',
            name: '沈砚',
            roleLabel: '核心',
            identity: '修表匠',
            profileFields: {
              face: '瘦削眉深',
              hairStyle: '短发微乱',
              topWear: '深灰夹克',
            },
            characterBehaviors: [
              {
                behaviorKey: 'check_watch',
                displayName: '摩挲表盖',
                kind: 'HABIT_ACTION',
                triggerContext: '思考时',
                visualAction: '拇指反复摩挲怀表铜盖',
                applicableLookKeys: ['look_1'],
              },
            ],
            sceneLooks: [
              {
                lookKey: 'look_1',
                label: '雨夜工作服',
                visualPromptZh: '深灰湿衣',
                continuityState: { dayIndex: 1, weatherState: '雨', damageState: '无', injuryState: '无' },
                boundSceneRefs: [],
              },
            ],
          },
          {
            op: 'upsert',
            characterId: null,
            tempCharacterKey: 'guest',
            stage: 'formal_archive',
            name: '船老大',
            roleLabel: '客串',
            identity: '摆渡人',
            profileFields: { face: '风霜满面' },
          },
        ],
      },
    });

    const summaryView = invoke('get_creative_work', { storyId: created.storyId }) as unknown as {
      work: { characters: { formal: Record<string, unknown>[] } };
    };
    const leadSummary = summaryView.work.characters.formal.find((c) => c['name'] === '沈砚')!;
    const guestSummary = summaryView.work.characters.formal.find((c) => c['name'] === '船老大')!;
    expect(leadSummary).toMatchObject({
      name: '沈砚',
      profileTier: 'CORE',
      behaviorCount: 1,
      lookSummaries: expect.arrayContaining([
        expect.objectContaining({ name: '雨夜工作服', lookKey: 'look_1' }),
      ]),
    });
    expect(leadSummary).not.toHaveProperty('profileFields');
    expect(leadSummary).not.toHaveProperty('sceneLooks');
    expect(leadSummary).not.toHaveProperty('characterBehaviors');
    expect(guestSummary['missingProfileFields']).toEqual([]);

    const onDemand = invoke('get_creative_work', {
      storyId: created.storyId,
      characterIds: [leadSummary['characterId']],
    }) as unknown as {
      work: { characters: { formal: Record<string, unknown>[] } };
    };
    const leadFull = onDemand.work.characters.formal.find((c) => c['name'] === '沈砚')!;
    const guestStillSummary = onDemand.work.characters.formal.find((c) => c['name'] === '船老大')!;
    expect(leadFull['profileFields']).toMatchObject({
      face: '瘦削眉深',
      signatureActions: '摩挲表盖：思考时，拇指反复摩挲怀表铜盖。',
    });
    expect(leadFull['characterBehaviors']).toHaveLength(1);
    expect(guestStillSummary).not.toHaveProperty('profileFields');
  });

  it('merges multi-batch character profiles and stateId sceneLooks non-destructively and pinpoints validation failures', () => {
    const batch1 = invoke('save_creative_work', {
      operationId: randomUUID(),
      target: { kind: 'new', title: '分批立档合并', platform: 'MOVIE' },
      patches: {
        characterPatches: [
          {
            op: 'upsert',
            characterId: null,
            tempCharacterKey: 'hero',
            stage: 'formal_archive',
            name: '顾衡',
            roleLabel: '核心',
            identity: '夜巡警',
          },
        ],
      },
    });
    const summary1 = invoke('get_creative_work', { storyId: batch1.storyId }) as unknown as {
      revision: number;
      work: { characters: { formal: { characterId: string }[] } };
    };
    const charId = summary1.work.characters.formal[0]!.characterId;

    const batch2 = invoke('save_creative_work', {
      operationId: randomUUID(),
      target: { kind: 'existing', storyId: batch1.storyId, expectedRevision: summary1.revision },
      patches: {
        characterPatches: [
          {
            op: 'upsert',
            characterId: charId,
            stage: 'formal_archive',
            name: '顾衡',
            profileFields: {
              face: '剑眉星目',
              hairStyle: '干练短发',
              topWear: '藏青警服外套',
              strengths: '冷静果断',
            },
            characterBehaviors: [
              {
                behaviorKey: 'tap_belt',
                displayName: '轻叩腰带',
                kind: 'HABIT_ACTION',
                triggerContext: '对峙前',
                visualAction: '右手食指轻叩两下武装带扣',
                applicableLookKeys: [],
              },
            ],
          },
        ],
      },
    });

    invoke('save_creative_work', {
      operationId: randomUUID(),
      target: { kind: 'existing', storyId: batch1.storyId, expectedRevision: batch2.revision },
      patches: {
        characterPatches: [
          {
            op: 'upsert',
            characterId: charId,
            stage: 'formal_archive',
            name: '顾衡',
            sceneLooks: [
              {
                lookKey: 'patrol',
                label: '夜巡制式装',
                visualPromptZh: '藏青夜巡服配反光肩章',
                profileFields: { topWear: '藏青夜巡大衣', shoes: '黑皮短靴' },
                continuityState: { dayIndex: 1, weatherState: '阴', damageState: '无', injuryState: '无' },
                boundSceneRefs: [],
              },
              {
                lookKey: 'plain',
                label: '便衣微服',
                visualPromptZh: '灰白连帽卫衣',
                continuityState: { dayIndex: 2, weatherState: '晴', damageState: '无', injuryState: '无' },
                boundSceneRefs: [],
              },
            ],
          },
        ],
      },
    });

    const afterBatch3 = invoke('get_creative_work', {
      storyId: batch1.storyId,
      characterDetail: 'full',
    }) as unknown as {
      revision: number;
      work: {
        characters: {
          formal: Array<{
            profileFields: Record<string, string>;
            sceneLooks: Array<{ stateId: string; label: string; profileFields: Record<string, string> | null }>;
          }>;
        };
      };
    };
    const patrolState = afterBatch3.work.characters.formal[0]!.sceneLooks.find(
      (s) => s.label === '夜巡制式装',
    )!;

    // Batch 4: update patrol look partially by stateId and add look 3
    invoke('save_creative_work', {
      operationId: randomUUID(),
      target: { kind: 'existing', storyId: batch1.storyId, expectedRevision: afterBatch3.revision },
      patches: {
        characterPatches: [
          {
            op: 'upsert',
            characterId: charId,
            stage: 'formal_archive',
            name: '顾衡',
            profileFields: { weaknesses: '过度自责' },
            sceneLooks: [
              {
                stateId: patrolState.stateId,
                lookKey: 'patrol',
                label: '夜巡制式装',
                profileFields: { accessories: '铜制哨子' },
                boundSceneRefs: [],
              },
              {
                lookKey: 'injured',
                label: '负伤急救态',
                visualPromptZh: '左肩缠白纱布',
                continuityState: { dayIndex: 3, weatherState: '雨', damageState: '衣袖撕裂', injuryState: '左肩擦伤' },
                boundSceneRefs: [],
              },
            ],
          },
        ],
      },
    });

    const finalFull = invoke('get_creative_work', {
      storyId: batch1.storyId,
      characterDetail: 'full',
    }) as unknown as {
      revision: number;
      work: {
        characters: {
          formal: Array<{
            behaviorHabits: string | null;
            profileFields: Record<string, string>;
            sceneLooks: Array<{ stateId: string; label: string; profileFields: Record<string, string> | null; wardrobe: { visualPromptZh: string | null } | null }>;
          }>;
        };
      };
    };
    const finalHero = finalFull.work.characters.formal[0]!;
    expect(finalHero.profileFields).toMatchObject({
      face: '剑眉星目',
      strengths: '冷静果断',
      weaknesses: '过度自责',
      signatureActions: '轻叩腰带：对峙前，右手食指轻叩两下武装带扣。',
    });
    expect(finalHero.behaviorHabits).toContain('轻叩腰带：对峙前，右手食指轻叩两下武装带扣。');
    const updatedPatrol = finalHero.sceneLooks.find((s) => s.stateId === patrolState.stateId)!;
    expect(updatedPatrol.profileFields).toMatchObject({
      topWear: '藏青夜巡大衣',
      shoes: '黑皮短靴',
      accessories: '铜制哨子',
    });
    expect(updatedPatrol.wardrobe?.visualPromptZh).toBe('藏青夜巡服配反光肩章');
    expect(finalHero.sceneLooks.map((s) => s.label)).toEqual(
      expect.arrayContaining(['夜巡制式装', '便衣微服', '负伤急救态']),
    );

    // Precise validation error locator
    expect(() =>
      invoke('save_creative_work', {
        operationId: randomUUID(),
        target: { kind: 'existing', storyId: batch1.storyId, expectedRevision: finalFull.revision },
        patches: {
          characterPatches: [
            {
              op: 'upsert',
              characterId: charId,
              stage: 'formal_archive',
              name: '顾衡',
              characterBehaviors: [
                {
                  behaviorKey: 'too_long',
                  displayName: '这是一个绝对超过二十四个汉字长度限制的特征行为显示名称',
                  kind: 'HABIT_ACTION',
                  triggerContext: '对峙',
                  visualAction: '抬手示意',
                  applicableLookKeys: [],
                },
              ],
            },
          ],
        },
      }),
    ).toThrow(/characterPatches\[0\]\.characterBehaviors\[0\]\.displayName.*顾衡.*24/);
  });
});
