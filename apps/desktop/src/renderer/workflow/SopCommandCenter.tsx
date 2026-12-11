import { useEffect, useMemo, useRef, useState } from 'react';
import type { WorkSeriesBibleDto } from '@hairuibo/ipc-contracts';
import type { GeminiRunStatus } from '../../shared/gemini-creative-run';
import type { GeminiMcpActivity } from '../../shared/gemini-mcp-activity';
import { openInWritingDesk } from '../portfolio/overview/jump-to-writing';
import { requestPortfolioTargetHandoff } from '../prompt-workspace/prompt-handoff';
import { useActiveWorkContext } from '../shell/active-work-context';
import { counts } from './ProductionPreparation';
import type { QuickFixTarget } from './SceneQuickFixDrawer';
import { useWorkflow } from './WorkflowProvider';

type LaneFilter = 'all' | 'gaps' | 'unprompted' | 'unrendered' | 'ready';

export interface SopCommandCenterProps {
  readonly activity: GeminiMcpActivity | null;
  readonly onOpenAutoDialog: (job?: GeminiRunStatus) => void;
  readonly onOpenQuickFix?: (target: QuickFixTarget) => void;
}

export function SopCommandCenter({
  activity,
  onOpenAutoDialog,
  onOpenQuickFix,
}: SopCommandCenterProps): React.ReactElement {
  const { project, preparation, navigate, focusedSceneId, setView } = useWorkflow();
  const projectId = project?.projectId ?? '';
  const [ctx, setCtx] = useActiveWorkContext(projectId);
  const { work, works, loading } = preparation;
  const [filter, setFilter] = useState<LaneFilter>('all');
  const [seriesBible, setSeriesBible] = useState<WorkSeriesBibleDto | null>(null);
  const rowRefs = useRef<Map<string, HTMLTableRowElement>>(new Map());

  const isSeriesMacroMode = Boolean(
    ctx.activePackName && !ctx.activeWorkId && ctx.viewMode === 'SERIES_BIBLE',
  );

  useEffect(() => {
    const api = window.hairuiboAPI.seriesBible;
    if (!isSeriesMacroMode || !projectId || !ctx.activePackName || !api) {
      setSeriesBible(null);
      return;
    }
    let alive = true;
    void api
      .GET({ projectId, platform: ctx.platform, seriesName: ctx.activePackName })
      .then((res) => {
        if (alive) setSeriesBible(res.record);
      })
      .catch(() => {
        if (alive) setSeriesBible(null);
      });
    return () => {
      alive = false;
    };
  }, [isSeriesMacroMode, projectId, ctx.platform, ctx.activePackName]);

  useEffect(() => {
    if (!focusedSceneId) return;
    const el = rowRefs.current.get(focusedSceneId);
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [focusedSceneId, work?.id]);

  const totals = useMemo(() => (work ? counts(work.scenes) : null), [work]);

  const activeRunningCount = useMemo(() => {
    const activeRuns = activity?.runs?.filter((r) => r.status === 'active').length ?? 0;
    const runningMcp = activity?.entries.filter((e) => e.status === 'running').length ?? 0;
    return activeRuns + runningMcp;
  }, [activity]);

  const stageStats = useMemo(() => {
    if (!work || !totals) {
      return {
        worldCount: 0,
        beatScenes: 0,
        charReady: 0,
        charTotal: 0,
        materialGaps: 0,
        promptReady: 0,
        totalSegs: 0,
        hasCoverage: false,
        circledSetups: 0,
        filmedSetups: 0,
        totalSetups: 0,
        readySetupPrompts: 0,
        totalCoverageBeats: 0,
      };
    }
    const profile = work.profile;
    const people = profile.people;
    const charReady = people.filter((p) => p.created && p.profileGaps.length === 0).length;
    const materialGaps =
      work.scenes.filter((s) => s.location && !s.location.assetSaved).length +
      work.scenes.reduce(
        (sum, s) => sum + s.segments.filter((seg) => seg.materialGaps.length > 0).length,
        0,
      );
    const hasCoverage = work.scenes.some(
      (s) => s.coverageSummary && s.coverageSummary.totalSetups > 0,
    );
    const totalSetups = work.scenes.reduce(
      (sum, s) =>
        sum +
        (s.coverageSummary && s.coverageSummary.totalSetups > 0
          ? s.coverageSummary.totalSetups
          : s.segments.length),
      0,
    );
    const circledSetups = work.scenes.reduce(
      (sum, s) => sum + (s.coverageSummary?.circledSetups ?? 0),
      0,
    );
    const filmedSetups = work.scenes.reduce(
      (sum, s) =>
        sum + (s.coverageSummary?.filmedSetups ?? s.coverageSummary?.circledSetups ?? 0),
      0,
    );
    const readySetupPrompts = work.scenes.reduce(
      (sum, s) =>
        sum +
        (s.coverageSummary && s.coverageSummary.totalSetups > 0
          ? s.coverageSummary.readyPrompts
          : s.segments.filter((seg) => seg.prompt === 'ready').length),
      0,
    );
    const totalCoverageBeats = work.scenes.reduce(
      (sum, s) => sum + (s.coverageSummary?.coverageBeats ?? 0),
      0,
    );
    return {
      worldCount: profile.worldEntries,
      beatScenes: profile.outline.scenesWithBeats ?? profile.outline.scenes,
      charReady,
      charTotal: people.length,
      materialGaps,
      promptReady: totals.prompts,
      totalSegs: totals.segments,
      hasCoverage,
      circledSetups,
      filmedSetups,
      totalSetups,
      readySetupPrompts,
      totalCoverageBeats,
    };
  }, [work, totals]);

  const filteredScenes = useMemo(() => {
    if (!work) return [];
    return work.scenes.filter((scene) => {
      const hasAssetGap =
        Boolean(scene.location && !scene.location.assetSaved) ||
        scene.segments.some((s) => s.materialGaps.length > 0 || s.castReview);
      const needsPrompt =
        scene.segments.length === 0 || scene.segments.some((s) => s.prompt !== 'ready');
      const totalSetups =
        scene.coverageSummary && scene.coverageSummary.totalSetups > 0
          ? scene.coverageSummary.totalSetups
          : scene.segments.length;
      const circled = scene.coverageSummary?.circledSetups ?? 0;
      const isRendered = totalSetups > 0 && circled >= totalSetups;

      switch (filter) {
        case 'gaps':
          return scene.script !== 'saved' || hasAssetGap;
        case 'unprompted':
          return needsPrompt;
        case 'unrendered':
          return scene.segments.length > 0 && !isRendered;
        case 'ready':
          return isRendered;
        default:
          return true;
      }
    });
  }, [work, filter]);

  // Layer 1: Series Macro Heatmap
  if (isSeriesMacroMode && seriesBible) {
    const materialized = seriesBible.partsPlan.filter((p) => p.boundStoryId !== null).length;
    const outlined = seriesBible.partsPlan.filter((p) => p.synopsis.trim() !== '').length;
    return (
      <div className="wf-deck" data-od-id="wf-series-macro-sandbox">
        <div className="wf-deck-bar">
          <div className="wf-deck-bar-l">
            <strong>📚 《{seriesBible.seriesName}》系列制片宏观热力盘</strong>
          </div>
          <div className="wf-deck-bar-r">
            <button type="button" className="wf-deck-btn" onClick={() => navigate('writing')}>
              在系列总纲台编辑 ↗
            </button>
          </div>
        </div>

        <div className="wf-sbx-scroll">
          <div className="wf-sbx-kpi-grid">
            <div className="wf-sbx-kpi-card">
              <span className="wf-sbx-kpi-val">
                {seriesBible.totalTargetMinutes ? `${seriesBible.totalTargetMinutes}m` : '未设'}
              </span>
              <span className="wf-sbx-kpi-label">系列规划总时长</span>
            </div>
            <div className="wf-sbx-kpi-card">
              <span className="wf-sbx-kpi-val">
                {outlined} / {seriesBible.targetPartsCount}
              </span>
              <span className="wf-sbx-kpi-label">总纲已定部数</span>
            </div>
            <div className="wf-sbx-kpi-card">
              <span className="wf-sbx-kpi-val">
                {materialized} / {seriesBible.targetPartsCount}
              </span>
              <span className="wf-sbx-kpi-label">已立项派生部数</span>
            </div>
            <div className="wf-sbx-kpi-card">
              <span className="wf-sbx-kpi-val">{activeRunningCount}</span>
              <span className="wf-sbx-kpi-label">运行中制片任务</span>
            </div>
          </div>

          <div className="wf-sbx-series-grid">
            {seriesBible.partsPlan.map((part) => (
              <button
                key={part.ordinal}
                type="button"
                className="wf-sbx-part-card"
                onClick={() => {
                  if (part.boundStoryId) {
                    setCtx({
                      platform: seriesBible.platform,
                      activePackName: seriesBible.seriesName,
                      activeWorkId: part.boundStoryId,
                      viewMode: 'WORK',
                    });
                    preparation.selectWork(part.boundStoryId);
                  } else {
                    setCtx({
                      platform: seriesBible.platform,
                      activePackName: seriesBible.seriesName,
                      activeWorkId: null,
                      viewMode: 'SERIES_BIBLE',
                    });
                    navigate('writing');
                  }
                }}
              >
                <div className="wf-sbx-stage-head">
                  <span>
                    第 {String(part.ordinal).padStart(2, '0')} 部
                    {part.subtitle ? ` · ${part.subtitle}` : ''}
                  </span>
                  <span className="wf-sbx-stage-sub">
                    {part.boundStoryId ? '已立项' : '规划槽位'}
                  </span>
                </div>
                <div className="wf-sbx-bars" aria-label="剧本 / 美术资产 / 分镜提示词 / 视频成片">
                  <div className="wf-sbx-bar-seg">
                    <div
                      className="wf-sbx-bar-fill"
                      style={{ width: part.boundStoryId ? '100%' : part.synopsis ? '40%' : '0%' }}
                    />
                  </div>
                  <div className="wf-sbx-bar-seg">
                    <div
                      className="wf-sbx-bar-fill"
                      style={{ width: part.boundStoryId ? '60%' : '0%' }}
                    />
                  </div>
                  <div className="wf-sbx-bar-seg">
                    <div
                      className="wf-sbx-bar-fill"
                      style={{ width: part.boundStoryId ? '30%' : '0%' }}
                    />
                  </div>
                  <div className="wf-sbx-bar-seg">
                    <div className="wf-sbx-bar-fill" style={{ width: '0%' }} />
                  </div>
                </div>
                <div className="wf-sbx-stage-sub">
                  {part.targetMinutes ? `${part.targetMinutes} 分钟 · ` : ''}
                  {part.boundStoryId ? '点击下钻单部制片沙盘' : '点击前往系列总纲立项'}
                </div>
              </button>
            ))}
          </div>
        </div>
      </div>
    );
  }

  // Empty / loading state
  if (!work || !totals) {
    return (
      <div className="wf-deck">
        <div className="wf-deck-bar">
          <div className="wf-deck-bar-l">
            <strong>制片全景沙盘</strong>
          </div>
          <div className="wf-deck-bar-r">
            {project && (
              <button
                type="button"
                className="wf-deck-btn is-primary"
                onClick={() => onOpenAutoDialog()}
              >
                ✨ 启动 AI 自动统筹
              </button>
            )}
          </div>
        </div>
        <div className="wf-sbx-scroll">
          <div className="wf-quickfix-card">
            <div className="wf-quickfix-title">
              {loading
                ? '正在加载制片数据…'
                : works.length === 0
                  ? '当前项目还没有作品'
                  : '请在左侧选择系列或作品进入制片沙盘'}
            </div>
            <div className="wf-quickfix-sub">
              选择左侧系列即可俯瞰全系列热力盘；点击具体分部或单部作品即可逐场检查资产与提示词缺口。
            </div>
          </div>
        </div>
      </div>
    );
  }

  const openWriting = (tab: 'story' | 'outline' | 'script'): void => {
    if (!projectId) return;
    void openInWritingDesk(projectId, work.id, undefined, tab).then((route) =>
      navigate('writing', route),
    );
  };

  return (
    <div className="wf-deck" data-od-id="wf-single-work-sandbox">
      <div className="wf-deck-bar">
        <div className="wf-deck-bar-l">
          <strong>{work.title}</strong>
          <span className="wf-sbx-stage-sub">
            {totals.scenes} 场 · {totals.segments} 镜
          </span>
        </div>
        <div className="wf-deck-bar-r">
          <button type="button" className="wf-deck-btn" onClick={() => setView('stream')}>
            任务流 ({activeRunningCount})
          </button>
          <button
            type="button"
            className="wf-deck-btn is-primary"
            onClick={() => onOpenAutoDialog()}
          >
            ✨ AI 自动统筹
          </button>
        </div>
      </div>

      <div className="wf-sbx-scroll">
        {/* Upper half: 4 core stage topology cards */}
        <div className="wf-sbx-stage-grid" role="region" aria-label="四大核心制片阶段">
          <button type="button" className="wf-sbx-stage-card" onClick={() => openWriting('script')}>
            <div className="wf-sbx-stage-head">
              <span>01 剧本企划</span>
              <span>↗</span>
            </div>
            <div className="wf-sbx-stage-metric">
              {totals.scripted}/{totals.scenes} 场
            </div>
            <div className="wf-sbx-stage-sub">
              世界观 {stageStats.worldCount} 条 · 大纲 {stageStats.beatScenes} 场
            </div>
          </button>

          <button
            type="button"
            className="wf-sbx-stage-card"
            onClick={() => navigate('characters')}
          >
            <div className="wf-sbx-stage-head">
              <span>02 角色与美术</span>
              <span>↗</span>
            </div>
            <div className="wf-sbx-stage-metric">
              {stageStats.charReady}/{stageStats.charTotal} 角色
            </div>
            <div className="wf-sbx-stage-sub">景物图缺口 {stageStats.materialGaps} 处</div>
          </button>

          <button type="button" className="wf-sbx-stage-card" onClick={() => navigate('prompts')}>
            <div className="wf-sbx-stage-head">
              <span>03 分镜提示词</span>
              <span>↗</span>
            </div>
            <div className="wf-sbx-stage-metric">
              {stageStats.hasCoverage
                ? `${stageStats.readySetupPrompts}/${stageStats.totalSetups} 机位词`
                : `${stageStats.promptReady}/${stageStats.totalSegs} 段`}
            </div>
            <div className="wf-sbx-stage-sub">
              {stageStats.hasCoverage
                ? `${stageStats.totalCoverageBeats} 节拍 · 已拆镜 ${totals.segmented}/${totals.scenes} 场`
                : `已拆镜 ${totals.segmented}/${totals.scenes} 场`}
            </div>
          </button>

          <button
            type="button"
            className="wf-sbx-stage-card"
            onClick={() =>
              navigate('portfolio', requestPortfolioTargetHandoff({ projectId, workId: work.id }))
            }
          >
            <div className="wf-sbx-stage-head">
              <span>04 视频成片</span>
              <span>↗</span>
            </div>
            <div className="wf-sbx-stage-metric">
              {stageStats.hasCoverage
                ? `${stageStats.filmedSetups}/${stageStats.totalSetups} 机位`
                : `${stageStats.circledSetups}/${stageStats.totalSetups} 镜`}
            </div>
            <div className="wf-sbx-stage-sub">
              {stageStats.hasCoverage
                ? `已选用 ${stageStats.circledSetups}/${stageStats.totalSetups} · 活跃渲染 ${activeRunningCount} 个`
                : `活跃渲染 ${activeRunningCount} 个`}
            </div>
          </button>
        </div>

        {/* Lower half: Per-scene / Per-episode swimlane matrix */}
        <div className="wf-sbx-filter-row">
          <div className="wf-sbx-filter-pills" role="tablist" aria-label="场次状态过滤">
            {(
              [
                ['all', `全部 (${work.scenes.length})`],
                ['gaps', '待补缺项'],
                ['unprompted', '待拆镜出词'],
                ['unrendered', '待出片'],
                ['ready', '已成片'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={filter === key}
                className={`wf-sbx-pill${filter === key ? ' is-active' : ''}`}
                onClick={() => setFilter(key)}
              >
                {label}
              </button>
            ))}
          </div>
          <button type="button" className="wf-deck-btn" onClick={() => void preparation.refresh()}>
            ↻ 刷新制片状态
          </button>
        </div>

        <div className="wf-sbx-table-wrap">
          <table className="wf-sbx-table">
            <thead>
              <tr>
                <th className="wf-sbx-th">场次 / 集标题</th>
                <th className="wf-sbx-th">① 剧本与预计秒数</th>
                <th className="wf-sbx-th">② 出镜角色与景物图</th>
                <th className="wf-sbx-th">③ 分镜与提示词</th>
                <th className="wf-sbx-th">④ 视频渲染与成片</th>
              </tr>
            </thead>
            <tbody>
              {filteredScenes.map((scene) => {
                const totalSec = Math.round(
                  scene.segments.reduce((s, seg) => s + seg.durationSeconds, 0),
                );
                const gapCount =
                  (scene.location && !scene.location.assetSaved ? 1 : 0) +
                  scene.segments.reduce((s, seg) => s + seg.materialGaps.length, 0);
                const readyPrompts = scene.segments.filter((s) => s.prompt === 'ready').length;
                const totalSegs = scene.segments.length;
                const cov =
                  scene.coverageSummary && scene.coverageSummary.totalSetups > 0
                    ? scene.coverageSummary
                    : null;
                const circled = cov?.circledSetups ?? 0;
                const filmed = cov?.filmedSetups ?? circled;
                const totalSetups = cov?.totalSetups ?? totalSegs;
                const setupPromptsReady = cov?.readyPrompts ?? readyPrompts;
                const coverageBeats = cov?.coverageBeats ?? 0;
                const shootingRatio = cov?.shootingRatio ?? 0;

                return (
                  <tr
                    key={scene.id}
                    ref={(el) => {
                      if (el) rowRefs.current.set(scene.id, el);
                      else rowRefs.current.delete(scene.id);
                    }}
                    className={`wf-sbx-tr${focusedSceneId === scene.id ? ' is-focused' : ''}`}
                  >
                    <td className="wf-sbx-td">
                      <strong>{scene.title}</strong>
                    </td>
                    <td className="wf-sbx-td">
                      <button
                        type="button"
                        className={`wf-sbx-cell-btn${scene.script === 'saved' ? ' is-ok' : ' is-warn'}`}
                        onClick={() => openWriting('script')}
                      >
                        {scene.script === 'saved' ? '已就绪' : '待补剧本'} · {totalSec}s
                      </button>
                    </td>
                    <td className="wf-sbx-td">
                      <button
                        type="button"
                        className={`wf-sbx-cell-btn${gapCount > 0 ? ' is-warn' : ' is-ok'}`}
                        onClick={() => onOpenQuickFix?.({ mode: 'assets', scene })}
                      >
                        {gapCount > 0
                          ? `🟡 缺 ${gapCount} 项图`
                          : `🟢 角色 ${scene.cast.length} · 齐备`}
                      </button>
                    </td>
                    <td className="wf-sbx-td">
                      <button
                        type="button"
                        className={`wf-sbx-cell-btn${
                          totalSegs === 0 ||
                          (cov ? setupPromptsReady < totalSetups : readyPrompts < totalSegs)
                            ? ' is-warn'
                            : ' is-ok'
                        }`}
                        onClick={() => onOpenQuickFix?.({ mode: 'split-prompt', scene })}
                      >
                        {totalSegs === 0
                          ? '⚪ 未拆镜 / 点此拆镜出词'
                          : cov
                            ? setupPromptsReady === totalSetups
                              ? `🟢 ${coverageBeats || totalSegs}节拍 · ${setupPromptsReady}/${totalSetups}机位词已齐`
                              : `🟡 ${coverageBeats || totalSegs}节拍 · ${setupPromptsReady}/${totalSetups}机位词`
                            : readyPrompts === totalSegs
                              ? `🟢 ${readyPrompts}/${totalSegs} 段就绪`
                              : `🟡 ${readyPrompts}/${totalSegs} 段已出词`}
                      </button>
                    </td>
                    <td className="wf-sbx-td">
                      <button
                        type="button"
                        className={`wf-sbx-cell-btn${
                          totalSetups > 0 && circled >= totalSetups ? ' is-ok' : ''
                        }`}
                        onClick={() =>
                          navigate(
                            'portfolio',
                            requestPortfolioTargetHandoff({
                              projectId,
                              workId: work.id,
                              ...(scene.divisionId ? { divisionId: scene.divisionId } : {}),
                            }),
                          )
                        }
                      >
                        {cov
                          ? circled >= totalSetups && totalSetups > 0
                            ? `🟢 已齐 ${circled}/${totalSetups}机位 (片比 ${shootingRatio.toFixed(1)}x)`
                            : `🔵 已拍 ${filmed}/${totalSetups}机位 (片比 ${shootingRatio.toFixed(1)}x)`
                          : totalSetups > 0 && circled >= totalSetups
                            ? `🟢 ${circled}/${totalSetups} 已成片`
                            : `🎬 前往拍片台 (${circled}/${totalSetups}) ↗`}
                      </button>
                    </td>
                  </tr>
                );
              })}
              {filteredScenes.length === 0 && (
                <tr>
                  <td className="wf-sbx-td" colSpan={5}>
                    当前过滤条件下没有场次记录。
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
