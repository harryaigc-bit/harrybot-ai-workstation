import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import type { CreativeRunBrief } from '../../shared/gemini-creative-run';
import { useWorkspaceFixture } from '../../../../../packages/prompt-workspace/src/testing/workspace-fixture';
import { exchangeRevision } from '../exchange/exchange-review';
import { readExchangeSnapshot } from '../exchange/export-creative-pack';
import { inferCreativeWithApi } from './creative-auto-drivers';
import { CreativeAutoRunner, parseCreativeAutoResponse, type CreativeAutoInference } from './creative-auto-runner';
import { invokeCreativeWork } from './creative-work';
import { controlCreativeRun, invokeCreativeRun, listCreativeRuns, type CreativeRunStep } from './gemini-creative-run';

const brief: CreativeRunBrief = {
  title: '雨夜渡口', platform: 'MOVIE', requirements: '船夫守住一盏灯', characterCount: 1, sceneCount: 1,
};
const foundation = { patches: { briefPatch: { synopsis: '船夫在雨夜决定渡河。' },
  worldBiblePatch: { spacetimeBackground: '民国雨夜', socialDailyLife: '靠摆渡来往',
    powerOrder: '船主决定停航', specialMechanics: '无超自然机制', conflictPressure: '雨越下越大',
    audiovisualTone: '湿冷低光', continuityHardRules: ['只有一盏信号灯'] } } };
const cast = { patches: { characterPatches: [{
  op: 'upsert', characterId: null, tempCharacterKey: 'ferryman', stage: 'formal_archive',
  name: '摆渡人', identity: '船夫', coreGoal: '看清航道', personality: '谨慎', speechStyle: '短句',
}] } };
const outline = { patches: { outlinePatch: {
  containers: [{ op: 'upsert', containerType: 'ACT', containerId: null, tempContainerKey: 'a1', index: 1, title: '第一幕' }],
  scenes: [{ op: 'upsert', sceneId: null, tempSceneKey: 's1', parentContainerRef: 'a1', sceneCode: '1',
    title: '渡口', location: '渡口', intExt: '外', timeOfDay: '夜', summary: '雨中举灯', purpose: '确认航道',
    beats: ['走近岸边', '举灯', '看见航道'], spatialAnchor: { north: '河', south: '村', east: '小路', west: '船棚' } }],
} }, sceneCast: [{ sceneRef: 's1', names: ['摆渡人'], dayIndex: 1 }] };
const body = '△雨点打灭岸边的灯。';

function stepFromPrompt(request: CreativeAutoInference): Omit<CreativeRunStep, 'operationId'> {
  return JSON.parse(request.prompt.split('\n')[2]!) as Omit<CreativeRunStep, 'operationId'>;
}

function validReply(request: CreativeAutoInference): string {
  const step = stepFromPrompt(request);
  switch (step.phase) {
    case 'foundation': return JSON.stringify(foundation);
    case 'cast':
    case 'cast_skeleton':
    case 'character_deepen':
      return JSON.stringify(cast);
    case 'outline': return JSON.stringify(outline);
    case 'scene': return JSON.stringify({ patches: { screenplayPatches: [{
      op: 'upsert', sceneId: step.sceneId, slugline: '渡口 夜外', rawFormattedText: body, castList: ['摆渡人'],
      continuityCheck: { characterGoals: '看清航道', previousSceneCarryover: '首场', informationBoundary: '看不清对岸' },
    }] }, ledger: { storyTimeLabel: '雨夜', epistemicState: {}, propHolders: { 灯: '岸边' }, wardrobeAndInjury: {} } });
    case 'audit': return JSON.stringify({ audit: { summary: '道具位置连续', issues: [] } });
  }
}

describe('automatic creative response extraction', () => {
  it('reads a plain object', () => {
    expect(parseCreativeAutoResponse('  {"title":"渡口"}  ')).toEqual({ title: '渡口' });
  });

  it('reads the first valid object in fenced JSON with CRLF and explanatory prose', () => {
    const reply = [
      '以下是整理好的回复。',
      '```json', '[{"title":"不要提取数组元素"}]', '```',
      '```JSON', '{"title":"渡口"}', '```',
      '```', '{"title":"后一个对象"}', '```',
      '以上是本场需要的内容。',
    ].join('\r\n');
    expect(parseCreativeAutoResponse(reply)).toEqual({ title: '渡口' });
  });

  it('reads a bare object wrapped in prose', () => {
    expect(parseCreativeAutoResponse('结果如下：\n{"title":"渡口","detail":{"weather":"雨"}}\n以上。'))
      .toEqual({ title: '渡口', detail: { weather: '雨' } });
  });

  it.each(['[1, 2]', '[{"title":"也不是对象"}]', '```json\n[{"title":"不能提取数组元素"}]\n```', 'null', '没有 JSON', '{不合法}'])(
    'rejects a non-object or malformed reply %s', (reply) => {
      expect(() => parseCreativeAutoResponse(reply)).toThrow(SyntaxError);
    },
  );

  it('keeps the response length limit', () => {
    expect(() => parseCreativeAutoResponse(' '.repeat(1_000_001))).toThrow(SyntaxError);
  });
});

describe('workstation automatic creative runs', () => {
  const work = useWorkspaceFixture();

  function harness(infer: (request: CreativeAutoInference) => Promise<string>, stepTimeoutMs?: number) {
    const changed = vi.fn();
    const project = { projectId: work.projectId, db: work.db, check: vi.fn(), readOnly: false };
    const runner = new CreativeAutoRunner({ infer, changed, library: () => null, stepTimeoutMs });
    const status = () => listCreativeRuns(work.db, work.projectId)[0];
    return { runner, project, status, changed };
  }

  function mockDeadlineClock() {
    vi.useFakeTimers();
    // Node implements AbortSignal.timeout with internal timers, so bridge it to the test clock.
    return vi.spyOn(AbortSignal, 'timeout').mockImplementation((duration) => {
      const deadline = new AbortController();
      setTimeout(() => deadline.abort(), duration);
      return deadline.signal;
    });
  }

  it('automatically crosses the persisted checkpoint and writes all five phases', async () => {
    const infer = vi.fn(async (request: CreativeAutoInference) => validReply(request));
    const { runner, project, status, changed } = harness(infer);
    const job = runner.start(project, 'codex', brief);
    expect(job).toMatchObject({ driver: 'codex', autoRunning: true, phase: 'foundation' });
    await vi.waitFor(() => expect(status()).toMatchObject({ status: 'done', completedScenes: 1 }));
    expect(infer.mock.calls.map(([request]) => stepFromPrompt(request).phase))
      .toEqual(['foundation', 'cast', 'outline', 'scene', 'audit']);
    expect(runner.isRunning(project.projectId, job.id)).toBe(false);
    expect(changed).toHaveBeenCalledWith(project.projectId, status()?.storyId);
    expect(JSON.stringify(readExchangeSnapshot(work.db, project.projectId, status()!.storyId!).snapshot)).toContain(body);
    expect(invokeCreativeRun(work.db, project.projectId, randomUUID(), false, { action: 'list' }).jobs).toEqual([]);
    expect(() => invokeCreativeRun(work.db, project.projectId, randomUUID(), false, { action: 'next', jobId: job.id }))
      .toThrow('另一创作途径接管');
  });

  it('feeds JSON and local state-machine validation errors into retries of the same step', async () => {
    const infer = vi.fn(async (request: CreativeAutoInference) => validReply(request));
    infer.mockResolvedValueOnce('unavailable json');
    infer.mockResolvedValueOnce(JSON.stringify({ patches: { briefPatch: {}, worldBiblePatch: {} } }));
    const { runner, project, status } = harness(infer);
    runner.start(project, 'assistant_api', brief);
    await vi.waitFor(() => expect(status()?.status).toBe('done'));
    const prompts = infer.mock.calls.map(([request]) => request.prompt);
    expect(prompts[1]).toContain('完整的 JSON 对象');
    expect(prompts[2]).toContain('七个世界观分区');
    expect(infer.mock.calls.slice(0, 3).map(([request]) => stepFromPrompt(request).phase))
      .toEqual(['foundation', 'foundation', 'foundation']);
  });

  it('pauses after three corrections, preserves a saved scene, and resumes the pending audit', async () => {
    let available = false;
    const infer = vi.fn(async (request: CreativeAutoInference) =>
      stepFromPrompt(request).phase === 'audit' && !available ? '{}' : validReply(request));
    const { runner, project, status } = harness(infer);
    const job = runner.start(project, 'antigravity', brief);
    await vi.waitFor(() => expect(status()).toMatchObject({ status: 'paused', completedScenes: 1, lastError: expect.stringContaining('三次纠错') }));
    const storyId = status()!.storyId!;
    const saved = readExchangeSnapshot(work.db, project.projectId, storyId).snapshot;
    expect(JSON.stringify(saved)).toContain(body);
    expect(() => invokeCreativeWork(work.db, project.projectId, randomUUID(), false, 'save_creative_work', {
      operationId: randomUUID(), target: { kind: 'existing', storyId, expectedRevision: exchangeRevision(saved) },
      patches: { briefPatch: { synopsis: '试图在任务中心之外改写' } },
    })).toThrow('由工作站全自动创作任务管理');
    expect(infer.mock.calls.filter(([request]) => stepFromPrompt(request).phase === 'audit')).toHaveLength(4);
    available = true;
    expect(runner.resume(project, job.id)).toMatchObject({ autoRunning: true, phase: 'audit' });
    await vi.waitFor(() => expect(status()?.status).toBe('done'));
    expect(status()?.lastError).toBeUndefined();
    expect(readExchangeSnapshot(work.db, project.projectId, storyId).snapshot).toEqual(saved);
  });

  it('aborts a pending inference on pause and ignores late output before resuming with a new engine', async () => {
    let deliver: ((value: string) => void) | undefined;
    const infer = vi.fn(async (request: CreativeAutoInference) => validReply(request))
      .mockImplementationOnce(() => new Promise((resolve) => { deliver = resolve; }));
    const { runner, project, status } = harness(infer);
    const job = runner.start(project, 'codex', brief);
    await vi.waitFor(() => expect(deliver).toBeTypeOf('function'));
    expect(() => runner.start(project, 'codex', brief)).toThrow('已有');
    controlCreativeRun(work.db, project.projectId, { action: 'pause', jobId: job.id });
    runner.abort(project.projectId, job.id);
    expect(infer.mock.calls[0]?.[0].signal.aborted).toBe(true);
    deliver!(JSON.stringify(foundation));
    expect(status()).toMatchObject({ status: 'paused', storyId: null });
    runner.resume(project, job.id, 'assistant_api');
    await vi.waitFor(() => expect(status()).toMatchObject({ status: 'done', driver: 'assistant_api' }));
  });

  it('takes over a paused Gemini draft and stops it when the project closes', async () => {
    const infer = vi.fn((_request: CreativeAutoInference) => new Promise<string>(() => {}));
    const { runner, project, status } = harness(infer);
    const jobId = randomUUID();
    const remote = (input: object) => invokeCreativeRun(work.db, project.projectId, jobId, false, { ...input, jobId });
    const step = remote({ ...brief, action: 'start' }).step!;
    const saved = remote({ ...foundation, action: 'submit', operationId: step.operationId }).job!;
    controlCreativeRun(work.db, project.projectId, { action: 'pause', jobId });
    runner.resume(project, jobId, 'codex');
    await vi.waitFor(() => expect(infer).toHaveBeenCalled());
    expect(stepFromPrompt(infer.mock.calls[0]![0]).phase).toBe('cast');
    runner.stopAll();
    expect(infer.mock.calls[0]![0].signal.aborted).toBe(true);
    expect(status()).toMatchObject({ status: 'paused', storyId: saved.storyId, driver: 'codex' });
  });

  it('pauses a stalled step when its three-minute deadline aborts the request', async () => {
    const deadline = new AbortController();
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(deadline.signal);
    try {
      const infer = vi.fn((_request: CreativeAutoInference) => new Promise<string>(() => {}));
      const { runner, project, status } = harness(infer);
      runner.start(project, 'codex', brief);
      await vi.waitFor(() => expect(infer).toHaveBeenCalledOnce());
      expect(timeout).toHaveBeenCalledWith(180_000);
      deadline.abort();
      await vi.waitFor(() => expect(status()).toMatchObject({
        status: 'paused', storyId: null, lastError: expect.stringContaining('超时'),
      }));
      expect(infer.mock.calls[0]![0].signal.aborted).toBe(true);
    } finally {
      timeout.mockRestore();
    }
  });

  it('gives a correction attempt a fresh deadline and preserves strict schema checks', async () => {
    const timeout = mockDeadlineClock();
    try {
      const invalid = JSON.stringify({ ...foundation, extraField: '不允许的额外字段' });
      const infer = vi.fn(async (request: CreativeAutoInference) => validReply(request))
        .mockImplementationOnce(() => new Promise((resolve) => setTimeout(() => resolve(invalid), 50)))
        .mockImplementationOnce(() => new Promise((resolve) => setTimeout(() => resolve(JSON.stringify(foundation)), 50)));
      const { runner, project, status } = harness(infer, 80);
      runner.start(project, 'codex', brief);

      await vi.advanceTimersByTimeAsync(80);
      expect(infer).toHaveBeenCalledTimes(2);
      expect(infer.mock.calls[1]![0].prompt).toContain('extraField');
      expect(infer.mock.calls[0]![0].signal.aborted).toBe(true);
      expect(infer.mock.calls[1]![0].signal.aborted).toBe(false);
      expect(status()).toMatchObject({ status: 'active', phase: 'foundation', storyId: null });

      await vi.advanceTimersByTimeAsync(20);
      expect(status()).toMatchObject({ status: 'done', completedScenes: 1 });
      expect(status()?.storyId).toBeTruthy();
      expect(status()?.lastError).toBeUndefined();
      expect(timeout.mock.calls[0]).toEqual([80]);
      expect(timeout.mock.calls[1]).toEqual([80]);
    } finally {
      timeout.mockRestore();
      vi.useRealTimers();
    }
  });

  it('pauses when a single attempt exceeds its configured deadline', async () => {
    const timeout = mockDeadlineClock();
    try {
      const infer = vi.fn((_request: CreativeAutoInference) => new Promise<string>((resolve) => {
        setTimeout(() => resolve(JSON.stringify(foundation)), 100);
      }));
      const { runner, project, status } = harness(infer, 80);
      const job = runner.start(project, 'codex', brief);
      await vi.advanceTimersByTimeAsync(80);
      expect(infer).toHaveBeenCalledOnce();
      expect(infer.mock.calls[0]![0].signal.aborted).toBe(true);
      expect(status()).toMatchObject({
        status: 'paused', phase: 'foundation', storyId: null, lastError: expect.stringContaining('超时'),
      });
      expect(runner.isRunning(project.projectId, job.id)).toBe(false);
      await vi.advanceTimersByTimeAsync(20);
      expect(status()).toMatchObject({ status: 'paused', storyId: null });
    } finally {
      timeout.mockRestore();
      vi.useRealTimers();
    }
  });
});

describe('automatic writing API requests', () => {
  const request: CreativeAutoInference = {
    driver: 'assistant_api', systemPrompt: 'JSON system', prompt: 'Return JSON', signal: new AbortController().signal,
  };
  it('retries unsupported JSON mode without changing endpoint or sending tools', async () => {
    const send = vi.fn<typeof fetch>().mockResolvedValueOnce(new Response('unsupported response_format', { status: 400 }))
      .mockResolvedValueOnce(Response.json({ choices: [{ message: { content: '{}' } }] }));
    await expect(inferCreativeWithApi({ provider: 'custom', baseUrl: 'http://127.0.0.1:11434/v1', model: 'test', secret: null }, request, send))
      .resolves.toBe('{}');
    const headers = send.mock.calls.map(([url, init]) => ({ url, body: JSON.parse(String(init?.body)) }));
    expect(headers[0]).toMatchObject({ url: 'http://127.0.0.1:11434/v1/chat/completions', body: { response_format: { type: 'json_object' } } });
    expect(headers[1]?.body).not.toHaveProperty('response_format');
    expect(headers[1]?.body).not.toHaveProperty('tools');
  });

  it('uses Anthropic messages and returns fixed errors on authorization failure', async () => {
    const send = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({ content: [{ type: 'text', text: '{}' }] }))
      .mockResolvedValueOnce(new Response('private stderr and token', { status: 401 }));
    const connection = { provider: 'anthropic' as const, baseUrl: 'https://api.anthropic.com/v1', model: 'test', secret: 'fixture' };
    await expect(inferCreativeWithApi(connection, request, send)).resolves.toBe('{}');
    expect(send.mock.calls[0]).toMatchObject(['https://api.anthropic.com/v1/messages', { headers: { 'x-api-key': 'fixture' } }]);
    await expect(inferCreativeWithApi(connection, request, send)).rejects.toMatchObject({ code: 'CREATIVE_AUTO_AUTH', message: '创作接口未完成请求。' });
  });
});
