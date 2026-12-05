import { beforeEach, describe, expect, it } from 'vitest';
import { WorkLinkService } from '@hairuibo/portfolio-production';
import { StoryService } from '@hairuibo/story-engine';
import { ScriptService } from '@hairuibo/screenplay-engine';
import { useWorkspaceFixture } from '../../../../../packages/prompt-workspace/src/testing/workspace-fixture';
import { allowsNewResumeCharacters, assertResumePatchScope, resolveExchangeResume } from './exchange-resume';
import { readExchangeSnapshot } from './export-creative-pack';
import { readBreakpointCursor } from './sop-evidence';

describe('assistant resolves a work and the saved screenplay breakpoint', () => {
  const fixture = useWorkspaceFixture();
  let storyId: string;
  let otherStoryId: string;
  let firstScene: string;
  let secondScene: string;
  let secondAct: string;
  beforeEach(() => {
    const { db, projectId } = fixture;
    const works = new WorkLinkService(db);
    storyId = works.createWithCategory(projectId, '雾港失铃', 'SHORT_DRAMA').storyId;
    otherStoryId = works.createWithCategory(projectId, '另一部剧', 'MOVIE').storyId;
    const story = new StoryService(db);
    const scenes = ['第一集', '第二集'].map((title, index) => {
      const act = story.createAct({ projectId, storyId, title, sortOrder: index });
      if (index === 1) secondAct = act.id;
      const sequence = story.createSequence({ projectId, actId: act.id, title: '序列' });
      return story.createScene({ projectId, sequenceId: sequence.id, title: index === 0 ? '渡口失铃' : '候船棚探听' }).id;
    });
    [firstScene, secondScene] = [scenes[0]!, scenes[1]!];
    const scripts = new ScriptService(db);
    const doc = scripts.createDocument({ projectId, storyId, documentType: 'MAIN', title: '雾港失铃' });
    scripts.addBlock(projectId, { documentId: doc.id, sceneId: firstScene, type: 'SCENE_HEADING', index: 0, text: '1-1渡口夜外' });
    scripts.addBlock(projectId, { documentId: doc.id, type: 'ACTION', index: 1, text: '△摆渡人举灯。' });
    scripts.addBlock(projectId, { documentId: doc.id, sceneId: secondScene, type: 'SCENE_HEADING', index: 2, text: '2-1候船棚夜内' });
  });

  it('honors the named work and treats the next heading without body as unwritten', () => {
    const { db, projectId } = fixture;
    const result = resolveExchangeResume(db, {
      projectId, currentStoryId: otherStoryId, request: '把《雾港失铃》导出续写包，从第一集末尾续写第二集。',
    });
    expect(result.storyId).toBe(storyId);
    expect(result.resumeContext).toEqual({
      checkpointSceneId: firstScene, checkpointLabel: '第一集 · 第一场 · 渡口失铃', targetLabel: '第二集',
    });
    expect(result.task.targetScope.episodeNumbers).toEqual([2]);
    expect(result.task.userPrompt).toContain('保留人物关系');
    expect(readBreakpointCursor(db, projectId, storyId, result.resumeContext).lastCompletedPointer)
      .toMatchObject({ sceneId: firstScene, sceneCode: '1-1' });
  });

  it('can select the exact scene and rejects a named work or checkpoint that is missing', () => {
    const { db, projectId } = fixture;
    const result = resolveExchangeResume(db, { projectId, request: '为雾港失铃导出续写包，续写第2集第1场。' });
    expect(result.task.targetScope.sceneIds).toEqual([secondScene]);
    expect(() => resolveExchangeResume(db, { projectId, currentStoryId: storyId, request: '导出《无此作品》的续写包' }))
      .toThrow('找不到指定作品');
    expect(() => resolveExchangeResume(db, { projectId, request: '导出《雾港失铃》，从第二集末尾续写第三集。' }))
      .toThrow('还没有已绑定正文');
  });

  it('fills the earliest gap on the active work even if a later scene already has a body', () => {
    const { db, projectId } = fixture;
    const story = new StoryService(db);
    const sequence = story.createSequence({ projectId, actId: secondAct, title: '后续' });
    const later = story.createScene({ projectId, sequenceId: sequence.id, title: '旧火车站' }).id;
    const scripts = new ScriptService(db);
    const { snapshot } = readExchangeSnapshot(db, projectId, storyId);
    const documentId = snapshot.screenplay.documents[0]!.documentId;
    scripts.addBlock(projectId, { documentId, sceneId: later, type: 'SCENE_HEADING', index: 3, text: '2-2旧火车站夜外' });
    scripts.addBlock(projectId, { documentId, type: 'ACTION', index: 4, text: '△摆渡人举着熄灭的灯走进车站。' });
    expect(readBreakpointCursor(db, projectId, storyId)).toMatchObject({
      lastCompletedPointer: { sceneId: firstScene }, nextUnwrittenPointer: { sceneId: secondScene },
    });
    const reply = resolveExchangeResume(db, { projectId, currentStoryId: storyId, request: '续写包' });
    expect(reply.resumeContext.checkpointSceneId).toBe(firstScene);
    expect(reply.task.targetScope.sceneIds).toEqual([secondScene]);
    expect(() => resolveExchangeResume(db, { projectId, currentStoryId: storyId, request: '导出续写包，续写第二集第二场。' }))
      .toThrow('已有正文');
    const refreshed = readExchangeSnapshot(db, projectId, storyId).snapshot;
    expect(() => assertResumePatchScope(refreshed, {
      screenplayPatches: [{ op: 'upsert', sceneId: later, slugline: '2-2旧火车站夜外',
        castList: ['摆渡人'], rawFormattedText: '△摆渡人扔了灯。' }],
    }, { actIds: [], episodeNumbers: [2], sceneIds: [], characterIds: [] }, false, false, true)).toThrow('覆盖已有');
  });

  it('allows work in the requested episode while refusing an overwrite of its read-only context', () => {
    const { db, projectId } = fixture;
    const { snapshot } = readExchangeSnapshot(db, projectId, storyId);
    const scope = { actIds: [], episodeNumbers: [2], sceneIds: [], characterIds: [] };
    const inScope = { op: 'upsert' as const, sceneId: secondScene, slugline: '2-1候船棚夜内', castList: ['摆渡人'], rawFormattedText: '△油灯抖动。' };
    expect(() => assertResumePatchScope(snapshot, { screenplayPatches: [inScope] }, scope)).not.toThrow();
    expect(() => assertResumePatchScope(snapshot, {
      screenplayPatches: [{ ...inScope, sceneId: firstScene }],
    }, scope)).toThrow('范围之外');
    expect(() => assertResumePatchScope(snapshot, {
      outlinePatch: { containers: [{ op: 'upsert', containerType: 'EPISODE', containerId: secondAct, index: 2, title: '第二集' }] },
    }, scope)).not.toThrow();
    expect(() => assertResumePatchScope(snapshot, { briefPatch: { title: '改了名字' } }, scope)).toThrow('范围之外');
  });

  it('keeps an episode range and requires explicit authorization to add a new character', () => {
    const { db, projectId } = fixture;
    const result = resolveExchangeResume(db, {
      projectId, request: '把《雾港失铃》打包给 Gemini 续写第2–4集并加一个新反派。',
    });
    expect(result.task.targetScope.episodeNumbers).toEqual([2, 3, 4]);
    expect(result.task.mode).toBe('continuation');
    expect(allowsNewResumeCharacters(result.task.userPrompt)).toBe(true);
    const newCharacter = { op: 'upsert' as const, characterId: null, stage: 'draft' as const, name: '新反派' };
    const { snapshot } = readExchangeSnapshot(db, projectId, storyId);
    expect(() => assertResumePatchScope(snapshot, { characterPatches: [newCharacter] }, result.task.targetScope))
      .toThrow('范围之外');
    expect(() => assertResumePatchScope(snapshot, { characterPatches: [newCharacter] }, result.task.targetScope, true))
      .not.toThrow();
    expect(() => assertResumePatchScope(snapshot, { assetPlanPatches: { props: [{
      assetKey: 'key', name: '钥匙', status: 'new', holderCharacterName: '新反派',
      material: '铁', styleAndEra: '旧式', scaleProportion: '一掌长', physicalState: '生锈',
      boundSceneRefs: [firstScene],
    }] } }, result.task.targetScope, true)).toThrow('范围之外');
  });
});
