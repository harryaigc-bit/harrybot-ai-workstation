import { useEffect, useMemo, useRef, useState } from 'react';
import { useFeedback } from '../shell/FeedbackProvider';
import { Icon } from '../shell/Icon';
import { describeIpcError } from '../shell/ipc-error';
import type { ModuleSlotProps } from '../shell/shell-types';
import { WorldMapSurface } from '../worldmap/WorldMapSurface';
import { u2Collapse } from '../shell/u2-collapse';
import { usePortfolio } from './PortfolioProvider';
import { CleanSceneStudio } from './CleanSceneStudio';
import { selectedUnitDetached } from './portfolio-view-props';
import { PortfolioSeriesWall } from './PortfolioSeriesWall';
import { GraphPane } from './overview/GraphPane';
import { IntroPane } from './overview/IntroPane';
import { FilmDeliveryBar } from './film-pipeline/FilmDeliveryBar';
import type { IntroSaveStatus } from '../work-intro/use-save-tracker';
import { OutlinePane, type OutlineSceneProgress } from './overview/OutlinePane';
import { openInWritingDesk } from './overview/jump-to-writing';
import { compactActTitle, compactSceneTitle } from './portfolio-unit-title';
import { durationLabel } from './portfolio-view-props';
import {
  consumePortfolioTargetHandoff,
  requestPromptTargetHandoff,
} from '../prompt-workspace/prompt-handoff';
import './portfolio-design.css';
import './portfolio-overview.css';
import './portfolio-scene-layout.css';
type OverviewTab = 'intro' | 'outline' | 'graph' | 'map';
const TABS: readonly { readonly id: OverviewTab; readonly label: string }[] = [
  { id: 'intro', label: '作品简介' },
  { id: 'outline', label: '大纲' },
  { id: 'graph', label: '角色关系图' },
  { id: 'map', label: '地图' },
];
const SAVE_TEXT = {
  idle: '尚无保存更改',
  saving: '保存中…',
  saved: '已自动保存',
  error: '保存失败',
} as const;
const tabKey = (projectId: string): string => `hairuibo.portfolio.overviewTab.${projectId}`;
function readTab(projectId: string): OverviewTab {
  try {
    const saved = window.localStorage.getItem(tabKey(projectId));
    return TABS.some((tab) => tab.id === saved) ? (saved as OverviewTab) : 'intro';
  } catch {
    return 'intro';
  }
}
export function PortfolioU3({ subRoute, navigate, active }: ModuleSlotProps): React.ReactElement {
  const { store, state } = usePortfolio();
  const { toast } = useFeedback();
  const scroll = useRef<HTMLDivElement>(null);
  const nav = state.navigation;
  const projectId = state.project?.projectId ?? '';
  const [tab, setTab] = useState<OverviewTab>(() => readTab(projectId));
  const [introSave, setIntroSave] = useState<IntroSaveStatus>('saved');
  const [dailiesHandoff, setDailiesHandoff] = useState<{
    divisionId?: string;
    shotId?: string;
    openDailies?: boolean;
  } | null>(null);
  useEffect(() => setTab(readTab(projectId)), [projectId]);
  useEffect(() => {
    if (subRoute === 'map') setTab('map');
  }, [subRoute]);
  useEffect(() => {
    if (!active || nav?.route !== 'PRODUCTION') return;
    if (
      typeof window !== 'undefined' &&
      window.innerWidth < 1180 &&
      !u2Collapse.isCollapsed('portfolio')
    ) {
      u2Collapse.toggle('portfolio');
    }
  }, [active, nav?.route]);
  const isDetachedUnit = selectedUnitDetached(state);
  const hasProduction = state.production !== null;
  useEffect(() => {
    if (!active || !projectId || !hasProduction) return;
    const handoff = consumePortfolioTargetHandoff(projectId);
    if (!handoff) return;
    if (handoff.openDailies || handoff.shotId) {
      setDailiesHandoff({
        ...(handoff.divisionId ? { divisionId: handoff.divisionId } : {}),
        ...(handoff.shotId ? { shotId: handoff.shotId } : {}),
        ...(handoff.openDailies ? { openDailies: handoff.openDailies } : {}),
      });
    } else {
      setDailiesHandoff(null);
    }
    void (async () => {
      await store.refreshStructure().catch(() => undefined);
      const workId =
        handoff.workId ??
        store.getState().production?.state.divisions.find((item) => item.id === handoff.divisionId)
          ?.workId;
      if (!workId) return;
      await store.navigate({
        workId,
        ...(handoff.divisionId
          ? {
              actOrEpisodeId: handoff.divisionId,
              route: 'PRODUCTION',
              selectedSegmentId: handoff.segmentId ?? null,
              selectedNodeId: null,
            }
          : { route: 'WORK_CONTENT' }),
      });
    })();
  }, [active, subRoute, projectId, hasProduction, store]);
  const selectTab = (next: OverviewTab): void => {
    setTab(next);
    try {
      window.localStorage.setItem(tabKey(projectId), next);
    } catch {
      // The remembered tab is a convenience only.
    }
  };
  const work = state.production?.state.works.find((item) => item.id === nav?.workId);
  const workTitle = state.sources?.works.find((item) => item.id === work?.id)?.title ?? '来源缺失';
  const division = state.sources?.divisions.find((item) => item.id === nav?.actOrEpisodeId);
  const currentUnit = state.production?.state.divisions.find(
    (item) => item.id === nav?.actOrEpisodeId,
  );
  const acts =
    state.production?.state.divisions.filter(
      (item) => item.workId === work?.id && item.kind !== 'SCENE' && !item.detachedAt,
    ) ?? [];
  const parentActIndex = acts.findIndex((item) => item.id === currentUnit?.parentActId);
  const parentActTitle =
    parentActIndex >= 0
      ? compactActTitle(
          state.sources?.divisions.find((item) => item.id === acts[parentActIndex]?.id)?.title ??
            '',
          parentActIndex + 1,
        )
      : null;
  const scenes =
    state.production?.state.divisions.filter(
      (item) => item.workId === work?.id && item.kind === 'SCENE' && !item.detachedAt,
    ) ?? [];
  const sceneIndex = scenes.findIndex((scene) => scene.id === nav?.actOrEpisodeId);
  const actIndex = acts.findIndex((item) => item.id === nav?.actOrEpisodeId);
  const isScene = sceneIndex >= 0;
  const activeUnitList = isScene ? scenes : acts;
  const activeUnitIndex = isScene ? sceneIndex : actIndex;
  const unit = work?.kind === 'SHORT_DRAMA' ? '集' : '幕';
  const stepUnit = (offset: number): void => {
    const next = activeUnitList[activeUnitIndex + offset];
    if (next) void store.navigate({ actOrEpisodeId: next.id, route: 'PRODUCTION' });
  };
  const stepRef = useRef<(event: KeyboardEvent) => void>(() => {});
  stepRef.current = (event) => {
    if (!active || activeUnitIndex < 0 || !event.altKey || state.busy) return;
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    const target = event.target;
    if (target instanceof HTMLElement && target.closest('input, textarea, select')) return;
    event.preventDefault();
    stepUnit(event.key === 'ArrowLeft' ? -1 : 1);
  };
  useEffect(() => {
    const handler = (event: KeyboardEvent): void => stepRef.current(event);
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, []);
  const sceneProgressMap = useMemo(() => {
    const map = new Map<string, OutlineSceneProgress>();
    if (!work || !state.production?.state) return map;
    for (const seg of state.production.state.segments) {
      if (seg.workId !== work.id || seg.state !== 'ACTIVE') continue;
      const cur = map.get(seg.actOrEpisodeId) ?? { shots: 0, ready: 0, durationSec: 0 };
      const hasPrompt = Boolean(seg.adoptedPromptBindingId);
      map.set(seg.actOrEpisodeId, {
        shots: cur.shots + 1,
        ready: cur.ready + (hasPrompt ? 1 : 0),
        durationSec: Math.round((cur.durationSec + seg.durationSeconds) * 10) / 10,
      });
    }
    return map;
  }, [work, state.production?.state]);
  const workHeroStats = useMemo(() => {
    if (!work || !state.production?.state) {
      return { unitCount: 0, shotCount: 0, readyShotCount: 0, totalDurationSec: 0 };
    }
    let shotCount = 0;
    let readyShotCount = 0;
    let totalDurationSec = 0;
    for (const seg of state.production.state.segments) {
      if (seg.workId !== work.id || seg.state !== 'ACTIVE') continue;
      shotCount += 1;
      if (seg.adoptedPromptBindingId) readyShotCount += 1;
      totalDurationSec += seg.durationSeconds;
    }
    return {
      unitCount: scenes.length > 0 ? scenes.length : acts.length,
      shotCount,
      readyShotCount,
      totalDurationSec: Math.round(totalDurationSec * 10) / 10,
    };
  }, [work, state.production?.state, scenes.length, acts.length]);
  const goWriting = (nodeId?: string, writingTab?: 'story'): void => {
    if (!work || !projectId) return;
    openInWritingDesk(projectId, work.id, nodeId, writingTab)
      .then((route) => navigate('writing', route))
      .catch((error: unknown) => toast(describeIpcError(error)));
  };
  let body: React.ReactElement;
  let top: React.ReactElement | null;
  if (!state.project) {
    top = (
      <div className="u3-top">
        <h1 style={{ fontSize: 17 }}>作品集</h1>
      </div>
    );
    body = (
      <p className="lead">{state.busy ? '正在载入作品集……' : '数据尚未就绪，请重新启动应用。'}</p>
    );
  } else if (nav?.route === 'PRODUCTION' && work) {
    const sceneFacts = [
      !isScene ? null : parentActTitle,
      division?.scene?.location,
      division?.scene?.timeOfDay,
    ]
      .filter(Boolean)
      .join(' · ');
    const resolvedUnitTitle = isScene
      ? division?.title.trim() || compactSceneTitle(division?.title ?? '', sceneIndex + 1)
      : division?.title.trim() ||
        (acts.length > 0 && actIndex >= 0 ? compactActTitle('', actIndex + 1) : workTitle);
    const previousSceneId =
      activeUnitIndex > 0 ? (activeUnitList[activeUnitIndex - 1]?.id ?? null) : null;
    top = null;
    body = (
      <div className="u3-body pf-clean-movie-body" id="pbody" ref={scroll}>
        <div className="col">
          {isDetachedUnit && (
            <div className="pstate" role="status" data-od-id="archived-unit-notice">
              <b>这是已归档的制作历史</b>
              这个制作单元已从写作台移除，它的制作内容原样保留，仅供查看，不能再修改。
            </div>
          )}
          <CleanSceneStudio
            key={nav.actOrEpisodeId}
            sceneMode={isScene}
            workKind={work.kind === 'SHORT_DRAMA' ? 'SHORT_DRAMA' : 'MOVIE'}
            state={state}
            store={store}
            sceneHeader={{
              sceneIndex: Math.max(0, activeUnitIndex),
              totalScenes: activeUnitList.length,
              sceneTitle: resolvedUnitTitle,
              sceneFacts,
              previousSceneId,
              saveStatusText: SAVE_TEXT[state.saveStatus],
              unitLabel: isScene ? '场' : unit,
              onStepScene: stepUnit,
              onOpenWriting: () => goWriting(nav.actOrEpisodeId ?? undefined),
            }}
            initialShotId={
              work.kind === 'MOVIE' &&
              (!dailiesHandoff?.divisionId || dailiesHandoff.divisionId === nav.actOrEpisodeId)
                ? (dailiesHandoff?.shotId ?? null)
                : null
            }
            onOpenPrompt={() => {
              const targetRoute = nav.actOrEpisodeId
                ? requestPromptTargetHandoff({
                    projectId,
                    workId: work.id,
                    divisionId: nav.actOrEpisodeId,
                    divisionKind: isScene ? 'SCENE' : 'EPISODE',
                    ...(nav.selectedSegmentId ? { segmentId: nav.selectedSegmentId } : {}),
                  })
                : null;
              void store.flushNavigation().then(() => navigate('prompts', targetRoute));
            }}
          />
        </div>
      </div>
    );
  } else if (nav?.route === 'WORK_CONTENT' && work) {
    const firstProductionUnit = scenes[0] ?? acts[0] ?? null;
    top = (
      <div className="u3-top pf-overview-top">
        <div
          className="seg pf-overview-seg"
          role="tablist"
          data-od-id="portfolio-tabs"
          aria-label="作品总览页签"
        >
          {TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              data-v={item.id}
              aria-pressed={tab === item.id}
              aria-selected={tab === item.id}
              onClick={() => selectTab(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
        <span className="grow" />
        <span className="save-state" role="status">
          <i />
          {tab === 'intro' && introSave !== 'saved'
            ? SAVE_TEXT[introSave === 'failed' ? 'error' : 'saving']
            : SAVE_TEXT[state.saveStatus]}
        </span>
        {firstProductionUnit && (
          <button
            type="button"
            className="btn btn-primary sm"
            onClick={() =>
              void store.navigate({
                workId: work.id,
                actOrEpisodeId: firstProductionUnit.id,
                route: 'PRODUCTION',
                selectedSegmentId: null,
                selectedNodeId: null,
              })
            }
          >
            <Icon name="play" size={12} />
            <span>进入制作</span>
          </button>
        )}
      </div>
    );
    body = (
      <div className={`u3-body${tab === 'map' ? ' wm-embed' : ''}`} id="pbody" ref={scroll}>
        {tab === 'intro' && (
          <section className="pf-overview-hero" aria-label="作品制作概览">
            <div className="pf-overview-hero-head">
              <div>
                <span className="tag">{work.kind === 'MOVIE' ? '电影台' : '短剧台'}</span>
                <h2>{workTitle}</h2>
              </div>
              {firstProductionUnit && (
                <button
                  type="button"
                  className="btn btn-primary sm"
                  onClick={() =>
                    void store.navigate({
                      workId: work.id,
                      actOrEpisodeId: firstProductionUnit.id,
                      route: 'PRODUCTION',
                      selectedSegmentId: null,
                      selectedNodeId: null,
                    })
                  }
                >
                  <Icon name="play" size={12} />
                  <span>继续制作</span>
                </button>
              )}
            </div>
            <div className="pf-overview-kpis">
              <div className="pf-kpi-tile">
                <strong>{workHeroStats.unitCount}</strong>
                <span>{scenes.length > 0 ? '场次' : unit}</span>
              </div>
              <div className="pf-kpi-tile">
                <strong>{workHeroStats.shotCount}</strong>
                <span>已规划镜头</span>
              </div>
              <div className="pf-kpi-tile">
                <strong>{workHeroStats.readyShotCount}</strong>
                <span>提示词就绪</span>
              </div>
              <div className="pf-kpi-tile">
                <strong>{durationLabel(workHeroStats.totalDurationSec)}</strong>
                <span>累计制作时长</span>
              </div>
            </div>
          </section>
        )}
        {work.kind === 'MOVIE' && tab === 'intro' && (
          <FilmDeliveryBar
            projectId={projectId}
            workId={work.id}
            workTitle={workTitle}
            readOnly={state.project.readOnly}
          />
        )}
        {tab === 'intro' && (
          <IntroPane
            projectId={projectId}
            storyId={work.id}
            category={work.kind === 'SHORT_DRAMA' ? 'SHORT_DRAMA' : 'MOVIE'}
            readOnly={state.project.readOnly}
            onOpenWriting={() => goWriting(undefined, 'story')}
            onRenamed={() => void store.refreshStructure()}
            onSaveStatus={setIntroSave}
          />
        )}
        {tab === 'outline' && (
          <OutlinePane
            projectId={projectId}
            storyId={work.id}
            unit={unit}
            sceneProgress={sceneProgressMap}
            onEnterProduction={(sceneId) =>
              void store.navigate({
                workId: work.id,
                actOrEpisodeId: sceneId,
                route: 'PRODUCTION',
                selectedSegmentId: null,
                selectedNodeId: null,
              })
            }
            onJump={(nodeId) => goWriting(nodeId)}
          />
        )}
        {tab === 'graph' && (
          <GraphPane
            projectId={projectId}
            storyId={work.id}
            readOnly={state.project.readOnly}
            onOpenCharacter={() => navigate('characters')}
          />
        )}
        {tab === 'map' && <WorldMapSurface workId={work.id} active={active} />}
      </div>
    );
  } else if (nav?.route === 'WORK_LIST') {
    top = null;
    body = <PortfolioSeriesWall navigate={navigate} />;
  } else {
    top = (
      <div className="u3-top">
        <h1 style={{ fontSize: 17 }}>作品集</h1>
      </div>
    );
    body = (
      <div className="u3-body">
        <div className="col">
          <div className="pending" style={{ marginTop: 40 }}>
            <b>选择电影台或短剧台开始</b>
          </div>
        </div>
      </div>
    );
  }
  return (
    <>
      {top}
      {state.error && (
        <div className="pstate bad" role="alert" style={{ margin: '10px 24px 0' }}>
          {state.error}
          <button
            type="button"
            className="btn btn-secondary sm"
            disabled={state.busy}
            onClick={() => void store.retry()}
          >
            重试
          </button>
          <button
            type="button"
            className="btn btn-secondary sm"
            disabled={state.busy}
            onClick={() => void store.init()}
          >
            重新载入
          </button>
        </div>
      )}
      {state.project?.readOnly === true && (
        <p className="muted" style={{ margin: '8px 24px 0' }}>
          项目只读，业务编辑不可用。
        </p>
      )}
      {body}
    </>
  );
}
