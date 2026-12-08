// @vitest-environment node
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import {
  DATABASE_SCOPES,
  DatabaseClient,
  MigrationRunner,
  getMigrationsForScope,
} from '@hairuibo/database';
import { WorkLinkService } from '@hairuibo/portfolio-production';
import { ProjectManifestService, ProjectRepository } from '@hairuibo/project-core';
import { promptScriptScenes } from '@hairuibo/prompt-domain';
import { ScriptService } from '@hairuibo/screenplay-engine';
import { StoryService } from '@hairuibo/story-engine';
import { afterEach, describe, expect, it } from 'vitest';
import { parseChineseScreenplay } from '../../renderer/writing-desk/creative-pack/creative-pack-format';
import { applyExchangePatches, parseExchangeScene } from './apply-patches';

const cleanups: (() => void)[] = [];

afterEach(() => {
  while (cleanups.length) cleanups.pop()?.();
});

function createMinimalWritingDb() {
  const base = resolve('../../.tmp/m09/duration-note-tests');
  mkdirSync(base, { recursive: true });
  const root = mkdtempSync(join(base, 'case-'));
  const client = new DatabaseClient({ scope: DATABASE_SCOPES.PROJECT, directoryPath: root });
  client.connect();
  const db = client.getDb();
  const migrated = new MigrationRunner().run(db, getMigrationsForScope(DATABASE_SCOPES.PROJECT));
  expect(migrated.errors).toEqual([]);
  const projects = new ProjectRepository(db);
  const project = projects.create({ name: 'Duration Test', type: 'MOVIE', storagePath: root });
  const manifests = new ProjectManifestService();
  manifests.writeManifest(root, manifests.createManifestFromProject(project));
  cleanups.push(() => {
    client.disconnect();
    if (root.startsWith(base + sep)) rmSync(root, { recursive: true, force: true });
  });

  const works = new WorkLinkService(db);
  const created = works.createWithCategory(project.id, '夜审测试', 'MOVIE');
  const stories = new StoryService(db);
  const act = stories.createAct({ projectId: project.id, storyId: created.storyId, title: '第一幕' });
  const sequence = stories.createSequence({ projectId: project.id, actId: act.id, title: '序列 1' });
  const scene = stories.createScene({
    projectId: project.id,
    sequenceId: sequence.id,
    title: '夜审',
    location: '审讯室',
    timeOfDay: '夜',
  });
  return { db, projectId: project.id, storyId: created.storyId, sceneId: scene.id };
}

describe('screenplay estimated duration note alignment', () => {
  it('parses bare scene duration lines as NOTE blocks rather than CHARACTER + DIALOGUE', () => {
    const parsed = parseChineseScreenplay([
      '第1场 审讯室 · 夜 · 内',
      '出场人物：林舟，顾临',
      '预计时长：90秒',
      '本场预计时长：2分钟',
      '目标时长：45秒',
      '视频时长：1分15秒',
      '△ 台灯冷白光落在金属桌面上。',
      '林舟（低声）：表是谁调快的？',
    ].join('\n'));

    const noteBlocks = parsed.blocks.filter((b) => b.type === 'NOTE');
    expect(noteBlocks.map((b) => b.text)).toEqual([
      '预计时长：90秒',
      '本场预计时长：2分钟',
      '目标时长：45秒',
      '视频时长：1分15秒',
    ]);
    expect(parsed.blocks.some((b) => b.type === 'CHARACTER' && /时长/.test(b.text))).toBe(false);
  });

  it('places estimated duration NOTE directly under 出场人物 and before 场景需求 / 道具需求', () => {
    const lines = parseExchangeScene({
      sceneId: 'scene-1',
      op: 'upsert',
      slugline: '第1场 审讯室 · 夜 · 内',
      castList: ['林舟', '顾临'],
      sceneRequirements: ['冷色调封闭审讯室'],
      propRequirements: ['铜壳怀表', '录音笔'],
      wardrobeBindings: [],
      rawFormattedText: [
        '第1场 审讯室 · 夜 · 内',
        '出场人物：林舟，顾临',
        '场景需求：冷色调封闭审讯室',
        '道具需求：铜壳怀表；录音笔',
        '预计时长：90秒',
        '△ 林舟把铜壳怀表推到台灯底下。',
        '林舟：表快了五分钟。',
      ].join('\n'),
    });

    expect(lines.slice(0, 5)).toEqual([
      { type: 'SCENE_HEADING', text: '第1场 审讯室 · 夜 · 内' },
      { type: 'NOTE', text: '出场人物：林舟，顾临' },
      { type: 'NOTE', text: '预计时长：90秒' },
      { type: 'NOTE', text: '场景需求：冷色调封闭审讯室' },
      { type: 'NOTE', text: '道具需求：铜壳怀表；录音笔' },
    ]);

    const scenes = promptScriptScenes(
      lines.map((line, index) => ({
        id: `b-${index}`,
        index,
        type: line.type,
        text: line.text,
        sceneId: 'scene-1',
      })),
    );
    expect(scenes[0]?.estimatedDurationSeconds).toBe(90);
  });

  it('deduplicates leading duration NOTE blocks when re-applying screenplay patches', () => {
    const { db, projectId, storyId, sceneId } = createMinimalWritingDb();
    const scripts = new ScriptService(db);

    applyExchangePatches(db, projectId, storyId, {
      screenplayPatches: [
        {
          sceneId,
          op: 'upsert',
          slugline: '第1场 夜审 · 夜 · 内',
          castList: [],
          sceneRequirements: ['审讯室'],
          propRequirements: ['录音笔'],
          rawFormattedText: [
            '第1场 夜审 · 夜 · 内',
            '预计时长：90秒',
            '场景需求：审讯室',
            '道具需求：录音笔',
            '△ 林舟坐下，按下录音笔。',
          ].join('\n'),
        },
      ],
    });

    applyExchangePatches(
      db,
      projectId,
      storyId,
      {
        screenplayPatches: [
          {
            sceneId,
            op: 'upsert',
            slugline: '第1场 夜审 · 夜 · 内',
            castList: [],
            sceneRequirements: ['审讯室'],
            propRequirements: ['录音笔'],
            rawFormattedText: [
              '第1场 夜审 · 夜 · 内',
              '本场预计时长：2分钟',
              '场景需求：审讯室',
              '道具需求：录音笔',
              '△ 林舟坐下，按下录音笔，等待回答。',
            ].join('\n'),
          },
        ],
      },
      null,
      undefined,
      { preserveExistingScreenplayNotes: true },
    );

    const doc = scripts.listDocumentsByStory(projectId, storyId)[0]!;
    const blocks = scripts.listBlocks(doc.id);
    const durationNotes = blocks.filter(
      (b) => b.type === 'NOTE' && /时长/.test(b.text),
    );
    expect(durationNotes.map((b) => b.text)).toEqual(['本场预计时长：2分钟']);

    const scenes = promptScriptScenes(blocks);
    expect(scenes[0]?.estimatedDurationSeconds).toBe(120);
  });
});
