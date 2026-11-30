import { describe, expect, it } from 'vitest';
import type { PromptModelAdapter } from '@prompt-skills/h3-prompt-director';
import {
  planSegmentation,
  withSegmentationGuidance,
  SMART_SEGMENT_MAX_SECONDS,
  type SmartSegmentation,
} from './smart-segmentation';

const sixty = {
  totalSeconds: 60,
  requestedByUser: true,
  segments: [
    { seconds: 15, reason: '沙滩上的相遇结束' },
    { seconds: 15, reason: '追逐海浪结束' },
    { seconds: 15, reason: '发现贝壳结束' },
    { seconds: 15, reason: '夕阳下的收束' },
  ],
};

/** An adapter that answers with the given replies in turn and records what it was asked. */
function adapterReplying(replies: unknown[]): { adapter: PromptModelAdapter; asked: string[] } {
  const asked: string[] = [];
  let index = 0;
  const adapter = {
    capabilities: {},
    generate: async (request: { prompt: string; metadata?: Record<string, unknown> }) => {
      asked.push(request.prompt);
      expect(request.metadata?.['stage']).toBe('segmentation');
      const reply = replies[Math.min(index, replies.length - 1)];
      index += 1;
      return typeof reply === 'string' ? { text: reply } : { data: reply };
    },
  } as unknown as PromptModelAdapter;
  return { adapter, asked };
}

describe('planSegmentation — the API model decides, the app uses its answer as it is', () => {
  it('uses short-drama pacing without changing the user duration or planning response shape', async () => {
    const { adapter, asked } = adapterReplying([sixty]);
    const plan = await planSegmentation(adapter, { creationText: '{}', explicitSeconds: 60, creativeProfile: 'SHORT_DRAMA' });
    expect(asked[0]).toContain('抖音短剧台（SHORT_DRAMA）');
    expect(asked[0]).not.toContain('电影台（MOVIE）');
    expect(plan.segments).toEqual(sixty.segments);
  });

  it('asks the model for the total (a stated duration is the total) and the segments, and returns its plan unchanged', async () => {
    const { adapter, asked } = adapterReplying([sixty]);
    const plan = await planSegmentation(adapter, {
      creationText: '{"userCreationText":"一个小男孩和狗在沙滩上玩耍，720p，16：9，1分钟"}',
    });
    expect(asked).toHaveLength(1);
    expect(asked[0]).toContain('1分钟');
    expect(asked[0]).toContain('MUST be honored exactly (1分钟 = 60 seconds)');
    expect(asked[0]).toContain('at most 15 seconds');
    expect(asked[0]).toContain('NARRATIVE RHYTHM');
    expect(asked[0]).toContain('DEVELOPS to fill');
    expect(asked[0]).toContain('一个小男孩和狗在沙滩上玩耍，720p，16：9，1分钟');
    expect(plan.totalSeconds).toBe(60);
    expect(plan.requestedByUser).toBe(true);
    expect(plan.segments.map((item) => item.seconds)).toEqual([15, 15, 15, 15]);
    expect(plan.segments[0]?.reason).toBe('沙滩上的相遇结束');
  });

  it('accepts a fenced JSON text answer and the model’s own uneven segments (nothing is rebalanced)', async () => {
    const own = {
      totalSeconds: 46,
      requestedByUser: false,
      segments: [14, 10, 8, 8, 6].map((seconds) => ({ seconds, reason: 'r' })),
    };
    const { adapter } = adapterReplying(['```json\n' + JSON.stringify(own) + '\n```']);
    const plan = await planSegmentation(adapter, { creationText: '{}' });
    expect(plan.segments.map((item) => item.seconds)).toEqual([14, 10, 8, 8, 6]);
    expect(plan.requestedByUser).toBe(false);
  });

  it('a duration the user fixed is told to the model and must come back exactly', async () => {
    const { adapter, asked } = adapterReplying([
      { ...sixty, totalSeconds: 45 },
      { ...sixty, totalSeconds: 60 },
    ]);
    const plan = await planSegmentation(adapter, { creationText: '{}', explicitSeconds: 60 });
    expect(asked[0]).toContain('totalSeconds MUST be exactly 60');
    expect(asked[1]).toContain('must be exactly 60 (the user fixed it)');
    expect(plan.totalSeconds).toBe(60);
  });

  it('sends an answer that breaks the 15-second rule back once, with the reason, and uses the corrected one', async () => {
    const { adapter, asked } = adapterReplying([
      {
        totalSeconds: 60,
        requestedByUser: true,
        segments: [
          { seconds: 30, reason: 'a' },
          { seconds: 30, reason: 'b' },
        ],
      },
      sixty,
    ]);
    const plan = await planSegmentation(adapter, { creationText: '{}' });
    expect(asked).toHaveLength(2);
    expect(asked[1]).toContain('segment 1 is 30 seconds; every segment must be at most 15');
    expect(plan.segments).toHaveLength(4);
  });

  it('refuses a total that is not the sum of the segments, and reports a second refusal instead of patching it', async () => {
    const bad = {
      totalSeconds: 60,
      requestedByUser: true,
      segments: [
        { seconds: 15, reason: 'a' },
        { seconds: 15, reason: 'b' },
      ],
    };
    const { adapter, asked } = adapterReplying([bad]);
    await expect(planSegmentation(adapter, { creationText: '{}' })).rejects.toMatchObject({
      code: 'HAIRUIBO_PRM_E_0021',
    });
    expect(asked).toHaveLength(2);
    expect(asked[1]).toContain('add up to 30, not totalSeconds (60)');
  });

  it.each([
    ['not json', 'The plan is: sixty seconds.'],
    ['no segments', { totalSeconds: 60, segments: [] }],
    ['a non-positive total', { totalSeconds: 0, segments: [{ seconds: 1, reason: 'x' }] }],
    ['a runaway total', { totalSeconds: 99999, segments: [{ seconds: 15, reason: 'x' }] }],
    ['a bad segment', { totalSeconds: 15, segments: [{ seconds: 'many', reason: 'x' }] }],
  ])('rejects %s', async (_name, reply) => {
    const { adapter } = adapterReplying([reply]);
    await expect(planSegmentation(adapter, { creationText: '{}' })).rejects.toMatchObject({
      code: 'HAIRUIBO_PRM_E_0021',
    });
  });

  it('stops when cancelled, without calling the model', async () => {
    const { adapter, asked } = adapterReplying([sixty]);
    const controller = new AbortController();
    controller.abort();
    await expect(
      planSegmentation(adapter, { creationText: '{}', signal: controller.signal }),
    ).rejects.toMatchObject({ code: 'HAIRUIBO_PRM_E_0007' });
    expect(asked).toHaveLength(0);
  });

  it('honors custom maxSegmentSeconds & minSegmentSeconds and normalizes <=1s float slack onto explicitSeconds', async () => {
    const overCap = {
      totalSeconds: 30,
      requestedByUser: true,
      segments: [
        { seconds: 12, reason: '超限第一段' },
        { seconds: 9, reason: '第二段' },
        { seconds: 9, reason: '第三段' },
      ],
    };
    const validUneven = {
      totalSeconds: 30,
      requestedByUser: true,
      segments: [
        { seconds: 7, reason: '雨夜开场建立' },
        { seconds: 8, reason: '人物对话转折' },
        { seconds: 9, reason: '特写悬念递进' },
        { seconds: 5.5, reason: '收尾留白' },
      ],
    };
    const { adapter, asked } = adapterReplying([overCap, validUneven]);
    const plan = await planSegmentation(adapter, {
      creationText: '{}',
      explicitSeconds: 30,
      maxSegmentSeconds: 10,
      minSegmentSeconds: 5,
    });
    expect(asked).toHaveLength(2);
    expect(asked[0]).toContain('at most 10 seconds');
    expect(asked[1]).toContain('segment 1 is 12 seconds; every segment must be at most 10');
    expect(plan.totalSeconds).toBe(30);
    expect(plan.segments.map((item) => item.seconds)).toEqual([7, 8, 9, 6]);
    expect(plan.segments.reduce((sum, item) => sum + item.seconds, 0)).toBe(30);
  });

  it('distributes small multi-segment arithmetic drift across segments when explicitSeconds is fixed', async () => {
    const { adapter } = adapterReplying([
      {
        totalSeconds: 480,
        requestedByUser: true,
        segments: Array.from({ length: 40 }, (_, i) => ({
          seconds: i < 37 ? 12 : 11,
          reason: `Beat ${i + 1}`,
          characters: i === 0 ? ['周建国'] : ['林知夏'],
          scenes: ['栖霞里19号内天井与百年桂花树'],
          props: [],
        })),
      },
    ]);
    const plan = await planSegmentation(adapter, {
      creationText: '{"scene":"第1场"}',
      explicitSeconds: 480,
      maxSegmentSeconds: 15,
      minSegmentSeconds: 5,
    });
    expect(plan.segments).toHaveLength(40);
    expect(plan.segments.reduce((sum, item) => sum + item.seconds, 0)).toBe(480);
    expect(plan.segments.every((item) => item.seconds >= 5 && item.seconds <= 15)).toBe(true);
    expect(plan.segments[0]?.characters).toEqual(['周建国']);
  });
});

const seg: SmartSegmentation = {
  plan: sixty,
  basis: 'model',
  maxSegmentSeconds: SMART_SEGMENT_MAX_SECONDS,
  skill: 'director',
};

describe('withSegmentationGuidance — the model’s plan goes to the skill', () => {
  const request = (purpose: string) => ({ purpose, prompt: 'Stage Context: {}' });

  it('hands the planning stages that own boundaries the model’s segmentation, to be followed and developed to fill the duration', () => {
    for (const purpose of ['story_analyze', 'storyboard_plan', 'quick_generate', 'director_plan']) {
      const guided = withSegmentationGuidance(request(purpose), seg);
      expect(guided.prompt.startsWith('Stage Context: {}')).toBe(true);
      expect(guided.prompt).toContain('Plan the whole 60 seconds');
      expect(guided.prompt).toContain('1. 15s — 沙滩上的相遇结束');
      expect(guided.prompt).toContain('4. 15s — 夕阳下的收束');
      expect(guided.prompt).toContain('at most 15 seconds');
      expect(guided.prompt).toContain('DEVELOP the content to fill the duration');
      expect(guided.prompt).toContain('segmentProposal');
    }
  });

  it('leaves the other stages (emotion, repair, precision) and an OFF switch untouched', () => {
    for (const purpose of ['emotion_direct', 'repair', 'precision_plan', 'h3_render']) {
      const original = request(purpose);
      expect(withSegmentationGuidance(original, seg)).toBe(original);
    }
    const original = request('director_plan');
    expect(withSegmentationGuidance(original, undefined)).toBe(original);
  });

  it('never changes the request it was given', () => {
    const original = request('director_plan');
    withSegmentationGuidance(original, seg);
    expect(original.prompt).toBe('Stage Context: {}');
  });

  it('passes entityCatalog to the planner, sanitizes per-segment characters/scenes/props, and forwards them in guidance', async () => {
    const { adapter, asked } = adapterReplying([
      {
        totalSeconds: 20,
        requestedByUser: false,
        segments: [
          {
            seconds: 10,
            reason: '街口对峙',
            characters: ['林之夏', '林之夏', '  陈默  ', '', ''],
            scenes: ['古城长街', '客栈大堂', '多余第三场景'],
            props: ['炎龙剑', '油纸伞', '灯笼', '玉佩', '多余第五道具'],
          },
          {
            seconds: 10,
            reason: '雨夜离去',
            characters: ['林之夏'],
            scenes: ['雨夜长巷'],
            props: [],
          },
        ],
      },
    ]);
    const plan = await planSegmentation(adapter, {
      creationText: '{"authoredScript":"第1场"}',
      entityCatalog: {
        characters: ['林之夏', '陈默'],
        scenes: ['古城长街', '雨夜长巷'],
        props: ['炎龙剑', '油纸伞'],
      },
    });
    expect(asked[0]).toContain('Candidate characters: 林之夏, 陈默');
    expect(asked[0]).toContain('Candidate scenes: 古城长街, 雨夜长巷');
    expect(asked[0]).toContain('Candidate props: 炎龙剑, 油纸伞');
    expect(plan.segments[0]).toEqual({
      seconds: 10,
      reason: '街口对峙',
      characters: ['林之夏', '陈默'],
      scenes: ['古城长街', '客栈大堂'],
      props: ['炎龙剑', '油纸伞', '灯笼', '玉佩'],
    });
    expect(plan.segments[1]).toEqual({
      seconds: 10,
      reason: '雨夜离去',
      characters: ['林之夏'],
      scenes: ['雨夜长巷'],
      props: [],
    });

    const guided = withSegmentationGuidance(request('director_plan'), {
      plan,
      basis: 'model',
      maxSegmentSeconds: SMART_SEGMENT_MAX_SECONDS,
      skill: 'director',
    });
    expect(guided.prompt).toContain(
      '1. 10s — 街口对峙 [characters: 林之夏, 陈默; scenes: 古城长街, 客栈大堂; props: 炎龙剑, 油纸伞, 灯笼, 玉佩]',
    );
  });
});
