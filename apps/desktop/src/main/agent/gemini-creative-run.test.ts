import { randomUUID } from 'node:crypto';
import Database from 'better-sqlite3';
import { WorkLinkService } from '@hairuibo/portfolio-production';
import { describe, expect, it, vi } from 'vitest';
import { useWorkspaceFixture } from '../../../../../packages/prompt-workspace/src/testing/workspace-fixture';
import { exchangeRevision } from '../exchange/exchange-review';
import { readExchangeSnapshot } from '../exchange/export-creative-pack';
import { invokeCreativeWork } from './creative-work';
import { controlCreativeRun, executeCreativeRun as invokeCreativeRun, listCreativeRuns } from './gemini-creative-run';
const foundationPatches = {
  briefPatch: { synopsis: '船夫在雨夜决定渡河。' },
  worldBiblePatch: { spacetimeBackground: '民国雨夜', socialDailyLife: '靠摆渡来往',
    powerOrder: '船主决定停航', specialMechanics: '无超自然机制', conflictPressure: '雨越下越大',
    audiovisualTone: '湿冷低光', continuityHardRules: ['只有一盏信号灯'] },
};
const sceneA = { op: 'upsert', sceneId: null, tempSceneKey: 's1', parentContainerRef: 'a1', sceneCode: '1',
  title: '渡口', location: '渡口', intExt: '外', timeOfDay: '夜', summary: '雨中举灯', purpose: '确认航道',
  beats: ['走近岸边', '举灯', '看见航道'], spatialAnchor: { north: '河', south: '村', east: '小路', west: '船棚' } };
const actA = { op: 'upsert', containerType: 'ACT', containerId: null, tempContainerKey: 'a1', index: 1, title: '第一幕' };
const ledger = { storyTimeLabel: '雨夜', epistemicState: {}, propHolders: { 灯: '岸边' }, wardrobeAndInjury: {} };
const sceneBody = { op: 'upsert', slugline: '渡口 夜外', rawFormattedText: '△雨点打灭岸边的灯。', continuityCheck: {
  characterGoals: '看清航道', previousSceneCarryover: '首场', informationBoundary: '看不清对岸',
} };
describe('Gemini web creative run', () => {
  const work = useWorkspaceFixture();
  it('skips a corrupt run in listings and reports corrupt direct reads', () => {
    const id = randomUUID();
    const goodId = randomUUID();
    const spec = { action: 'start', title: '损坏记录测试', platform: 'MOVIE', requirements: '保留正常任务', characterCount: 0, sceneCount: 1 };
    for (const jobId of [id, goodId]) invokeCreativeRun(work.db, work.projectId, id, false, { ...spec, jobId });
    work.db.prepare('UPDATE t_gemini_creative_run SET state_json = ? WHERE id = ?').run('{broken', id);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      expect(listCreativeRuns(work.db, work.projectId, true, true).map((job) => job.id)).toEqual([goodId]);
      expect(() => invokeCreativeRun(work.db, work.projectId, id, false, { action: 'next', jobId: id })).toThrow('损坏');
      expect(() => invokeCreativeRun(work.db, work.projectId, id, false, { ...spec, jobId: id })).toThrow('损坏');
      expect(warn).toHaveBeenCalledTimes(3);
    } finally { warn.mockRestore(); }
  });
  it('lists a legacy unfinished step using its saved time and reissues it without changing the operation', () => {
    const id = randomUUID();
    const owner = randomUUID();
    const guest = (input: object) => invokeCreativeRun(work.db, work.projectId, owner, false, { jobId: id, ...input });
    const start = guest({ action: 'start', title: '网页等待稿', platform: 'MOVIE',
      requirements: '写临时测试稿', characterCount: 0, sceneCount: 1 });
    expect(start.job?.waitingSince).toEqual(expect.any(Number));
    const legacy = '2025-02-01T00:00:00.000Z';
    work.db.prepare("UPDATE t_gemini_creative_run SET state_json = json_remove(state_json, '$.stepIssuedAt'), updated_at = ? WHERE id = ?")
      .run(legacy, id);
    const reopened = new Database(work.db.name, { fileMustExist: true, readonly: true });
    try {
      expect(listCreativeRuns(reopened, work.projectId, true)[0]).toMatchObject({
        status: 'active', waitingSince: Date.parse(legacy), stepLabel: '作品简介与七区世界观',
      });
    } finally { reopened.close(); }
    const continued = guest({ action: 'next' });
    expect(continued.step?.operationId).toBe(start.step?.operationId);
    expect(continued.job?.waitingSince).toBeGreaterThan(Date.parse(legacy));
    const payload = { action: 'submit', operationId: continued.step?.operationId, patches: foundationPatches };
    const saved = guest(payload);
    expect(saved.step?.phase).toBe('outline');
    expect(guest(payload)).toMatchObject({ reused: true, job: { storyId: saved.job?.storyId } });
    expect(new WorkLinkService(work.db).list(work.projectId)).toHaveLength(1);
  });
  it('resumes a saved step, writes one scene at a time, and audits each completed act', () => {
    const id = randomUUID();
    const owner = randomUUID();
    const guest = (input: object) => invokeCreativeRun(work.db, work.projectId, owner, false, { jobId: id, ...input });
    const start = { action: 'start', title: '独立对照稿', platform: 'MOVIE', requirements: '写临时测试稿', characterCount: 1, sceneCount: 1 };
    const first = guest(start);
    expect(first.step).toMatchObject({ phase: 'foundation', operationId: expect.any(String) });
    expect(guest(start)).toMatchObject({ reused: true, step: { operationId: first.step?.operationId } });
    const reopened = new Database(work.db.name, {fileMustExist: true});
    try {
      expect(invokeCreativeRun(reopened, work.projectId, randomUUID(), false, { action: 'next', jobId: id })
        .step?.operationId).toBe(first.step?.operationId);
    } finally { reopened.close(); }
    controlCreativeRun(work.db, work.projectId, { action: 'pause', jobId: id });
    expect(() => guest({ action: 'submit', operationId: first.step?.operationId })).toThrow('已暂停');
    controlCreativeRun(work.db, work.projectId, { action: 'note', jobId: id, text: '保留雨声' });
    controlCreativeRun(work.db, work.projectId, { action: 'resume', jobId: id });
    const foundation = { action: 'submit', operationId: first.step?.operationId, patches: foundationPatches };
    const cast = guest(foundation);
    expect(cast.step).toMatchObject({ phase: 'cast', directorNotes: ['保留雨声'] });
    expect(guest(foundation)).toMatchObject({ reused: true, step: { operationId: cast.step?.operationId } });
    expect(() => guest({ ...foundation, patches: { briefPatch: { synopsis: '已改变的重试稿' } } })).toThrow('已提交');
    expect(() => guest({ action: 'submit', operationId: cast.step?.operationId, patches: { characterPatches: [{
      op: 'upsert', characterId: null, tempCharacterKey: 'ferryman', stage: 'formal_archive',
      name: '摆渡人', roleLabel: '男主', identity: '船夫', coreGoal: '看清航道', speechStyle: '短句',
      profileFields: { face: '轮廓冷峻' },
    }] } })).toThrow(/基础资料不完整.*personality.*features.*motives/);
    const outline = guest({ action: 'submit', operationId: cast.step?.operationId, patches: { characterPatches: [{
      op: 'upsert', characterId: null, tempCharacterKey: 'ferryman', stage: 'formal_archive',
      name: '摆渡人', roleLabel: '男主', identity: '船夫', coreGoal: '看清航道', personality: '谨慎', speechStyle: '短句',
      profileFields: {
        height: '176cm', bodyType: '精悍结实', skinTone: '常年日晒的麦芽色', hairStyle: '利落短寸', hairColor: '黑灰',
        face: '棱角分明的风霜脸型', features: '浓眉深眼窝，高鼻梁，唇线紧抿', bodyTraits: '右肩旧缆绳擦疤',
        strengths: '水性极好', weaknesses: '固执寡言', fears: '沉船失友', desires: '安全渡人', motives: '守住生计',
      },
    }] } });
    expect(outline.step?.phase).toBe('outline');
    const outlineSubmission = { action: 'submit', operationId: outline.step?.operationId, patches: { outlinePatch: {
      containers: [actA], scenes: [sceneA],
    } }, sceneCast: [{ sceneRef: 's1', names: ['摆渡人'], dayIndex: 1 }] };
    const future = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 130_001);
    const batch = (() => { try { return guest(outlineSubmission); } finally { future.mockRestore(); } })();
    expect(batch.step).toBeUndefined();
    expect(batch.checkpoint).toMatchObject({ committed: 3, instruction: expect.stringContaining('stop'),
      continue: { action: 'continue', jobId: id, operationId: outline.step?.operationId } });
    expect(guest(outlineSubmission)).toMatchObject({ reused: true, checkpoint: batch.checkpoint });
    const afterCheckpoint = new Database(work.db.name, { fileMustExist: true });
    try {
      expect(invokeCreativeRun(afterCheckpoint, work.projectId, owner, false, { action: 'next', jobId: id }))
        .toMatchObject({ checkpoint: batch.checkpoint });
    } finally { afterCheckpoint.close(); }
    expect(() => guest({ action: 'continue', operationId: randomUUID() })).toThrow('批次');
    const scene = guest(batch.checkpoint!.continue);
    expect(scene.step).toMatchObject({ phase: 'scene', sceneId: expect.any(String) });
    expect(guest(batch.checkpoint!.continue)).toMatchObject({ reused: true, step: { operationId: scene.step?.operationId } });
    const body = { ...sceneBody, sceneId: scene.step?.sceneId, castList: ['摆渡人'] };
    expect(() => guest({ action: 'submit', operationId: scene.step?.operationId, patches: { screenplayPatches: [body, body] } })).toThrow();
    const audit = guest({ action: 'submit', operationId: scene.step?.operationId, patches: { screenplayPatches: [body] }, ledger });
    expect(audit.step?.phase).toBe('audit');
    const redo = guest({ action: 'submit', operationId: audit.step?.operationId, audit: { summary: '灯的位置需要交代',
      issues: [{ sceneId: scene.step!.sceneId, note: '说清灯留在岸边的原因' }],
    } });
    expect(redo.step).toMatchObject({ phase: 'scene', sceneId: scene.step?.sceneId, retake: true });
    const redoBatch = guest({ action: 'submit', operationId: redo.step?.operationId, patches: {
      screenplayPatches: [{ ...body, rawFormattedText: '△摆渡人把灯放在岸边，给归船做记号。' }],
    }, ledger });
    expect(redoBatch.step).toBeUndefined();
    expect(redoBatch.checkpoint?.committed).toBe(3);
    const finalAudit = guest(redoBatch.checkpoint!.continue);
    expect(guest({ action: 'submit', operationId: finalAudit.step?.operationId, audit: { summary: '道具位置连续', issues: [] } }))
      .toMatchObject({ job: { status: 'done', completedScenes: 1 } });
    expect(guest({ action: 'next' }).job).toMatchObject({ status: 'done', completedScenes: 1 });
    expect(listCreativeRuns(work.db, work.projectId)).toHaveLength(1);
    expect(listCreativeRuns(work.db, work.otherId)).toEqual([]);
    expect(controlCreativeRun(work.db, work.projectId, { action: 'discard', jobId: id }).status).toBe('discarded');
    expect(new WorkLinkService(work.db).list(work.projectId)).toEqual([]);
  });
  it('allows five light steps and reports the actual checkpoint count', () => {
    const id = randomUUID();
    const guest = (input: object) => invokeCreativeRun(work.db, work.projectId, id, false, { jobId: id, ...input });
    let result = guest({ action: 'start', title: '五步测试', platform: 'MOVIE', requirements: '逐步建立角色', characterCount: 5, sceneCount: 1 });
    result = guest({ action: 'submit', operationId: result.step?.operationId, patches: foundationPatches });
    for (const index of [1, 2, 3, 4]) {
      expect(result.step?.phase).toBe('cast_skeleton');
      result = guest({ action: 'submit', operationId: result.step?.operationId, patches: { characterPatches: [{
        op: 'upsert', characterId: null, stage: 'formal_archive', tempCharacterKey: 'actor-' + index, name: '摆渡人' + index,
        profileTier: 'SUPPORT', identity: '船夫', coreGoal: '看清航道', personality: '谨慎', speechStyle: '短句',
      }] } });
    }
    expect(result.step).toBeUndefined();
    expect(result.checkpoint?.committed).toBe(5);
    expect(guest(result.checkpoint!.continue).step?.phase).toBe('cast_skeleton');
  });
  it('splits a 10-character ensemble into one cast_skeleton step followed by single-character character_deepen steps only for CORE cast', () => {
    const id = randomUUID();
    const owner = randomUUID();
    const guest = (input: object) => invokeCreativeRun(work.db, work.projectId, owner, false, { jobId: id, ...input });
    const started = guest({
      action: 'start',
      title: '群像十人戏',
      platform: 'MOVIE',
      requirements: '十人同船渡夜',
      characterCount: 10,
      sceneCount: 1,
    });
    const afterFoundation = guest({
      action: 'submit',
      operationId: started.step?.operationId,
      patches: foundationPatches,
    });
    expect(afterFoundation.step).toMatchObject({ phase: 'cast_skeleton', limit: 10 });
    const skeletonPatches = [
      ...[1, 2, 3].map((n) => ({
        op: 'upsert' as const,
        characterId: null,
        tempCharacterKey: `core-${n}`,
        stage: 'formal_archive' as const,
        name: `核心${n}`,
        roleLabel: '核心',
        identity: '主线人物',
        positioning: '核心视角',
        coreGoal: '活过今夜',
      })),
      ...[1, 2, 3, 4].map((n) => ({
        op: 'upsert' as const,
        characterId: null,
        tempCharacterKey: `support-${n}`,
        stage: 'formal_archive' as const,
        name: `配角${n}`,
        roleLabel: '配角',
        identity: '船客',
        positioning: '支线推进',
        coreGoal: '按时靠岸',
      })),
      ...[1, 2, 3].map((n) => ({
        op: 'upsert' as const,
        characterId: null,
        tempCharacterKey: `extra-${n}`,
        stage: 'formal_archive' as const,
        name: `群演${n}`,
        roleLabel: '客串',
        identity: '水手',
        positioning: '环境烘托',
        coreGoal: '拉紧缆绳',
      })),
    ];
    let stepResult = guest({
      action: 'submit',
      operationId: afterFoundation.step?.operationId,
      patches: { characterPatches: skeletonPatches },
    });
    const deepenedNames: string[] = [];
    for (let i = 0; i < 3; i += 1) {
      expect(stepResult.step?.phase).toBe('character_deepen');
      expect(stepResult.step?.limit).toBe(1);
      const targetId = stepResult.step!.characterId!;
      const targetName = stepResult.step!.characterName!;
      expect(stepResult.step!.defaultStateId).toBeTruthy();
      deepenedNames.push(targetName);
      expect(() =>
        guest({
          action: 'submit',
          operationId: stepResult.step?.operationId,
          patches: {
            characterPatches: [
              {
                op: 'upsert',
                characterId: targetId,
                stage: 'formal_archive',
                name: targetName,
                characterBehaviors: Array.from({ length: 7 }, (_, idx) => ({
                  behaviorKey: `beh_${idx}`,
                  displayName: `动作${idx}`,
                  kind: 'HABIT_ACTION' as const,
                  triggerContext: '触发',
                  visualAction: `动作描述${idx}`,
                  applicableLookKeys: [],
                })),
              },
            ],
          },
        }),
      ).toThrow(/最多提交 6 条/);
      expect(() =>
        guest({
          action: 'submit',
          operationId: stepResult.step?.operationId,
          patches: {
            characterPatches: [
              {
                op: 'upsert',
                characterId: targetId,
                stage: 'formal_archive',
                name: targetName,
                profileFields: {
                  face: '棱角分明',
                  hairStyle: '湿发贴额',
                  topWear: '深青粗布短衫',
                },
              },
            ],
          },
        }),
      ).toThrow(/基础资料不完整.*personality.*外貌8项缺项.*性格5子项缺项/);
      stepResult = guest({
        action: 'submit',
        operationId: stepResult.step?.operationId,
        patches: {
          characterPatches: [
            {
              op: 'upsert',
              characterId: targetId,
              stage: 'formal_archive',
              name: targetName,
              personality: '外冷内稳，关键时刻果断扛事',
              profileFields: {
                gender: '男',
                height: '180cm',
                bodyType: '肩背精瘦修长',
                skinTone: '风吹日晒的小麦色',
                hairStyle: '齐耳微乱黑碎发',
                hairColor: '乌黑',
                face: '下颌线硬朗、轮廓冷峻',
                features: '剑眉深目，鼻梁挺直，薄唇微抿',
                bodyTraits: '虎口常年握桨留有薄茧',
                topWear: '深青粗布短衫',
                bottomWear: '黑灰工装长裤',
                shoes: '防滑胶底帆布鞋',
                accessories: '旧铜壳怀表',
                props: '木柄油纸灯笼',
                strengths: '水性极熟，处变不惊',
                weaknesses: '过度压抑信任感，凡事独扛',
                fears: '再度眼睁睁看着同伴沉江失踪',
                desires: '守住渡口最后一条安全航线',
                motives: '查清十年前翻船真相并护船客周全',
              },
              characterBehaviors: [
                {
                  behaviorKey: `sig_${i}`,
                  displayName: '抬眼探风',
                  kind: 'HABIT_ACTION',
                  triggerContext: '听见风声',
                  visualAction: '微微偏头侧耳倾听',
                  applicableLookKeys: [],
                },
              ],
              sceneLooks: [
                {
                  lookKey: `look_${i}_1`,
                  label: '雨夜常服',
                  visualPromptZh: '湿透短衫',
                  continuityState: { dayIndex: 1, weatherState: '雨', damageState: '无', injuryState: '无' },
                  boundSceneRefs: [],
                },
              ],
            },
          ],
        },
      });
    }
    expect(deepenedNames).toEqual(['核心1', '核心2', '核心3']);
    expect(stepResult.checkpoint).toMatchObject({ committed: 5 });
    const afterCheckpoint = guest(stepResult.checkpoint!.continue);
    expect(afterCheckpoint.step?.phase).toBe('outline');
  });
  it('uses a confirmed legacy outline receipt to resume from saved work without replacing its screenplay', () => {
    const id = randomUUID();
    const owner = randomUUID();
    const guest = (input: object) => invokeCreativeRun(work.db, work.projectId, owner, false, { jobId: id, ...input });
    guest({ action: 'start', title: '旧版网页稿', platform: 'MOVIE', requirements: '写测试稿', characterCount: 0, sceneCount: 2 });
    const first = guest({ action: 'next' });
    const created = guest({ action: 'submit', operationId: first.step?.operationId, patches: foundationPatches });
    const storyId = created.job!.storyId!;
    const snapshot = () => readExchangeSnapshot(work.db, work.projectId, storyId).snapshot;
    const oldSave = (patches: object) => invokeCreativeWork(work.db, work.projectId, owner, false, 'save_creative_work', {
      operationId: randomUUID(), target: { kind: 'existing', storyId, expectedRevision: exchangeRevision(snapshot()) }, patches,
    }, null, { scheduledRun: true }) as { scenes: Record<string, string> };
    const { scenes } = oldSave({ outlinePatch: { containers: [actA], scenes: [sceneA,
      { ...sceneA, title: '小路', tempSceneKey: 's2', sceneCode: '2' },
    ] } });
    oldSave({ screenplayPatches: [{ ...sceneBody, sceneId: scenes['s1'], castList: [] }] });
    const receipt = work.db.prepare("SELECT rowid AS id, applied_items_json, scene_mapping_json FROM t_gemini_exchange_reply WHERE story_id = ? AND applied_items_json LIKE '%outline%'").get(storyId) as { id: string; applied_items_json: string; scene_mapping_json: string };
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      for (const field of ['applied_items_json', 'scene_mapping_json'] as const) {
        work.db.prepare(`UPDATE t_gemini_exchange_reply SET ${field} = ? WHERE rowid = ?`).run('{broken', receipt.id);
        expect(listCreativeRuns(work.db, work.projectId)[0]?.recovery).toEqual({ outlinedScenes: 2, writtenScenes: 1 });
        work.db.prepare(`UPDATE t_gemini_exchange_reply SET ${field} = ? WHERE rowid = ?`).run(receipt[field], receipt.id);
      }
      expect(warn).toHaveBeenCalledTimes(2);
    } finally { warn.mockRestore(); }
    const saved = snapshot();
    const revision = exchangeRevision(saved);
    expect(() => guest({ action: 'next' })).toThrow('草稿已在创作任务之外修改');
    expect(listCreativeRuns(work.db, work.projectId)[0]).toMatchObject({
      status: 'stopped', completedScenes: 1, recovery: { outlinedScenes: 2, writtenScenes: 1, revision },
    });
    expect(() => controlCreativeRun(work.db, work.projectId, { action: 'reconcile', jobId: id, expectedRevision: revision - 1 }))
      .toThrow('版本');
    const recovered = controlCreativeRun(work.db, work.projectId, { action: 'reconcile', jobId: id, expectedRevision: revision });
    expect(recovered).toMatchObject({ status: 'paused', completedScenes: 1, scenes: [
      { id: scenes['s1'], written: true }, { id: scenes['s2'], written: false },
    ] });
    expect(snapshot()).toEqual(saved);
    controlCreativeRun(work.db, work.projectId, { action: 'resume', jobId: id });
    const continuance = guest({ action: 'next' });
    expect(continuance.step).toMatchObject({ phase: 'scene', sceneId: scenes['s1'], preserveScreenplay: true,
      needsSceneCast: true, context: { savedScreenplay: expect.stringContaining('雨点打灭岸边的灯') } });
    const submit = { action: 'submit', operationId: continuance.step?.operationId, ledger,
      sceneCast: [{ sceneRef: scenes['s1'], names: [], dayIndex: 1 }] };
    expect(() => guest({ ...submit, patches: { screenplayPatches: [{ ...sceneBody, sceneId: scenes['s1'], castList: [] }] } }))
      .toThrow('已保存的正文');
    expect(guest(submit).step).toMatchObject({ sceneId: scenes['s2'], needsSceneCast: true });
    expect(snapshot()).toEqual(saved);
  });
  it('keeps revision protection for author changes without an authenticated outline receipt', () => {
    const id = randomUUID();
    const guest = (input: object) => invokeCreativeRun(work.db, work.projectId, randomUUID(), false, { jobId: id, ...input });
    guest({ action: 'start', title: '作者修改稿', platform: 'MOVIE', requirements: '写测试稿', characterCount: 0, sceneCount: 1 });
    const first = guest({ action: 'next' });
    const storyId = guest({ action: 'submit', operationId: first.step?.operationId, patches: foundationPatches }).job!.storyId!;
    controlCreativeRun(work.db, work.projectId, { action: 'note', jobId: id, text: '下一场保留雨声' });
    expect(listCreativeRuns(work.db, work.projectId, true)[0]?.pendingNotes).toEqual(['下一场保留雨声']);
    expect(guest({ action: 'list' }).jobs?.[0]?.pendingNotes).toBeUndefined();
    work.db.prepare('UPDATE t_story SET synopsis = ? WHERE id = ?').run('作者新增文字', storyId);
    const { snapshot } = readExchangeSnapshot(work.db, work.projectId, storyId);
    expect(listCreativeRuns(work.db, work.projectId)[0]?.recovery).toEqual({ outlinedScenes: 0, writtenScenes: 0 });
    expect(() => controlCreativeRun(work.db, work.projectId, { action: 'reconcile', jobId: id, expectedRevision: exchangeRevision(snapshot) }))
      .toThrow('保存回执');
    expect(() => guest({ action: 'next' })).toThrow('草稿已在创作任务之外修改');
    expect(listCreativeRuns(work.db, work.projectId)[0]?.status).toBe('stopped');
    expect(controlCreativeRun(work.db, work.projectId, { action: 'dismiss', jobId: id }).status).toBe('discarded');
    expect(listCreativeRuns(work.db, work.projectId)).toEqual([]);
    expect(new WorkLinkService(work.db).list(work.projectId)).toHaveLength(1);
    expect(readExchangeSnapshot(work.db, work.projectId, storyId).snapshot).toEqual(snapshot);
  });
});
