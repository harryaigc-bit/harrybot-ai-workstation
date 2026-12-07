import { Icon } from '../shell/Icon';
import { useEffect, useId, useRef, useState } from 'react';
import type { PortfolioViewProps } from './portfolio-view-props';
import {
  durationLabel,
  portfolioDisabled,
  selectedUnitDetached,
  timeLabel,
} from './portfolio-view-props';
import { PortfolioTimeline } from './portfolio-timeline';
import { ExchangeSegmentDrafts } from './ExchangeSegmentDrafts';
import { PortfolioPromptPanel } from './portfolio-prompt-panel';
import { PortfolioCharacterPanel } from './portfolio-character-panel';
import { PortfolioSegmentAssets } from './portfolio-segment-assets';
import { portfolioSegmentAssetIds } from '@hairuibo/portfolio-domain';
import { PortfolioVideo, type PortfolioVideoDirectorRefContext } from './portfolio-video';
import { PortfolioDirectorReference } from './portfolio-director-reference';
import { PortfolioModal } from './portfolio-modal';
import { DailiesRoom } from './dailies/DailiesRoom';
import { AssemblyCutRoom } from './assembly-cut/AssemblyCutRoom';
import { SceneDpLockCard } from '../shared/SceneDpLockCard';
import { NleExportDialog } from '../shared/NleExportDialog';
export function PortfolioProductionView({
  state,
  store,
  onOpenPrompt,
  sceneMode = false,
  initialViewMode = 'WORKBENCH',
  initialShotId = null,
}: PortfolioViewProps & {
  onOpenPrompt: () => void;
  sceneMode?: boolean;
  initialViewMode?: 'WORKBENCH' | 'DAILIES';
  initialShotId?: string | null;
}): React.ReactElement {
  const [activeTab, setActiveTab] = useState('PROMPT');
  const activeWork = state.production?.state.works.find(
    (item) => item.id === state.navigation?.workId,
  );
  const isMovieWork = activeWork?.kind === 'MOVIE';
  const [viewMode, setViewMode] = useState<'WORKBENCH' | 'DAILIES' | 'ASSEMBLY'>(
    isMovieWork ? initialViewMode : 'WORKBENCH',
  );
  const effectiveViewMode = isMovieWork ? viewMode : 'WORKBENCH';
  const [showNleExport, setShowNleExport] = useState(false);
  const tabsId = useId();
  const [confirmingDeleteSegment, setConfirmingDeleteSegment] = useState(false);
  const [directorRef, setDirectorRef] = useState<PortfolioVideoDirectorRefContext | null>(null);
  const management = useRef<HTMLElement>(null);
  useEffect(() => {
    setViewMode(isMovieWork ? initialViewMode : 'WORKBENCH');
  }, [initialViewMode, state.navigation?.actOrEpisodeId, isMovieWork]);
  useEffect(() => {
    if (!sceneMode && state.navigation?.managementOpen)
      management.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }, [sceneMode, state.navigation?.selectedSegmentId, state.navigation?.managementOpen]);
  useEffect(() => {
    setDirectorRef(null);
  }, [state.navigation?.actOrEpisodeId]);
  const activeSegments = (state.production?.state.segments ?? []).filter(
    (item) => item.actOrEpisodeId === state.navigation?.actOrEpisodeId && item.state === 'ACTIVE',
  );
  const orderedActiveSegments = [...activeSegments].sort((a, b) => a.order - b.order);
  const selected = orderedActiveSegments.find(
    (item) => item.id === state.navigation?.selectedSegmentId,
  );
  const matchedDirectorSegment = directorRef?.segmentId
    ? orderedActiveSegments.find((item) => item.id === directorRef.segmentId)
    : undefined;
  const fallbackDirectorSegment = selected ?? orderedActiveSegments[0] ?? null;
  const effectiveRefSegmentId = matchedDirectorSegment?.id ?? fallbackDirectorSegment?.id ?? null;
  const effectiveRefLabel = matchedDirectorSegment
    ? (directorRef?.segmentLabel ??
      `第${matchedDirectorSegment.order + 1}段 · ${matchedDirectorSegment.durationSeconds}s`)
    : fallbackDirectorSegment
      ? `第${fallbackDirectorSegment.order + 1}段 · ${fallbackDirectorSegment.durationSeconds}s`
      : undefined;
  const effectiveComparing = matchedDirectorSegment
    ? Boolean(directorRef?.isComparingOtherSegment)
    : false;
  const nodes = state.production?.state.nodes ?? [];
  const startNode = nodes.find((item) => item.id === selected?.startNodeId);
  const endNode = nodes.find((item) => item.id === selected?.endNodeId);
  const tabs = [
    { id: 'PROMPT', label: '提示词', count: 0 },
    {
      id: 'CHARACTER',
      label: '角色',
      count: new Set((state.segmentView?.characters ?? []).map((item) => item.binding.characterId))
        .size,
    },
    {
      id: 'MATERIAL',
      label: '素材',
      count:
        selected && state.production
          ? portfolioSegmentAssetIds(state.production.state, selected.id).length
          : 0,
    },
  ];
  const panels = [
    <PortfolioPromptPanel key="PROMPT" state={state} store={store} onOpenPrompt={onOpenPrompt} />,
    <PortfolioCharacterPanel key="CHARACTER" state={state} store={store} />,
    <PortfolioSegmentAssets key="MATERIAL" state={state} store={store} />,
  ];
  const currentDivision = state.production?.state.divisions.find(
    (item) => item.id === state.navigation?.actOrEpisodeId,
  );
  const workScenes = (state.production?.state.divisions ?? []).filter(
    (item) => item.workId === activeWork?.id && item.kind === 'SCENE' && !item.detachedAt,
  );
  const currentSceneIndex = workScenes.findIndex((item) => item.id === currentDivision?.id);
  const previousSceneId =
    currentSceneIndex > 0 ? (workScenes[currentSceneIndex - 1]?.id ?? null) : null;
  const video = <PortfolioVideo state={state} store={store} />;
  return (
    <div className={sceneMode ? 'pf-production pf-scene-production' : 'pf-production'}>
      {selectedUnitDetached(state) && (
        <div className="pstate" role="status" data-od-id="archived-unit-notice">
          <b>这是已归档的制作历史</b>
          这个制作单元已从写作台移除，它的制作内容原样保留，仅供查看，不能再修改。
        </div>
      )}
      {isMovieWork && currentDivision?.kind === 'SCENE' && state.project && (
        <SceneDpLockCard
          projectId={state.project.projectId}
          sceneId={currentDivision.id}
          workCategory="MOVIE"
          readOnly={portfolioDisabled(state)}
          previousSceneId={previousSceneId}
          compact
        />
      )}
      {isMovieWork && (
        <div
          className="pf-view-mode-bar"
          role="group"
          aria-label="制作区视图"
          style={{ display: 'flex', gap: 8, marginBottom: 8 }}
        >
          <button
            type="button"
            className={`btn sm ${effectiveViewMode === 'WORKBENCH' ? 'btn-primary' : 'btn-secondary'}`}
            aria-pressed={effectiveViewMode === 'WORKBENCH'}
            onClick={() => setViewMode('WORKBENCH')}
          >
            制作工作台
          </button>
          <button
            type="button"
            className={`btn sm ${effectiveViewMode === 'DAILIES' ? 'btn-primary' : 'btn-secondary'}`}
            aria-pressed={effectiveViewMode === 'DAILIES'}
            onClick={() => setViewMode('DAILIES')}
          >
            场记选片室（Dailies）
          </button>
          <button
            type="button"
            className={`btn sm ${effectiveViewMode === 'ASSEMBLY' ? 'btn-primary' : 'btn-secondary'}`}
            aria-pressed={effectiveViewMode === 'ASSEMBLY'}
            data-testid="pf-open-assembly-cut"
            onClick={() => setViewMode('ASSEMBLY')}
          >
            站内粗剪台
          </button>
          {state.project && (
            <button
              type="button"
              className="btn sm btn-secondary"
              data-testid="pf-open-nle-export"
              onClick={() => setShowNleExport(true)}
            >
              导出 NLE 工程
            </button>
          )}
        </div>
      )}
      {isMovieWork && showNleExport && state.project && (
        <NleExportDialog
          projectId={state.project.projectId}
          workId={activeWork.id}
          divisionId={currentDivision?.id}
          onClose={() => setShowNleExport(false)}
        />
      )}
      {effectiveViewMode === 'ASSEMBLY' ? (
        <AssemblyCutRoom state={state} />
      ) : effectiveViewMode === 'DAILIES' ? (
        <DailiesRoom state={state} initialShotId={initialShotId} />
      ) : (
        <>
          <PortfolioTimeline
            state={state}
            store={store}
            sceneMode={sceneMode}
            onOpenPrompt={onOpenPrompt}
          />
          <ExchangeSegmentDrafts
        key={`${state.project?.sessionId ?? ''}:${state.navigation?.actOrEpisodeId ?? ''}`}
        state={state}
        store={store}
      />
      <div className={sceneMode ? 'pf-scene-workspace' : undefined}>
        {(!sceneMode || selected) && (
          <section className="pf-management" ref={management} aria-label="段间管理">
            <header>
              <div className="pf-management-heading">
                <h3>段间管理{selected ? ` · 第${selected.order + 1}段` : ''}</h3>
                {selected && (
                  <span className="pf-segment-time-pill">
                    {timeLabel(startNode?.timeSeconds ?? 0)} –{' '}
                    {timeLabel(endNode?.timeSeconds ?? selected.durationSeconds)} ·{' '}
                    {durationLabel(selected.durationSeconds)}
                  </span>
                )}
              </div>
              {selected && (
                <button
                  type="button"
                  className="pf-icon-button pf-danger-ghost"
                  aria-label="删除当前段"
                  title="删除当前段（移出时间线或仅清空内容）"
                  disabled={portfolioDisabled(state)}
                  onClick={() => setConfirmingDeleteSegment(true)}
                >
                  <Icon name="trash" size={16} />
                </button>
              )}
            </header>
            {confirmingDeleteSegment && selected && (
              <PortfolioModal
                title={`删除第${selected.order + 1}段`}
                onClose={() => setConfirmingDeleteSegment(false)}
              >
                <div>
                  请选择删除方式（历史记录均会归档保留）：
                  <br />• <b>删除此段（移出时间线）</b>：从本场移除本段并压缩总时长；
                  <br />• <b>仅清空内容</b>：保留本段时间槽，重置为空白段。
                </div>
                <div className="foot" data-od-id="pf-delete-segment-dialog">
                  <button
                    type="button"
                    className="btn btn-secondary"
                    aria-label="关闭对话框"
                    onClick={() => setConfirmingDeleteSegment(false)}
                  >
                    取消
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    data-od-id="pf-reset-segment-confirm"
                    onClick={() => {
                      const target = selected;
                      setConfirmingDeleteSegment(false);
                      void store.mutate({
                        action: 'delete-segment',
                        workId: target.workId,
                        actOrEpisodeId: target.actOrEpisodeId,
                        segmentId: target.id,
                        confirmArchive: true,
                      });
                    }}
                  >
                    仅清空内容
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger"
                    data-od-id="pf-remove-segment-confirm"
                    onClick={() => {
                      const target = selected;
                      setConfirmingDeleteSegment(false);
                      void store
                        .mutate({
                          action: 'remove-segment',
                          workId: target.workId,
                          actOrEpisodeId: target.actOrEpisodeId,
                          segmentId: target.id,
                          confirmArchive: true,
                        })
                        .then((ok) => {
                          if (!ok) return;
                          const remaining =
                            store
                              .getState()
                              .production?.state.segments.filter(
                                (item) =>
                                  item.workId === target.workId &&
                                  item.actOrEpisodeId === target.actOrEpisodeId &&
                                  item.state === 'ACTIVE',
                              )
                              .sort((a, b) => a.order - b.order) ?? [];
                          const fallback =
                            remaining.find((item) => item.order >= target.order) ??
                            remaining.at(-1) ??
                            null;
                          const curSelected = store.getState().navigation?.selectedSegmentId;
                          if (
                            !curSelected ||
                            curSelected === target.id ||
                            !remaining.some((item) => item.id === curSelected)
                          ) {
                            void store.navigate({
                              selectedSegmentId: fallback?.id ?? null,
                              selectedNodeId: null,
                            });
                          }
                        });
                    }}
                  >
                    删除此段（移出时间线）
                  </button>
                </div>
              </PortfolioModal>
            )}
            {selected ? (
              sceneMode ? (
                <>
                  <div className="tabs pf-config-tabs" role="tablist" aria-label="本段配置">
                    {tabs.map((tab, index) => (
                      <button
                        key={tab.id}
                        type="button"
                        className="tab"
                        role="tab"
                        id={`${tabsId}-${tab.id}`}
                        aria-controls={`${tabsId}-${tab.id}-panel`}
                        aria-selected={activeTab === tab.id}
                        tabIndex={activeTab === tab.id ? 0 : -1}
                        onClick={() => setActiveTab(tab.id)}
                        onKeyDown={(event) => {
                          const next =
                            event.key === 'ArrowRight'
                              ? (index + 1) % tabs.length
                              : event.key === 'ArrowLeft'
                                ? (index + tabs.length - 1) % tabs.length
                                : event.key === 'Home'
                                  ? 0
                                  : event.key === 'End'
                                    ? tabs.length - 1
                                    : null;
                          const target = next === null ? undefined : tabs[next];
                          if (!target) return;
                          event.preventDefault();
                          setActiveTab(target.id);
                          document.getElementById(`${tabsId}-${target.id}`)?.focus();
                        }}
                      >
                        {tab.label}
                        {tab.count > 0 && <span className="pf-tab-count">{tab.count}</span>}
                      </button>
                    ))}
                  </div>
                  <div key={selected.id} className="pf-config-panels">
                    {tabs.map((tab, index) => (
                      <div
                        key={tab.id}
                        role="tabpanel"
                        className="pf-config-pane"
                        id={`${tabsId}-${tab.id}-panel`}
                        aria-labelledby={`${tabsId}-${tab.id}`}
                        hidden={activeTab !== tab.id}
                      >
                        {panels[index]}
                      </div>
                    ))}
                  </div>
                </>
              ) : (
                <div className="pf-three-panels" key={selected.id}>
                  {panels}
                </div>
              )
            ) : (
              <p>请选择或创建一个段。</p>
            )}
          </section>
        )}
        {sceneMode && (selected || orderedActiveSegments.length > 0) && (
          <div className="pf-side-preview" key={state.navigation?.actOrEpisodeId ?? 'scene-video'}>
            <PortfolioVideo
              state={state}
              store={store}
              title="视频预览"
              sceneMode
              embedDirectorReference={false}
              onDirectorRefChange={setDirectorRef}
            />
          </div>
        )}
      </div>
      {sceneMode && (selected || orderedActiveSegments.length > 0) && (
        <div className="pf-scene-director-bar" data-od-id="pf-scene-director-bar">
          <PortfolioDirectorReference
            state={state}
            segmentId={effectiveRefSegmentId}
            {...(effectiveRefLabel ? { segmentLabel: effectiveRefLabel } : {})}
            isComparingOtherSegment={effectiveComparing}
            wide
          />
        </div>
      )}
      {!sceneMode && video}
        </>
      )}
    </div>
  );
}
