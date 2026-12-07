/**
 * U3 of the 作品集. Without a work it asks the author to choose one; the 作品总览 has four tabs —
 * 作品简介, 大纲, 角色关系图, 地图 — that mirror what the 写作台, the 角色库 and the World Map hold; a
 * 幕 / 集 shows the vertical production page (timeline, 段间管理 and the video area, whose position is
 * the application-wide setting).
 */
import { useEffect, useRef, useState } from 'react';
import { useFeedback } from '../shell/FeedbackProvider';
import { Icon } from '../shell/Icon';
import { describeIpcError } from '../shell/ipc-error';
import type { ModuleSlotProps } from '../shell/shell-types';
import { WorldMapSurface } from '../worldmap/WorldMapSurface';
import { usePortfolio } from './PortfolioProvider';
import { PortfolioProductionView } from './portfolio-production-view';
import { PortfolioSeriesWall } from './PortfolioSeriesWall';
import { GraphPane } from './overview/GraphPane';
import { IntroPane } from './overview/IntroPane';
import { FilmDeliveryBar } from './film-pipeline/FilmDeliveryBar';
import type { IntroSaveStatus } from '../work-intro/use-save-tracker';
import { OutlinePane } from './overview/OutlinePane';
import { openInWritingDesk } from './overview/jump-to-writing';
import { compactActTitle, compactSceneTitle } from './portfolio-unit-title';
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
  // the 作品简介 saves through its own tracker (the same page the 写作台 shows): its status leads the top bar
  const [introSave, setIntroSave] = useState<IntroSaveStatus>('saved');
  const [outlineCollapsed, setOutlineCollapsed] = useState(false);
  const [dailiesHandoff, setDailiesHandoff] = useState<{
    divisionId?: string;
    shotId?: string;
    openDailies?: boolean;
  } | null>(null);
  useEffect(() => setTab(readTab(projectId)), [projectId]);
  // The route `portfolio/map` (a link from elsewhere) opens the 地图 tab.
  useEffect(() => {
    if (subRoute === 'map') setTab('map');
  }, [subRoute]);
  const hasProduction = state.production !== null;
  // Apply cross-module handoffs when jumping from Prompt Workspace transfer items into Portfolio.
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
      const workId = handoff.workId ?? store.getState().production?.state.divisions.find(
        (item) => item.id === handoff.divisionId,
      )?.workId;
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
  const isScene = sceneIndex >= 0;
  const stepScene = (offset: number): void => {
    const next = scenes[sceneIndex + offset];
    if (next) void store.navigate({ actOrEpisodeId: next.id, route: 'PRODUCTION' });
  };
  // Alt + ← / → switches scenes while the production page is shown.
  const stepRef = useRef<(event: KeyboardEvent) => void>(() => {});
  stepRef.current = (event) => {
    if (!active || !isScene || !event.altKey || state.busy) return;
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    const target = event.target;
    if (target instanceof HTMLElement && target.closest('input, textarea, select')) return;
    event.preventDefault();
    stepScene(event.key === 'ArrowLeft' ? -1 : 1);
  };
  useEffect(() => {
    const handler = (event: KeyboardEvent): void => stepRef.current(event);
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, []);
  const unit = work?.kind === 'SHORT_DRAMA' ? '集' : '幕';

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
    const sceneFacts = [division?.scene?.location, division?.scene?.timeOfDay]
      .filter(Boolean)
      .join(' · ');
    const isCleanMovieScene = work.kind === 'MOVIE' && isScene;
    const resolvedSceneTitle = isScene
      ? division?.title.trim() || compactSceneTitle(division?.title ?? '', sceneIndex + 1)
      : (division?.title ?? workTitle);
    const previousSceneId = sceneIndex > 0 ? (scenes[sceneIndex - 1]?.id ?? null) : null;

    top = isCleanMovieScene ? null : (
      <div className={`u3-top${isScene ? ' pf-scene-top' : ''}`}>
        {isScene && parentActTitle && <span className="tag pf-act-badge">{parentActTitle}</span>}
        <h1 style={{ fontSize: 17 }} title={division?.title}>
          {resolvedSceneTitle}
        </h1>
        {!isScene && <span className="tag">{workTitle}</span>}
        <span className="grow" />
        {isScene && (
          <div className="pf-scene-steps" role="group" aria-label="切换场次">
            <button
              type="button"
              className="pf-step-btn"
              aria-label="上一场"
              title="上一场（Alt + ←）"
              disabled={!sceneIndex || state.busy}
              onClick={() => stepScene(-1)}
            >
              <Icon name="chevL" size={14} />
            </button>
            <span className="pf-scene-step-count" aria-label="当前场次进度">
              {sceneIndex + 1} / {scenes.length}
            </span>
            <button
              type="button"
              className="pf-step-btn"
              aria-label="下一场"
              title="下一场（Alt + →）"
              disabled={sceneIndex === scenes.length - 1 || state.busy}
              onClick={() => stepScene(1)}
            >
              <Icon name="chevR" size={14} />
            </button>
          </div>
        )}
        <span className="save-state" role="status">
          <i />
          {SAVE_TEXT[state.saveStatus]}
        </span>
      </div>
    );
    body = (
      <div
        className={`u3-body${isCleanMovieScene ? ' pf-clean-movie-body' : isScene ? ' pf-scene-body' : ''}`}
        id="pbody"
        ref={scroll}
      >
        <div className="col" style={{ maxWidth: isScene ? 'none' : 1180 }}>
          {isScene && !isCleanMovieScene && (
            <section
              className={`pf-scene-outline${outlineCollapsed ? ' is-collapsed' : ''}`}
              aria-label="本场大纲"
            >
              <header>
                <div className="pf-scene-outline-head">
                  {division?.scene?.summary ? (
                    <button
                      type="button"
                      className="pf-outline-toggle"
                      aria-expanded={!outlineCollapsed}
                      onClick={() => setOutlineCollapsed((prev) => !prev)}
                    >
                      <Icon name={outlineCollapsed ? 'chevR' : 'chevD'} size={14} />
                      <span>本场大纲</span>
                    </button>
                  ) : (
                    <h3>本场大纲</h3>
                  )}
                  {sceneFacts && <div className="pf-scene-facts">{sceneFacts}</div>}
                  {outlineCollapsed && division?.scene?.summary && (
                    <button
                      type="button"
                      className="pf-outline-preview"
                      title={division.scene.summary}
                      onClick={() => setOutlineCollapsed(false)}
                    >
                      {division.scene.summary}
                    </button>
                  )}
                </div>
                <div className="pf-scene-outline-actions">
                  <button
                    type="button"
                    className="pf-outline-link"
                    onClick={() => goWriting(nav.actOrEpisodeId ?? undefined)}
                  >
                    <span>打开大纲</span>
                    <span aria-hidden="true">↗</span>
                  </button>
                </div>
              </header>
              {!outlineCollapsed && division?.scene?.summary && <p>{division.scene.summary}</p>}
            </section>
          )}
          <PortfolioProductionView
            key={nav.actOrEpisodeId}
            sceneMode={isScene}
            state={state}
            store={store}
            {...(isCleanMovieScene
              ? {
                  sceneHeader: {
                    sceneIndex,
                    totalScenes: scenes.length,
                    sceneTitle: resolvedSceneTitle,
                    sceneFacts,
                    previousSceneId,
                    saveStatusText: SAVE_TEXT[state.saveStatus],
                    onStepScene: stepScene,
                    onOpenWriting: () => goWriting(nav.actOrEpisodeId ?? undefined),
                  },
                }
              : {})}
            initialViewMode={
              work.kind === 'MOVIE' &&
              dailiesHandoff?.openDailies &&
              (!dailiesHandoff.divisionId || dailiesHandoff.divisionId === nav.actOrEpisodeId)
                ? 'DAILIES'
                : 'WORKBENCH'
            }
            initialShotId={
              work.kind === 'MOVIE' &&
              (!dailiesHandoff?.divisionId || dailiesHandoff.divisionId === nav.actOrEpisodeId)
                ? (dailiesHandoff?.shotId ?? null)
                : null
            }
            onOpenPrompt={() => {
              const targetRoute =
                nav.actOrEpisodeId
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
    top = (
      <div className="u3-top">
        <div className="tabs" role="tablist" data-od-id="portfolio-tabs" aria-label="作品总览页签">
          {TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              className="tab"
              role="tab"
              data-v={item.id}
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
      </div>
    );
    body = (
      <div className={`u3-body${tab === 'map' ? ' wm-embed' : ''}`} id="pbody" ref={scroll}>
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
            <b>
              选择电影台或短剧台开始
            </b>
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
