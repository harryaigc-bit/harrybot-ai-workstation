import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import AdmZip from 'adm-zip';
import { CharacterService } from '@hairuibo/character-core';
import { WorkLinkService } from '@hairuibo/portfolio-production';
import { ScriptService } from '@hairuibo/screenplay-engine';
import {
  creativeReplyPatchesSchema,
  breakpointCursorSchema,
  exchangeReplyManifestSchema,
  type ExchangeFormatTrack,
  type ExchangeRequestManifest,
} from '@hairuibo/shared-types';
import { StoryService, WritingNoteService } from '@hairuibo/story-engine';
import { useWorkspaceFixture } from '../../../../../packages/prompt-workspace/src/testing/workspace-fixture';
import { ReferenceLibrary } from '../reference-library/reference-library';
import {
  exchangeReferenceSlice,
  readExchangeSnapshot,
  writeExchangeRequest,
  writeNewExchangeTemplate,
} from './export-creative-pack';
import { readBreakpointCursor, readSopEvidence } from './sop-evidence';

const packageFile = fileURLToPath(new URL(
  '../../../../../data/reference-library/v9.3.0/reference-library-v9.3.0-database.zip', import.meta.url,
));

describe('Gemini v1 export', () => {
  const base = mkdtempSync(join(tmpdir(), 'harrybot-gemini-export-'));
  const fixture = useWorkspaceFixture();
  let library: ReferenceLibrary;

  beforeAll(() => {
    const refDir = join(base, 'reference-test');
    mkdirSync(refDir);
    const zip = new AdmZip(readFileSync(packageFile));
    for (const file of ['database.db', 'manifest.json']) writeFileSync(join(refDir, file), zip.readFile(file)!);
    library = ReferenceLibrary.open(refDir);
  });
  afterAll(() => {
    library?.close();
    rmSync(base, { recursive: true, force: true });
  });

  function scenario(formatTrack: ExchangeFormatTrack) {
    const { db, projectId } = fixture;
    const work = new WorkLinkService(db).createWithCategory(projectId, `${formatTrack}导出测试`, formatTrack);
    const story = new StoryService(db);
    const act = story.createAct({ projectId, storyId: work.storyId, title: '序章' });
    const sequence = story.createSequence({ projectId, actId: act.id, title: '初遇' });
    const scripts = new ScriptService(db);
    const doc = scripts.createDocument({ projectId, storyId: work.storyId, title: '样本正文', documentType: 'MAIN' });
    const scenes = [1, 2, 3, 4, 5].map((number) => {
      const scene = story.createScene({ projectId, sequenceId: sequence.id, title: `场次 ${number}` });
      scripts.addBlock(projectId, {
        documentId: doc.id, sceneId: scene.id, type: 'ACTION', index: number - 1, text: `正文 ${number}`,
      });
      return scene.id;
    });
    const { snapshot } = readExchangeSnapshot(db, projectId, work.storyId);
    const manifest: ExchangeRequestManifest = {
      protocol: 'harrybot-exchange/v1', packageType: 'creative_request', requestId: 'test-export',
      exportedAt: new Date().toISOString(), workstationVersion: '0.1.128', referenceDbVersion: '9.3.0',
      project: { id: projectId, title: work.title, formatTrack, baseRevision: 14 },
      task: {
        taskType: 'screenplay_scenes',
        targetScope: { actIds: [], episodeNumbers: [], sceneIds: [scenes[2]!], characterIds: [] },
        strictBeatCheck: true, targetVideoModel: 'veo_3_1', generationMode: 'r2v', directorDepth: 'director',
        userPrompt: '中式双层复式豪宅，末日极寒钛合金，百层摩天楼，咏春拳',
      },
    };
    return { manifest, snapshot, scenes, work };
  }

  it.each([
    ['MOVIE', 713, 714, 0],
    ['SHORT_DRAMA', 714, 713, 38],
  ] as const)('writes %s with its own track, selected scene and both adjacent scenes',
    (formatTrack, wanted, excluded, rules) => {
      const { manifest, snapshot, scenes, work } = scenario(formatTrack);
      const reference = exchangeReferenceSlice(library, manifest, snapshot)!;
      const ids = reference.entries['scenes']!.map((row) => row.id);
      expect(ids).toContain(wanted);
      expect(ids).toContain(712);
      expect(ids).not.toContain(excluded);
      expect(reference.entries['douyin_short_drama_rules'] ?? []).toHaveLength(rules);

      const target = join(base, `${formatTrack}.hbpack.zip`);
      writeExchangeRequest(target, manifest, snapshot, reference, '附加创作说明');
      const archive = new AdmZip(readFileSync(target));
      expect(archive.getEntries().map((entry) => entry.entryName).sort()).toEqual(
        [
          'README.md', 'assistant-autofill-plan.schema.json', 'manifest.json', 'project_snapshot.json', 'reference_db_slice.json',
          'reply-example.json', 'reply-manifest.schema.json', 'reply-patches.schema.json', 'task_brief.md',
        ],
      );
      expect(JSON.parse(archive.readAsText('manifest.json'))).toEqual(manifest);
      const transferred = JSON.parse(archive.readAsText('project_snapshot.json'));
      expect(transferred.storyId).toBe(work.storyId);
      expect(transferred.worldBible.sections).toHaveLength(7);
      expect(transferred.screenplay.contextScope).toEqual({
        targetSceneIds: [scenes[2]], adjacentSceneIds: [scenes[1], scenes[3]],
      });
      expect(transferred.screenplay.documents[0].blocks.map((block: { text: string }) => block.text))
        .toEqual(['正文 2', '正文 3', '正文 4']);
      expect(archive.readAsText('reference_db_slice.json')).not.toMatch(/images\/|face_references|thumb_path/u);
    });

  it('exports a self-contained new-work template with blank context and a valid reply example', () => {
    const output = join(base, 'new.hbpack.zip');
    const exported = writeNewExchangeTemplate(output, {
      workstationVersion: '0.1.128', formatTrack: 'SHORT_DRAMA', referenceLibrary: library,
    });
    const archive = new AdmZip(output);
    const manifest = JSON.parse(archive.readAsText('manifest.json')) as ExchangeRequestManifest;
    expect(manifest).toEqual(exported);
    expect(manifest.project).toMatchObject({ id: 'new_project', baseRevision: 0, formatTrack: 'SHORT_DRAMA' });
    expect(JSON.parse(archive.readAsText('project_snapshot.json'))).toMatchObject({
      projectId: 'new_project', storyId: '', outline: { acts: [] }, screenplay: { documents: [] },
    });
    expect(archive.readAsText('README.md')).toContain('无需另装技能');
    expect(archive.getEntries().every((entry) => /\.(?:md|json)$/u.test(entry.entryName))).toBe(true);
    const patchesContract = JSON.parse(archive.readAsText('reply-patches.schema.json'));
    expect(Object.keys(patchesContract.properties.briefPatch.anyOf[0].properties)).toEqual(
      expect.arrayContaining(['logline', 'theme', 'targetAudience', 'targetEpisodeCount', 'targetDurationMinutes']),
    );
    const files = JSON.parse(archive.readAsText('reply-example.json'));
    expect(exchangeReplyManifestSchema.parse(files['manifest.json'])).toMatchObject({
      inReplyTo: manifest.requestId, project: { id: 'new_project', expectedRevision: null },
    });
    expect(creativeReplyPatchesSchema.parse(files['patches.json']).screenplayPatches?.[0]?.tempSceneKey)
      .toBe('temp_scene_1');
    expect(files['douyin_submission_pure.md']).toContain('（本集完）');
    expect(breakpointCursorSchema.parse(JSON.parse(archive.readAsText('breakpoint_cursor.json'))))
      .toMatchObject({ earliestIncompleteSopStage: 'SOP-01', completedSopStages: [] });
  });

  it('includes all saved text in a continuation archive while keeping the edit scope and base revision', () => {
    const { manifest, snapshot, scenes } = scenario('SHORT_DRAMA');
    const target = join(base, 'resume.hbpack.zip');
    const resumeContext = {
      checkpointLabel: '第二场已完成', checkpointSceneId: scenes[1], targetLabel: '写到第三场',
    };
    const cursor = readBreakpointCursor(fixture.db, manifest.project.id, snapshot.storyId, resumeContext);
    writeExchangeRequest(target, manifest, snapshot, undefined, undefined, resumeContext, cursor);
    const archive = new AdmZip(target);
    expect(JSON.parse(archive.readAsText('manifest.json'))).toEqual({
      ...manifest, sopVersion: 'SOP-HB-SYNC-1.0', task: { ...manifest.task, mode: 'continuation' },
    });
    expect(JSON.parse(archive.readAsText('resume_context.json'))).toEqual(resumeContext);
    expect(JSON.parse(archive.readAsText('project_snapshot.json')).screenplay.documents[0].blocks)
      .toEqual(snapshot.screenplay.documents[0]!.blocks);
    expect(archive.readAsText('README.md')).toContain('只有用户明确要求时才改写已有内容');
    expect(breakpointCursorSchema.parse(JSON.parse(archive.readAsText('breakpoint_cursor.json')))).toEqual(cursor);

    const creativeTarget = join(base, 'resume-core.hbpack.zip');
    writeExchangeRequest(creativeTarget, manifest, snapshot, undefined, undefined, resumeContext, cursor, {});
    const creative = new AdmZip(creativeTarget);
    expect(creative.readAsText('SKILL.md')).toContain('创作包与断点');
    expect(creative.readAsText('references/core-workflow.md')).toContain('nextUnwrittenPointer');
    const workJson = JSON.parse(creative.readAsText('work.json'));
    expect(workJson.carryover).toMatchObject({ sceneId: scenes[1], read_only: true, blocks: [{ text: '正文 2' }] });
    expect(workJson.adjacentContext).toMatchObject({ read_only: true, blocks: [{ text: '正文 4' }] });
    expect(workJson.base_rev).not.toHaveProperty(scenes[1]!);
    expect(workJson.base_rev).not.toHaveProperty(scenes[3]!);
  });

  it('reads the last bound scene, actual look injury and explicit notes while leaving other stages unverified', () => {
    const { scenes, work } = scenario('SHORT_DRAMA');
    const { db, projectId } = fixture;
    const sceneId = scenes[4]!;
    new StoryService(db).updateScene(sceneId, projectId, { location: '驿站', metadata: '{"geminiSceneCode":"1-5"}' });
    const scripts = new ScriptService(db);
    const script = scripts.listDocumentsByStory(projectId, work.storyId)[0]!;
    scripts.addBlock(projectId, { documentId: script.id, sceneId, type: 'SCENE_HEADING', index: 5, text: '1-5驿站夜内' });
    scripts.addBlock(projectId, { documentId: script.id, sceneId, type: 'ACTION', index: 6, text: '沈砚攥着受伤的右手。' });
    const characters = new CharacterService(db);
    const { character, defaultState } = characters.createCharacter({
      projectId, collectionId: work.collectionId!, name: '沈砚',
    });
    characters.updateState(projectId, defaultState.id, {
      metadata: JSON.stringify({ geminiExchangeLook: {
        lookKey: 'look_shen_torn', boundSceneRefs: [sceneId], continuityState: {
          dayIndex: 2, weatherState: '雨歇', generalState: '湿衣', damageState: '左袖撕裂', injuryState: '右手受伤',
        },
      } }),
    });
    const notes = new WritingNoteService(db);
    notes.create(projectId, work.storyId, {
      kind: 'NOTE', title: '剧本连续性检查：Gemini', anchor: { sceneId },
      body: JSON.stringify({
        continuityCheck: { informationBoundary: '沈砚知道渡口不再通船' },
        isEpisodeEnd: true, cliffhangerType: '信息揭示',
      }),
    });
    notes.create(projectId, work.storyId, {
      kind: 'NOTE', title: '未解悬念：钥匙', anchor: { sceneId }, body: '锁从里侧反扣。',
    });
    const { stages } = readSopEvidence(db, projectId, work.storyId);
    expect(stages).toHaveLength(10);
    expect(stages[0]?.status).toBe('complete');
    expect(stages[1]).toMatchObject({ id: 'SOP-02', status: 'incomplete' });
    expect(stages[9]).toMatchObject({ id: 'SOP-10', status: 'blocked' });
    const cursor = breakpointCursorSchema.parse(readBreakpointCursor(db, projectId, work.storyId));
    expect(cursor.lastCompletedPointer).toEqual({ sceneId, episodeIndex: 1, sceneCode: '1-5' });
    expect(cursor.carryoverState).toMatchObject({
      storyDayIndex: 2, weather: '雨歇', characterStates: [{
        characterId: character.id, name: '沈砚', activeLookKey: 'look_shen_torn', location: '驿站',
        damageAndInjury: '状态：湿衣；污损：左袖撕裂；伤势：右手受伤', emotionalCarryover: null,
      }],
    });
    expect(cursor.carryoverState.knownFactsLedger).toEqual(['[场次连续性检查] 沈砚知道渡口不再通船']);
    expect(cursor.carryoverState.unresolvedHooks).toEqual([
      '[场次笔记·未解悬念：钥匙] 锁从里侧反扣。',
      '[已保存集尾·信息揭示；末段原文] 沈砚攥着受伤的右手。',
    ]);
  });
});
