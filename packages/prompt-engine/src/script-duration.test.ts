import { describe, expect, it } from 'vitest';
import type { PromptConfiguration } from '@hairuibo/prompt-domain';
import { buildPromptContext } from './context-adapter';
import type { PromptSourceFacts } from './fact-contract';

const config: PromptConfiguration = {
  professionalLevel: 'director',
  tokenMode: 'balanced',
  generationMode: 't2v',
  targetModel: 'minimax_h3',
  modelVersion: 'h3',
  outputMode: 'hairuibo_native_h3',
};

function makeScriptFacts(headingText: string): PromptSourceFacts {
  const now = '2026-11-22T00:00:00.000Z';
  const projectId = '11111111-1111-4111-8111-111111111111';
  const scriptId = '22222222-2222-4222-8222-222222222222';
  const storyId = '33333333-3333-4333-8333-333333333333';
  const headingId = '44444444-4444-4444-8444-444444444444';
  const blockId = '55555555-5555-4555-8555-555555555555';
  return {
    project: {
      source: {
        owner: 'Project',
        sourceId: projectId,
        projectId,
        revision: now,
        scope: 'PROJECT',
      },
      value: {
        id: projectId,
        name: '时长传递测试',
        description: null,
        status: 'ACTIVE',
        archiveStatus: 'ACTIVE',
        storagePath: '/tmp/test',
        metadata: null,
        createdAt: now,
        updatedAt: now,
      } as never,
    },
    script: {
      source: {
        owner: 'Screenplay',
        sourceId: scriptId,
        projectId,
        revision: 1,
        scope: 'PROJECT',
      },
      value: {
        document: {
          id: scriptId,
          projectId,
          storyId,
          title: '长街灯火',
          status: 'ACTIVE',
          contentVersion: 1,
          createdAt: now,
          updatedAt: now,
        },
        blocks: [
          {
            id: headingId,
            documentId: scriptId,
            projectId,
            index: 0,
            type: 'SCENE_HEADING',
            text: headingText,
            sceneId: null,
            createdAt: now,
            updatedAt: now,
          },
          {
            id: blockId,
            documentId: scriptId,
            projectId,
            index: 1,
            type: 'ACTION',
            text: '林知夏走在青石板老街上。',
            sceneId: null,
            createdAt: now,
            updatedAt: now,
          },
        ],
      } as never,
    },
    characters: [],
    assets: [],
    expressions: [],
    actions: [],
    dialogues: [],
    idioms: [],
    anchors: [],
    blocking: [],
    places: [],
    routes: [],
    requiredFacts: [],
  };
}

describe('buildPromptContext script estimated duration', () => {
  it('propagates scene estimatedDurationSeconds into coreContext.targetDuration and lets controls.targetDuration override', async () => {
    const facts = makeScriptFacts('第1场 外/内景 栖霞里老街与19号天井 日（梅雨初晴） 预计时长：8分钟');
    const fromHeading = await buildPromptContext(
      facts,
      { kind: 'SCRIPT', sceneHeadingBlockId: '44444444-4444-4444-8444-444444444444' },
      config,
    );
    expect(fromHeading.coreContext.targetDuration).toBe(480);

    const overridden = await buildPromptContext(
      facts,
      { kind: 'SCRIPT', sceneHeadingBlockId: '44444444-4444-4444-8444-444444444444' },
      config,
      { targetDuration: 60 },
    );
    expect(overridden.coreContext.targetDuration).toBe(60);

    const noDuration = await buildPromptContext(
      makeScriptFacts('第2场 外景 天台 夜'),
      { kind: 'SCRIPT', sceneHeadingBlockId: '44444444-4444-4444-8444-444444444444' },
      config,
    );
    expect(noDuration.coreContext.targetDuration).toBeUndefined();
  });
});
