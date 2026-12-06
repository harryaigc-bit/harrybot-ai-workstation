/** @vitest-environment jsdom */
import { describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import type { AgentSettingsChange, AgentStatus } from '../../shared/agent';
import type { GeminiMcpActivity } from '../../shared/gemini-mcp-activity';
import type { GeminiRunControl, GeminiRunStatus } from '../../shared/gemini-creative-run';
import { GEMINI_STEP_WAIT_NOTICE_MS } from '../../shared/gemini-creative-run';
import { byText, press, selectOption, settle, typeInto } from '../testing/dom-helpers';
import type { FakeTemplate } from './testing/fake-workflow-api';
import { setupWorkflow } from './testing/workflow-harness';
import { enqueueSceneVideoTasks, markSceneVideoTaskStatus, updateSceneVideoTaskStage } from '../portfolio/portfolio-video-tasks';
import { readAssistantPage } from '../codex/page-context';
import { writeStoredScriptTasks } from '../prompt-workspace/script-task-queue';
import { adoptedPromptSummary, counts } from './ProductionPreparation';

const rig = setupWorkflow();

const u2 = (): Element => rig.host.querySelector('.u2') ?? document.body;
const u3 = (): Element => rig.host.querySelector('.u3') ?? document.body;
const dialog = (): Element | null => document.querySelector('.dialog');
const dialogButton = (label: string): Promise<void> =>
  press(byText(document, '.dialog .foot button', label));
const block = (id: string): Element | null => u3().querySelector(`[data-od-id="${id}"]`);
const exportButton = (): HTMLButtonElement | null =>
  u3().querySelector('[data-od-id="wf-export-cta"]');

const audited: FakeTemplate = {
  id: 'tpl-a',
  name: 'MiniMax H3 · 文生视频',
  version: 2,
  audited: true,
  format: 'COMFYUI_UI',
};
const plain: FakeTemplate = {
  id: 'tpl-b',
  name: '我的镜头模板',
  version: 1,
  audited: false,
  format: 'COMFYUI_UI',
};

/** Walks the source dialog to 《潮汐之下》 · 第一幕, whole act or one segment. */
async function pickSource(scope: 'DIVISION' | 'SEGMENT' = 'DIVISION', segment = ''): Promise<void> {
  await press(byText(u3(), 'button', '选择作品集内容'));
  await selectOption(dialog()?.querySelector('#ds-work'), 'work-film');
  await selectOption(dialog()?.querySelector('#ds-ep'), 'act-1');
  if (scope === 'SEGMENT') {
    await press(dialog()?.querySelector('[data-ds-scope="SEGMENT"]'));
    await press(byText(dialog() ?? document, '.sg', segment));
  }
  await dialogButton('确认并读取内容');
  await settle(10);
}

describe('工作流 page', () => {
  it('shows Gemini read and write evidence, and opens a pending revision without saving automatically', async () => {
    let activity: GeminiMcpActivity = { state: 'linked', entries: [] };
    let changed: ((projectId: string) => void) | undefined;
    const read = vi.fn(async () => activity);
    const previewCandidate = vi.fn().mockResolvedValue({
      previewId: 'preview', title: '临时作品', status: 'ready', summary: '补第三场',
      targetStoryId: 'work-film', candidateId: 'candidate', candidateOnly: true, citations: [],
      downstreamImpacts: [], previewMarkdown: '修订说明',
      items: [{ id: 'screenplay', label: '分场剧本', before: '原场', after: '续写场', conflict: false }],
    });
    const applyCandidate = vi.fn().mockResolvedValue({ saved: true, appliedPatchIds: ['screenplay'] });
    vi.stubGlobal('hairuiboAgent', {
      geminiActivity: read,
      onGeminiActivityChanged: (listener: (projectId: string) => void) => { changed = listener; return () => {}; },
    });
    vi.stubGlobal('hairuiboExchange', { previewCandidate, applyCandidate });
    await rig.mount(undefined, {}, 'assistant');
    const progress = () => block('wf-rail-gemini-progress');
    expect(progress()?.textContent).toContain('查看记录');
    expect(progress()?.textContent).not.toContain('等待 Gemini 发来请求');
    activity = { state: 'linked', entries: [
      { id: 'read', status: 'running', title: '读取创作内核作品', updatedAt: '2026-12-04T10:00:00Z', details: [] },
      { id: 'reported', status: 'reported', title: 'Gemini 进度上报', updatedAt: '2026-12-04T10:00:00Z',
        details: ['已读作品大纲', '目标场次：桥边', '下一步：提交本场候选'] },
      { id: 'saved', status: 'saved', title: '临时作品', storyId: 'work-film',
        updatedAt: '2026-12-04T09:50:00Z', details: ['大纲与分场 · 人物草稿与角色建档', '人物 · 小许'] },
      { id: 'review', status: 'review', title: '临时作品', storyId: 'work-film', candidateId: 'candidate',
        updatedAt: '2026-12-04T09:59:00Z', details: ['分场剧本', '正文 1 场 · 桥边'] },
      { id: 'failed', status: 'failed', title: '保存失败', updatedAt: '2026-12-04T09:58:00Z', details: ['作品已修改'] },
    ] };
    await act(async () => { changed?.('other-project'); });
    expect(progress()?.textContent).not.toContain('待审修订');
    await act(async () => { changed?.('p-1'); });
    expect(progress()?.textContent).toContain('处理中 · 读取创作内核作品');
    expect(progress()?.textContent).toContain('调用失败 · 保存失败');
    expect(progress()?.textContent).not.toContain('已读作品大纲');
    expect(progress()?.textContent).not.toContain('正文 1 场 · 桥边');
    await press(byText(progress()!, 'button', '有 1 条 Gemini 待审修订'));
    expect(previewCandidate).toHaveBeenCalledWith('work-film', 'candidate');
    expect(dialog()?.textContent).toContain('审阅 Gemini 修订');
    expect(dialog()?.textContent).not.toContain('选择另一个回执');
    expect(dialog()?.textContent).toContain('原场');
    expect(dialog()?.textContent).toContain('续写场');
    expect(applyCandidate).not.toHaveBeenCalled();
    await dialogButton('确认写入作品');
    expect(applyCandidate).toHaveBeenCalledWith('work-film', 'candidate');
    previewCandidate.mockResolvedValue({
      previewId: 'archive', title: '临时作品', status: 'ready', summary: '补第三场', archivedRevision: true,
      targetStoryId: 'work-film', citations: [], downstreamImpacts: [], previewMarkdown: '',
      items: [{ id: 'screenplay', label: '分场剧本', before: '原场', after: '续写场', conflict: false }],
    });
    activity = { state: 'linked', entries: [{
      id: 'archive', status: 'saved', title: '临时作品', storyId: 'work-film', revisionId: 'archive',
      updatedAt: '2026-12-04T10:01:00Z', details: ['分场剧本'],
    }] };
    await act(async () => { changed?.('p-1'); });
    await press(byText(progress()!, 'button', 'Gemini MCP · 已连接 · 查看记录 ›'));
    expect(block('wf-task-tab-mcp')?.getAttribute('aria-selected')).toBe('true');
    const panel = u3().querySelector('.wf-mcp-workspace')!;
    expect(panel.textContent).toContain('监听端口 43128');
    expect(byText(panel, 'button', '去写作台')).not.toBeNull();
    await press(byText(panel, 'button', '查看修订对比'));
    expect(dialog()?.textContent).toContain('Gemini 修订记录');
    expect(dialog()?.textContent).toContain('写入前');
    expect(dialog()?.textContent).toContain('写入后');
    expect(dialog()?.textContent).not.toContain('确认写入作品');
    expect(dialog()?.textContent).not.toContain('撤销候选稿');
    await dialogButton('关闭');
    await act(async () => { activity = { state: 'linked', entries: [
      ...activity.entries,
      { id: 'new-failure', status: 'failed', title: '写入失败', updatedAt: '2026-12-04T10:03:00Z', details: ['版本过期'] },
      { id: 'report-again', status: 'reported', title: 'Gemini 核对大纲', updatedAt: '2026-12-04T10:04:00Z', details: ['已读作品大纲'] },
    ] }; changed?.('p-1'); });
    expect(byText(panel, 'button', '全部 (3)')).not.toBeNull();
    expect(byText(panel, 'button', '写入与修订 (1)')).not.toBeNull();
    expect(byText(panel, 'button', '仅失败 (1)')).not.toBeNull();
    expect(panel.textContent).not.toContain('已读作品大纲');
    await press(byText(panel, 'button', '全部'));
    expect(panel.textContent).toContain('已读作品大纲');
    await press(byText(panel, 'button', '仅失败'));
    expect(panel.textContent).toContain('版本过期');
    expect(panel.textContent).not.toContain('分场剧本');
    activity = { state: 'linked', entries: [{
      id: 'read-only', status: 'done', title: '读取作品大纲', updatedAt: '2026-12-04T10:05:00Z', details: [],
    }] };
    await act(async () => { changed?.('p-1'); });
    await press(byText(panel, 'button', '写入与修订 (0)'));
    expect(panel.textContent).toContain('切换到「全部」可查看只读调用');
    await press(byText(panel, 'button', '全部 (1)'));
    expect(panel.textContent).toContain('读取作品大纲');
    expect(panel.textContent).not.toContain('切换到「全部」');
  });
  it('starts workstation automatic writing from the task center with the first ready engine', async () => {
    const startAutoCreativeRun = vi.fn().mockResolvedValue({ id: 'job-auto' });
    vi.stubGlobal('hairuiboAgent', {
      status: vi.fn().mockResolvedValue({
        assistantApi: { provider: 'custom', configured: false, model: 'qwen3:8b', baseUrl: 'http://127.0.0.1:11434/v1' },
        cli: { codex: { installed: true }, antigravity: { installed: false } },
      }),
      geminiActivity: vi.fn().mockResolvedValue({ state: 'offline', entries: [] }),
      startAutoCreativeRun,
    });
    await rig.mount(undefined, {}, 'tasks');
    await press(block('wf-task-tab-mcp'));
    await press(byText(u3(), 'button', '新建全自动创作'));
    const modal = dialog()!;
    expect(modal.querySelector('select')?.value).toBe('assistant_api');
    const inputs = modal.querySelectorAll('input');
    await typeInto(inputs[0], '渡口测试稿');
    await typeInto(modal.querySelector('textarea'), '一夜三场，接续渡口信号。');
    await selectOption(modal.querySelectorAll('select')[1], 'SHORT_DRAMA');
    await dialogButton('开始创作');
    expect(startAutoCreativeRun).toHaveBeenCalledWith('p-1', 'assistant_api', {
      title: '渡口测试稿', platform: 'SHORT_DRAMA', requirements: '一夜三场，接续渡口信号。',
      characterCount: 4, sceneCount: 12,
    });
    expect(dialog()).toBeNull();
  });
  it('counts a stale adopted prompt without making the segment ready', () => {
    const stats = counts([{
      id: 'scene', title: '夜渡', divisionId: 'scene', script: 'saved', cast: [], location: null,
      segments: [{
        id: 'segment', divisionId: 'scene', order: 0, durationSeconds: 12, prompt: 'stale',
        characters: [], castReview: false, materialReview: false, materialGaps: [],
        references: { images: 0, audio: 0, videos: 0 }, preparedWorkflow: false,
      }],
    }]);
    expect(adoptedPromptSummary(stats)).toBe('1/1 段已采用 · 1 段待更新');
    expect(stats.ready).toBe(0);
  });
  it('switches a web draft to long wait after five minutes and provides its original resume command', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    try {
      let job: GeminiRunStatus = { id: 'saved-web-job', title: '续跑稿', storyId: 'work-film',
        status: 'active', phase: 'outline', sceneCount: 3, completedScenes: 0, queuedNotes: 0,
        scenes: [], stepLabel: '分场大纲', waitingSince: Date.now(),
      };
      let changed: ((projectId: string) => void) | undefined;
      vi.stubGlobal('hairuiboAgent', {
        geminiActivity: async () => ({ state: 'linked', entries: [], runs: [job] }),
        onGeminiActivityChanged: (listener: (projectId: string) => void) => { changed = listener; return () => {}; },
        controlGeminiRun: vi.fn(),
      });
      await rig.mount(undefined, {}, 'assistant');
      await press(byText(block('wf-rail-gemini-progress')!, 'button', 'Gemini MCP · 已连接 · 查看记录 ›'));
      const panel = u3().querySelector('.wf-mcp-workspace')!;
      expect(panel.textContent).toContain('等待 Gemini 提交');
      expect(panel.textContent).not.toContain('运行中');
      await act(async () => { vi.advanceTimersByTime(GEMINI_STEP_WAIT_NOTICE_MS); });
      expect(panel.textContent).toContain('长时间未提交');
      expect(panel.textContent).toContain('分场大纲');
      await press(byText(panel, 'button', '复制 Gemini 续跑指令'));
      const instruction = panel.querySelector<HTMLTextAreaElement>('textarea[aria-label="Gemini 续跑指令"]')!.value;
      expect(instruction).toContain('saved-web-job');
      expect(instruction).toContain('next');
      expect(instruction).toContain('operationId');
      job = { ...job, batchPaused: true };
      await act(async () => { changed?.('p-1'); });
      expect(panel.textContent).toContain('等待批次续跑');
      expect(panel.textContent).not.toContain('长时间未提交');
    } finally {
      vi.useRealTimers();
    }
  });
  it('offers receipt-backed progress reconciliation in the active panel and resumes the original run', async () => {
    let job: GeminiRunStatus = { id: 'recoverable-job', title: '已保存正文', storyId: 'work-film',
      status: 'stopped', phase: 'outline', sceneCount: 6, completedScenes: 0, queuedNotes: 0,
      scenes: [], recovery: { outlinedScenes: 6, writtenScenes: 6, revision: 42 },
    };
    let changed: ((projectId: string) => void) | undefined;
    const control = vi.fn(async (_projectId: string, command: GeminiRunControl) => {
      job = { ...job, status: command.action === 'reconcile' ? 'paused' : 'active',
        phase: 'scene', completedScenes: 6, recovery: undefined,
      };
      changed?.('p-1');
      return job;
    });
    vi.stubGlobal('hairuiboAgent', {
      geminiActivity: async () => ({ state: 'linked', entries: [], runs: [job] }),
      onGeminiActivityChanged: (listener: (projectId: string) => void) => { changed = listener; return () => {}; },
      controlGeminiRun: control,
    });
    await rig.mount(undefined, {}, 'tasks');
    await press(block('wf-task-tab-mcp'));
    const active = u3().querySelector('[aria-label="自动创作"]')!;
    expect(active?.textContent).toContain('已核对 6 场大纲、6 场正文');
    await press(byText(active, 'button', '核对并同步进度'));
    expect(dialog()?.textContent).toContain('已保存正文会保留');
    expect(control).not.toHaveBeenCalled();
    await dialogButton('同步进度');
    expect(control).toHaveBeenCalledWith('p-1', {
      action: 'reconcile', jobId: 'recoverable-job', expectedRevision: 42,
    });
    await press(byText(active, 'button', '恢复供 Gemini 续跑'));
    expect(control).toHaveBeenCalledWith('p-1', { action: 'resume', jobId: 'recoverable-job' });
  });
  it('shows the saved scene count and queues a director note from the Gemini run controls', async () => {
    let job: GeminiRunStatus = { id: 'job-1', title: '测试对照稿', storyId: 'work-film',
      status: 'active', phase: 'scene', sceneCount: 3, completedScenes: 1, queuedNotes: 0,
      scenes: [{ id: 'scene-1', title: '渡口', written: true }], stepLabel: '写作 · 岸边',
    };
    let changed: ((projectId: string) => void) | undefined;
    const control = vi.fn(async (_projectId: string, command: GeminiRunControl) => {
      if (command.action === 'pause') job = { ...job, status: 'paused' };
      if (command.action === 'note') job = { ...job, queuedNotes: 1, pendingNotes: [command.text] };
      if (command.action === 'dismiss') job = { ...job, status: 'discarded' };
      changed?.('p-1');
      return job;
    });
    vi.stubGlobal('hairuiboAgent', {
      geminiActivity: async () => ({ state: 'linked', entries: [], runs: [job] }),
      onGeminiActivityChanged: (listener: (projectId: string) => void) => { changed = listener; return () => {}; },
      controlGeminiRun: control,
    });
    await rig.mount(undefined, {}, 'assistant');
    const progress = block('wf-rail-gemini-progress')!;
    expect(progress.textContent).not.toContain('1 / 3 场');
    await press(byText(progress, 'button', 'Gemini MCP · 已连接 · 查看记录 ›'));
    const panel = u3().querySelector('.wf-mcp-workspace')!;
    expect(panel.textContent).toContain('1 / 3 场');
    await press(byText(panel, 'button', '暂停'));
    expect(control).toHaveBeenCalledWith('p-1', { action: 'pause', jobId: 'job-1' });
    await typeInto(panel.querySelector('input'), '下一场保留雨声');
    await press(byText(panel, 'button', '保存批注'));
    expect(control).toHaveBeenCalledWith('p-1', { action: 'note', jobId: 'job-1', text: '下一场保留雨声' });
    expect(panel.textContent).toContain('待发 1');
    expect(panel.textContent).toContain('下一场保留雨声');
    job = { ...job, status: 'stopped', recovery: { outlinedScenes: 3, writtenScenes: 2 } };
    await act(async () => { changed?.('p-1'); });
    expect(progress.textContent).not.toContain('核对并同步进度');
    expect(panel.textContent).not.toContain('核对并同步进度');
    const history = panel.querySelector<HTMLDetailsElement>('.wf-mcp-history')!;
    expect(history.open).toBe(false);
    expect(history.textContent).toContain('自动续写已结束');
    expect(byText(panel, 'button', '暂停')).toBeNull();
    await press(byText(history, 'button', '清除记录（保留草稿）'));
    expect(dialog()?.textContent).toContain('作品草稿和已保存内容会保留');
    await dialogButton('清除记录');
    expect(control).toHaveBeenCalledWith('p-1', { action: 'dismiss', jobId: 'job-1' });
    expect(panel.querySelector('.wf-mcp-history')).toBeNull();
  });
  it('shows saved preparation and publishes precisely the selected work to the assistant', async () => {
    const works = [{ id: 'work-film', title: '潮汐之下' }, { id: 'work-drama', title: '雾港纪事' }];
    const read = vi.fn(async (args: { workId?: string }) => ({
      works,
      work: args.workId === 'work-film' ? {
        ...works[0],
        authoredSceneCount: 1,
        profile: {
          introductionSaved: true, outline: { acts: 1, scenes: 2, purposes: 2, beats: 2, scenesWithBeats: 1 }, worldEntries: 2,
          people: [{ name: '船夫', draftSaved: true, created: true, profileGaps: ['说话方式'], looks: [] }],
          materials: [{ kind: 'PROP', name: '灯笼', entrySaved: true, imageSaved: true, nanoRefined: false }],
        },
        scenes: [{
          id: 'scene-1', title: '夜渡', divisionId: 'scene-1', divisionKind: 'SCENE', script: 'saved',
          cast: [], location: null,
          segments: [{
            id: 'seg-1', divisionId: 'scene-1', order: 0, durationSeconds: 12,
            prompt: 'unadopted', castReview: false, materialReview: false,
            characters: [{ name: '船夫', look: '雨夜', missingViews: ['侧面'], linked: false }],
            references: { images: 1, videos: 0, audio: 0 },
            materialGaps: ['道具「灯笼」已入库，待绑定本段'], preparedWorkflow: false,
          }],
        }, {
          id: 'scene-2', title: '天明', divisionId: 'scene-2', divisionKind: 'SCENE', script: 'missing',
          cast: [], location: null, segments: [],
        }],
      } : null,
    }));
    await rig.mount((fake) => { Object.assign(fake.api, { portfolio: { PREPARATION: read } }); }, {}, 'tasks');
    expect(block('wf-production-preparation')?.textContent).toContain('请选择要继续制作的作品');
    await selectOption(block('wf-production-preparation')?.querySelector('select'), 'work-film');
    expect(read).toHaveBeenLastCalledWith(expect.objectContaining({ projectId: 'p-1', workId: 'work-film' }));
    expect(readAssistantPage('workflow', 'p-1').storyId).toBe('work-film');
    const progress = block('wf-production-preparation')?.textContent ?? '';
    expect(progress).toContain('1. 写作台创作');
    expect(progress).toContain('2. 角色与制作资产');
    expect(progress).toContain('3. 提示词制作');
    expect(progress).toContain('4. 视频生成');
    expect(progress).toContain('2 条已填写');
    expect(progress).toContain('3/5 项完成');
    expect(progress).toContain('1/2 场正文已关联');
    expect(progress).toContain('1 项待去噪');
    expect(block('wf-production-preparation')?.querySelectorAll('.wf-prep-pipe-node.is-ok')).toHaveLength(0);
    await press(byText(u3(), 'button', '智能分段'));
    expect(rig.navigate).toHaveBeenCalledWith('prompts', expect.stringContaining('target/scene-1/'));
    await press(byText(u3(), 'button', '手动分段'));
    expect(rig.navigate).toHaveBeenCalledWith('portfolio', expect.stringContaining('scene/scene-1/'));

    const scene = block('wf-production-preparation')?.querySelector<HTMLDetailsElement>('.wf-prep-scenes details');
    await act(async () => {
      if (!scene) throw new Error('Missing scene checklist');
      scene.open = true;
      scene.dispatchEvent(new Event('toggle'));
    });
    const text = scene?.textContent;
    expect(text).toContain('0/1 段就绪');
    expect(text).toContain('提示词待采用');
    expect(text).toContain('船夫 · 雨夜 · 缺侧面 · 待绑定到本段');
    expect(text).toContain('道具「灯笼」已入库，待绑定本段');
    await press(byText(u3(), 'button', '定位制作段'));
    expect(rig.navigate).toHaveBeenCalledWith('portfolio', expect.stringContaining('scene/scene-1/'));
  });

  it('clearly flags partial-scene segmentation (e.g. 45 segments all in Scene 1 while 23 other scenes lack segments) and prevents false 100% completion', async () => {
    const works = [{ id: 'work-24', title: '雾巷旧事：临河街28号' }];
    const scene1Segments = Array.from({ length: 45 }, (_, index) => ({
      id: `seg-${index + 1}`,
      divisionId: 'scene-1',
      order: index,
      durationSeconds: 10,
      prompt: 'ready' as const,
      characters: [{ name: '周建国', look: '默认', missingViews: [], linked: true }],
      references: { images: 1, videos: 0, audio: 0 },
      materialGaps: [],
      castReview: false,
      materialReview: false,
      preparedWorkflow: true,
    }));
    const otherScenes = Array.from({ length: 23 }, (_, index) => ({
      id: `scene-${index + 2}`,
      title: `第${index + 2}场：后续剧情`,
      divisionId: `scene-${index + 2}`,
      divisionKind: 'SCENE' as const,
      script: 'saved' as const,
      cast: [],
      location: null,
      segments: [],
    }));
    const read = vi.fn(async () => ({
      works,
      work: {
        ...works[0],
        authoredSceneCount: 24,
        profile: {
          introductionSaved: true,
          outline: { acts: 6, scenes: 24 },
          worldEntries: 5,
          people: [{ name: '周建国', draftSaved: true, created: true, profileGaps: [], looks: [], voiceprintSaved: true }],
          materials: [],
        },
        scenes: [
          {
            id: 'scene-1',
            title: '第1场：百日红纸与清晨铜锣',
            divisionId: 'scene-1',
            divisionKind: 'SCENE' as const,
            script: 'saved' as const,
            cast: [],
            location: null,
            segments: scene1Segments,
          },
          ...otherScenes,
        ],
      },
    }));

    await rig.mount((fake) => {
      Object.assign(fake.api, { portfolio: { PREPARATION: read } });
    }, {}, 'tasks');
    await selectOption(block('wf-production-preparation')?.querySelector('select'), 'work-24');

    const prep = block('wf-production-preparation');
    const text = prep?.textContent ?? '';
    expect(text).toContain('全片制作就绪');
    expect(text).toContain('1 / 24 场');
    expect(text).toContain('仅「第1场：百日红纸与清晨铜锣」已分段');
    expect(text).toContain('还有 23 场未分段');
    expect(text).toContain('1/24 场完 · 仅分 1 场');
    expect(text).toContain('当前 45 段仅来自「第1场：百日红纸与清晨铜锣」，其余 23 场尚未分段。');
    expect(text).toContain('已分场 45/45 段');
    expect(text).toContain('制作准备中');
    expect(text).not.toContain('全部就绪');

    const summaryBar = prep?.querySelector<HTMLProgressElement>('.wf-prep-summary-bar progress');
    expect(summaryBar?.max).toBe(24);
    expect(summaryBar?.value).toBe(1);

    // Filter chips isolate the 23 unsegmented scenes cleanly
    await press(byText(prep ?? document, 'button', '待分段 23'));
    const scenesListText = prep?.querySelector('.wf-prep-scenes')?.textContent ?? '';
    expect(scenesListText).toContain('第2场：后续剧情');
    expect(scenesListText).not.toContain('第1场：百日红纸与清晨铜锣');

    // U2 nav badge warns about unsegmented scenes
    expect(u2().querySelector('[data-od-id="wf-nav-tasks"]')?.textContent).toContain('23 场待分');

    // Switch right companion rail to AI Assistant hero view -> Inspector progress ring, 交给助手 prefill & in-rail drill-downs
    const composed: Array<{ projectId?: string; text?: string; autoSend?: boolean }> = [];
    const onCompose = (e: Event) => {
      composed.push((e as CustomEvent<{ projectId?: string; text?: string; autoSend?: boolean }>).detail);
    };
    window.addEventListener('hairuibo:assistant:compose', onCompose);
    try {
      await press(u2().querySelector('[data-od-id="wf-nav-assistant"]'));
      const railPrep = block('wf-production-preparation');
      expect(railPrep?.querySelector('.wf-progress-ring-label')?.textContent).toBe('1/24');
      expect(block('wf-rail-tasks')).toBeNull();
      expect(byText(railPrep ?? document, 'button', '刷新准备进度')).toBeNull();

      await press(block('wf-prep-next-ask'));
      expect(composed).toHaveLength(1);
      expect(composed[0]?.projectId).toBe('p-1');
      expect(composed[0]?.autoSend).toBe(false);
      expect(composed[0]?.text).toContain('第2场：后续剧情');

      // Drill down into 提示词 inside the rail without leaving the AI Assistant hero
      await press(block('wf-rail-step-prompts'));
      expect(block('wf-assistant-dock')?.classList.contains('is-hero')).toBe(true);
      expect(block('wf-rail-panel-progress')?.textContent).toContain('第1场：百日红纸与清晨铜锣');
      await selectOption(block('wf-rail-panel-progress')?.querySelector('select[aria-label="分场筛选"]'), 'unsegmented');
      expect(block('wf-rail-panel-progress')?.textContent).not.toContain('第1场：百日红纸与清晨铜锣');
      expect(block('wf-rail-panel-progress')?.textContent).toContain('第2场：后续剧情');

      // Drill down Level 3 into a single scene, then return cleanly
      await press(block('wf-rail-scene-scene-2')?.querySelector('.wf-insp-row-main'));
      expect(block('wf-rail-panel-progress')?.textContent).toContain('第2场：后续剧情');
      await press(block('wf-rail-back'));
      await press(block('wf-rail-back'));
      expect(block('wf-rail-progress-hero')).not.toBeNull();
    } finally {
      window.removeEventListener('hairuibo:assistant:compose', onCompose);
    }
  });

  it('combines project queues and updates the video stage without leaving the task center', async () => {
    window.localStorage.clear();
    const image = vi.fn(async () => 'data:image/png;base64,iVBORw0KGgo=');
    vi.stubGlobal('hairuiboCodex', { image });
    vi.stubGlobal('hairuiboAgent', {
      imageTasks: vi.fn(async () => [{
        id: 'image-1', title: '生成角色四视图', provider: 'GPT Image',
        status: 'done', updatedAt: '2026-11-27T03:00:00Z', imageId: 'generated-image',
      }]),
    });
    await rig.mount(undefined, {}, 'tasks');
    await press(byText(u3(), 'button', '运行记录'));
    await act(async () => {
      writeStoredScriptTasks('p-1', 'story', 'MOVIE', [{
        id: 'prompt-1', storyId: 'story', scriptId: 'script', scriptTitle: '雾巷旧事',
        sceneHeadingBlockId: 'block', sceneTitle: '百日红纸', estimatedSeconds: 13,
        policy: 'smart', direction: '', status: 'pending', createdAt: '2026-11-27T01:00:00Z',
      }]);
      const task = enqueueSceneVideoTasks('p-1', 'scene-1', [{
        scope: 'SEGMENT', label: '第一段超分', segmentIds: ['segment-1'], durationSeconds: 13,
        promptReadyCount: 1, totalSegmentCount: 1, hasStartFrame: false, hasEndFrame: false,
      }]).tasks[0]!;
      markSceneVideoTaskStatus('p-1', 'scene-1', task.id, 'running');
      updateSceneVideoTaskStage('p-1', 'scene-1', task.id, '正在云端超分');
      enqueueSceneVideoTasks('another-project', 'scene-2', [{
        scope: 'SCENE', label: '另一个项目的视频', segmentIds: [], durationSeconds: 8,
        promptReadyCount: 1, totalSegmentCount: 1, hasStartFrame: false, hasEndFrame: false,
      }]);
    });
    expect(u3().querySelectorAll('[data-od-id="wf-task-row"]')).toHaveLength(3);
    expect(u3().textContent).toContain('百日红纸');
    expect(u3().textContent).toContain('生成角色四视图');
    expect(u3().textContent).not.toContain('另一个项目的视频');
    await press(block('wf-task-filter-video'));
    expect(u3().querySelectorAll('[data-od-id="wf-task-row"]')).toHaveLength(1);
    expect(u3().textContent).toContain('正在云端超分');
    await press(block('wf-task-filter-image'));
    await press(byText(u3(), 'button', '查看结果'));
    expect(image).toHaveBeenCalledWith('generated-image', 'p-1');
    expect(dialog()?.querySelector('img')?.alt).toBe('生成角色四视图');
    window.localStorage.clear();
  });

  it('refreshes the workbench settings badge when API settings change elsewhere', async () => {
    const listeners = new Set<(change: AgentSettingsChange) => void>();
    let status: AgentStatus = {
      address: null, hosts: [], port: 43127, clients: [],
      image: { baseUrl: '', model: '', configured: false },
      projectId: null, codexStdioConfig: '',
    };
    await rig.mount(() => {
      vi.stubGlobal('hairuiboAgent', {
        status: async () => status,
        onSettingsChanged: (listener: (change: AgentSettingsChange) => void) => {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
      });
    }, {}, 'assistant');

    await press(block('wf-rail-tab-settings'));
    expect(block('wf-rail-set-assistant-api')?.textContent).toContain('未配置');
    const assistantApi = {
      provider: 'openai' as const,
      baseUrl: 'https://api.example.com/v1',
      model: 'updated-model',
      configured: true,
    };
    status = { ...status, assistantApi };
    await act(async () => {
      listeners.forEach((listener) => listener({ assistantApi }));
    });
    expect(block('wf-rail-set-assistant-api')?.textContent).toContain('updated-model · 已配置');
  });

  it('centers on the AI assistant workbench with live rail, Colab, assistant settings and ComfyUI workflow import without embedding a ComfyUI page', async () => {
    const layout = vi.fn(async (_request?: unknown) => ({ applied: true }));
    let checked = false;
    const colab = vi.fn(async (request?: { op: string }) => {
      if (request?.op === 'REFRESH') checked = true;
      return ({
      environment: {
        checked,
        cliInstalled: checked,
        cliPath: null,
        cliVersion: null,
        pythonPath: null,
        sshAvailable: false,
        sshPath: null,
      },
      auth: {
        mode: 'oauth2' as const,
        loggedIn: checked,
        email: 'creator@example.com',
        expiresIn: null,
        awaitingCode: false,
        authUrl: null,
      },
      usage: { balance: null, usageRatePerHour: null, activeAssignments: null, updatedAt: null },
      sessions: [],
      config: {
        gpu: 'L4' as const,
        highMem: false,
        mountDrive: true,
        sessionName: 'hairuibo-comfy',
        remoteComfyDir: '',
        remotePort: 8188,
        extraLaunchArgs: '',
        preStartScript: '',
        authMode: 'oauth2' as const,
        customCliPath: '',
        driveModelsDir: '',
        localModelsDir: '/content/local-models',
        videoModelPreset: 'minimax_h3_turbo' as const,
        autoDownloadMissingModels: true,
        syncModelsToLocalSsd: true,
      },
      stage: 'IDLE' as const,
      stageLabel: '已就绪',
      busy: false,
      lastError: null,
      errorGuide: null,
      driveAuthUrl: null,
      tunnel: {
        active: false,
        sessionName: null,
        localPort: null,
        remotePort: null,
        mappedUrl: null,
      },
      models: null,
      logs: [],
      });
    });
    await rig.mount((fake) => {
      Object.assign(fake.api, {
        comfyui: {
          LAYOUT: layout,
          STATE: async () => ({
            status: 'UNCONFIGURED',
            endpoint: null,
            source: null,
            revision: 1,
            frontendReady: false,
            frontendVersion: null,
            message: '尚未配置 ComfyUI',
          }),
          COLAB: colab,
          onStateChanged: () => () => undefined,
          onProgress: () => () => undefined,
          onColabChanged: () => () => undefined,
        },
      });
    }, {}, 'assistant');

    expect(block('wf-assistant-dock')?.classList.contains('is-hero')).toBe(true);
    expect(block('wf-assistant-dock-host')).not.toBeNull();
    expect(block('wf-hero-open-colab')).toBeNull();
    expect(block('wf-hero-open-settings')).toBeNull();
    expect(block('wf-rail-toggle')).not.toBeNull();
    expect(block('wf-production-preparation')).not.toBeNull();
    expect(u2().querySelector('[data-od-id="wf-nav-comfy"]')).toBeNull();
    expect(block('comfyui-mirror')).toBeNull();
    expect(layout).not.toHaveBeenCalled();

    // Switch right companion rail tabs in place without leaving the assistant hero
    await press(block('wf-rail-tab-colab'));
    expect(block('wf-rail-panel-colab')).not.toBeNull();
    expect(block('wf-workbench-rail')?.textContent).toContain('Colab 环境待检测');
    expect(colab).not.toHaveBeenCalledWith({ op: 'REFRESH' });
    await press(byText(u3(), 'button', '检测环境'));
    expect(colab).toHaveBeenCalledWith({ op: 'REFRESH' });
    expect(block('wf-workbench-rail')?.textContent).toContain('账号已登录');
    expect(block('wf-assistant-dock')?.classList.contains('is-hero')).toBe(true);

    await press(block('wf-rail-tab-workflow'));
    expect(block('wf-rail-panel-workflow')).not.toBeNull();
    expect(block('wf-comfy-import-json')).not.toBeNull();
    expect(block('wf-comfy-import-package')).not.toBeNull();
    expect(block('wf-rail-rec')).not.toBeNull();
    expect(u3().querySelectorAll('[data-od-id="wf-comfy-open-app"]')).toHaveLength(1);
    expect(block('wf-comfy-goto-colab')).not.toBeNull();
    await press(block('wf-comfy-goto-colab'));
    expect(block('wf-rail-panel-colab')).not.toBeNull();
    await press(block('wf-rail-tab-workflow'));
    await press(block('wf-comfy-open-app'));
    expect(rig.navigate).toHaveBeenCalledWith('comfyui');

    const saveAssistantApi = vi.fn(async () => ({
      address: null,
      hosts: ['127.0.0.1'],
      port: 43127,
      clients: [],
      image: { baseUrl: 'https://api.openai.com/v1', model: '', configured: false },
      assistantApi: {
        provider: 'openai' as const,
        baseUrl: 'https://api.openai.com/v1',
        model: 'gpt-4.1',
        configured: true,
      },
      nanoRefine: { available: true, autoAfterSheet: false, mode: 'all_views' as const },
      cli: {
        codex: { installed: false, source: null, label: '未检测到本机 Codex CLI' },
        antigravity: { installed: false, label: '未检测到本机反重力 Antigravity CLI（agy）' },
        claude: { installed: false, label: '未检测到本机 Claude Code CLI' },
        qwen: { installed: false, label: '未检测到本机 Qwen Code CLI' },
        npmAvailable: true,
        wingetAvailable: true,
      },
      projectId: null,
      codexStdioConfig: '[mcp_servers.hairuibo]',
      antigravityMcpConfig: '{"mcpServers":{"hairuibo":{}}}',
      genericMcpConfig: '{"mcpServers":{"hairuibo":{}}}',
    }));
    const testAssistantApi = vi.fn(async () => ({
      ok: true,
      status: 200,
      message: '连接成功，接口鉴权与网络正常。',
    }));
    const saveNanoRefine = vi.fn(async () => await saveAssistantApi());
    const installCli = vi.fn(async (provider: 'codex' | 'antigravity' | 'claude' | 'qwen') => ({
      launched: true,
      method: 'npm' as const,
      message: `正在安装 ${provider} CLI`,
    }));
    const issue = vi.fn(async () => ({
      token: 'secret-token',
      status: await saveAssistantApi(),
    }));
    vi.stubGlobal('hairuiboAgent', {
      status: vi.fn(async () => (await issue()).status),
      start: vi.fn(),
      stop: vi.fn(),
      issue,
      revoke: vi.fn(),
      saveImage: vi.fn(),
      saveAssistantApi,
      testAssistantApi,
      saveNanoRefine,
      installCli,
    });

    await press(block('wf-rail-tab-settings'));
    expect(block('wf-rail-panel-settings')).not.toBeNull();
    expect(block('wf-assistant-dock')?.classList.contains('is-hero')).toBe(true);
    await press(block('wf-rail-set-assistant-api'));
    await press(block('wf-rail-assistant-api-save'));
    expect(saveAssistantApi).toHaveBeenCalled();
    expect(testAssistantApi).toHaveBeenCalled();
    await press(block('wf-rail-back'));
    expect(block('wf-assistant-dock')?.classList.contains('is-hero')).toBe(true);

    expect(block('wf-rail-nano-row')).not.toBeNull();
    await press(block('wf-rail-nano-row')?.querySelector('input[type="checkbox"]') ?? null);
    expect(saveNanoRefine).toHaveBeenCalled();

    await press(block('wf-rail-goto-colab'));
    expect(block('wf-rail-panel-colab')).not.toBeNull();
    expect(block('wf-assistant-dock')?.classList.contains('is-hero')).toBe(true);

    // Subviews collapse into the floating pill and persist side-dock open/close + Ctrl+J
    window.localStorage.removeItem('hairuibo.workflow.sideDockOpen');
    await press(u2().querySelector('[data-od-id="wf-nav-tasks"]'));
    expect(block('wf-task-center')).not.toBeNull();
    expect(block('wf-assistant-dock')?.classList.contains('is-collapsed')).toBe(true);
    expect(u3().querySelector('.wf-assistant-dock-vertical')).toBeNull();
    const fab = u3().querySelector<HTMLElement>('.wf-assistant-fab[data-od-id="wf-assistant-dock-toggle"]');
    expect(fab).not.toBeNull();
    await press(fab);
    expect(block('wf-assistant-dock')?.classList.contains('is-collapsed')).toBe(false);
    expect(window.localStorage.getItem('hairuibo.workflow.sideDockOpen')).toBe('true');

    // Switching back to assistant hero and to colab preserves open side dock, and Ctrl+J toggles it
    await press(u2().querySelector('[data-od-id="wf-nav-assistant"]'));
    await press(u2().querySelector('[data-od-id="wf-nav-colab"]'));
    expect(block('wf-colab-view')).not.toBeNull();
    expect(block('wf-assistant-dock')?.classList.contains('is-hero')).toBe(false);
    expect(block('wf-assistant-dock')?.classList.contains('is-collapsed')).toBe(false);
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'j', ctrlKey: true, bubbles: true }));
    });
    expect(block('wf-assistant-dock')?.classList.contains('is-collapsed')).toBe(true);
    expect(window.localStorage.getItem('hairuibo.workflow.sideDockOpen')).toBe('false');
    window.localStorage.removeItem('hairuibo.workflow.sideDockOpen');

    await press(u2().querySelector('[data-od-id="wf-nav-assistant-settings"]'));
    expect(block('wf-assistant-settings-view')).not.toBeNull();
    expect(block('wf-domain-assistant')).not.toBeNull();
    expect(block('wf-channel-cli')).not.toBeNull();
    expect(block('wf-assistant-settings-view')?.textContent).not.toContain('扩展 CLI 平台');
    expect(block('wf-cli-card-gemini')).toBeNull();
    expect(block('wf-cli-install-codex')?.textContent).toBe('一键安装 Codex CLI');
    expect(block('wf-cli-install-antigravity')?.textContent).toBe('一键安装反重力 CLI');
    expect(block('wf-cli-install-claude')?.textContent).toBe('一键安装 Claude Code');
    expect(block('wf-cli-install-qwen')?.textContent).toBe('一键安装 Qwen Code');
    await press(block('wf-cli-install-claude'));
    expect(installCli).toHaveBeenCalledWith('claude');

    await press(block('wf-settings-tab-mcp'));
    expect(block('wf-channel-mcp')).not.toBeNull();
    expect(block('wf-mcp-step-1')).not.toBeNull();
    expect(block('wf-mcp-step-2')).not.toBeNull();
    expect(block('wf-mcp-copy-codex')).not.toBeNull();
    expect(block('wf-mcp-copy-antigravity')).not.toBeNull();
    expect(block('wf-mcp-copy-generic')).not.toBeNull();
    expect(block('wf-mcp-advanced-http')).not.toBeNull();

    await press(block('wf-settings-tab-api'));
    expect(block('wf-channel-api')).not.toBeNull();
    expect(block('wf-api-section-assistant')).not.toBeNull();
    expect(block('wf-fallback-image-api')).not.toBeNull();
    await press(block('wf-api-assistant-test'));
    expect(saveAssistantApi).toHaveBeenCalled();
    expect(testAssistantApi).toHaveBeenCalled();

    await press(block('wf-domain-tab-prompt'));
    expect(block('wf-domain-prompt')).not.toBeNull();
    expect(block('wf-prompt-skill-card')).not.toBeNull();
    expect(block('wf-api-section-prompt')).not.toBeNull();

    await press(block('wf-domain-tab-video'));
    expect(block('wf-domain-video')).not.toBeNull();
    expect(block('wf-video-colab-card')).not.toBeNull();
    expect(block('wf-api-section-video')).not.toBeNull();

    await press(u2().querySelector('[data-od-id="wf-nav-export"]'));
    expect(block('wf-export-comfy-bridge')).not.toBeNull();
    expect(block('comfyui-mirror')).toBeNull();
    expect(layout).not.toHaveBeenCalled();
  });

  it('keeps the export page and exposes the assistant workbench and ComfyUI workflow management in U2', async () => {
    await rig.mount();
    expect(u2().querySelector('.u2-title')?.textContent).toBe('工作流');
    expect([...u2().querySelectorAll('.nav-row .grow')].map((el) => el.textContent)).toEqual([
      'AI 助手',
      '任务中心',
      'Colab 算力',
      '助手设置',
      '工作流导出',
      '工作流模板',
      '导出记录',
    ]);
    expect(u2().querySelector('[data-od-id="wf-nav-export"]')?.getAttribute('aria-selected')).toBe(
      'true',
    );
    expect(u3().querySelector('.u3-top h1')?.textContent).toBe('工作流导出');
    expect(block('wf-empty')?.textContent).toContain('尚未选择导出内容');
    expect(u3().querySelectorAll('.pendb')).toHaveLength(3);
    expect(u3().textContent).not.toContain('演示');
  });

  it('reads the source through the service: 幕 scope, finished segments counted, unfinished ones skipped with the reason', async () => {
    await rig.mount();
    await pickSource();
    expect(rig.fake.workflow.SOURCE).toHaveBeenCalledTimes(1);
    const content = block('wf-content')?.textContent ?? '';
    expect(block('wf-export-scope')?.textContent).toBe('《潮汐之下》第一幕 · 退潮 · 导出幕');
    expect(content).toContain('2 / 3 个可导出');
    expect(content).toContain('跳过 1 个未完成');
    expect(content).toContain('共 21 秒');
    expect(content).toContain('图片 1 · 视频 0 · 音频 0');
    expect(u3().querySelector('.live')?.textContent).toContain('已读取作品集内容');
    await press(byText(u3(), 'button', '跳过 1 个未完成'));
    expect(dialog()?.textContent).toContain('第 3 段');
    expect(dialog()?.textContent).toContain('生成规划中还没有采纳的生成结果');
  });

  it('exports a single finished segment; an unfinished segment cannot be confirmed', async () => {
    await rig.mount();
    await press(byText(u3(), 'button', '选择作品集内容'));
    await selectOption(dialog()?.querySelector('#ds-work'), 'work-film');
    await selectOption(dialog()?.querySelector('#ds-ep'), 'act-1');
    await press(dialog()?.querySelector('[data-ds-scope="SEGMENT"]'));
    await press(byText(dialog() ?? document, '.sg', '第 3 段'));
    const confirm = byText(document, '.dialog .foot button', '确认并读取内容');
    expect((confirm as HTMLButtonElement).disabled).toBe(true);
    expect(dialog()?.textContent).toContain('该段未准备好，不能导出');
    await press(byText(dialog() ?? document, '.sg', '第 1 段'));
    expect((confirm as HTMLButtonElement).disabled).toBe(false);
    await dialogButton('确认并读取内容');
    await settle(10);
    expect(block('wf-export-scope')?.textContent).toContain('导出段 · 第 1 段');
  });

  it('explains why a source cannot be confirmed (no segments, nothing finished)', async () => {
    await rig.mount();
    await press(byText(u3(), 'button', '选择作品集内容'));
    await selectOption(dialog()?.querySelector('#ds-work'), 'work-drama');
    await selectOption(dialog()?.querySelector('#ds-ep'), 'ep-1');
    expect(dialog()?.textContent).toContain('这一集还没有段');
    await selectOption(dialog()?.querySelector('#ds-ep'), 'ep-2');
    expect(dialog()?.textContent).toContain('没有可导出的段，不能继续。');
  });

  it('shows a Chinese refusal when the service cannot read the chosen source', async () => {
    await rig.mount((fake) => {
      fake.control.failSource = '所选内容已不存在，请重新选择。';
    });
    await pickSource();
    expect(block('wf-error')?.textContent).toContain('所选内容已不存在，请重新选择。');
    expect(block('wf-empty')).not.toBeNull();
  });

  it('checks and exports through the service, then lists the export and opens its folder', async () => {
    await rig.mount((fake) => fake.templates.push({ ...audited }));
    await pickSource();
    expect(block('wf-check-state')?.textContent).toContain('尚未检查');
    expect(block('wf-export-reason')?.textContent).toContain('请先完成导出检查');
    expect(exportButton()?.disabled).toBe(true);
    // the only saved template is chosen for the author
    expect(block('wf-template')?.textContent).toContain('MiniMax H3 · 文生视频');
    expect(block('wf-template')?.textContent).toContain('已审计 · 可用于导出');

    await press(byText(u3(), 'button', '开始检查'));
    await settle(10);
    expect(rig.fake.calls.checks[0]?.templateIds).toEqual(['tpl-a']);
    expect(block('wf-check-state')?.textContent).toContain('检查通过，有提醒');
    expect(block('wf-check')?.textContent).toContain('2 个段通过');
    expect(block('wf-check')?.textContent).toContain('依赖的安装情况未知');
    expect(block('wf-export-reason')?.textContent).toContain('检查通过，可以导出。（1 项提醒）');
    expect(exportButton()?.disabled).toBe(false);

    await press(exportButton());
    await settle(10);
    expect(rig.fake.calls.exports).toBe(1);
    const result = block('wf-export-result')?.textContent ?? '';
    expect(result).toContain('工作流包已导出');
    expect(result).toContain('2 个生成单元');
    expect(result).toContain('已跳过 1 个未完成的段');
    expect(result).toContain('不代表工作流已在 ComfyUI 中加载或运行');
    await press(byText(block('wf-export-result') ?? document, 'button', '打开文件夹'));
    expect(rig.fake.calls.opened[0]?.action).toBe('FOLDER');

    await press(u2().querySelector('[data-od-id="wf-nav-rec"]'));
    await settle(6);
    expect(u3().querySelector('.u3-top h1')?.textContent).toBe('导出记录');
    expect(u3().querySelectorAll('[data-od-id^="wf-rec-"]')).toHaveLength(1);
    expect(u3().textContent).toContain('《潮汐之下》');
    expect(u3().textContent).toContain('已导出');
  });

  it('blocks the export when the template is not audited and says what the service reported', async () => {
    await rig.mount((fake) => fake.templates.push({ ...plain }));
    await pickSource();
    expect(block('wf-template')?.textContent).toContain('未通过适配审计 · 不能用于导出');
    await press(byText(u3(), 'button', '开始检查'));
    await settle(10);
    expect(block('wf-check-state')?.textContent).toContain('导出被阻止');
    expect(block('wf-issue-TEMPLATE_UNSUPPORTED')?.textContent).toContain(
      '缺少已验证的模型、模式和目标模板。',
    );
    expect(exportButton()?.disabled).toBe(true);
    expect(block('wf-export-reason')?.textContent).toContain('缺少已验证的模型、模式和目标模板。');
    expect(rig.fake.workflow.EXPORT).not.toHaveBeenCalled();
  });

  it('keeps the frozen model options visible, disables the ones the registry lacks, and invalidates the check on a change (D-2)', async () => {
    await rig.mount((fake) => fake.templates.push({ ...audited }), {
      models: ['minimax_h3', 'seedance_2_5'],
    });
    await pickSource();
    await press(byText(u3(), 'button', '开始检查'));
    await settle(10);
    await press(u3().querySelector('[data-mstrat="override"]'));
    const options = [...u3().querySelectorAll<HTMLOptionElement>('[data-mpick] option')];
    // the source's own model is not offered as a replacement; the other three frozen ones are listed
    expect(options.map((item) => item.value)).toEqual(['seedance_2_5', 'kling_3_0', 'veo_3_1']);
    expect(options.map((item) => item.disabled)).toEqual([false, true, true]);
    expect(options[0]?.textContent).toContain('未通过适配验证');
    expect(options[1]?.textContent).toContain('不可用：当前模型库里没有这个模型');
    // the change invalidated the earlier check
    expect(block('wf-recheck-needed')?.textContent).toContain('之前的检查结果已失效');
    expect(exportButton()?.disabled).toBe(true);
    await press(byText(block('wf-recheck-needed') ?? document, 'button', '重新检查'));
    await settle(10);
    expect(block('wf-issue-ADAPTATION_REQUIRED')).not.toBeNull();
    expect(rig.fake.calls.checks.at(-1)?.strategy).toEqual({
      kind: 'UNIFORM',
      modelId: 'seedance_2_5',
    });
    await press(
      byText(block('wf-issue-ADAPTATION_REQUIRED') ?? document, 'button', '前往作品集重新适配'),
    );
    expect(rig.navigate).toHaveBeenCalledWith('portfolio');
    await press(u3().querySelector('[data-mstrat="inherit"]'));
    expect(u3().querySelector('[data-mpick]')).toBeNull();
  });

  it('reports a cancelled folder choice and writes nothing', async () => {
    await rig.mount((fake) => {
      fake.templates.push({ ...audited });
      fake.control.cancelExport = true;
    });
    await pickSource();
    await press(byText(u3(), 'button', '开始检查'));
    await settle(10);
    await press(exportButton());
    await settle(10);
    expect(block('wf-export-cancelled')?.textContent).toContain('已取消选择保存位置');
    expect(block('wf-export-result')).toBeNull();
    expect(rig.fake.records).toHaveLength(0);
  });

  it('shows the package layout and the support scope as design text, not as results', async () => {
    await rig.mount((fake) => fake.templates.push({ ...audited }));
    await pickSource();
    await press(byText(u3(), 'button', '查看包内容'));
    expect(dialog()?.textContent).toContain('checksums.json');
    expect(dialog()?.textContent).toContain('workflows/');
    await dialogButton('关闭');
    await press(byText(u3(), 'button', '适配支持范围'));
    expect(document.querySelectorAll('[data-od-id="wf-support-matrix"] tbody tr')).toHaveLength(7);
    expect(dialog()?.textContent).toContain('不按模型名称');
  });

  it('refuses an export in a read-only project with the reason, and cannot import a template', async () => {
    await rig.mount((fake) => fake.templates.push({ ...audited }), { readOnly: true });
    await pickSource();
    await press(byText(u3(), 'button', '开始检查'));
    await settle(10);
    expect(exportButton()?.disabled).toBe(true);
    expect(block('wf-export-reason')?.textContent).toBe('项目为只读模式，不能导出工作流包。');
    await press(u2().querySelector('[data-od-id="wf-nav-tpl"]'));
    expect(
      (u3().querySelector('[data-od-id="wf-template-import"]') as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it('lists the saved templates with the audited state read from each template, and opens its details', async () => {
    await rig.mount((fake) => fake.templates.push({ ...audited }, { ...plain }));
    await press(u2().querySelector('[data-od-id="wf-nav-tpl"]'));
    await settle(6);
    expect(u3().querySelector('.u3-top h1')?.textContent).toBe('工作流模板');
    const cards = [...u3().querySelectorAll('[data-od-id^="wf-tpl-"]')];
    expect(cards).toHaveLength(2);
    expect(cards[0]?.textContent).toContain('已审计 · 可用于导出');
    expect(cards[1]?.textContent).toContain('未通过适配审计 · 不能用于导出');
    await press(byText(cards[1] ?? document, 'button', '模板详情'));
    await settle(6);
    expect(dialog()?.textContent).toContain('目标加载');
    expect(dialog()?.textContent).toContain('未测试');
    expect(dialog()?.textContent).toContain('保存映射只让模板可以复用');
  });

  it('imports an external workflow: unrecognised text inputs must be decided before saving, then the template is saved with those choices', async () => {
    await rig.mount((fake) =>
      fake.queueAnalysis({
        sourceName: '镜头模板_新.json',
        slots: [
          {
            id: 's1',
            nodeId: '6',
            inputName: 'text',
            valueType: 'STRING',
            semantic: 'positive_prompt',
          },
          {
            id: 's2',
            nodeId: '10',
            inputName: 'image',
            valueType: 'STRING',
            semantic: 'input_image',
          },
          { id: 's3', nodeId: '8', inputName: 'text', valueType: 'STRING', semantic: 'UNKNOWN' },
          { id: 's4', nodeId: '3', inputName: 'seed', valueType: 'NUMBER', semantic: 'UNKNOWN' },
        ],
        dependencies: [{ kind: 'NODE', name: 'VHS_LoadVideo' }],
      }),
    );
    await press(u2().querySelector('[data-od-id="wf-nav-tpl"]'));
    expect(u3().textContent).toContain('还没有保存的模板');
    await press(u3().querySelector('[data-od-id="wf-template-import"]'));
    expect(dialog()?.textContent).toContain('导入文件不会运行工作流');
    await press(byText(dialog() ?? document, 'button', '选择 JSON 文件'));
    await settle(10);
    expect(rig.fake.workflow.IMPORT).toHaveBeenCalledTimes(1);
    const summary = document.querySelector('[data-od-id="wf-import-summary"]')?.textContent ?? '';
    expect(summary).toContain('ComfyUI 界面格式（UI）');
    expect(summary).toContain('2 项，需要处理');
    expect(dialog()?.textContent).toContain('包含 1 项外部依赖');
    const save = (): HTMLButtonElement | null => document.querySelector('[data-imp-save]');
    expect(save()?.disabled).toBe(true);
    expect(dialog()?.textContent).toContain('还有 2 项需要处理');
    await press(document.querySelector('[data-imp-ch="s3"][data-v="neg"]'));
    await selectOption(dialog()?.querySelector('select[aria-label="参数 s4"]'), 'seed');
    expect(save()?.disabled).toBe(false);
    await typeInto(dialog()?.querySelector('#imp-name'), '雾港镜头');
    await press(save());
    await settle(10);
    expect(rig.fake.calls.saved).toEqual([
      {
        name: '雾港镜头',
        choices: [
          {
            slotId: 's3',
            role: 'negative_prompt',
            approvedBy: 'USER',
            evidence: '用户明确选择输入用途',
          },
          {
            slotId: 's4',
            role: 'parameter',
            parameter: 'seed',
            approvedBy: 'USER',
            evidence: '用户明确选择输入用途',
          },
        ],
      },
    ]);
    expect(dialog()?.textContent).toContain('“雾港镜头”');
    await act(async () => undefined);
    await dialogButton('查看模板');
    await settle(6);
    expect(u3().textContent).toContain('雾港镜头');
  });

  it('keeps the import dialog open when the file choice is cancelled and refuses nothing silently', async () => {
    await rig.mount();
    await press(u2().querySelector('[data-od-id="wf-nav-tpl"]'));
    await press(u3().querySelector('[data-od-id="wf-template-import"]'));
    await press(byText(dialog() ?? document, 'button', '选择 JSON 文件'));
    await settle(10);
    expect(rig.fake.workflow.SAVE_TEMPLATE).not.toHaveBeenCalled();
    expect(dialog()?.textContent).toContain('选择工作流文件');
  });

  it('shows the export history with each state and re-exports a record of this project', async () => {
    await rig.mount((fake) => {
      fake.seedRecord({});
      fake.seedRecord({ id: 'rec-missing', locationState: 'MISSING' });
      fake.seedRecord({
        id: 'rec-failed',
        status: 'FAILED',
        locationState: 'FAILED',
        failureReason: '目标文件夹无法写入，请换一个保存位置后重新导出。',
        manifestHashSha256: null,
      });
    });
    await press(u2().querySelector('[data-od-id="wf-nav-rec"]'));
    await settle(6);
    const rows = [...u3().querySelectorAll('[data-od-id^="wf-rec-"]')];
    expect(rows).toHaveLength(3);
    expect(rows[0]?.textContent).toContain('已导出');
    expect(rows[1]?.textContent).toContain('文件夹缺失');
    expect(rows[2]?.textContent).toContain('导出失败');
    expect(u3().textContent).toContain('不表示已在 ComfyUI 中加载或运行');
    await press(byText(rows[2] ?? document, 'button', '查看详情'));
    expect(dialog()?.textContent).toContain('目标文件夹无法写入');
    expect(
      (byText(document, '.dialog .foot button', '打开文件夹') as HTMLButtonElement).disabled,
    ).toBe(true);
    await dialogButton('关闭');
    await press(byText(rows[0] ?? document, 'button', '查看详情'));
    await press(byText(document, '.dialog .foot button', '查看清单'));
    expect(rig.fake.calls.opened[0]?.action).toBe('MANIFEST');
    await dialogButton('关闭');
    await press(byText(rows[0] ?? document, 'button', '再次导出'));
    await settle(10);
    expect(u3().querySelector('.u3-top h1')?.textContent).toBe('工作流导出');
    expect(rig.fake.workflow.SOURCE).toHaveBeenCalledTimes(1);
  });
});
