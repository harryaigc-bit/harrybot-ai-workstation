import { beforeEach, describe, expect, it } from 'vitest';

import { AssetReferenceService, AssetRepository, AssetVersionRepository } from '@hairuibo/asset-core';
import { CharacterRelationService, CharacterService } from '@hairuibo/character-core';
import { WorkEntryService, WorkLinkService } from '@hairuibo/portfolio-production';
import { ScriptService } from '@hairuibo/screenplay-engine';
import { characterBehaviors, characterLookNotes, characterLookScenes, creativeMcpPatchesSchema, type CreativeReplyPatches } from '@hairuibo/shared-types';
import { OutlineService, StoryProfileService, StoryService, WritingNoteService, WritingWorldService } from '@hairuibo/story-engine';
import { useWorkspaceFixture } from '../../../../../packages/prompt-workspace/src/testing/workspace-fixture';
import { renderDouyinSubmission } from '../ipc/douyin-screenplay-export';
import { EXCHANGE_SEGMENT_NOTE_PREFIX } from '../../shared/gemini-exchange';
import { applyExchangePatches } from './apply-patches';

const fixture = useWorkspaceFixture();
const scene = {
  op: 'upsert', sceneId: null, tempSceneKey: 'temp_scene_ep01_s01',
  parentContainerRef: 'temp_ep01', sceneCode: '1-1', title: '渡口',
  timeOfDay: '夜', intExt: '外', location: '河岸渡口', summary: '船夫点灯。',
  purpose: '让客人看到灯光。', beats: ['点火', '举灯'],
} as const;

describe('transactional Gemini reply application', () => {
  let workId: string;
  let projectId: string;
  beforeEach(() => {
    projectId = fixture.projectId;
    workId = new WorkLinkService(fixture.db).createWithCategory(projectId, '渡口', 'SHORT_DRAMA').storyId;
  });

  it('writes preset roles, identity, faction, traits and a readable behavior name into their own fields', () => {
    const patches = creativeMcpPatchesSchema.parse({ characterPatches: [{
      op: 'upsert', characterId: null, stage: 'formal_archive', name: '船夫',
      roleLabel: '核心', identity: '摆渡人', subtitleTag: '暴雨夜的摆渡人',
      group: '渡口守夜人', traits: ['寡言', '守信'],
      characterBehaviors: [{
        behaviorKey: 'ferryman-habit-lantern', displayName: '掌心护灯', kind: 'HABIT_ACTION',
        triggerContext: '风从河口吹来时', visualAction: '以掌心遮护灯火。', applicableLookKeys: [],
      }],
    }] });
    applyExchangePatches(fixture.db, projectId, workId, patches);
    const characters = new CharacterService(fixture.db);
    const character = characters.listCharacters(projectId).find((entry) => entry.name === '船夫')!;
    expect(character).toMatchObject({
      roleLabel: '核心', identity: '摆渡人', tagMeta: { tier: 'LEAD', group: '渡口守夜人', traits: ['寡言', '守信'] },
    });
    expect(characterBehaviors(characters.getState(projectId, character.defaultStateId).metadata)).toMatchObject([
      { id: 'ferryman-habit-lantern', name: '掌心护灯', kind: 'HABIT_ACTION' },
    ]);
  });

  it('persists all the basic profile form fields and preserves unspecified fields on updates', () => {
    const profileFields = {
      gender: '女', identity: '译员', height: '168 cm', bodyType: '匀称', skinTone: '暖肤', hairStyle: '短发',
      hairColor: '墨黑', face: '长脸', features: '窄眉', bodyTraits: '左腕旧疤', topWear: '工作外套',
      bottomWear: '工装裤', shoes: '跑鞋', accessories: '银戒', props: '译稿', strengths: '沉着',
      weaknesses: '犹豫', fears: '被出卖', desires: '归家', motives: '照顾妹妹', speechPace: '平缓',
      catchphrase: '给我一分钟', voiceTimbre: '清亮', emotionActions: '抿嘴', signatureActions: '敲门框',
    };
    const patch = { op: 'upsert', characterId: null, stage: 'formal_archive', name: '译员',
      roleLabel: '核心', age: '28', personality: '镇定', speechStyle: '简练', biography: '年轻的译员。',
      background: '学成后回到港口。', behaviorHabits: '先听完一整句。', profileFields };
    const save = (value: object) =>
      applyExchangePatches(fixture.db, projectId, workId, creativeMcpPatchesSchema.parse({ characterPatches: [value] }));
    save(patch);
    const service = new CharacterService(fixture.db);
    const actor = service.listCharacters(projectId).find(({ name }) => name === '译员')!;
    expect(actor.roleLabel).toBe('核心');
    const read = () => service.getState(projectId, actor.defaultStateId);
    expect(read()).toMatchObject({
      ageLabel: '28', corePersonalityOverride: '镇定', baseSpeechStyleOverride: '简练',
      coreBiographyOverride: '年轻的译员。', backgroundStoryOverride: '学成后回到港口。',
      baseBehaviorHabitsOverride: '先听完一整句。', profileFields,
    });
    save({ op: 'upsert', characterId: actor.id, stage: 'formal_archive', name: actor.name,
      profileFields: { face: '清瘦', identity: '译者' }, gender: '女', identity: '联络人', background: '改派到市区。',
      voiceProfile: { timbre: '低沉', pace: '轻缓', habitualTone: '冷静' } });
    expect(read().profileFields).toMatchObject({
      ...profileFields, face: '清瘦', identity: '联络人', voiceTimbre: '低沉', speechPace: '轻缓',
    });
    expect(read().coreBiographyOverride).toBe('年轻的译员。');
    expect(creativeMcpPatchesSchema.safeParse({ characterPatches: [{ ...patch, profileFields: { eyeCode: 'x' } }] }).success).toBe(false);
  });

  it('backfills the default look using partial modern and legacy look fields without overwriting saved fields', () => {
    const person = { op: 'upsert', characterId: null, stage: 'formal_archive', name: '邮差' };
    const save = (value: object) =>
      applyExchangePatches(fixture.db, projectId, workId, creativeMcpPatchesSchema.parse({ characterPatches: [value] }));
    const look = {
      lookKey: 'fall-look', label: '晚秋巡街', visualPromptZh: '袖口微湿，戴旧毛帽',
      continuityState: { dayIndex: 1, weatherState: '雨', damageState: '无', injuryState: '无' },
      boundSceneRefs: [],
    };
    save({ ...person, sceneLooks: [{ ...look, profileFields: {
      height: '170 cm', bodyType: '清瘦', body: '旧值', hairstyle: '旧式卷发', props: '油灯', carriedItems: '旧值',
      topWear: '毛呢风衣', features: '剑眉', skinTone: '冷白', hairColor: '黑', bodyTraits: '手背疤',
    } }] });
    const service = new CharacterService(fixture.db);
    const actor = service.listCharacters(projectId).find(({ name }) => name === person.name)!;
    const read = () => service.getState(projectId, actor.defaultStateId);
    expect(read().profileFields).toMatchObject({ height: '170 cm', bodyType: '清瘦', hairStyle: '旧式卷发',
      props: '油灯', topWear: '毛呢风衣', features: '剑眉', skinTone: '冷白', hairColor: '黑', bodyTraits: '手背疤' });
    expect(characterLookNotes(read().metadata)).toContain('袖口微湿，戴旧毛帽');
    service.updateState(projectId, actor.defaultStateId, { profileFields: { topWear: '作者选定的上衣' } });
    const originalNote = characterLookNotes(read().metadata);
    save({ ...person, characterId: actor.id, sceneLooks: [{ ...look, visualPromptZh: '换了帽子',
      profileFields: { topWear: '新衣', shoes: '布鞋' } }] });
    expect(read().profileFields).toMatchObject({ topWear: '作者选定的上衣', shoes: '布鞋', props: '油灯' });
    expect(characterLookNotes(read().metadata)).toBe(originalNote);
  });

  it('reads old subtitle and behavior fields without exposing them as the role label or machine name', () => {
    applyExchangePatches(fixture.db, projectId, workId, { characterPatches: [{
      op: 'upsert', characterId: null, stage: 'formal_archive', name: '船夫',
      subtitleTag: '老渡口摆渡人',
      characterBehaviors: [{
        behaviorKey: 'ferryman-expr-listening', triggerContext: '听见远处脚步',
        visualAction: '微偏头屏息听声。', applicableLookKeys: [],
      }],
    }] });
    const characters = new CharacterService(fixture.db);
    const character = characters.listCharacters(projectId).find((entry) => entry.name === '船夫')!;
    expect(character).toMatchObject({ roleLabel: null, identity: '老渡口摆渡人' });
    expect(characterBehaviors(characters.getState(projectId, character.defaultStateId).metadata)).toMatchObject([
      { id: 'ferryman-expr-listening', name: '微偏头屏息听声', kind: 'MICRO_EXPRESSION' },
    ]);
  });

  it('fills empty basic behavior fields from formal behaviors and preserves explicit or existing text', () => {
    const patch = {
      op: 'upsert', characterId: null, stage: 'formal_archive', name: '抄表员',
      characterBehaviors: [
        { behaviorKey: 'expr-1', displayName: '皱眉', kind: 'MICRO_EXPRESSION',
          triggerContext: '听到报警', visualAction: '两眉靠拢。', applicableLookKeys: [] },
        { behaviorKey: 'habit-1', displayName: '敲门框', kind: 'HABIT_ACTION',
          triggerContext: '进屋前', visualAction: '用指节轻敲门框。', applicableLookKeys: [] },
        { behaviorKey: 'seq-1', displayName: '放下怀表', kind: 'SIGNATURE_SEQUENCE',
          triggerContext: '准备核对时', visualAction: '把怀表摊在桌面。', applicableLookKeys: [] },
      ],
    };
    const save = (input: object) => applyExchangePatches(fixture.db, projectId, workId,
      creativeMcpPatchesSchema.parse({ characterPatches: [input] }));
    save(patch);
    const service = new CharacterService(fixture.db);
    const actor = service.listCharacters(projectId).find(({ name }) => name === '抄表员')!;
    const read = () => service.getState(projectId, actor.defaultStateId);
    expect(read().baseBehaviorHabitsOverride).toBe('皱眉：听到报警，两眉靠拢；敲门框：进屋前，用指节轻敲门框；放下怀表：准备核对时，把怀表摊在桌面。');
    expect(read().profileFields).toMatchObject({
      emotionActions: '皱眉：听到报警，两眉靠拢。',
      signatureActions: '敲门框：进屋前，用指节轻敲门框；放下怀表：准备核对时，把怀表摊在桌面。',
    });
    service.updateState(projectId, actor.defaultStateId, {
      baseBehaviorHabitsOverride: '作者手写习惯', profileFields: { emotionActions: '作者手写情绪', signatureActions: null },
    });
    save({ ...patch, characterId: actor.id, profileFields: { signatureActions: '回执明确给出' } });
    expect(read().baseBehaviorHabitsOverride).toBe('作者手写习惯');
    expect(read().profileFields).toMatchObject({ emotionActions: '作者手写情绪', signatureActions: '回执明确给出' });
    save({ ...patch, characterId: actor.id, behaviorHabits: '回执明确给出的习惯' });
    expect(read().baseBehaviorHabitsOverride).toBe('回执明确给出的习惯');
    service.updateState(projectId, actor.defaultStateId, {
      baseBehaviorHabitsOverride: null, profileFields: { emotionActions: null },
    });
    save({ ...patch, characterId: actor.id, characterBehaviors: [{
      ...patch.characterBehaviors[0], visualAction: '反复核对'.repeat(200),
    }] });
    expect(read().baseBehaviorHabitsOverride).toHaveLength(600);
    expect(read().profileFields?.['emotionActions']).toHaveLength(500);
  });

  it('applies a legacy wardrobe UUID to the actual scene without putting it into the screenplay', () => {
    const characters = new CharacterService(fixture.db);
    applyExchangePatches(fixture.db, projectId, workId, { characterPatches: [{
      op: 'upsert', characterId: null, stage: 'formal_archive', name: '船夫',
    }] });
    const boatman = characters.listCharacters(projectId).find((entry) => entry.name === '船夫')!;
    const raincoat = characters.createState({ projectId, characterId: boatman.id, name: '雨夜灰衣' });
    const saved = applyExchangePatches(fixture.db, projectId, workId, {
      outlinePatch: {
        containers: [{ op: 'upsert', containerType: 'EPISODE', containerId: null, tempContainerKey: 'temp_ep01', index: 1, title: '第一集' }],
        scenes: [{ ...scene, beats: [...scene.beats] }],
      },
      screenplayPatches: [{
        op: 'upsert', sceneId: null, tempSceneKey: scene.tempSceneKey, slugline: '1-1河岸渡口夜外',
        castList: ['船夫', '旅人'], rawFormattedText: '△船夫撑伞走近船头。',
        wardrobeBindings: ['船夫:' + raincoat.id],
      }],
    });
    const scripts = new ScriptService(fixture.db);
    const script = scripts.listDocumentsByStory(projectId, workId)[0]!;
    const blocks = scripts.listBlocks(script.id);
    expect(saved.unboundCast).toEqual([{ sceneId: blocks[0]!.sceneId, names: ['旅人'] }]);
    expect(blocks.some((block) => block.text.includes(raincoat.id))).toBe(false);
    expect(characterLookScenes(characters.getState(projectId, raincoat.id).metadata)).toEqual([
      { scriptId: script.id, headingBlockId: blocks[0]!.id },
    ]);
    expect(new WritingNoteService(fixture.db).list(projectId, workId)).toEqual(expect.arrayContaining([
      expect.objectContaining({ title: '服装绑定：船夫 · 雨夜灰衣', body: '船夫 · 雨夜灰衣' }),
    ]));
    expect(() => applyExchangePatches(fixture.db, projectId, workId, {
      screenplayPatches: [{
        op: 'upsert', sceneId: blocks[0]!.sceneId, slugline: '1-1河岸渡口夜外',
        castList: ['船夫', '旅人'], rawFormattedText: '△旅人举灯。',
        wardrobeBindings: ['旅人:' + raincoat.id],
      }],
    })).toThrow('找不到此场的造型绑定对象：旅人');
    expect(scripts.listBlocks(script.id).map(({ text }) => text)).toEqual(blocks.map(({ text }) => text));
  });

  it('binds a temporary scene, separates character stages and keeps the public submission clean', () => {
    const all: CreativeReplyPatches = {
      briefPatch: { synopsis: '船夫举灯。', coreTheme: '等待' },
      worldBiblePatch: { spacetimeBackground: '雨夜', continuityHardRules: ['灯火不能受潮'] },
      outlinePatch: {
        containers: [{ op: 'upsert', containerType: 'EPISODE', containerId: null, tempContainerKey: 'temp_ep01', index: 1, title: '第一集' }],
        scenes: [{ ...scene, beats: [...scene.beats] }],
      },
      screenplayPatches: [{
        op: 'upsert', sceneId: null, tempSceneKey: scene.tempSceneKey, episodeHeader: '第一集',
        slugline: '1-1河岸渡口夜外', castList: ['船夫'],
        rawFormattedText: '第一集\n1-1河岸渡口夜外\n出场人物：船夫\n△船夫举起油灯。\n船夫（警惕）：有人吗？\n（本集完）',
        sceneRequirements: ['渡口陈设'], propRequirements: ['旧油灯'], isEpisodeEnd: true,
      }],
      characterPatches: [
        { op: 'upsert', characterId: null, stage: 'draft', name: '客人', personality: '沉默' },
        {
          op: 'upsert', characterId: null, stage: 'formal_archive', name: '船夫', identity: '摆渡人',
          sceneLooks: [{
            lookKey: 'rain-look', label: '雨衣', visualPromptZh: '灰布雨衣',
            continuityState: { dayIndex: 1, weatherState: '雨', damageState: '无', injuryState: '无' },
            boundSceneRefs: [scene.tempSceneKey],
          }],
        },
      ],
      segmentAndPromptPatches: [{
        sceneRef: scene.tempSceneKey, segmentIndex: 1, durationSec: 6, generationMode: 't2v',
        targetVideoModel: 'veo_3_1', referenceBindings: { sceneAndPropsFirst: [], charactersAndLooksSecond: [] },
        finalCompiledPromptZh: '近景跟拍油灯。',
      }],
    };

    const result = applyExchangePatches(fixture.db, projectId, workId, all);
    const sceneId = result.scenes[scene.tempSceneKey];
    expect(result).toMatchObject({ saved: true, pendingSegments: 1 });
    expect(sceneId).toMatch(/^[\da-f-]{36}$/u);
    const scripts = new ScriptService(fixture.db);
    const original = scripts.listDocumentsByStory(projectId, workId)[0]!;
    const blocks = scripts.listBlocks(original.id);
    expect(scripts.listVersions(original.id, projectId)).toEqual([
      expect.objectContaining({ id: original.currentVersionId, label: 'Gemini 创作回执' }),
    ]);
    expect(blocks.filter((row) => row.type === 'SCENE_HEADING')).toHaveLength(1);
    expect(blocks.every((row) => row.sceneId === sceneId)).toBe(true);

    const characters = new CharacterService(fixture.db);
    const [official] = characters.listCharacters(projectId);
    expect(characters.listCharacters(projectId).map((row) => row.name)).toEqual(['船夫']);
    const looks = characters.listStates(projectId, official!.id).find((row) => row.name === '雨衣')!;
    expect(characterLookScenes(looks.metadata)).toEqual([{ scriptId: original.id, headingBlockId: blocks[0]!.id }]);
    const notes = new WritingNoteService(fixture.db).list(projectId, workId);
    expect(notes).toEqual(expect.arrayContaining([
      expect.objectContaining({ title: '人物设定：客人', anchorType: 'STORY' }),
      expect.objectContaining({ title: '道具需求：旧油灯', anchorId: sceneId }),
      expect.objectContaining({ title: EXCHANGE_SEGMENT_NOTE_PREFIX + '1', anchorId: sceneId }),
    ]));
    expect(new WritingWorldService(fixture.db).list(projectId, workId).map((row) => row.title))
      .toEqual(expect.arrayContaining(['时空背景', '连续性约束']));
    const outline = new OutlineService(fixture.db).generateOutlineTree(workId, projectId);
    const publicScript = renderDouyinSubmission(blocks, outline);
    expect(publicScript).toContain('船夫（警惕）：有人吗？');
    expect(publicScript).not.toMatch(/temp_scene|道具需求|舞台陈设/u);

    applyExchangePatches(fixture.db, projectId, workId, {
      screenplayPatches: [{
        op: 'upsert', sceneId: null, tempSceneKey: scene.tempSceneKey,
        slugline: '1-1河岸渡口夜外', castList: ['船夫'], rawFormattedText: '△船夫把油灯移到岸边。',
      }],
    }, null, result.scenes);
    const updated = scripts.listBlocks(original.id);
    expect(updated[0]?.id).toBe(blocks[0]?.id);
    expect(updated.some((block) => block.text.includes('移到岸边'))).toBe(true);
    expect(updated.every((block) => block.sceneId === sceneId)).toBe(true);
    expect(scripts.listVersions(original.id, projectId)).toEqual(expect.arrayContaining([
      expect.objectContaining({ reason: 'BEFORE_AI_EDIT' }),
      expect.objectContaining({ versionNumber: 3, label: 'Gemini 创作回执' }),
    ]));
  });

  it('rolls back the work, outline and notes when the selected screenplay references a missing scene', () => {
    expect(() => applyExchangePatches(fixture.db, projectId, workId, {
      briefPatch: { title: '新标题', synopsis: '不能保存' },
      characterPatches: [{ op: 'upsert', characterId: null, name: '客人', stage: 'draft' }],
      outlinePatch: {
        containers: [{ op: 'upsert', containerType: 'EPISODE', containerId: null, tempContainerKey: 'temp_ep01', index: 1, title: '第一集' }],
        scenes: [{ ...scene, beats: [...scene.beats] }],
      },
      screenplayPatches: [{
        op: 'upsert', sceneId: null, tempSceneKey: 'temp_scene_missing',
        slugline: '1-1河岸渡口夜外', castList: [], rawFormattedText: '△船夫举灯。',
      }],
    })).toThrow(/分场不存在/);
    expect(new WorkLinkService(fixture.db).get(projectId, workId).title).toBe('渡口');
    expect(new StoryService(fixture.db).getStorySnapshot(workId, projectId).acts).toEqual([]);
    expect(new WritingNoteService(fixture.db).list(projectId, workId)).toEqual([]);
    expect(new ScriptService(fixture.db).listDocumentsByStory(projectId, workId)).toEqual([]);
  });

  it('writes SOP asset cards, cast continuity, look slots and role timeline into their native stores', () => {
    const assets = new AssetRepository(fixture.db);
    const picture = assets.create({
      projectId, type: 'IMAGE', name: '旧油灯参考图', mimeType: 'image/png',
      storagePath: 'assets/oil.png', sizeBytes: 9, hashSha256: 'a'.repeat(64),
    });
    const version = new AssetVersionRepository(fixture.db).createInitial(picture, 'IMPORT');
    assets.update(picture.id, { currentVersionId: version.id });
    const { scenes } = applyExchangePatches(fixture.db, projectId, workId, {
      outlinePatch: {
        containers: [{ op: 'upsert', containerType: 'EPISODE', containerId: null, tempContainerKey: 'temp_ep01', index: 1, title: '第一集' }],
        scenes: [{ ...scene, beats: [...scene.beats], spatialAnchor: { sceneDbId: 8, north: '进门', south: '水岸', east: '灯', west: '渡船' } }],
      },
      characterPatches: [
        { op: 'upsert', characterId: null, stage: 'formal_archive', name: '客人' },
        {
          op: 'upsert', characterId: null, stage: 'formal_archive', name: '船夫', identity: '摆渡人',
          relationships: [{ targetName: '客人', relation: '旧识' }],
          voiceProfile: { timbre: '低沉', pace: '慢', habitualTone: '低声克制', catchphrase: '走水路。' },
          sceneLooks: [{
            lookKey: 'rain-look', label: '湿衣', visualPromptZh: '深蓝湿布',
            profileFields: {
              face: '方脸', body: '宽肩', hairstyle: '短发', topWear: '蓑衣', bottomWear: '棉裤',
              shoes: '布鞋', accessories: '斗笠', carriedItems: '手提油灯', appearanceNotes: '袖口滴水',
            },
            continuityState: {
              dayIndex: 1, weatherState: '雨', generalState: '淋雨后', damageState: '衣服湿', injuryState: '无伤',
            },
            boundSceneRefs: [scene.tempSceneKey],
          }],
          timelineEvents: [{
            eventKey: 'rain', eventType: 'LIFE_EVENT', title: '雨中遇客', storyTimeLabel: '第1天',
            resultingLookKey: 'rain-look', sceneRef: scene.tempSceneKey,
          }],
        },
      ],
      screenplayPatches: [{
        op: 'upsert', sceneId: null, tempSceneKey: scene.tempSceneKey, episodeHeader: '第一集',
        slugline: '1-1河岸渡口夜外', castList: ['船夫', '客人'],
        workstationFormattedText: '场景需求：渡口\n道具需求：旧油灯\n服装绑定：船夫湿衣\n第一集\n1-1河岸渡口夜外\n出场人物：船夫，客人\n△两人靠近渡船。\n（本集完）',
        rawFormattedText: '△两人靠近渡船。',
      }],
      assetPlanPatches: {
        scenes: [{
          assetKey: 'dock', name: '渡口', status: 'new', sceneDbId: 8, boundSceneRefs: [scene.tempSceneKey],
          spatialDesign: {
            doorWindowOrientation: '灯口朝东', keyLightPosition: '渡船右侧',
            landmarkProps: ['旧油灯'], colorAndMaterial: '暗色木材',
          },
        }],
        props: [{
          assetKey: 'lamp', name: '旧油灯', status: 'reuse', existingAssetId: picture.id,
          holderCharacterName: '船夫', styleAndEra: '民国', material: '黄铜', scaleProportion: '20 厘米', physicalState: '表面潮湿',
          boundSceneRefs: [scene.tempSceneKey],
        }],
      },
    });
    const sceneId = scenes[scene.tempSceneKey]!;
    const entries = new WorkEntryService(fixture.db);
    expect(entries.list({ projectId, workId, libraryKey: 'SCENE' }).entries).toEqual([
      expect.objectContaining({ name: '渡口', fields: expect.objectContaining({ keyLightPosition: '渡船右侧', planStatus: 'new' }) }),
    ]);
    const [prop] = entries.list({ projectId, workId, libraryKey: 'PROP' }).entries;
    expect(prop?.fields).toMatchObject({ material: '黄铜', physicalState: '表面潮湿', planStatus: 'reuse' });
    expect(JSON.parse(prop!.fields['boundSceneRefs']!)).toEqual([sceneId]);
    const references = new AssetReferenceService(fixture.db);
    expect(references.list(projectId, undefined, 'WORK_ENTRY', prop!.id).references[0]?.assetId).toBe(picture.id);
    const stories = new StoryService(fixture.db);
    expect(stories.listSceneAssets(projectId, sceneId, references).references[0]?.assetId).toBe(picture.id);
    expect(stories.listSceneCharacterReferences({ projectId, sceneId }).records).toHaveLength(2);
    expect(JSON.parse(stories.getScene(sceneId, projectId).metadata!)['spatialAnchor']['east']).toBe('灯');

    const characters = new CharacterService(fixture.db);
    const shipman = characters.listCharacters(projectId).find((row) => row.name === '船夫')!;
    const wet = characters.listStates(projectId, shipman.id).find((look) => look.name === '湿衣')!;
    const profile = characters.getEffectiveProfile(projectId, shipman.id, wet.id);
    expect(profile.profileFields).toMatchObject({ face: '方脸', bodyType: '宽肩', hairStyle: '短发', props: '手提油灯' });
    expect(profile.appearanceNotes).toContain('整体状态：淋雨后');
    expect(characters.getEffectiveProfile(projectId, shipman.id).baseVoiceReference).toBe('低声克制');
    const [event] = characters.listTimelineEvents(projectId, { characterId: shipman.id });
    expect(event?.title).toBe('雨中遇客');
    expect(characters.getTimelineParticipantRepository().findByEventId(event!.id)[0]?.resultingStateId).toBe(wet.id);
    expect(new CharacterRelationService(fixture.db).listForProject(projectId)).toEqual([
      expect.objectContaining({ fromName: '船夫', toName: '客人', label: '旧识' }),
    ]);
    const scripts = new ScriptService(fixture.db);
    const blocks = scripts.listBlocks(scripts.listDocumentsByStory(projectId, workId)[0]!.id);
    expect(blocks).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: 'NOTE', sceneId, text: '场景需求：渡口' }),
      expect.objectContaining({ type: 'NOTE', sceneId, text: '道具需求：旧油灯' }),
      expect.objectContaining({ type: 'NOTE', sceneId, text: '服装绑定：船夫湿衣' }),
    ]));
    expect(renderDouyinSubmission(blocks, new OutlineService(fixture.db).generateOutlineTree(workId, projectId)))
      .not.toMatch(/场景需求|道具需求|服装绑定/u);

    const [firstAct] = stories.getStorySnapshot(workId, projectId).acts;
    const secondScene = stories.createScene({
      projectId, sequenceId: firstAct!.sequences[0]!.sequence.id, title: '来客折返', sortOrder: 1,
    });
    const dockPlan = {
      assetKey: 'dock', name: '渡口', status: 'new' as const, sceneDbId: 8, boundSceneRefs: [secondScene.id],
      spatialDesign: {
        doorWindowOrientation: '灯口朝东', keyLightPosition: '渡船右侧',
        landmarkProps: ['旧油灯'], colorAndMaterial: '暗色木材',
      },
    };
    const scoped = { preserveExistingAssetSceneLinks: true };
    expect(() => applyExchangePatches(fixture.db, projectId, workId, {
      assetPlanPatches: { scenes: [{ ...dockPlan, spatialDesign: { ...dockPlan.spatialDesign, keyLightPosition: '左侧' } }] },
    }, null, {}, scoped)).toThrow('范围外的场次');
    applyExchangePatches(fixture.db, projectId, workId, { assetPlanPatches: { scenes: [dockPlan] } }, null, {}, scoped);
    const [dock] = entries.list({ projectId, workId, libraryKey: 'SCENE' }).entries;
    expect(JSON.parse(dock!.fields['boundSceneRefs']!)).toEqual([sceneId, secondScene.id]);
    expect(new WritingNoteService(fixture.db).list(projectId, workId)
      .filter((note) => note.title === '视觉资产设计：' + dock!.id).map((note) => note.anchorId)).toEqual([sceneId, secondScene.id]);
  });

  it('updates and trims existing scene beats, preserves omitted catchphrase, and strips previous look scene bindings on reassignment', () => {
    const stories = new StoryService(fixture.db);
    const created = applyExchangePatches(fixture.db, projectId, workId, {
      outlinePatch: {
        containers: [{ op: 'upsert', containerType: 'EPISODE', containerId: null, tempContainerKey: 'ep1', index: 1, title: '第一集' }],
        scenes: [{ ...scene, tempSceneKey: 's1', parentContainerRef: 'ep1', beats: ['旧节拍1', '旧节拍2', '旧节拍3'] }],
      },
      screenplayPatches: [{
        op: 'upsert', sceneId: null, tempSceneKey: 's1', slugline: '1-1河岸渡口夜外', castList: ['船夫'], rawFormattedText: '△船夫点灯。',
      }],
      characterPatches: [{
        op: 'upsert', characterId: null, stage: 'formal_archive', name: '船夫',
        voiceProfile: { timbre: '低沉', pace: '慢', habitualTone: '冷淡', catchphrase: '莫回头。' },
        sceneLooks: [
          { lookKey: 'look-a', label: '蓑衣', visualPromptZh: '蓑衣', continuityState: { dayIndex: 1, weatherState: '雨', damageState: '无', injuryState: '无' }, boundSceneRefs: ['s1'] },
          { lookKey: 'look-b', label: '短褐', visualPromptZh: '短褐', continuityState: { dayIndex: 1, weatherState: '晴', damageState: '无', injuryState: '无' }, boundSceneRefs: [] },
        ],
      }],
    });
    const sceneId = created.scenes['s1']!;
    const characters = new CharacterService(fixture.db);
    const shipman = characters.listCharacters(projectId).find((row) => row.name === '船夫')!;
    const [act] = stories.getStorySnapshot(workId, projectId).acts;

    applyExchangePatches(fixture.db, projectId, workId, {
      outlinePatch: {
        containers: [{ op: 'upsert', containerType: 'EPISODE', containerId: act!.act.id, index: 1, title: '第一集' }],
        scenes: [{
          op: 'upsert', sceneId, parentContainerRef: act!.act.id, sceneCode: '1-1', title: '渡口',
          timeOfDay: '夜', intExt: '外', location: '河岸渡口', summary: '船夫点灯。', purpose: '新目的',
          beats: ['新节拍1'],
        }],
      },
      characterPatches: [{
        op: 'upsert', characterId: shipman.id, stage: 'formal_archive', name: '船夫',
        voiceProfile: { timbre: '低沉', pace: '中', habitualTone: '果断' },
        sceneLooks: [
          { lookKey: 'look-b', label: '短褐', visualPromptZh: '短褐', continuityState: { dayIndex: 1, weatherState: '晴', damageState: '无', injuryState: '无' }, boundSceneRefs: [sceneId] },
        ],
      }],
    });

    const updatedBeats = stories.listBeats(sceneId).records;
    expect(updatedBeats.map((b) => b.content)).toEqual(['新节拍1']);
    const beatTitles = new StoryProfileService(fixture.db).listBeatTitles(projectId, sceneId);
    expect(beatTitles.map((b) => b.title)).toEqual(['新节拍1']);
    expect(characters.getEffectiveProfile(projectId, shipman.id).profileFields?.['catchphrase']).toBe('莫回头。');
    const states = characters.listStates(projectId, shipman.id);
    const lookA = states.find((s) => s.name === '蓑衣')!;
    const lookB = states.find((s) => s.name === '短褐')!;
    const rawMetaA = JSON.parse(lookA.metadata!) as { geminiExchangeLook?: { boundSceneRefs?: string[] } };
    expect(rawMetaA.geminiExchangeLook?.boundSceneRefs ?? []).toEqual([]);
    const rawMetaB = JSON.parse(lookB.metadata!) as { geminiExchangeLook?: { boundSceneRefs?: string[] } };
    expect(rawMetaB.geminiExchangeLook?.boundSceneRefs).toEqual([sceneId]);
  });
});
