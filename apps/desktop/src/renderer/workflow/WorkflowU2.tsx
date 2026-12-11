import { useEffect, useMemo, useRef, useState } from 'react';
import type { TelaRuntimeStateView, VideoPreparationScene } from '@hairuibo/ipc-contracts';
import { readWorkPackPart } from '../../shared/work-pack';
import { readPromptActivities } from '../shell/workflow-task-events';
import { useActiveWorkContext } from '../shell/active-work-context';
import { Icon } from '../shell/Icon';
import type { ModuleSlotProps } from '../shell/shell-types';
import { useU2ArcActionsSlot } from '../shell/u2-arc-slot';
import { listProjectVideoTasks } from '../portfolio/portfolio-video-tasks';
import { listProjectScriptTasks } from '../prompt-workspace/script-task-queue';
import { useGeminiActivity } from './GeminiMcpProgress';
import { VIEW_ROWS, type WorkflowViewId } from './workflow-view';
import { useWorkflow } from './WorkflowProvider';

function sceneDotStatus(
  scene: VideoPreparationScene,
  renderingDivisionIds: ReadonlySet<string>,
): 'ready' | 'rendering' | 'gap' | 'unsplit' {
  if (scene.divisionId && renderingDivisionIds.has(scene.divisionId)) return 'rendering';
  if (scene.segments.length === 0) return 'unsplit';
  const totalSetups = scene.coverageSummary?.totalSetups ?? 0;
  const circled = scene.coverageSummary?.circledSetups ?? 0;
  if (totalSetups > 0 && circled >= totalSetups) return 'ready';
  const hasGap =
    scene.script !== 'saved' ||
    (scene.location && !scene.location.assetSaved) ||
    scene.segments.some((s) => s.materialGaps.length > 0 || s.prompt !== 'ready' || s.castReview);
  return hasGap ? 'gap' : 'ready';
}

export function WorkflowU2({ navigate }: ModuleSlotProps): React.ReactElement {
  const {
    project,
    active,
    view,
    setView,
    preparation,
    state,
    focusedSceneId,
    scrollToScene,
    computeOpen,
    setComputeOpen,
  } = useWorkflow();
  const projectId = project?.projectId ?? '';
  const arcSlot = useU2ArcActionsSlot();
  const mcp = useGeminiActivity(active);
  const work = preparation.work;
  const [ctx, setCtx] = useActiveWorkContext(projectId);
  const [workPickerOpen, setWorkPickerOpen] = useState(false);
  const [telaState, setTelaState] = useState<TelaRuntimeStateView | null>(null);
  const [comfyStatus, setComfyStatus] = useState<string>('DISCONNECTED');
  const [runningCount, setRunningCount] = useState(0);
  const [renderingDivs, setRenderingDivs] = useState<ReadonlySet<string>>(() => new Set());
  const workPickerRef = useRef<HTMLDivElement | null>(null);
  const computeRef = useRef<HTMLDivElement | null>(null);

  const { packs, singles } = useMemo(() => {
    const byName = new Map<
      string,
      {
        name: string;
        members: Array<{ id: string; title: string; ordinal: number; subtitle: string }>;
      }
    >();
    const singleItems: Array<{ id: string; title: string }> = [];
    for (const item of preparation.works) {
      const part = readWorkPackPart(item.title);
      if (!part) {
        singleItems.push(item);
        continue;
      }
      let pack = byName.get(part.name);
      if (!pack) {
        pack = { name: part.name, members: [] };
        byName.set(part.name, pack);
      }
      pack.members.push({
        id: item.id,
        title: item.title,
        ordinal: part.ordinal,
        subtitle: part.subtitle,
      });
    }
    const packList = [...byName.values()].map((pack) => ({
      ...pack,
      members: [...pack.members].sort((a, b) => a.ordinal - b.ordinal),
    }));
    return { packs: packList, singles: singleItems };
  }, [preparation.works]);

  const activePack = useMemo(
    () => packs.find((pack) => pack.name === ctx.activePackName) ?? null,
    [packs, ctx.activePackName],
  );
  const isSeriesMacroMode = Boolean(
    ctx.activePackName && !ctx.activeWorkId && ctx.viewMode === 'SERIES_BIBLE' && activePack,
  );
  const isShortDrama = Boolean(
    work &&
    (work.formatTrack === 'SHORT_DRAMA' || work.scenes.some((s) => s.divisionKind === 'EPISODE')),
  );
  const currentPlatform = isShortDrama ? 'SHORT_DRAMA' : ctx.platform;
  const workPart = useMemo(() => (work ? readWorkPackPart(work.title) : null), [work]);

  useEffect(() => {
    setWorkPickerOpen(false);
  }, [projectId]);

  useEffect(() => {
    if (!workPickerOpen) return undefined;
    const onDown = (e: MouseEvent): void => {
      if (workPickerRef.current && !workPickerRef.current.contains(e.target as Node)) {
        setWorkPickerOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setWorkPickerOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [workPickerOpen]);

  useEffect(() => {
    const tela = window.hairuiboAPI.tela;
    const comfy = window.hairuiboAPI.comfyui;
    let alive = true;
    if (tela) {
      void tela
        .GET_STATE({})
        .then((s) => {
          if (alive) setTelaState(s);
        })
        .catch(() => undefined);
    }
    void comfy
      .STATE({})
      .then((s) => {
        if (alive) setComfyStatus(s.status);
      })
      .catch(() => undefined);

    const offTela = tela?.onStateChanged((s) => {
      if (alive) setTelaState(s);
    });
    const offComfy = comfy.onStateChanged((s) => {
      if (alive) setComfyStatus(s.status);
    });
    return () => {
      alive = false;
      offTela?.();
      offComfy();
    };
  }, [active]);

  useEffect(() => {
    if (!projectId) {
      setRunningCount(0);
      setRenderingDivs(new Set());
      return;
    }
    let alive = true;
    const computeRunning = async (): Promise<void> => {
      let total = 0;
      const divs = new Set<string>();
      const telaJobs = await window.hairuiboAPI.tela?.LIST_JOBS({ projectId }).catch(() => []);
      for (const j of telaJobs ?? []) {
        if (
          j.status === 'QUEUED' ||
          j.status === 'PREPARING' ||
          j.status === 'EXECUTING' ||
          j.status === 'COLLECTING'
        ) {
          total += 1;
          if (j.divisionId) divs.add(j.divisionId);
        }
      }
      for (const v of listProjectVideoTasks(projectId)) {
        if (!v.task.id.startsWith('tela:') && v.task.status === 'running') {
          total += 1;
          divs.add(v.divisionId);
        }
      }
      for (const s of listProjectScriptTasks(projectId)) {
        if (s.status === 'running' || s.status === 'pending') total += 1;
      }
      for (const a of readPromptActivities(projectId)) {
        if (a.status === 'running') total += 1;
      }
      total += mcp?.entries.filter((e) => e.status === 'running').length ?? 0;
      if (alive) {
        setRunningCount(total);
        setRenderingDivs(divs);
      }
    };
    void computeRunning();
    const offTelaJobs = window.hairuiboAPI.tela?.onJobsChanged(() => void computeRunning());
    return () => {
      alive = false;
      offTelaJobs?.();
    };
  }, [projectId, mcp, active]);

  useEffect(() => {
    if (!computeOpen) return undefined;
    const onDown = (e: MouseEvent): void => {
      if (computeRef.current && !computeRef.current.contains(e.target as Node)) {
        setComputeOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setComputeOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [computeOpen, setComputeOpen]);

  const templateCount = state.context?.templates.length ?? 0;
  const recordCount = state.records.length;
  const badgeFor = (id: WorkflowViewId): { text: string; tone?: 'warn' | 'bad' } | null => {
    if (id === 'stream' && runningCount > 0) {
      return { text: `${runningCount}`, tone: 'warn' };
    }
    if (id === 'comfy') {
      if (recordCount > 0) return { text: `${recordCount}` };
      if (templateCount > 0) return { text: `${templateCount}` };
    }
    return null;
  };

  const computeLabel = telaState
    ? `Tela ${telaState.stage === 'READY' ? '就绪' : telaState.stageLabel}`
    : comfyStatus === 'CONNECTED'
      ? 'ComfyUI 已连接'
      : '算力待机';

  const triggerMainText =
    isSeriesMacroMode && activePack
      ? `${activePack.name} · 全系列总览`
      : work && workPart
        ? `${workPart.name} ▸ 第${String(workPart.ordinal).padStart(2, '0')}部${
            workPart.subtitle ? `·${workPart.subtitle}` : ''
          }`
        : work
          ? work.title
          : '选择作品或系列';

  const triggerSubText =
    isSeriesMacroMode && activePack
      ? `合集 · 共 ${activePack.members.length} 部`
      : work
        ? `${isShortDrama ? '短剧' : '电影'} · 共 ${work.scenes.length} ${isShortDrama ? '集' : '场'}`
        : preparation.works.length > 0
          ? `共 ${preparation.works.length} 部作品`
          : '暂无可选作品';

  return (
    <div className="wf-u2-shell">
      {!arcSlot && (
        <div className="u2-head">
          <div className="u2-title">工作流</div>
        </div>
      )}

      {project && (
        <div className="wf-u2-work-wrap" ref={workPickerRef} aria-label="作品与系列切换">
          <button
            type="button"
            className={`wf-u2-work-trigger${workPickerOpen ? ' is-open' : ''}`}
            aria-expanded={workPickerOpen}
            aria-haspopup="dialog"
            title={triggerMainText}
            onClick={() => setWorkPickerOpen((prev) => !prev)}
          >
            <span className="wf-u2-work-main">
              <span className="wf-u2-work-title">{triggerMainText}</span>
              <Icon name="chevD" size={14} />
            </span>
            <span className="wf-u2-work-sub">{triggerSubText}</span>
          </button>

          {workPickerOpen && (
            <div className="wf-u2-work-popover" role="dialog" aria-label="切换系列或作品">
              {packs.length === 0 && singles.length === 0 ? (
                <div className="wf-u2-empty">暂无可选作品</div>
              ) : (
                <>
                  {packs.map((pack) => (
                    <div key={pack.name} className="wf-u2-pack-card">
                      <div className="wf-u2-pack-head">
                        <span className="wf-u2-pack-name" title={pack.name}>
                          {pack.name} · {pack.members.length}部
                        </span>
                        <button
                          type="button"
                          className={`wf-u2-pack-macro-btn${
                            isSeriesMacroMode && activePack?.name === pack.name ? ' is-active' : ''
                          }`}
                          onClick={() => {
                            setCtx({
                              platform: currentPlatform,
                              activePackName: pack.name,
                              activeWorkId: null,
                              viewMode: 'SERIES_BIBLE',
                            });
                            setView('overview');
                            setWorkPickerOpen(false);
                          }}
                        >
                          查看全系列沙盘
                        </button>
                      </div>
                      <div
                        className="wf-u2-part-grid"
                        role="group"
                        aria-label={`${pack.name} 分部`}
                      >
                        {pack.members.map((m) => {
                          const ord = String(m.ordinal).padStart(2, '0');
                          const isActive = !isSeriesMacroMode && work?.id === m.id;
                          return (
                            <button
                              key={m.id}
                              type="button"
                              className={`wf-u2-part-tile${isActive ? ' is-active' : ''}`}
                              title={`第${ord}部${m.subtitle ? ` · ${m.subtitle}` : ''}`}
                              onClick={() => {
                                preparation.selectWork(m.id);
                                setCtx({
                                  platform: currentPlatform,
                                  activePackName: pack.name,
                                  activeWorkId: m.id,
                                  viewMode: 'WORK',
                                });
                                setWorkPickerOpen(false);
                              }}
                            >
                              {ord}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}

                  {singles.length > 0 && (
                    <div className="wf-u2-singles-group">
                      <div className="wf-u2-sec-head">独立作品</div>
                      {singles.map((item) => {
                        const isActive = !isSeriesMacroMode && work?.id === item.id;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            className={`wf-u2-single-btn${isActive ? ' is-active' : ''}`}
                            title={item.title}
                            onClick={() => {
                              preparation.selectWork(item.id);
                              setCtx({
                                platform: currentPlatform,
                                activePackName: null,
                                activeWorkId: item.id,
                                viewMode: 'WORK',
                              });
                              setWorkPickerOpen(false);
                            }}
                          >
                            {item.title}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      )}

      <div className="wf-u2-nav-body" role="navigation" aria-label="制片视图">
        {VIEW_ROWS.map((row) => {
          const badge = badgeFor(row.id);
          return (
            <button
              key={row.id}
              type="button"
              className="nav-row"
              data-view={row.id}
              aria-selected={view === row.id}
              data-od-id={row.odId}
              onClick={() => setView(row.id)}
            >
              <Icon name={row.icon} size={15} />
              <span className="grow">{row.label}</span>
              {badge && (
                <span className={`wf-u2-badge${badge.tone ? ` is-${badge.tone}` : ''}`}>
                  {badge.text}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {view === 'overview' &&
        (isSeriesMacroMode && activePack ? (
          <div className="wf-u2-scene-list" aria-label="分部进度速览">
            <div className="wf-u2-sec-head">分部进度速览 ({activePack.members.length})</div>
            {activePack.members.map((m) => {
              const ord = String(m.ordinal).padStart(2, '0');
              const label = `第${ord}部${m.subtitle ? ` · ${m.subtitle}` : ''}`;
              return (
                <button
                  key={m.id}
                  type="button"
                  className="wf-u2-scene-btn"
                  title={label}
                  onClick={() => {
                    preparation.selectWork(m.id);
                    setCtx({
                      platform: currentPlatform,
                      activePackName: activePack.name,
                      activeWorkId: m.id,
                      viewMode: 'WORK',
                    });
                  }}
                >
                  <span
                    className={`wf-u2-scene-dot ${work?.id === m.id ? 'is-rendering' : 'is-unsplit'}`}
                    aria-hidden="true"
                  />
                  <span className="wf-u2-scene-title">{label}</span>
                </button>
              );
            })}
          </div>
        ) : work ? (
          <div
            className="wf-u2-scene-list"
            aria-label={isShortDrama ? '分集快速定位' : '场次快速定位'}
          >
            <div className="wf-u2-sec-head">
              {isShortDrama ? '分集定位' : '场次定位'} ({work.scenes.length})
            </div>
            {work.scenes.map((scene) => {
              const st = sceneDotStatus(scene, renderingDivs);
              return (
                <button
                  key={scene.id}
                  type="button"
                  className={`wf-u2-scene-btn${focusedSceneId === scene.id ? ' is-active' : ''}`}
                  title={scene.title}
                  onClick={() => scrollToScene(scene.id)}
                >
                  <span className={`wf-u2-scene-dot is-${st}`} aria-hidden="true" />
                  <span className="wf-u2-scene-title">{scene.title}</span>
                </button>
              );
            })}
          </div>
        ) : null)}

      <div className="wf-u2-compute-foot" ref={computeRef}>
        <span className="wf-u2-compute-pill">
          <span
            className={`wf-u2-scene-dot ${
              telaState?.stage === 'READY' || comfyStatus === 'CONNECTED'
                ? 'is-ready'
                : 'is-unsplit'
            }`}
            aria-hidden="true"
          />
          <span className="wf-u2-compute-label">{computeLabel}</span>
        </span>
        <button
          type="button"
          className="wf-u2-compute-btn"
          aria-label="算力控制与设置"
          data-od-id="wf-u2-compute-btn"
          onClick={() => setComputeOpen(!computeOpen)}
        >
          <Icon name="gear" size={14} />
        </button>

        {computeOpen && (
          <div className="wf-u2-compute-popover" role="dialog" aria-label="算力快捷控制">
            <div className="wf-quickfix-title">算力状态</div>
            <div className="wf-quickfix-sub">
              Tela：
              {telaState ? `${telaState.stageLabel} (${telaState.gpuName ?? '未分配'})` : '未启用'}
            </div>
            <div className="wf-quickfix-sub">
              ComfyUI：{comfyStatus === 'CONNECTED' ? '已连接' : '未连接'}
            </div>
            <div className="wf-quickfix-actions">
              {window.hairuiboAPI.tela && telaState && (
                <button
                  type="button"
                  className="wf-deck-btn"
                  onClick={() => {
                    const tela = window.hairuiboAPI.tela;
                    if (!tela) return;
                    if (telaState.stage === 'READY') {
                      void tela.STOP_RUNTIME({});
                    } else {
                      void tela.START_RUNTIME({ family: telaState.activeFamily ?? 'fl2va' });
                    }
                  }}
                >
                  {telaState.stage === 'READY' ? '停止 Tela' : '启动 Tela'}
                </button>
              )}
              <button
                type="button"
                className="wf-deck-btn is-primary"
                onClick={() => {
                  setComputeOpen(false);
                  navigate('settings', 's-api');
                }}
              >
                全局算力与接口设置
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
