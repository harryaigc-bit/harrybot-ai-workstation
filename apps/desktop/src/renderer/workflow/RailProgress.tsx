import { useEffect, useMemo, useState } from 'react';
import type { VideoPreparationScene } from '@hairuibo/ipc-contracts';
import { requestAssistantCompose } from '../codex/assistant-compose';
import { useCreativeBriefConfirmations } from '../codex/creative-brief-flow';
import { openInWritingDesk } from '../portfolio/overview/jump-to-writing';
import { writeDefaultAssistantProvider } from '../shell/shell-preferences';
import {
  requestPortfolioTargetHandoff,
  requestPromptTargetHandoff,
} from '../prompt-workspace/prompt-handoff';
import { Icon } from '../shell/Icon';
import {
  PROMPT,
  SCRIPT,
  adoptedPromptSummary,
  assetProgress,
  buildNextActions,
  counts,
  segmentReady,
  writingProgress,
  type NextActionItem,
} from './ProductionPreparation';
import {
  RailDot,
  RailRow,
  RailSection,
  RailStepMark,
  RailSubHeader,
  RailView,
  useRailStack,
} from './RailStack';
import { useWorkflow } from './WorkflowProvider';
import { useWorkflowTasks } from './use-workflow-tasks';
import { taskStatusLabels } from './workflow-tasks';
import { GeminiMcpProgress } from './GeminiMcpProgress';

type ProgressRoute =
  | { readonly kind: 'writing' }
  | { readonly kind: 'assets' }
  | { readonly kind: 'prompts' }
  | { readonly kind: 'scene'; readonly sceneId: string }
  | { readonly kind: 'video' }
  | { readonly kind: 'running' };

const SCENE_PAGE_LIMIT = 24;

function formatRelativeUpdate(updatedAt: number | null, now: number): string {
  if (!updatedAt) return '自动同步中';
  const diffSec = Math.max(0, Math.floor((now - updatedAt) / 1000));
  if (diffSec < 60) return '刚刚更新';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins} 分钟前更新`;
  return `${Math.floor(mins / 60)} 小时前更新`;
}

function ProgressRing({
  ready,
  total,
  ratio,
  complete,
}: {
  readonly ready: number;
  readonly total: number;
  readonly ratio: number;
  readonly complete: boolean;
}): React.ReactElement {
  const r = 22;
  const circumference = 2 * Math.PI * r;
  const clamped = Math.max(0, Math.min(1, ratio));
  const offset = circumference * (1 - clamped);
  return (
    <div className="wf-progress-ring" aria-label={`生成准备 ${ready}/${total} 场就绪`}>
      <svg viewBox="0 0 56 56" aria-hidden="true">
        <circle className="wf-progress-ring-track" cx="28" cy="28" r={r} />
        <circle
          className={`wf-progress-ring-arc${complete ? ' is-ok' : ''}`}
          cx="28"
          cy="28"
          r={r}
          strokeDasharray={circumference}
          strokeDashoffset={offset}
        />
      </svg>
      <span className="wf-progress-ring-label">
        {ready}/{total}
      </span>
    </div>
  );
}

function prefillAssistant(projectId: string, text: string): void {
  requestAssistantCompose({ projectId, text, autoSend: false });
}

export function RailProgress({
  resetSignal,
  onSwitchToColab,
}: {
  readonly resetSignal: number;
  readonly onSwitchToColab: () => void;
}): React.ReactElement {
  const { project, preparation, navigate, setView } = useWorkflow();
  const { work, works, available, loading, error, updatedAt } = preparation;
  const confirmations = useCreativeBriefConfirmations(project?.projectId, work?.id);
  const confirmationSection = confirmations.length ? (
    <RailSection title="助手待确认" count={confirmations.length} odId="wf-rail-assistant-confirmations">
      {confirmations.map(({ provider, question }) => (
        <RailRow key={provider} title={question ?? ''}
          subtitle={provider === 'gemini' ? 'Antigravity' : 'Codex'}
          leading={<RailDot tone="warn" />} chevron="push"
          onClick={() => {
            writeDefaultAssistantProvider(provider);
            setView('assistant');
          }} />
      ))}
    </RailSection>
  ) : null;
  const { rows: taskRows } = useWorkflowTasks(project, true);
  const stack = useRailStack<ProgressRoute>(resetSignal);
  const [now, setNow] = useState(() => Date.now());
  const [sceneFilter, setSceneFilter] = useState<'all' | 'segmented' | 'unsegmented'>('all');
  const [sceneLimit, setSceneLimit] = useState(SCENE_PAGE_LIMIT);

  useEffect(() => {
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, [updatedAt]);

  useEffect(() => {
    setSceneFilter('all');
    setSceneLimit(SCENE_PAGE_LIMIT);
  }, [work?.id]);

  const totals = useMemo(() => (work ? counts(work.scenes) : null), [work]);
  const nextActions = useMemo(() => (work ? buildNextActions(work) : []), [work]);
  const runningRows = useMemo(
    () => taskRows.filter((row) => row.status === 'running'),
    [taskRows],
  );

  const openPortfolio = (divisionId?: string, segmentId?: string): void => {
    if (!work || !project) return;
    navigate(
      'portfolio',
      requestPortfolioTargetHandoff({
        projectId: project.projectId,
        workId: work.id,
        divisionId,
        segmentId,
      }),
    );
  };

  const openSmartForScene = (scene?: VideoPreparationScene): void => {
    if (!project || !work || !scene?.divisionId || !scene.divisionKind) return;
    navigate(
      'prompts',
      requestPromptTargetHandoff({
        projectId: project.projectId,
        workId: work.id,
        divisionId: scene.divisionId,
        divisionKind: scene.divisionKind,
        startSmartSegmentation: true,
      }),
    );
  };

  const pushForAction = (item: NextActionItem): void => {
    if (item.target === 'writing') {
      if (work && project && item.writingTab && typeof window.hairuiboAPI?.setWritingWorkspaceState === 'function') {
        void openInWritingDesk(project.projectId, work.id, item.writingNodeId, item.writingTab)
          .then((route) => navigate('writing', route), () => stack.push({ kind: 'writing' }));
        return;
      }
      stack.push({ kind: 'writing' });
      return;
    }
    if (item.target === 'characters') {
      stack.push({ kind: 'assets' });
      return;
    }
    if (item.target === 'portfolio' && item.divisionId && item.segmentId) {
      openPortfolio(item.divisionId, item.segmentId);
      return;
    }
    if (work && item.divisionId) {
      const matched = work.scenes.find((s) => s.divisionId === item.divisionId || s.id === item.divisionId);
      if (matched) {
        stack.push({ kind: 'scene', sceneId: matched.id });
        return;
      }
    }
    stack.push({ kind: 'prompts' });
  };

  const route = stack.current;

  // Fallback empty/loading root when no work is selected or available
  if (!work || !totals) {
    const emptyText = !project
      ? '打开项目后即可查看制作准备。'
      : !available
        ? '当前安装版未提供准备进度接口。'
        : error
          ? '暂时无法读取保存进度，请稍后重试。'
          : loading
            ? '正在读取剧本与素材关联…'
            : works.length > 0
              ? '请在顶部切换需要查看的作品。'
              : '项目里还没有作品，可先在左侧和 AI 助手讨论创作需求。';
    return (
      <section data-od-id="wf-production-preparation" aria-label="生视频准备">
        <RailView viewKey="progress-empty" direction={stack.direction} odId="wf-rail-panel-progress">
          <RailSection first odId="wf-rail-progress-hero">
            <p className="wf-insp-note" role="status" style={{ marginTop: 0 }}>
              {emptyText}
            </p>
          </RailSection>
          {confirmationSection}
          <GeminiMcpProgress />
        </RailView>
      </section>
    );
  }

  const { done: writingDoneCount, drafted, scripted, unlinked, outlineReady } = writingProgress(work);

  const createdPeople = work.profile.people.filter((p) => p.created);
  const { ready: assetsAllReady, missingLooks, missingVoiceprints, missingProfiles, missingImages, pendingRefinements } =
    assetProgress(work);

  const hasPartialSegmentation = totals.unsegmented > 0;
  const allPromptsAdopted =
    totals.scenes > 0 &&
    totals.unsegmented === 0 &&
    totals.segments > 0 &&
    totals.prompts === totals.segments;
  const allScenesReady =
    totals.scenes > 0 &&
    totals.unsegmented === 0 &&
    totals.segments > 0 &&
    totals.ready === totals.segments;

  // ── Level 3: Scene Detail ──
  if (route?.kind === 'scene') {
    const scene = work.scenes.find((s) => s.id === route.sceneId);
    if (!scene) {
      return (
        <section data-od-id="wf-production-preparation" aria-label="生视频准备">
          <RailView viewKey="scene-missing" direction={stack.direction} odId="wf-rail-panel-progress">
            <RailSubHeader backLabel="提示词" title="分场详情" onBack={stack.pop} />
            <RailSection first>
              <p className="wf-insp-note" style={{ marginTop: 0 }}>
                该场次已变更，请返回刷新列表。
              </p>
            </RailSection>
          </RailView>
        </section>
      );
    }
    const readyCount = scene.script === 'saved' ? scene.segments.filter(segmentReady).length : 0;
    const canSmartSegment =
      scene.segments.length === 0 && scene.script === 'saved' && scene.divisionId && scene.divisionKind;
    return (
      <section data-od-id="wf-production-preparation" aria-label="生视频准备">
        <RailView
          viewKey={`scene-${scene.id}`}
          direction={stack.direction}
          odId="wf-rail-panel-progress"
        >
          <RailSubHeader
            backLabel="提示词"
            title={scene.title}
            onBack={stack.pop}
            onExpand={() => openPortfolio(scene.divisionId ?? undefined)}
            expandTitle="在作品集查看分场"
          />
          <RailSection first>
            <dl className="wf-insp-kv-list">
              <div className="wf-insp-kv-row">
                <dt>剧本状态</dt>
                <dd>{SCRIPT[scene.script]}</dd>
              </div>
              <div className="wf-insp-kv-row">
                <dt>分场进度</dt>
                <dd>
                  {scene.segments.length > 0 ? `${readyCount}/${scene.segments.length} 段就绪` : '待制作分段'}
                </dd>
              </div>
              {scene.location && (
                <div className="wf-insp-kv-row">
                  <dt>剧本地点</dt>
                  <dd>
                    {scene.location.name} · {scene.location.assetSaved ? '参考图已入库' : '待核对'}
                  </dd>
                </div>
              )}
              {scene.cast.length > 0 && (
                <div className="wf-insp-kv-row">
                  <dt>出场人物</dt>
                  <dd>
                    {scene.cast
                      .map((c) => `${c.name}${c.missingViews.length ? '（缺视图）' : ''}`)
                      .join('、')}
                  </dd>
                </div>
              )}
            </dl>
          </RailSection>

          <RailSection
            title={scene.segments.length > 0 ? '分段清单' : '下一步'}
            count={scene.segments.length > 0 ? scene.segments.length : undefined}
          >
            {scene.segments.length > 0 ? (
              <div>
                {scene.segments.map((part, index) => {
                  const ok = segmentReady(part);
                  const refs = [
                    [part.references.images, '图'],
                    [part.references.videos, '视频'],
                    [part.references.audio, '音频'],
                  ]
                    .filter(([n]) => Number(n) > 0)
                    .map(([n, l]) => `${n} ${l}`)
                    .join(' · ');
                  return (
                    <div key={part.id} className="wf-insp-seg-card">
                      <div className="wf-insp-seg-head">
                        <span className="wf-insp-seg-title">
                          <RailDot tone={ok ? 'ok' : 'warn'} />
                          第 {index + 1} 段 · {part.durationSeconds} 秒
                        </span>
                        <button
                          type="button"
                          className="wf-insp-mini-btn"
                          onClick={() => openPortfolio(part.divisionId, part.id)}
                        >
                          定位制作段
                        </button>
                      </div>
                      <ul className="wf-insp-gap-list">
                        <li>{PROMPT[part.prompt]}</li>
                        {part.castReview && <li>待核对本段出场人物</li>}
                        {part.characters.map((ch) => (
                          <li key={`${ch.name}:${ch.look ?? ''}`}>
                            {ch.name}
                            {ch.look ? ` · ${ch.look}` : ''}
                            {ch.missingViews.length
                              ? ` · 缺${ch.missingViews.join('、')}`
                              : ' · 四视图已入库'}
                            {ch.linked ? ' · 已绑定' : ' · 待绑定'}
                          </li>
                        ))}
                        {part.materialReview && <li>待核对场景与道具清单</li>}
                        {part.materialGaps.map((gap) => (
                          <li key={gap}>{gap}</li>
                        ))}
                        <li>{refs ? `已绑定 ${refs}` : '暂无参考素材'}</li>
                      </ul>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div>
                <p className="wf-insp-note" style={{ marginTop: 0 }}>
                  {scene.script === 'saved'
                    ? '本场剧本正文已就绪，可点击「智能分段」拆解镜头。'
                    : '该场尚无剧本正文，可交由 AI 助手对照大纲补写。'}
                </p>
                <div className="wf-insp-actions-row">
                  {canSmartSegment && (
                    <button
                      type="button"
                      className="wf-insp-primary-btn"
                      onClick={() => openSmartForScene(scene)}
                    >
                      智能分段
                    </button>
                  )}
                  {scene.script !== 'saved' && project && (
                    <button
                      type="button"
                      className="wf-insp-primary-btn"
                      onClick={() =>
                        prefillAssistant(
                          project.projectId,
                          `请参照大纲为「${scene.title}」撰写并保存格式化剧本正文。`,
                        )
                      }
                    >
                      交给助手写剧本
                    </button>
                  )}
                  <button
                    type="button"
                    className="wf-insp-ghost-btn"
                    onClick={() => openPortfolio(scene.divisionId ?? undefined)}
                  >
                    打开作品集分场
                  </button>
                </div>
              </div>
            )}
          </RailSection>
        </RailView>
      </section>
    );
  }

  // ── Level 2: Writing Detail ──
  if (route?.kind === 'writing') {
    const { profile } = work;
    return (
      <section data-od-id="wf-production-preparation" aria-label="生视频准备">
        <RailView viewKey="writing" direction={stack.direction} odId="wf-rail-panel-progress">
          <RailSubHeader
            backLabel="进度"
            title="写作台"
            onBack={stack.pop}
            onExpand={() => navigate('writing')}
            expandTitle="打开写作台"
          />
          <RailSection first>
            <dl className="wf-insp-kv-list">
              <div className="wf-insp-kv-row">
                <dt>作品简介</dt>
                <dd>{profile.introductionSaved ? '已填写' : '待填写'}</dd>
              </div>
              <div className="wf-insp-kv-row">
                <dt>故事大纲</dt>
                <dd>
                  {profile.outline.acts} 幕／集 · {profile.outline.scenes} 场
                  {profile.outline.scenes > 0 && profile.outline.purposes !== undefined
                    ? ` · 目的 ${profile.outline.purposes}/${profile.outline.scenes} 场 · 节拍 ${profile.outline.scenesWithBeats ?? '待核对'}/${profile.outline.scenes} 场`
                    : ''}
                </dd>
              </div>
              <div className="wf-insp-kv-row">
                <dt>剧本正文</dt>
                <dd>{scripted}/{profile.outline.scenes} 场正文已关联{unlinked ? ` · ${unlinked} 项待核对归属` : ''}</dd>
              </div>
              <div className="wf-insp-kv-row">
                <dt>人物设定</dt>
                <dd>{drafted}/{profile.people.length} 人有设定</dd>
              </div>
              <div className="wf-insp-kv-row">
                <dt>世界观设定</dt>
                <dd>{profile.worldEntries ? `${profile.worldEntries} 条已填写` : '待填写'}</dd>
              </div>
            </dl>
          </RailSection>
          <RailSection title="操作">
            <div className="wf-insp-list">
              {!outlineReady && profile.outline.scenes > 0 && project && (
                <RailRow
                  leading={<RailDot tone="warn" />}
                  title="补全缺失的场景目的与剧情节拍"
                  trailing={
                    <button
                      type="button"
                      className="wf-insp-handoff-btn"
                      onClick={() =>
                        prefillAssistant(
                          project.projectId,
                          `请为作品《${work.title}》（storyId=${work.id}）补全故事大纲中缺失的「场景目的」和「剧情节拍」，不改写已有剧本正文。`,
                        )
                      }
                    >
                      交给助手
                    </button>
                  }
                />
              )}
              <RailRow
                leading={<Icon name="write" size={14} />}
                title="打开写作台继续编辑"
                chevron="external"
                onClick={() => navigate('writing')}
              />
            </div>
          </RailSection>
        </RailView>
      </section>
    );
  }

  // ── Level 2: Assets Detail ──
  if (route?.kind === 'assets') {
    const { people, materials } = work.profile;
    return (
      <section data-od-id="wf-production-preparation" aria-label="生视频准备">
        <RailView viewKey="assets" direction={stack.direction} odId="wf-rail-panel-progress">
          <RailSubHeader
            backLabel="进度"
            title="角色与资产"
            onBack={stack.pop}
            onExpand={() => navigate('characters')}
            expandTitle="打开角色库"
          />
          <RailSection first title="角色" count={people.length}>
            {people.length === 0 ? (
              <p className="wf-insp-note" style={{ marginTop: 0 }}>
                尚未登记出场角色。
              </p>
            ) : (
              <div className="wf-insp-list">
                {people.map((person) => {
                  const missingLook = person.looks.find((l) => l.missingViews.length > 0);
                  const gapLabel = !person.created
                    ? '待入角色库'
                    : !person.voiceprintSaved
                      ? '待生成声纹'
                      : missingLook
                        ? `缺${missingLook.missingViews.join('、')}`
                        : '已齐备';
                  const hasGap = !person.created || !person.voiceprintSaved || Boolean(missingLook);
                  const promptText = !person.created
                    ? `帮我把角色「${person.name}」建入当前作品角色库，并补齐基础档案。`
                    : !person.voiceprintSaved
                      ? `请为角色「${person.name}」生成角色声纹图和试听语音样本，并同步到声音库。`
                      : missingLook
                        ? `请为角色「${person.name}」补齐缺失的${missingLook.missingViews.join('、')}角色四视图。`
                        : null;
                  return (
                    <RailRow
                      key={person.name}
                      leading={<RailDot tone={hasGap ? 'warn' : 'ok'} />}
                      title={person.name}
                      value={gapLabel}
                      trailing={
                        hasGap && promptText && project ? (
                          <button
                            type="button"
                            className="wf-insp-handoff-btn"
                            onClick={() => prefillAssistant(project.projectId, promptText)}
                          >
                            交给助手
                          </button>
                        ) : undefined
                      }
                    />
                  );
                })}
              </div>
            )}
          </RailSection>

          <RailSection title="场景与道具素材" count={materials.length}>
            {materials.length === 0 ? (
              <p className="wf-insp-note" style={{ marginTop: 0 }}>
                暂无场景或道具清单。
              </p>
            ) : (
              <div className="wf-insp-list">
                {materials.map((item) => {
                  const kindName = item.kind === 'SCENE' ? '场景' : item.kind === 'SOUND' ? '声纹' : '道具';
                  const statusText = item.nanoRefined
                    ? '已去噪'
                    : item.imageSaved
                      ? '已入库'
                      : item.entrySaved
                        ? '待生图'
                        : '待建档';
                  return (
                    <RailRow
                      key={`${item.kind}:${item.name}`}
                      leading={<RailDot tone={item.imageSaved ? 'ok' : 'warn'} />}
                      title={`${kindName} · ${item.name}`}
                      value={statusText}
                    />
                  );
                })}
              </div>
            )}
          </RailSection>

          <RailSection>
            <RailRow
              leading={<Icon name="users" size={14} />}
              title="打开角色与资产库"
              chevron="external"
              onClick={() => navigate('characters')}
            />
          </RailSection>
        </RailView>
      </section>
    );
  }

  // ── Level 2: Prompts / Scene Checklist ──
  if (route?.kind === 'prompts') {
    const filteredScenes = work.scenes.filter((scene) =>
      sceneFilter === 'segmented'
        ? scene.segments.length > 0
        : sceneFilter === 'unsegmented'
          ? scene.segments.length === 0
          : true,
    );
    const showFilter = totals.scenes > 0 && (totals.segmented > 0 || totals.unsegmented > 0);
    return (
      <section data-od-id="wf-production-preparation" aria-label="生视频准备">
        <RailView viewKey="prompts" direction={stack.direction} odId="wf-rail-panel-progress">
          <RailSubHeader
            backLabel="进度"
            title="提示词"
            onBack={stack.pop}
            onExpand={() => setView('tasks')}
            expandTitle="在任务中心展开逐场检查"
            expandOdId="wf-rail-tasks"
          />
          <RailSection
            first
            title="场次"
            count={filteredScenes.length}
            action={
              showFilter ? (
                <select
                  className="wf-insp-select-inline"
                  aria-label="分场筛选"
                  value={sceneFilter}
                  onChange={(e) => {
                    setSceneFilter(e.target.value as 'all' | 'segmented' | 'unsegmented');
                    setSceneLimit(SCENE_PAGE_LIMIT);
                  }}
                >
                  <option value="all">全部 {work.scenes.length}</option>
                  <option value="segmented">已分段 {totals.segmented}</option>
                  <option value="unsegmented">待分段 {totals.unsegmented}</option>
                </select>
              ) : undefined
            }
          >
            {filteredScenes.length === 0 ? (
              <p className="wf-insp-note" style={{ marginTop: 0 }}>
                {work.scenes.length === 0 ? '保存剧本或创建分场后会显示场次清单。' : '当前筛选无匹配场次。'}
              </p>
            ) : (
              <div className="wf-insp-list">
                {filteredScenes.slice(0, sceneLimit).map((scene) => {
                  const readyCount =
                    scene.script === 'saved' ? scene.segments.filter(segmentReady).length : 0;
                  const stateMark: 'done' | 'active' | 'idle' =
                    scene.segments.length === 0
                      ? 'idle'
                      : readyCount === scene.segments.length && scene.script === 'saved'
                        ? 'done'
                        : 'active';
                  const canSmart =
                    scene.segments.length === 0 &&
                    scene.script === 'saved' &&
                    Boolean(scene.divisionId && scene.divisionKind);
                  return (
                    <RailRow
                      key={scene.id}
                      odId={`wf-rail-scene-${scene.id}`}
                      leading={<RailStepMark state={stateMark} />}
                      title={scene.title}
                      value={
                        scene.segments.length > 0
                          ? `${readyCount}/${scene.segments.length} 段就绪`
                          : scene.script === 'saved'
                            ? '待分段'
                            : '缺正文'
                      }
                      trailing={
                        canSmart ? (
                          <button
                            type="button"
                            className="wf-insp-mini-btn"
                            onClick={() => openSmartForScene(scene)}
                          >
                            智能分段
                          </button>
                        ) : scene.script !== 'saved' && project ? (
                          <button
                            type="button"
                            className="wf-insp-handoff-btn"
                            onClick={() =>
                              prefillAssistant(
                                project.projectId,
                                `请参照大纲为「${scene.title}」撰写并保存格式化剧本正文。`,
                              )
                            }
                          >
                            交给助手
                          </button>
                        ) : undefined
                      }
                      chevron="push"
                      onClick={() => stack.push({ kind: 'scene', sceneId: scene.id })}
                    />
                  );
                })}
                {filteredScenes.length > sceneLimit && (
                  <button
                    type="button"
                    className="wf-insp-ghost-btn"
                    style={{ marginTop: 6 }}
                    onClick={() => setSceneLimit((n) => n + SCENE_PAGE_LIMIT)}
                  >
                    显示更多场次（余 {filteredScenes.length - sceneLimit} 场）
                  </button>
                )}
              </div>
            )}
          </RailSection>
          <RailSection>
            <div className="wf-insp-metrics-line">
              分段 {totals.segmented}/{totals.scenes} · 素材 {totals.materials}/{totals.segments} · 角色{' '}
              {totals.cast}/{totals.segments} · {adoptedPromptSummary(totals)}
            </div>
          </RailSection>
        </RailView>
      </section>
    );
  }

  // ── Level 2: Video Generation Summary ──
  if (route?.kind === 'video') {
    const firstDivision = work.scenes.find((s) => s.divisionId)?.divisionId ?? undefined;
    return (
      <section data-od-id="wf-production-preparation" aria-label="生视频准备">
        <RailView viewKey="video" direction={stack.direction} odId="wf-rail-panel-progress">
          <RailSubHeader
            backLabel="进度"
            title="视频生成"
            onBack={stack.pop}
            onExpand={() => openPortfolio(firstDivision)}
            expandTitle="打开作品集生成视频"
          />
          <RailSection first>
            <dl className="wf-insp-kv-list">
              <div className="wf-insp-kv-row">
                <dt>全片就绪场次</dt>
                <dd>
                  {totals.readyScenes}/{totals.scenes} 场
                </dd>
              </div>
              <div className="wf-insp-kv-row">
                <dt>已分段内就绪</dt>
                <dd>
                  {totals.ready}/{totals.segments} 段
                </dd>
              </div>
              <div className="wf-insp-kv-row">
                <dt>待分段场次</dt>
                <dd>{totals.unsegmented} 场</dd>
              </div>
            </dl>
          </RailSection>
          <RailSection title="入口">
            <div className="wf-insp-list">
              <RailRow
                leading={<Icon name="film" size={14} />}
                title="打开作品集生成视频"
                chevron="external"
                onClick={() => openPortfolio(firstDivision)}
              />
              <RailRow
                leading={<Icon name="download" size={14} />}
                title="导出 ComfyUI 工作流包"
                chevron="expand"
                onClick={() => setView('export')}
              />
              <RailRow
                leading={<Icon name="cube" size={14} />}
                title="查看 Colab 云端算力"
                chevron="push"
                onClick={onSwitchToColab}
              />
            </div>
          </RailSection>
        </RailView>
      </section>
    );
  }

  // ── Level 2: Running Tasks Detail ──
  if (route?.kind === 'running') {
    return (
      <section data-od-id="wf-production-preparation" aria-label="生视频准备">
        <RailView viewKey="running" direction={stack.direction} odId="wf-rail-panel-progress">
          <RailSubHeader
            backLabel="进度"
            title="运行中任务"
            onBack={stack.pop}
            onExpand={() => setView('tasks')}
            expandTitle="打开任务中心"
          />
          <RailSection first title="活动任务" count={taskRows.length}>
            {taskRows.length === 0 ? (
              <p className="wf-insp-note" style={{ marginTop: 0 }}>
                当前没有正在运行或排队的任务。
              </p>
            ) : (
              <div className="wf-insp-list">
                {taskRows.slice(0, 12).map((row) => (
                  <RailRow
                    key={row.id}
                    leading={
                      <RailDot
                        tone={
                          row.status === 'running'
                            ? 'accent'
                            : row.status === 'done'
                              ? 'ok'
                              : row.status === 'failed'
                                ? 'bad'
                                : 'idle'
                        }
                        pulse={row.status === 'running'}
                      />
                    }
                    title={row.title}
                    subtitle={row.detail || row.origin}
                    value={taskStatusLabels[row.status] ?? row.status}
                    chevron="expand"
                    onClick={() => setView('tasks')}
                  />
                ))}
              </div>
            )}
          </RailSection>
        </RailView>
      </section>
    );
  }

  // ── Level 1: Root Overview ──
  const heroSub =
    totals.scenes === 0
      ? '尚未建立场次 · 先在写作台起稿'
      : allScenesReady
        ? `全片 ${totals.scenes} 场全部就绪 · 共 ${totals.segments} 段`
        : hasPartialSegmentation
          ? `${totals.segmented}/${totals.scenes} 场已分段 · ${totals.readyScenes} 场可生成`
          : `全片 ${totals.scenes} 场已分段 · ${totals.ready}/${totals.segments} 段就绪`;

  const writingState: 'done' | 'active' | 'idle' =
    writingDoneCount === 5 ? 'done' : writingDoneCount > 0 ? 'active' : 'idle';
  const assetsState: 'done' | 'active' | 'idle' = assetsAllReady
    ? 'done'
    : work.profile.people.length > 0 || work.profile.materials.length > 0
      ? 'active'
      : 'idle';
  const promptsState: 'done' | 'active' | 'idle' = allPromptsAdopted
    ? 'done'
    : totals.segmented > 0
      ? 'active'
      : 'idle';
  const videoState: 'done' | 'active' | 'idle' = allScenesReady
    ? 'done'
    : totals.readyScenes > 0 || totals.ready > 0
      ? 'active'
      : 'idle';

  const latestRunning = runningRows[0];

  return (
    <section data-od-id="wf-production-preparation" aria-label="生视频准备">
      <RailView viewKey="progress-root" direction={stack.direction} odId="wf-rail-panel-progress">
        <RailSection first odId="wf-rail-progress-hero">
          <div className="wf-insp-hero">
            <ProgressRing
              ready={totals.readyScenes}
              total={totals.scenes}
              ratio={totals.scenes > 0 ? totals.weightedReady / totals.scenes : 0}
              complete={allScenesReady}
            />
            <div className="wf-insp-hero-meta">
              <h2 className="wf-insp-hero-title" title={work.title}>
                {work.title}
              </h2>
              <div className="wf-insp-hero-sub" title={heroSub}>
                {heroSub}
              </div>
              <div className="wf-insp-hero-time">{formatRelativeUpdate(updatedAt, now)}</div>
            </div>
          </div>
        </RailSection>

        {confirmationSection}
        <GeminiMcpProgress />
        {nextActions.length > 0 && (
          <RailSection title="待处理" count={nextActions.length} odId="wf-rail-next-actions">
            <div className="wf-insp-list">
              {nextActions.map((item) => (
                <RailRow
                  key={item.key}
                  odId="wf-rail-todo-row"
                  leading={<RailDot tone="warn" />}
                  title={item.label}
                  trailing={
                    item.assistantPrompt && project ? (
                      <button
                        type="button"
                        className="wf-insp-handoff-btn"
                        data-od-id="wf-prep-next-ask"
                        onClick={() => prefillAssistant(project.projectId, item.assistantPrompt!)}
                      >
                        交给助手
                      </button>
                    ) : undefined
                  }
                  chevron="push"
                  onClick={() => pushForAction(item)}
                />
              ))}
            </div>
          </RailSection>
        )}

        <RailSection title="制作流程" odId="wf-rail-timeline">
          <div className="wf-insp-timeline">
            <RailRow
              odId="wf-rail-step-writing"
              leading={<RailStepMark state={writingState} />}
              title="写作台"
              value={
                `${writingDoneCount}/5 · 正文 ${scripted}/${work.profile.outline.scenes} 场${unlinked ? ` · ${unlinked} 项待关联` : ''}`
              }
              chevron="push"
              onClick={() => stack.push({ kind: 'writing' })}
            />
            <RailRow
              odId="wf-rail-step-assets"
              leading={<RailStepMark state={assetsState} />}
              title="角色与资产"
              value={
                [
                  `${createdPeople.length}/${work.profile.people.length} 角色`,
                  missingProfiles ? `${missingProfiles} 人待补档案` : '',
                  missingLooks ? `${missingLooks} 套待补视图` : '',
                  missingVoiceprints ? `${missingVoiceprints} 人缺声纹` : '',
                  missingImages ? `缺 ${missingImages} 张场景／道具图` : '',
                  pendingRefinements ? `${pendingRefinements} 项待去噪` : '',
                ].filter(Boolean).join(' · ')
              }
              chevron="push"
              onClick={() => stack.push({ kind: 'assets' })}
            />
            <RailRow
              odId="wf-rail-step-prompts"
              leading={<RailStepMark state={promptsState} />}
              title="提示词"
              value={`${totals.segmented}/${totals.scenes} 场分段 · ${adoptedPromptSummary(totals)}`}
              chevron="push"
              onClick={() => stack.push({ kind: 'prompts' })}
            />
            <RailRow
              odId="wf-rail-step-video"
              leading={<RailStepMark state={videoState} />}
              title="视频生成准备"
              value={`${totals.readyScenes}/${totals.scenes} 场可生成`}
              chevron="push"
              onClick={() => stack.push({ kind: 'video' })}
            />
          </div>
        </RailSection>

        {latestRunning && (
          <RailSection title="运行中" count={runningRows.length} odId="wf-rail-running-strip">
            <div className="wf-insp-list">
              <RailRow
                leading={<RailDot tone="accent" pulse />}
                title={latestRunning.title}
                subtitle={latestRunning.detail || latestRunning.origin}
                chevron="push"
                onClick={() => stack.push({ kind: 'running' })}
              />
            </div>
          </RailSection>
        )}
      </RailView>
    </section>
  );
}
