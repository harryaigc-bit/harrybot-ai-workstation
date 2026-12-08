import { useEffect, useMemo, useRef, useState } from 'react';
import type { VideoPreparationSopStage } from '@hairuibo/ipc-contracts';
import type { GeminiRunPhase, GeminiRunStatus } from '../../shared/gemini-creative-run';
import type { GeminiMcpActivity, GeminiMcpActivityEntry } from '../../shared/gemini-mcp-activity';
import { requestAssistantCompose } from '../codex/assistant-compose';
import { openInWritingDesk } from '../portfolio/overview/jump-to-writing';
import {
  requestPortfolioTargetHandoff,
  requestPromptTargetHandoff,
} from '../prompt-workspace/prompt-handoff';
import { Icon } from '../shell/Icon';
import { ExchangeDialog } from '../writing-desk/creative-pack/ExchangeDialog';
import { counts } from './ProductionPreparation';
import {
  SOP_PHASE_META,
  SOP_STAGE_DEFS,
  stageMetric,
} from './sop-stages';
import { useWorkflow } from './WorkflowProvider';

type StageStatus = VideoPreparationSopStage['status'];

const PHASES_5: readonly GeminiRunPhase[] = ['foundation', 'cast', 'outline', 'scene', 'audit'];

const RUN_PHASE_LABEL: Record<GeminiRunPhase, string> = {
  foundation: '简介与世界观',
  cast: '角色建档',
  cast_skeleton: '角色建档',
  character_deepen: '角色深化',
  outline: '分场大纲',
  scene: '剧本正文',
  audit: '连戏审校',
  complete: '已完成',
};

const FEED_TIME = new Intl.DateTimeFormat('zh-CN', {
  hour: '2-digit',
  minute: '2-digit',
});

function formatFeedTime(iso: string): string {
  const date = new Date(iso);
  return Number.isFinite(date.getTime()) ? FEED_TIME.format(date) : '—';
}

function feedTone(status: GeminiMcpActivityEntry['status']): 'ok' | 'ac' | 'warn' | 'bad' | 'idle' {
  if (status === 'saved') return 'ok';
  if (status === 'reported' || status === 'running') return 'ac';
  if (status === 'review' || status === 'partial') return 'warn';
  if (status === 'failed') return 'bad';
  return 'idle';
}

export function SopCommandCenter({
  activity,
  onOpenAutoDialog,
}: {
  readonly activity: GeminiMcpActivity | null;
  readonly onOpenAutoDialog: (job?: GeminiRunStatus) => void;
}): React.ReactElement {
  const {
    project,
    readOnly,
    preparation,
    navigate,
    setView,
    setMcpFilter,
    selectedSopStageId,
    setSelectedSopStageId,
  } = useWorkflow();
  const { work, works, loading } = preparation;
  const [menuOpen, setMenuOpen] = useState(false);
  const [expandedMissing, setExpandedMissing] = useState(false);
  const [candidate, setCandidate] = useState<{
    projectId: string;
    storyId: string;
    id: string;
    archived?: boolean;
  }>();
  const [actionError, setActionError] = useState('');
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setExpandedMissing(false);
  }, [selectedSopStageId, work?.id]);

  useEffect(() => {
    if (!menuOpen) return undefined;
    const onPointerDown = (event: MouseEvent): void => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    return () => window.removeEventListener('mousedown', onPointerDown);
  }, [menuOpen]);

  const api = window.hairuiboAgent;
  const projectId = project?.projectId;
  const totals = useMemo(() => (work ? counts(work.scenes) : null), [work]);

  const stageMap = useMemo(() => {
    const map = new Map<string, VideoPreparationSopStage>();
    for (const item of work?.sopEvidence?.stages ?? []) map.set(item.id, item);
    return map;
  }, [work]);

  const completedCount = work?.sopEvidence?.completedSopStages.length ?? 0;
  const completionPct = Math.round((completedCount / SOP_STAGE_DEFS.length) * 100);
  const earliestId = work?.sopEvidence?.earliestIncompleteSopStage ?? null;
  const activeStageId = selectedSopStageId ?? earliestId ?? 'SOP-10';
  const activeDef = SOP_STAGE_DEFS.find((item) => item.id === activeStageId) ?? SOP_STAGE_DEFS[0]!;
  const focusDef = SOP_STAGE_DEFS.find((item) => item.id === earliestId) ?? SOP_STAGE_DEFS[SOP_STAGE_DEFS.length - 1]!;
  const activeStage = stageMap.get(activeDef.id);
  const activeMissing = activeStage?.missingSlots ?? [];

  function openWriting(storyId: string, tab: 'story' | 'outline' | 'script'): void {
    if (!projectId) return;
    setActionError('');
    void openInWritingDesk(projectId, storyId, undefined, tab).then(
      (route) => navigate('writing', route),
      () => setActionError('暂时无法跳转到写作台。'),
    );
  }

  function jumpToStage(stageId: string, secondary = false): void {
    if (!work || !projectId) return;
    switch (stageId) {
      case 'SOP-01':
      case 'SOP-02':
      case 'SOP-03':
        openWriting(work.id, 'story');
        return;
      case 'SOP-04':
        navigate('characters');
        return;
      case 'SOP-05':
        openWriting(work.id, 'outline');
        return;
      case 'SOP-06':
        openWriting(work.id, 'script');
        return;
      case 'SOP-07':
        navigate('database');
        return;
      case 'SOP-08':
        navigate(secondary ? 'database' : 'characters');
        return;
      case 'SOP-09': {
        const scene =
          work.scenes.find((item) => item.divisionId && item.script === 'saved' && item.segments.length === 0) ??
          work.scenes.find((item) => item.divisionId && item.segments.some((seg) => seg.prompt !== 'ready')) ??
          work.scenes.find((item) => item.divisionId);
        navigate(
          'prompts',
          scene?.divisionId && scene.divisionKind
            ? requestPromptTargetHandoff({
                projectId,
                workId: work.id,
                divisionId: scene.divisionId,
                divisionKind: scene.divisionKind,
              })
            : undefined,
        );
        return;
      }
      case 'SOP-10':
        if (secondary) {
          setView('production');
          return;
        }
        navigate(
          'portfolio',
          requestPortfolioTargetHandoff({
            projectId,
            workId: work.id,
          }),
        );
        return;
      default:
        return;
    }
  }

  function sendStageToAssistant(): void {
    if (!projectId || !work) return;
    const missingText =
      activeMissing.length > 0
        ? `当前缺项：${activeMissing.slice(0, 4).join('；')}${activeMissing.length > 4 ? `（共 ${activeMissing.length} 项）` : ''}`
        : '该阶段核心证据已完整，请帮忙核对质量与下一阶段衔接建议';
    requestAssistantCompose({
      projectId,
      text: `请协助推进作品《${work.title}》的 ${activeDef.id}（${activeDef.title}）。${missingText}。`,
      autoSend: false,
    });
  }

  if (!project) {
    return (
      <div className="wf-deck-empty" data-od-id="wf-sop-empty">
        <Icon name="workflow" size={28} />
        <strong>请先打开或创建一个项目</strong>
        <p>工作流全局统筹台将在项目加载后展示 SOP 流水线进度与 MCP 协作状态。</p>
      </div>
    );
  }

  if (loading && !work) {
    return (
      <div className="wf-deck-empty" data-od-id="wf-sop-loading">
        <Icon name="workflow" size={26} />
        <strong>正在加载统筹视图…</strong>
      </div>
    );
  }

  if (!work) {
    return (
      <div className="wf-deck-empty" data-od-id="wf-sop-no-work">
        <Icon name="workflow" size={28} />
        <strong>当前项目暂无作品</strong>
        <p>此处用于一屏统筹整部作品的 10 个 SOP 阶段。先创建作品，或直接发起全自动创作。</p>
        <div className="wf-deck-empty-actions">
          <button type="button" className="wf-deck-btn is-primary" onClick={() => navigate('writing')}>
            前往写作台新建作品
          </button>
          {api?.startAutoCreativeRun && !readOnly && (
            <button type="button" className="wf-deck-btn" onClick={() => onOpenAutoDialog()}>
              + 全自动创作
            </button>
          )}
        </div>
      </div>
    );
  }

  const scriptedScenes = work.scenes.filter((scene) => scene.script === 'saved').length;
  const totalScenes = Math.max(work.profile.outline.scenes, work.scenes.length);
  const createdPeople = work.profile.people.filter((person) => person.created).length;
  const visuals = work.profile.materials.filter((item) => item.kind !== 'SOUND');
  const visualEntries = visuals.filter((item) => item.entrySaved).length;
  const segmentTotal = totals?.segments ?? 0;
  const promptReady = totals?.prompts ?? 0;
  const videoReady = totals?.ready ?? 0;

  // Compute completed prefix percentage for the 10-node connector line.
  const firstPendingIdx = SOP_STAGE_DEFS.findIndex(
    (def) => stageMap.get(def.id)?.status !== 'complete',
  );
  const doneNodes = firstPendingIdx === -1 ? SOP_STAGE_DEFS.length : firstPendingIdx;
  const railFillPct =
    doneNodes <= 0 ? 0 : Math.min(90, Math.round(((doneNodes - 1) / (SOP_STAGE_DEFS.length - 1)) * 90));

  const entries = activity?.entries ?? [];
  const totalEntries = activity?.totalEntries ?? entries.length;
  const activeRuns = (activity?.runs ?? []).filter(
    (run) =>
      run.status === 'active' ||
      run.status === 'paused' ||
      (run.status === 'stopped' && run.recovery?.revision !== undefined),
  );
  const leadRun = activeRuns[0];
  const reviewEntries = entries.filter((entry) => entry.status === 'review' || entry.status === 'partial');
  const recentEntries = entries.slice(0, 3);
  const runningMcp = entries.filter((entry) => entry.status === 'running').length;

  const shownChecklist = expandedMissing ? activeMissing : activeMissing.slice(0, 4);
  const remainingChecklist = Math.max(0, activeMissing.length - shownChecklist.length);

  return (
    <div className="wf-deck" data-od-id="wf-sop-board">
      {/* Layer 1: Slim 56px Sticky Top Bar */}
      <header className="wf-deck-bar">
        <div className="wf-deck-bar-left">
          <div className="wf-deck-work-wrap">
            <select
              className="wf-deck-work-select"
              aria-label="切换统筹作品"
              value={preparation.selectedWorkId || work.id}
              onChange={(event) => preparation.selectWork(event.target.value)}
            >
              {works.map((item) => (
                <option key={item.id} value={item.id}>
                  《{item.title}》
                </option>
              ))}
            </select>
            <span className="wf-deck-work-caret" aria-hidden="true">▾</span>
          </div>
          <span className="wf-deck-track-pill">
            {work.formatTrack === 'SHORT_DRAMA' ? '抖音短剧台' : '电影台'}
          </span>
        </div>

        <div className="wf-deck-bar-right">
          {api?.startAutoCreativeRun && !readOnly && (
            <button
              type="button"
              className="wf-deck-btn is-ghost"
              onClick={() => onOpenAutoDialog()}
            >
              + 全自动创作
            </button>
          )}
          <div className="wf-deck-menu-wrap" ref={menuRef}>
            <button
              type="button"
              className="wf-deck-btn is-icon is-ghost"
              aria-label="更多统筹操作"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((prev) => !prev)}
            >
              ⋯
            </button>
            {menuOpen && (
              <div className="wf-deck-menu" role="menu">
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    preparation.refresh();
                  }}
                >
                  刷新创作进度
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    setView('colab');
                  }}
                >
                  打开 Colab 算力
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    navigate('comfyui');
                  }}
                >
                  进入 ComfyUI 工作区
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    navigate('settings', 's-agent-mcp');
                  }}
                >
                  MCP 连接设置
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      <div className="wf-deck-wrap">
        {actionError && (
          <p className="wf-task-warning" role="alert">
            {actionError}
          </p>
        )}

        {/* Layer 2: Executive Headline */}
        <section className="wf-deck-headline" aria-label="总体创作进度">
          <div>
            <div className="wf-deck-big">
              {completionPct}
              <small>%</small>
            </div>
            <p className="wf-deck-sub">
              已完成 {completedCount} / {SOP_STAGE_DEFS.length} 个 SOP 阶段 ·{' '}
              {earliestId ? `${focusDef.title}推进中` : '全流程证据已齐备'}
            </p>
          </div>
          <div className="wf-deck-focus">
            <span>{earliestId ? '下一步' : '收尾'}</span>
            <button
              type="button"
              className="wf-deck-btn is-primary"
              onClick={() => jumpToStage(earliestId ?? 'SOP-10')}
            >
              {earliestId
                ? `继续推进 ${focusDef.id} ${focusDef.shortLabel} →`
                : '前往作品集核验收尾 →'}
            </button>
          </div>
        </section>

        {/* Layer 3: 10-Node Horizontal SOP Pipeline Rail */}
        <section className="wf-deck-rail" aria-label="SOP 十阶段流水线">
          <div className="wf-deck-phases">
            {SOP_PHASE_META.map((phase) => {
              const defs = SOP_STAGE_DEFS.filter((def) => def.phase === phase.phase);
              const doneInPhase = defs.filter(
                (def) => stageMap.get(def.id)?.status === 'complete',
              ).length;
              const phaseDone = doneInPhase === defs.length;
              const phaseCurrent = !phaseDone && defs.some((def) => def.id === earliestId);
              return (
                <div
                  key={phase.phase}
                  className={`wf-deck-phase${phaseDone ? ' is-done' : phaseCurrent ? ' is-cur' : ''}`}
                >
                  <b>{phase.title}</b>
                  <span>
                    {doneInPhase}/{defs.length}
                  </span>
                </div>
              );
            })}
          </div>

          <div
            className="wf-deck-nodes"
            style={{ ['--wf-rail-fill' as string]: `${railFillPct}%` }}
          >
            {SOP_STAGE_DEFS.map((def) => {
              const status: StageStatus = stageMap.get(def.id)?.status ?? 'pending';
              const isDone = status === 'complete';
              const isCur = def.id === earliestId;
              const isWarn = !isDone && !isCur && status === 'incomplete';
              const isSel = def.id === activeDef.id;
              return (
                <button
                  key={def.id}
                  type="button"
                  data-od-id={`wf-sop-node-${def.id.toLowerCase()}`}
                  className={`wf-deck-node${isDone ? ' is-done' : ''}${isCur ? ' is-cur' : ''}${isWarn ? ' is-warn' : ''}${isSel ? ' is-sel' : ''}`}
                  aria-pressed={isSel}
                  onClick={() => setSelectedSopStageId(def.id)}
                >
                  <span className="wf-deck-dot">{isDone ? '✓' : def.shortNo}</span>
                  <span className="wf-deck-lbl">{def.shortLabel}</span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Layer 4: Asymmetric Split (Current Stage + MCP Collaboration Pulse) */}
        <section className="wf-deck-split" aria-label="阶段清单与协作脉搏">
          <div className="wf-deck-panel" data-od-id="wf-sop-stage-panel">
            <h3>{activeDef.id === earliestId ? '当前阶段' : '已选阶段'}</h3>
            <div className="wf-deck-stage-title">
              <code>{activeDef.id}</code>
              <strong>{activeDef.title}</strong>
            </div>
            <p className="wf-deck-metric">{stageMetric(activeDef.id, work)}</p>

            <ul className="wf-deck-checklist">
              {activeMissing.length > 0 ? (
                shownChecklist.map((item, idx) => (
                  <li key={idx}>
                    <i aria-hidden="true" />
                    <span>{item}</span>
                    <em>待补齐</em>
                  </li>
                ))
              ) : (
                <li className="is-ok">
                  <i aria-hidden="true" />
                  <span>{activeDef.title}核心交付证据已核验通过</span>
                  <em>已核验</em>
                </li>
              )}
            </ul>

            {remainingChecklist > 0 && (
              <button
                type="button"
                className="wf-deck-more-link"
                onClick={() => setExpandedMissing((prev) => !prev)}
              >
                {expandedMissing ? '收起部分缺项' : `展开其余 ${remainingChecklist} 项缺口`}
              </button>
            )}

            <div className="wf-deck-panel-actions">
              <button
                type="button"
                className="wf-deck-btn is-ink-sub"
                onClick={() => jumpToStage(activeDef.id)}
              >
                {activeDef.targetLabel}
              </button>
              {activeDef.secondaryLabel && (
                <button
                  type="button"
                  className="wf-deck-btn"
                  onClick={() => jumpToStage(activeDef.id, true)}
                >
                  {activeDef.secondaryLabel}
                </button>
              )}
              <button
                type="button"
                className="wf-deck-btn"
                onClick={sendStageToAssistant}
              >
                交给 AI 助手
              </button>
            </div>
          </div>

          <div className="wf-deck-panel" data-od-id="wf-sop-mcp-card">
            <div className="wf-deck-pulse-head">
              <h3>协作脉搏</h3>
              <span className={`wf-deck-live is-${activity?.state ?? 'offline'}`}>
                {activity?.state === 'linked'
                  ? 'MCP 已连接'
                  : activity?.state === 'waiting-for-link'
                    ? '等待授权'
                    : '未启动'}
              </span>
            </div>

            {leadRun && (
              <div className="wf-deck-run">
                <div className="wf-deck-run-top">
                  <span>{leadRun.title}</span>
                  <span>
                    {leadRun.completedScenes} / {leadRun.sceneCount} 场
                  </span>
                </div>
                <div className="wf-deck-steps" aria-label="自动创作阶段进度">
                  {(() => {
                    const normalized: GeminiRunPhase =
                      leadRun.phase === 'cast_skeleton' || leadRun.phase === 'character_deepen'
                        ? 'cast'
                        : leadRun.phase;
                    const idx = Math.max(0, PHASES_5.indexOf(normalized));
                    return PHASES_5.map((phase, stepIdx) => (
                      <b
                        key={phase}
                        className={stepIdx < idx ? 'is-d' : stepIdx === idx ? 'is-c' : ''}
                      />
                    ));
                  })()}
                </div>
                <small>
                  {RUN_PHASE_LABEL[leadRun.phase] ?? '创作推进中'} ·{' '}
                  {leadRun.status === 'paused'
                    ? '已暂停'
                    : leadRun.autoRunning
                      ? '自动执行中'
                      : '等待续跑'}
                </small>
              </div>
            )}

            {reviewEntries.length > 0 && (
              <div className="wf-deck-review">
                <span>{reviewEntries.length} 条修订待审核</span>
                <button
                  type="button"
                  onClick={() => {
                    const first = reviewEntries.find(
                      (entry) => entry.storyId && (entry.candidateId || entry.revisionId),
                    );
                    if (first?.storyId) {
                      setCandidate({
                        projectId: project.projectId,
                        storyId: first.storyId,
                        id: (first.candidateId ?? first.revisionId)!,
                        ...(first.candidateId ? {} : { archived: true }),
                      });
                    } else {
                      setMcpFilter('changes');
                      setView('mcp-log');
                    }
                  }}
                >
                  去审核 →
                </button>
              </div>
            )}

            {recentEntries.length > 0 ? (
              <ul className="wf-deck-feed">
                {recentEntries.map((entry) => (
                  <li key={entry.id}>
                    <i className={`is-${feedTone(entry.status)}`} aria-hidden="true" />
                    <span>
                      {entry.details[0]
                        ? `${entry.title} · ${entry.details[0]}`
                        : entry.title}
                    </span>
                    <time dateTime={entry.updatedAt}>{formatFeedTime(entry.updatedAt)}</time>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="wf-deck-feed-empty">暂无最近协作动态，所有调用与进度将持久留存于此。</p>
            )}

            <button
              type="button"
              className="wf-deck-more-link"
              onClick={() => {
                setMcpFilter('all');
                setView('mcp-log');
              }}
            >
              全部 {totalEntries} 条协作记录 →
            </button>
          </div>
        </section>

        {/* Layer 5: 6-Tile Module Direct Jump Bar */}
        <div className="wf-deck-sec-label">
          <span>模块直达</span>
          <span>细节创作请进入各专属操作区</span>
        </div>
        <section className="wf-deck-modules" aria-label="模块直达入口">
          <button
            type="button"
            className="wf-deck-mod"
            onClick={() => openWriting(work.id, 'script')}
          >
            <span>写作台</span>
            <strong>
              {scriptedScenes}
              <small> / {totalScenes} 场</small>
            </strong>
            <div className="wf-deck-mod-bar">
              <b style={{ width: `${totalScenes > 0 ? Math.round((scriptedScenes / totalScenes) * 100) : 0}%` }} />
            </div>
          </button>

          <button
            type="button"
            className="wf-deck-mod"
            onClick={() => navigate('characters')}
          >
            <span>角色库</span>
            <strong>
              {createdPeople}
              <small> / {work.profile.people.length} 人</small>
            </strong>
            <div className="wf-deck-mod-bar">
              <b
                style={{
                  width: `${
                    work.profile.people.length > 0
                      ? Math.round((createdPeople / work.profile.people.length) * 100)
                      : 0
                  }%`,
                }}
              />
            </div>
          </button>

          <button
            type="button"
            className="wf-deck-mod"
            onClick={() => navigate('database')}
          >
            <span>资料库</span>
            <strong>
              {visualEntries}
              <small> / {visuals.length} 项</small>
            </strong>
            <div className="wf-deck-mod-bar">
              <b
                style={{
                  width: `${
                    visuals.length > 0 ? Math.round((visualEntries / visuals.length) * 100) : 0
                  }%`,
                }}
              />
            </div>
          </button>

          <button
            type="button"
            className="wf-deck-mod"
            onClick={() => jumpToStage('SOP-09')}
          >
            <span>提示词</span>
            <strong>
              {promptReady}
              <small> / {segmentTotal} 段</small>
            </strong>
            <div className="wf-deck-mod-bar">
              <b
                style={{
                  width: `${segmentTotal > 0 ? Math.round((promptReady / segmentTotal) * 100) : 0}%`,
                }}
              />
            </div>
          </button>

          <button
            type="button"
            className="wf-deck-mod"
            onClick={() => jumpToStage('SOP-10')}
          >
            <span>作品集</span>
            <strong>
              {videoReady}
              <small> / {segmentTotal} 段</small>
            </strong>
            <div className="wf-deck-mod-bar">
              <b
                style={{
                  width: `${segmentTotal > 0 ? Math.round((videoReady / segmentTotal) * 100) : 0}%`,
                }}
              />
            </div>
          </button>

          <button
            type="button"
            className="wf-deck-mod"
            onClick={() => navigate('comfyui')}
          >
            <span>ComfyUI</span>
            <strong>
              {runningMcp > 0 ? `${runningMcp}` : '空闲'}
              <small>{runningMcp > 0 ? ' 项运行中' : ''}</small>
            </strong>
            <div className="wf-deck-mod-bar">
              <b style={{ width: runningMcp > 0 ? '100%' : '0%' }} />
            </div>
          </button>
        </section>
      </div>

      {candidate?.projectId === project.projectId && (
        <ExchangeDialog
          projectId={project.projectId}
          mode="import"
          readOnly={readOnly}
          initialCandidate={candidate}
          onClose={() => setCandidate(undefined)}
          onSaved={() => setCandidate(undefined)}
        />
      )}
    </div>
  );
}
