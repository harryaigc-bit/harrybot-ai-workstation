import {
  MIN_TIMELINE_NODE_GAP_SECONDS,
  MAX_TIMELINE_SEGMENT_SECONDS,
  portfolioSegmentAssetIds,
} from '@hairuibo/portfolio-domain';
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { PortfolioSegment, TimelineNode } from '@hairuibo/portfolio-domain';
import { Icon } from '../shell/Icon';
import { useOptionalFeedback } from '../shell/FeedbackProvider';
import { describeIpcError } from '../shell/ipc-error';
import {
  buildUniformSegmentDurations,
  planSceneSegmentsWithAi,
  requestAssistantSceneAutomation,
} from '../prompt-workspace/scene-auto-segment';

function formatSnapshotTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso.replace('T', ' ').slice(0, 16);
  const pad = (value: number): string => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
import type { PortfolioViewProps } from './portfolio-view-props';
import { divisionScope, durationLabel, portfolioDisabled, timeLabel } from './portfolio-view-props';
import {
  PortfolioTimelineSettings,
  PortfolioTimelineTotalDuration,
} from './portfolio-timeline-settings';
import { PortfolioNodeEditor } from './portfolio-node-editor';
import { PortfolioConfirmModal, PortfolioModal } from './portfolio-modal';
import { PortfolioSegmentDurationEditor } from './portfolio-segment-duration-editor';
import { PortfolioRegenerateSegmentModal } from './PortfolioRegenerateSegmentModal';

import { createTimelineLayout } from './portfolio-timeline-layout';

export function PortfolioTimeline({
  state,
  store,
  sceneMode = false,
  onOpenPrompt,
}: PortfolioViewProps & {
  sceneMode?: boolean;
  onOpenPrompt?: () => void;
}): React.ReactElement {
  const feedback = useOptionalFeedback();
  const scope = divisionScope(state),
    business = state.production?.state;
  const timeline = business?.timelines.find(
    (item) => item.actOrEpisodeId === scope?.actOrEpisodeId,
  );
  const nodes =
    business?.nodes
      .filter((item) => item.timelineId === timeline?.id && item.state === 'ACTIVE')
      .sort((a, b) => a.order - b.order) ?? [];
  const segments =
    business?.segments
      .filter((item) => item.timelineId === timeline?.id && item.state === 'ACTIVE')
      .sort((a, b) => a.order - b.order) ?? [];
  const hasSegments = Boolean(timeline && segments.length > 0);
  const division = state.sources?.divisions.find((item) => item.id === scope?.actOrEpisodeId);
  const estimatedSeconds = division?.scene?.estimatedDurationSeconds ?? null;
  const actualSeconds =
    Math.round(segments.reduce((sum, part) => sum + part.durationSeconds, 0) * 10) / 10;
  const promptReadyCount = segments.filter((part) => Boolean(part.adoptedPromptBindingId)).length;
  const assetReadyCount = business
    ? segments.filter((part) => portfolioSegmentAssetIds(business, part.id).length > 0).length
    : 0;
  const needsSceneDurationAlign =
    sceneMode &&
    estimatedSeconds !== null &&
    (segments.length === 0 || Math.abs(actualSeconds - estimatedSeconds) >= 0.05);
  const selectedPart =
    segments.find((part) => part.id === state.navigation?.selectedSegmentId) ?? segments[0];
  const selectedStart =
    nodes.find((node) => node.id === selectedPart?.startNodeId)?.timeSeconds ?? 0;
  const [drag, setDrag] = useState<{
    node: TimelineNode;
    x: number;
    time: number;
    mapping: ReturnType<typeof createTimelineLayout>;
  } | null>(null);
  const dragDelta = drag
    ? drag.time -
      (nodes.find((node) => node.id === drag.node.id)?.timeSeconds ?? drag.node.timeSeconds)
    : 0;
  const shownNodes = nodes.map((node) =>
    drag && node.order >= drag.node.order
      ? { ...node, timeSeconds: Math.round((node.timeSeconds + dragDelta) * 10) / 10 }
      : node,
  );
  const scale = state.navigation?.timelineScale ?? timeline?.displayScale ?? 1;
  const scaleRef = useRef(scale);
  scaleRef.current = scale;
  const [viewportWidth, setViewportWidth] = useState(784);
  const visibleDuration = shownNodes.at(-1)?.timeSeconds || timeline?.totalDurationSeconds || 1;
  const baseWidth = Math.max(240, viewportWidth - 64);
  const minimumSpacing = sceneMode ? 58 : undefined;
  const density = useRef<{
    timelineId: string | undefined;
    viewport: number;
    value: number;
  } | null>(null);
  if (
    !density.current ||
    density.current.timelineId !== timeline?.id ||
    density.current.viewport !== viewportWidth
  ) {
    const fitted = createTimelineLayout(
      nodes.map((node) => node.timeSeconds),
      baseWidth * scale,
      minimumSpacing,
    );
    density.current = {
      timelineId: timeline?.id,
      viewport: viewportWidth,
      value: fitted.pixelsPerSecond / scale,
    };
  }
  const layout = createTimelineLayout(
    shownNodes.map((node) => node.timeSeconds),
    baseWidth * scale,
    minimumSpacing,
    density.current.value * scale,
  );
  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  const width = layout.width;
  const applyScale = (next: number): void => {
    const clamped = Math.max(0.5, Math.min(8, Math.round(next * 100) / 100));
    if (clamped === 1) density.current = null;
    scaleRef.current = clamped;
    store.viewport({
      timelineScale: clamped,
      ...(clamped === 1 ? { timelineScrollLeft: 0 } : {}),
    });
    void store.flushNavigation();
  };
  const rulerTicks = (() => {
    if (!sceneMode || !timeline || visibleDuration <= 0) return [];
    const targetCount = Math.max(2, Math.floor(width / 84));
    const rawStep = visibleDuration / targetCount;
    const steps = [5, 10, 15, 30, 60, 120, 180, 300, 600, 900];
    const step = steps.find((s) => s >= rawStep) ?? Math.ceil(rawStep / 60) * 60;
    const ticks: { time: number; x: number }[] = [];
    let lastX = -Infinity;
    for (let t = 0; t <= visibleDuration + 0.001; t += step) {
      const clamped = Math.min(t, visibleDuration);
      const x = layout.position(clamped);
      if (x - lastX >= 52) {
        ticks.push({ time: clamped, x });
        lastX = x;
      }
    }
    return ticks;
  })();
  const scroller = useRef<HTMLDivElement>(null);
  const zoomAnchor = useRef<{ timelineId: string; time: number; x: number } | null>(null);
  useLayoutEffect(() => {
    const element = scroller.current,
      anchor = zoomAnchor.current;
    if (!element || !anchor || anchor.timelineId !== timeline?.id) return;
    element.scrollLeft = Math.max(0, 32 + layout.position(anchor.time) - anchor.x);
    zoomAnchor.current = null;
    store.viewport({ timelineScrollLeft: element.scrollLeft });
  }, [layout, timeline?.id, store]);
  useEffect(() => {
    const element = scroller.current;
    if (!element || !timeline) return;
    let saveTimer: ReturnType<typeof setTimeout> | undefined;
    const wheel = (event: WheelEvent): void => {
      if (event.deltaY === 0 || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
      event.preventDefault();
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? element.clientHeight : 1;
      const nextScale = Math.max(
        0.5,
        Math.min(
          8,
          Math.round(scaleRef.current * Math.exp(-event.deltaY * unit * 0.0015) * 1000) / 1000,
        ),
      );
      if (nextScale === scaleRef.current) return;
      const x = Math.max(
        0,
        Math.min(element.clientWidth, event.clientX - element.getBoundingClientRect().left),
      );
      zoomAnchor.current = {
        timelineId: timeline.id,
        time: layoutRef.current.time(element.scrollLeft + x - 32),
        x,
      };
      scaleRef.current = nextScale;
      store.viewport({ timelineScale: nextScale });
      clearTimeout(saveTimer);
      saveTimer = setTimeout(() => void store.flushNavigation(), 250);
    };
    element.addEventListener('wheel', wheel, { passive: false });
    return () => {
      element.removeEventListener('wheel', wheel);
      clearTimeout(saveTimer);
    };
  }, [timeline?.id, store]);
  const [menu, setMenu] = useState<{
    x: number;
    y: number;
    time: number;
    node: TimelineNode | null;
    segment?: PortfolioSegment | null;
  } | null>(null);
  const [editor, setEditor] = useState<{ node: TimelineNode | null; time: number } | null>(null);
  const [confirmingNode, setConfirmingNode] = useState<TimelineNode | null>(null);
  const [confirmingRemoveSegment, setConfirmingRemoveSegment] = useState<PortfolioSegment | null>(
    null,
  );
  const [confirmingClearSegments, setConfirmingClearSegments] = useState(false);
  const [snapshotsOpen, setSnapshotsOpen] = useState(false);
  const [confirmingDeleteSnapshotId, setConfirmingDeleteSnapshotId] = useState<string | null>(null);
  const [confirmingDeleteAllSnapshots, setConfirmingDeleteAllSnapshots] = useState(false);
  const [snapshotActionBusy, setSnapshotActionBusy] = useState(false);
  const [snapshotError, setSnapshotError] = useState<string | null>(null);
  const [regeneratingSegment, setRegeneratingSegment] = useState<PortfolioSegment | null>(null);
  const [durationSegmentId, setDurationSegmentId] = useState<string | null>(null);
  const [aiSegmenting, setAiSegmenting] = useState(false);
  const [aiSegmentError, setAiSegmentError] = useState<string | null>(null);
  const defaultBatchCount = estimatedSeconds
    ? String(Math.max(1, Math.min(180, Math.round(estimatedSeconds / 15))))
    : '10';
  const [batchCount, setBatchCount] = useState(defaultBatchCount);
  const [batchSeconds, setBatchSeconds] = useState('15');
  useEffect(() => {
    setAiSegmentError(null);
    setBatchCount(
      estimatedSeconds
        ? String(Math.max(1, Math.min(180, Math.round(estimatedSeconds / 15))))
        : '10',
    );
  }, [scope?.actOrEpisodeId, estimatedSeconds]);

  const parsedBatchPlan = (() => {
    const count = Number(batchCount);
    const per = Number(batchSeconds);
    if (!Number.isInteger(count) || count < 1 || count > 180) return null;
    if (!Number.isFinite(per) || per < 5 || per > 30) return null;
    try {
      return buildUniformSegmentDurations(count, per);
    } catch {
      return null;
    }
  })();

  const handleEmptyAiSegment = async (): Promise<void> => {
    if (!scope || !state.project || disabled || aiSegmenting) return;
    const divisionKind =
      business?.divisions.find((item) => item.id === scope.actOrEpisodeId)?.kind === 'EPISODE'
        ? 'EPISODE'
        : 'SCENE';
    setAiSegmenting(true);
    setAiSegmentError(null);
    try {
      const res = await planSceneSegmentsWithAi({
        projectId: state.project.projectId,
        sessionId: state.project.sessionId,
        storyId: scope.workId,
        divisionId: scope.actOrEpisodeId,
        divisionKind,
        targetDurationSeconds: estimatedSeconds,
      });
      await store.refreshStructure();
      const firstSeg = store
        .getState()
        .production?.state.segments.filter(
          (item) =>
            item.workId === scope.workId &&
            item.actOrEpisodeId === scope.actOrEpisodeId &&
            item.state === 'ACTIVE',
        )
        .sort((a, b) => a.order - b.order)[0];
      if (firstSeg && store.getState().navigation?.selectedSegmentId !== firstSeg.id) {
        await store.selectSegment(firstSeg.id);
      }
      if (res.skippedReason) {
        setAiSegmentError(res.skippedReason);
        feedback?.toast(res.skippedReason);
      } else {
        feedback?.toast(
          `AI 自动分段完成：共 ${res.segmentCount} 段（合计 ${res.totalSeconds} 秒）`,
        );
      }
    } catch (error: unknown) {
      const msg =
        error instanceof Error && /[\u4e00-\u9fff]/.test(error.message)
          ? error.message
          : describeIpcError(error);
      setAiSegmentError(msg);
      feedback?.toast(msg);
    } finally {
      setAiSegmenting(false);
    }
  };

  const handleBatchCreateSegments = async (): Promise<void> => {
    if (!scope || disabled || aiSegmenting) return;
    setAiSegmentError(null);
    let plan: ReturnType<typeof buildUniformSegmentDurations>;
    try {
      plan = buildUniformSegmentDurations(Number(batchCount), Number(batchSeconds));
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : '请输入有效的段数与每段时长。';
      setAiSegmentError(msg);
      return;
    }
    const ok = await store.mutate({
      action: 'align-scene-duration',
      ...scope,
      targetDurationSeconds: plan.totalSeconds,
      maxSegmentSeconds: plan.maxSegmentSeconds,
      replaceEmptySegments: true,
      segmentDurations: plan.durations,
    });
    if (!ok) {
      setAiSegmentError(store.getState().error ?? '批量创建分段失败，请重试。');
      return;
    }
    const firstSeg = store
      .getState()
      .production?.state.segments.filter(
        (item) =>
          item.workId === scope.workId &&
          item.actOrEpisodeId === scope.actOrEpisodeId &&
          item.state === 'ACTIVE',
      )
      .sort((a, b) => a.order - b.order)[0];
    if (firstSeg) await store.selectSegment(firstSeg.id);
    feedback?.toast(
      `已创建 ${plan.count} 段（每段 ${plan.perSeconds} 秒，总计 ${plan.totalSeconds} 秒）`,
    );
  };

  const handleAssistantAutoSegment = (): void => {
    if (!scope || !state.project || disabled || aiSegmenting) return;
    const workTitle = state.sources?.works.find((item) => item.id === scope.workId)?.title;
    requestAssistantSceneAutomation({
      projectId: state.project.projectId,
      workId: scope.workId,
      divisionId: scope.actOrEpisodeId,
      sceneTitle: division?.title ?? '当前场次',
      ...(workTitle ? { workTitle } : {}),
      mode: 'segment-only',
    });
  };
  const sceneSnapshots = scope
    ? (business?.sceneSnapshots ?? [])
        .filter(
          (snap) => snap.workId === scope.workId && snap.actOrEpisodeId === scope.actOrEpisodeId,
        )
        .slice()
        .reverse()
    : [];
  const openSnapshotsModal = (): void => {
    setSnapshotError(null);
    setConfirmingDeleteSnapshotId(null);
    setConfirmingDeleteAllSnapshots(false);
    setSnapshotsOpen(true);
  };
  const closeSnapshotsModal = (): void => {
    setSnapshotsOpen(false);
    setConfirmingDeleteSnapshotId(null);
    setConfirmingDeleteAllSnapshots(false);
    setSnapshotError(null);
  };
  const deleteSingleSnapshot = async (snapshotId: string): Promise<void> => {
    if (!scope) return;
    setSnapshotActionBusy(true);
    setSnapshotError(null);
    const ok = await store.mutate({
      action: 'delete-scene-snapshot',
      ...scope,
      snapshotId,
    });
    setSnapshotActionBusy(false);
    if (ok) {
      setConfirmingDeleteSnapshotId(null);
    } else {
      setSnapshotError(store.getState().error ?? '删除快照失败，请重试。');
    }
  };
  const deleteAllSnapshots = async (): Promise<void> => {
    if (!scope || sceneSnapshots.length === 0) return;
    setSnapshotActionBusy(true);
    setSnapshotError(null);
    const ids = sceneSnapshots.map((item) => item.id);
    for (const snapshotId of ids) {
      const ok = await store.mutate({
        action: 'delete-scene-snapshot',
        ...scope,
        snapshotId,
      });
      if (!ok) {
        setSnapshotError(store.getState().error ?? '清空快照未全部完成，请重试。');
        setSnapshotActionBusy(false);
        return;
      }
    }
    setConfirmingDeleteAllSnapshots(false);
    setConfirmingDeleteSnapshotId(null);
    setSnapshotActionBusy(false);
  };
  const durationSegment = segments.find((part) => part.id === durationSegmentId);
  const succeededSegmentIds = new Set(
    (business?.results ?? [])
      .filter((item) => item.status === 'SUCCEEDED')
      .map((item) => item.segmentId),
  );
  const disabled = portfolioDisabled(state);
  useEffect(() => {
    if (!menu) return undefined;
    const dismiss = (event: Event): void => {
      if (event.target instanceof Element && event.target.closest('.pf-context-menu')) return;
      setMenu(null);
    };
    const dismissOnEscape = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setMenu(null);
    };
    const closeMenu = (): void => setMenu(null);
    document.addEventListener('pointerdown', dismiss, true);
    document.addEventListener('keydown', dismissOnEscape);
    window.addEventListener('blur', closeMenu);
    window.addEventListener('resize', closeMenu);
    return () => {
      document.removeEventListener('pointerdown', dismiss, true);
      document.removeEventListener('keydown', dismissOnEscape);
      window.removeEventListener('blur', closeMenu);
      window.removeEventListener('resize', closeMenu);
    };
  }, [menu]);
  useEffect(() => {
    if (scroller.current)
      scroller.current.scrollLeft = Math.min(
        state.navigation?.timelineScrollLeft ?? 0,
        scroller.current.scrollWidth - scroller.current.clientWidth,
      );
  }, [timeline?.id]);
  useEffect(() => {
    const element = scroller.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setViewportWidth(entry.contentRect.width);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [timeline?.id]);
  const openEditor = async (node: TimelineNode | null, time: number): Promise<void> => {
    setMenu(null);
    if (node) {
      const adjacent = segments.filter(
        (part) => part.startNodeId === node.id || part.endNodeId === node.id,
      );
      const selected =
        adjacent.find((part) => part.id === state.navigation?.selectedSegmentId) ?? adjacent[0];
      if (!selected) return;
      await store.navigate({ selectedNodeId: node.id, selectedSegmentId: selected.id });
    }
    setEditor({ node, time });
  };
  const canSplit = Boolean(
    selectedPart && !disabled && selectedPart.durationSeconds >= 2 * MIN_TIMELINE_NODE_GAP_SECONDS,
  );
  const splitSelected = (): void => {
    if (!selectedPart || !canSplit) return;
    void openEditor(null, Math.round((selectedStart + selectedPart.durationSeconds / 2) * 10) / 10);
  };
  // Keyboard: [ / ] step between segments, S splits the selected segment at its midpoint.
  const keysRef = useRef<(event: KeyboardEvent) => void>(() => {});
  keysRef.current = (event) => {
    if (!sceneMode || event.altKey || event.ctrlKey || event.metaKey) return;
    const target = event.target;
    if (
      target instanceof HTMLElement &&
      (target.closest('input, textarea, select, [contenteditable="true"], [role="dialog"]') ||
        target.isContentEditable)
    )
      return;
    if (document.querySelector('.backdrop.open') || editor || durationSegmentId) return;
    if (event.key === '[' || event.key === ']') {
      const index = segments.findIndex((part) => part.id === selectedPart?.id);
      const next = segments[index + (event.key === '[' ? -1 : 1)];
      if (next && !state.busy) {
        event.preventDefault();
        void store.selectSegment(next.id);
      }
    } else if ((event.key === 's' || event.key === 'S') && canSplit) {
      event.preventDefault();
      splitSelected();
    }
  };
  useEffect(() => {
    if (!sceneMode) return undefined;
    const handler = (event: KeyboardEvent): void => keysRef.current(event);
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [sceneMode]);
  const [zoomMenuOpen, setZoomMenuOpen] = useState(false);
  const zoomMenuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!zoomMenuOpen) return undefined;
    const dismiss = (event: PointerEvent): void => {
      if (event.target instanceof Node && !zoomMenuRef.current?.contains(event.target))
        setZoomMenuOpen(false);
    };
    const escape = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setZoomMenuOpen(false);
    };
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('keydown', escape);
    };
  }, [zoomMenuOpen]);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const moreMenuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!moreMenuOpen) return undefined;
    const dismiss = (event: PointerEvent): void => {
      if (
        event.target instanceof Element &&
        (moreMenuRef.current?.contains(event.target) ||
          event.target.closest('[data-od-id="pf-scene-status-pill"]'))
      ) {
        return;
      }
      setMoreMenuOpen(false);
    };
    const escape = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setMoreMenuOpen(false);
    };
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('keydown', escape);
    };
  }, [moreMenuOpen]);
  const missingAssetsCount = Math.max(0, segments.length - assetReadyCount);
  const hasMoreMenuItems = Boolean(
    sceneMode && scope && (hasSegments || Boolean(onOpenPrompt) || sceneSnapshots.length > 0),
  );
  const statusIsWarn = needsSceneDurationAlign || (segments.length > 0 && missingAssetsCount > 0);
  const statusText = [
    estimatedSeconds !== null
      ? needsSceneDurationAlign
        ? `预计 ${estimatedSeconds}s / 实 ${actualSeconds}s`
        : `✓ 预计 ${estimatedSeconds}s`
      : null,
    segments.length > 0
      ? missingAssetsCount > 0
        ? `缺素材 ${missingAssetsCount}段`
        : `提示词 ${promptReadyCount}/${segments.length} · 素材齐全`
      : null,
  ]
    .filter(Boolean)
    .join(' · ');
  const statusTitle = [
    estimatedSeconds !== null
      ? needsSceneDurationAlign
        ? `剧本预计 ${estimatedSeconds} 秒，当前时间线 ${actualSeconds} 秒`
        : `已对齐剧本预计 ${estimatedSeconds} 秒`
      : null,
    segments.length > 0
      ? `提示词就绪 ${promptReadyCount}/${segments.length} 段；素材就绪 ${assetReadyCount}/${segments.length} 段`
      : null,
    hasMoreMenuItems ? '点击打开时间线操作菜单' : null,
  ]
    .filter(Boolean)
    .join('\n');
  const requestRemove = (node: TimelineNode): void => {
    setMenu(null);
    setConfirmingNode(node);
  };
  const boundsFor = (index: number): { minimum: number; maximum: number } => {
    const previousTime = nodes[index - 1]?.timeSeconds ?? 0;
    return {
      minimum: Math.round((previousTime + MIN_TIMELINE_NODE_GAP_SECONDS) * 10),
      maximum: Math.round((previousTime + MAX_TIMELINE_SEGMENT_SECONDS) * 10),
    };
  };
  const boundaryEvents = (
    node: TimelineNode,
    index: number,
  ): React.DOMAttributes<HTMLButtonElement> => ({
    onPointerDown: (event: React.PointerEvent<HTMLButtonElement>) => {
      if (event.button !== 0 || index === 0) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      setDrag({ node, x: event.clientX, time: node.timeSeconds, mapping: layout });
    },
    onPointerMove: (event: React.PointerEvent<HTMLButtonElement>) => {
      if (!drag || drag.node.id !== node.id || !timeline) return;
      const { minimum, maximum } = boundsFor(index);
      if (minimum > maximum) return;
      const ticks = Math.round(
        (node.timeSeconds + (event.clientX - drag.x) / drag.mapping.pixelsPerSecond) * 10,
      );
      setDrag({ ...drag, time: Math.max(minimum, Math.min(maximum, ticks)) / 10 });
    },
    onPointerUp: () => {
      if (!drag || !scope) return;
      const timeSeconds = Math.round(drag.time * 10) / 10;
      const segment = segments.find((part) => part.endNodeId === node.id);
      const startTime = nodes.find((item) => item.id === segment?.startNodeId)?.timeSeconds;
      if (timeSeconds !== node.timeSeconds && segment && startTime !== undefined)
        void store
          .mutate({
            action: 'resize-segment',
            ...scope,
            segmentId: segment.id,
            durationSeconds: Math.round((timeSeconds - startTime) * 10) / 10,
          })
          .finally(() => setDrag(null));
      else {
        setDrag(null);
        if (!sceneMode && state.navigation?.selectedNodeId !== node.id)
          void store.navigate({ selectedNodeId: node.id });
      }
    },
    onPointerCancel: () => setDrag(null),
  });
  return (
    <section className="pf-timeline" aria-label="时间线">
      <header className="pf-track-heading">
        <div className="pf-track-title-group">
          <h3>{sceneMode ? '本场时间线' : '时间线'}</h3>
          {sceneMode && <PortfolioTimelineTotalDuration state={state} store={store} compact />}
          {sceneMode && timeline && segments.length > 0 && (
            <span className="pf-track-meta">共 {segments.length} 段</span>
          )}
          {sceneMode && (estimatedSeconds !== null || segments.length > 0) && statusText && (
            <button
              type="button"
              className={`pf-scene-readiness pf-scene-status-btn${statusIsWarn ? ' is-warn' : ' is-ok'}`}
              data-od-id="pf-scene-status-pill"
              title={statusTitle}
              disabled={!hasMoreMenuItems}
              onClick={() => hasMoreMenuItems && setMoreMenuOpen((open) => !open)}
            >
              {statusText}
            </button>
          )}
        </div>
        <PortfolioTimelineSettings state={state} store={store} sceneMode={sceneMode}>
          <div className="pf-track-actions">
            {sceneMode && hasSegments && (
              <div className="pf-zoom-stepper" role="group" aria-label="时间线缩放">
                <button
                  type="button"
                  className="pf-zoom-btn"
                  aria-label="缩小时间线"
                  title="缩小"
                  disabled={scale <= 0.5}
                  onClick={() => applyScale(scale / 1.25)}
                >
                  <Icon name="minus" size={12} />
                </button>
                <div className="pf-zoom-value-wrap" ref={zoomMenuRef}>
                  <button
                    type="button"
                    className="pf-zoom-value"
                    aria-label="缩放预设"
                    aria-haspopup="menu"
                    aria-expanded={zoomMenuOpen}
                    title="选择缩放比例"
                    onClick={() => setZoomMenuOpen((open) => !open)}
                  >
                    {Math.abs(scale - 1) < 0.005 ? '适配' : `${Math.round(scale * 100)}%`}
                  </button>
                  {zoomMenuOpen && (
                    <div className="menu pf-zoom-menu" role="menu">
                      {[
                        { label: '适配全部', value: 1 },
                        { label: '200%', value: 2 },
                        { label: '400%', value: 4 },
                        { label: '800%', value: 8 },
                      ].map((preset) => (
                        <button
                          key={preset.value}
                          type="button"
                          role="menuitemradio"
                          aria-checked={Math.abs(scale - preset.value) < 0.005}
                          onClick={() => {
                            setZoomMenuOpen(false);
                            applyScale(preset.value);
                          }}
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  className="pf-zoom-btn"
                  aria-label="放大时间线"
                  title="放大"
                  disabled={scale >= 8}
                  onClick={() => applyScale(scale * 1.25)}
                >
                  <Icon name="plus" size={12} />
                </button>
              </div>
            )}
            {!sceneMode && Math.abs(scale - 1) > 0.02 && (
              <button type="button" className="pf-zoom-reset" onClick={() => applyScale(1)}>
                {Math.round(scale * 100)}% · 重置缩放
              </button>
            )}
            {selectedPart && (
              <button
                type="button"
                className="pf-insert-node"
                title={sceneMode ? '在选中段中点拆分（S）' : undefined}
                disabled={
                  disabled || selectedPart.durationSeconds < 2 * MIN_TIMELINE_NODE_GAP_SECONDS
                }
                onClick={() =>
                  void openEditor(
                    null,
                    Math.round((selectedStart + selectedPart.durationSeconds / 2) * 10) / 10,
                  )
                }
              >
                {sceneMode ? '拆分' : '＋ 插入节点'}
              </button>
            )}
            {scope && sceneSnapshots.length > 0 && (
              <button
                type="button"
                className="pf-insert-node"
                data-od-id="pf-scene-snapshots-btn"
                title="查看、回退或删除覆盖/清空前保存的分段快照"
                disabled={disabled}
                onClick={openSnapshotsModal}
              >
                历史版本 ({sceneSnapshots.length})
              </button>
            )}
            {hasMoreMenuItems && scope && (
              <div className="pf-more-wrap" ref={moreMenuRef}>
                <button
                  type="button"
                  className="pf-more-btn"
                  data-od-id="pf-timeline-more-btn"
                  aria-label="更多时间线操作"
                  aria-haspopup="menu"
                  aria-expanded={moreMenuOpen}
                  title="更多时间线操作"
                  onClick={() => setMoreMenuOpen((open) => !open)}
                >
                  ···
                </button>
                {moreMenuOpen && (
                  <div className="menu pf-more-menu" role="menu">
                    {(estimatedSeconds !== null || segments.length > 0) && (
                      <div className="pf-more-summary">
                        {estimatedSeconds !== null && (
                          <span>
                            预计 {estimatedSeconds}s / 当前 {actualSeconds}s
                          </span>
                        )}
                        {segments.length > 0 && (
                          <span>
                            提示词 {promptReadyCount}/{segments.length} · 素材 {assetReadyCount}/
                            {segments.length}
                          </span>
                        )}
                      </div>
                    )}
                    {onOpenPrompt && (
                      <button
                        type="button"
                        role="menuitem"
                        data-od-id="pf-menu-open-prompt"
                        disabled={disabled}
                        onClick={() => {
                          setMoreMenuOpen(false);
                          onOpenPrompt();
                        }}
                      >
                        去提示词页生成 / 重生成…
                      </button>
                    )}
                    {hasSegments && selectedPart && (
                      <button
                        type="button"
                        role="menuitem"
                        data-od-id="pf-menu-regenerate-segment"
                        disabled={disabled}
                        onClick={() => {
                          setMoreMenuOpen(false);
                          setRegeneratingSegment(selectedPart);
                        }}
                      >
                        重新生成第{selectedPart.order + 1}段提示词…
                      </button>
                    )}
                    {sceneSnapshots.length > 0 && (
                      <button
                        type="button"
                        role="menuitem"
                        data-od-id="pf-menu-scene-snapshots"
                        disabled={disabled}
                        onClick={() => {
                          setMoreMenuOpen(false);
                          openSnapshotsModal();
                        }}
                      >
                        历史版本 · 回退 / 删除 ({sceneSnapshots.length})
                      </button>
                    )}
                    {hasSegments && (
                      <button
                        type="button"
                        role="menuitem"
                        data-od-id="pf-menu-sync-assets"
                        disabled={disabled}
                        title="自动识别本场每段出场角色及对应形态四视图、场景与道具参考图"
                        onClick={() => {
                          setMoreMenuOpen(false);
                          void store.mutate({ action: 'sync-scene-assets', ...scope });
                        }}
                      >
                        {missingAssetsCount > 0
                          ? `自动补齐本场素材（缺 ${missingAssetsCount} 段）`
                          : '重新识别并补齐本场素材（四视图/场景/道具）'}
                      </button>
                    )}
                    {hasSegments && Boolean(onOpenPrompt) && (
                      <div className="pf-more-divider" role="separator" />
                    )}
                    {hasSegments && selectedPart && (
                      <button
                        type="button"
                        role="menuitem"
                        className="danger"
                        data-od-id="pf-menu-remove-segment"
                        disabled={disabled}
                        onClick={() => {
                          setMoreMenuOpen(false);
                          setConfirmingRemoveSegment(selectedPart);
                        }}
                      >
                        删除第{selectedPart.order + 1}段（移出时间线）
                      </button>
                    )}
                    {hasSegments && (
                      <button
                        type="button"
                        role="menuitem"
                        className="danger"
                        data-od-id="pf-menu-clear-segments"
                        disabled={disabled}
                        onClick={() => {
                          setMoreMenuOpen(false);
                          setConfirmingClearSegments(true);
                        }}
                      >
                        清空本场全部段（共 {segments.length} 段）
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </PortfolioTimelineSettings>
      </header>
      {hasSegments ? (
        <>
          <div
            className="pf-timeline-scroll"
            ref={scroller}
            onScroll={(event) =>
              store.viewport({ timelineScrollLeft: event.currentTarget.scrollLeft })
            }
          >
            <div
              className="pf-timeline-track"
              style={{ width: width + 64 }}
              onContextMenu={(event) => {
                event.preventDefault();
                if (disabled) return;
                const time = Math.max(
                  0,
                  Math.min(
                    visibleDuration,
                    layout.time(
                      event.clientX - event.currentTarget.getBoundingClientRect().left - 32,
                    ),
                  ),
                );
                setMenu({ x: event.clientX, y: event.clientY, node: null, time });
              }}
            >
              {!sceneMode && <div className="pf-timeline-line" style={{ width }} />}
              {sceneMode && (
                <div className="pf-timeline-ruler" aria-hidden="true" style={{ width }}>
                  {selectedPart && (
                    <span
                      className="pf-ruler-range"
                      style={{
                        left: layout.position(
                          shownNodes.find((node) => node.id === selectedPart.startNodeId)
                            ?.timeSeconds ?? 0,
                        ),
                        width: Math.max(
                          0,
                          layout.position(
                            shownNodes.find((node) => node.id === selectedPart.endNodeId)
                              ?.timeSeconds ?? 0,
                          ) -
                            layout.position(
                              shownNodes.find((node) => node.id === selectedPart.startNodeId)
                                ?.timeSeconds ?? 0,
                            ),
                        ),
                      }}
                    />
                  )}
                  {rulerTicks.map((tick) => (
                    <span key={tick.time} className="pf-ruler-tick" style={{ left: tick.x }}>
                      <time className="pf-scene-segment-time">{timeLabel(tick.time)}</time>
                    </span>
                  ))}
                </div>
              )}
              {segments.map((part) => {
                const start =
                  shownNodes.find((node) => node.id === part.startNodeId)?.timeSeconds ?? 0;
                const end = shownNodes.find((node) => node.id === part.endNodeId)?.timeSeconds ?? 0;
                if (sceneMode) {
                  const durationSeconds = end - start || part.durationSeconds;
                  const label = `第${part.order + 1}段 · ${durationLabel(durationSeconds)}`;
                  const endNode = nodes.find((node) => node.id === part.endNodeId);
                  const index = nodes.findIndex((node) => node.id === part.endNodeId);
                  const bounds = boundsFor(index);
                  const hasVideo = succeededSegmentIds.has(part.id);
                  const hasPrompt = Boolean(part.adoptedPromptBindingId);
                  const status = hasVideo ? 'video' : hasPrompt ? 'prompt' : null;
                  const assetCount = business
                    ? portfolioSegmentAssetIds(business, part.id).length
                    : 0;
                  const statusText = hasVideo
                    ? '已有视频成片'
                    : hasPrompt
                      ? '已绑定提示词'
                      : '待制作';
                  const blockWidth = Math.max(0, layout.position(end) - layout.position(start));
                  return (
                    <Fragment key={part.id}>
                      <button
                        type="button"
                        key={part.id}
                        className="pf-scene-segment"
                        aria-label={label}
                        title={`${label} · ${statusText} · 素材 ${assetCount} 张（${timeLabel(start)} – ${timeLabel(end)}，双击修改时长）`}
                        aria-pressed={state.navigation?.selectedSegmentId === part.id}
                        disabled={state.busy}
                        style={{
                          left: 32 + layout.position(start),
                          width: blockWidth,
                        }}
                        onClick={() => {
                          if (state.navigation?.selectedSegmentId !== part.id)
                            void store.selectSegment(part.id);
                        }}
                        onDoubleClick={() => {
                          setDurationSegmentId(part.id);
                        }}
                        onContextMenu={(event) => {
                          if (disabled) return;
                          event.preventDefault();
                          event.stopPropagation();
                          setMenu({
                            x: event.clientX,
                            y: event.clientY,
                            time: start,
                            node: null,
                            segment: part,
                          });
                        }}
                      >
                        <span className="pf-scene-segment-label">
                          <strong>第{part.order + 1}段</strong>
                          <small>{durationLabel(durationSeconds)}</small>
                        </span>
                        {status && (
                          <span className="pf-seg-status" data-status={status} aria-hidden="true">
                            {hasVideo ? (
                              <svg viewBox="0 0 12 12" width="10" height="10" fill="none">
                                <path
                                  d="M2.5 6.2L4.8 8.5L9.5 3.5"
                                  stroke="currentColor"
                                  strokeWidth="1.8"
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                />
                              </svg>
                            ) : null}
                          </span>
                        )}
                      </button>
                      {endNode && (
                        <button
                          type="button"
                          className="pf-segment-boundary"
                          role="slider"
                          aria-label={`调整第${part.order + 1}段结束时间`}
                          aria-valuemin={bounds.minimum / 10}
                          aria-valuemax={bounds.maximum / 10}
                          aria-valuenow={end}
                          aria-valuetext={timeLabel(end)}
                          aria-orientation="horizontal"
                          title="拖动调整时长"
                          disabled={disabled}
                          style={{
                            left: 32 + layout.position(end),
                            width: Math.min(10, Math.max(6, blockWidth / 3)),
                          }}
                          {...boundaryEvents(endNode, index)}
                          onKeyDown={(event) => {
                            if (
                              !scope ||
                              !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)
                            )
                              return;
                            event.preventDefault();
                            const tick =
                              Math.round(end * 10) + (event.key === 'ArrowLeft' ? -1 : 1);
                            const value =
                              event.key === 'Home'
                                ? bounds.minimum
                                : event.key === 'End'
                                  ? bounds.maximum
                                  : tick;
                            const timeSeconds =
                              Math.max(bounds.minimum, Math.min(bounds.maximum, value)) / 10;
                            if (timeSeconds !== end)
                              void store.mutate({
                                action: 'resize-segment',
                                ...scope,
                                segmentId: part.id,
                                durationSeconds: Math.round((timeSeconds - start) * 10) / 10,
                              });
                          }}
                        />
                      )}
                    </Fragment>
                  );
                }
                return (
                  <button
                    key={part.id}
                    className="pf-segment-plus"
                    aria-label={`选择第${part.order + 1}段并打开段间管理`}
                    style={{ left: 32 + layout.position((start + end) / 2) }}
                    disabled={state.busy}
                    onClick={() => void store.selectSegment(part.id, true)}
                  >
                    +
                  </button>
                );
              })}
              {!sceneMode &&
                nodes.map((node, index) => {
                  const time = drag?.node.id === node.id ? drag.time : node.timeSeconds;
                  return (
                    <button
                      key={node.id}
                      className={`pf-node${state.navigation?.selectedNodeId === node.id ? ' selected' : ''}`}
                      style={{ left: 32 + layout.position(time) }}
                      aria-label={`节点 ${node.label}`}
                      data-fixed={index === 0 ? '' : undefined}
                      title={node.label + ' · ' + timeLabel(time)}
                      data-compact={
                        state.navigation?.selectedNodeId !== node.id &&
                        Math.min(
                          index > 0
                            ? layout.position(time) -
                                layout.position(shownNodes[index - 1]?.timeSeconds ?? 0)
                            : Infinity,
                          index < nodes.length - 1
                            ? layout.position(
                                shownNodes[index + 1]?.timeSeconds ?? visibleDuration,
                              ) - layout.position(time)
                            : Infinity,
                        ) < 64
                          ? ''
                          : undefined
                      }
                      disabled={disabled}
                      onDoubleClick={() => void openEditor(node, node.timeSeconds)}
                      onContextMenu={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        setMenu({ x: event.clientX, y: event.clientY, node, time });
                      }}
                      {...boundaryEvents(node, index)}
                      onClick={(event) => {
                        if (event.detail === 0) void store.navigate({ selectedNodeId: node.id });
                      }}
                    >
                      <span className="pf-node-dot" />
                      <span>{node.label}</span>
                      <small>{timeLabel(time)}</small>
                    </button>
                  );
                })}
            </div>
          </div>
          {!sceneMode && (
            <div className="pf-segment-switch" aria-label="段快捷切换">
              {segments.map((part) => (
                <button
                  key={part.id}
                  aria-pressed={state.navigation?.selectedSegmentId === part.id}
                  disabled={state.busy}
                  onClick={() => void store.selectSegment(part.id)}
                >
                  第{part.order + 1}段{' '}
                  <small>
                    {timeLabel(
                      shownNodes.find((node) => node.id === part.startNodeId)?.timeSeconds ?? 0,
                    )}{' '}
                    –{' '}
                    {timeLabel(
                      shownNodes.find((node) => node.id === part.endNodeId)?.timeSeconds ?? 0,
                    )}
                  </small>
                </button>
              ))}
            </div>
          )}
        </>
      ) : sceneMode ? (
        <div className="pf-timeline-empty" data-od-id="pf-timeline-empty">
          <div className="pf-timeline-empty-copy">
            <strong>本场尚未创建时间线分段</strong>
            <span>
              请先完成分段，再去提示词页生成提示词（或在提示词「设置」中开启「智能分段」走全自动流程）。
            </span>
          </div>
          <div className="pf-empty-timeline-actions">
            <button
              type="button"
              className="btn btn-primary sm"
              data-od-id="pf-btn-ai-auto-segment"
              disabled={disabled || aiSegmenting || !scope || !state.project}
              onClick={() => void handleEmptyAiSegment()}
            >
              <Icon name="prompt" size={14} />
              {aiSegmenting ? 'AI 自动分段中…' : 'AI 自动分段'}
            </button>
            <button
              type="button"
              className="btn btn-secondary sm"
              data-od-id="pf-btn-assistant-auto-segment"
              disabled={disabled || aiSegmenting || !scope || !state.project}
              onClick={handleAssistantAutoSegment}
            >
              交给 AI 助手
            </button>
            {onOpenPrompt && (
              <button
                type="button"
                className="btn btn-secondary sm"
                data-od-id="pf-btn-empty-open-prompt"
                disabled={aiSegmenting}
                onClick={onOpenPrompt}
              >
                去提示词页…
              </button>
            )}
          </div>
          <form
            className="pf-batch-create-form"
            data-od-id="pf-batch-create-segments"
            onSubmit={(event) => {
              event.preventDefault();
              void handleBatchCreateSegments();
            }}
          >
            <span className="pf-batch-create-title">一键自主创建</span>
            <label className="pf-batch-field">
              <span>段数</span>
              <input
                type="number"
                aria-label="批量创建段数"
                min={1}
                max={180}
                step={1}
                disabled={disabled || aiSegmenting}
                value={batchCount}
                onChange={(event) => {
                  setBatchCount(event.target.value);
                  setAiSegmentError(null);
                }}
              />
              <span>段</span>
            </label>
            <label className="pf-batch-field">
              <span>每段</span>
              <input
                type="number"
                aria-label="每段时长（秒）"
                min={5}
                max={30}
                step={0.5}
                disabled={disabled || aiSegmenting}
                value={batchSeconds}
                onChange={(event) => {
                  setBatchSeconds(event.target.value);
                  setAiSegmentError(null);
                }}
              />
              <span>秒</span>
            </label>
            <span className="pf-batch-total muted">
              {parsedBatchPlan
                ? `共 ${parsedBatchPlan.count} 段 · 总时长 ${parsedBatchPlan.totalSeconds} 秒`
                : '段数 1–180，每段 5–30 秒'}
            </span>
            <button
              type="submit"
              className="btn btn-secondary sm"
              data-od-id="pf-btn-batch-create-segments"
              disabled={disabled || aiSegmenting || !scope || !parsedBatchPlan}
            >
              一键创建
            </button>
          </form>
          {aiSegmentError && (
            <p className="pf-timeline-empty-error" role="alert" data-od-id="pf-empty-segment-error">
              {aiSegmentError}
            </p>
          )}
        </div>
      ) : (
        <p>添加第一个段以建立时间线。</p>
      )}
      {menu && (
        <div
          className="menu pf-context-menu"
          role="menu"
          style={{
            left: Math.max(8, Math.min(menu.x, window.innerWidth - 220)),
            top: Math.max(8, Math.min(menu.y, window.innerHeight - 100)),
          }}
        >
          {menu.node ? (
            <>
              <button
                type="button"
                role="menuitem"
                onClick={() => void openEditor(menu.node, menu.time)}
              >
                编辑节点
              </button>
              <hr />
              <button
                type="button"
                role="menuitem"
                className="danger"
                disabled={
                  nodes.length <= 2 ||
                  menu.node.id === nodes[0]?.id ||
                  segments
                    .filter(
                      (part) =>
                        part.startNodeId === menu.node?.id || part.endNodeId === menu.node?.id,
                    )
                    .reduce((sum, part) => sum + part.durationSeconds, 0) >
                    MAX_TIMELINE_SEGMENT_SECONDS
                }
                onClick={() => {
                  if (menu.node) requestRemove(menu.node);
                }}
              >
                删除节点
              </button>
            </>
          ) : menu.segment ? (
            <>
              <button
                type="button"
                role="menuitem"
                data-od-id="pf-context-regenerate-segment"
                onClick={() => {
                  const targetSeg = menu.segment!;
                  setMenu(null);
                  setRegeneratingSegment(targetSeg);
                }}
              >
                重新生成第{menu.segment.order + 1}段提示词…
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const targetSeg = menu.segment!;
                  setMenu(null);
                  setDurationSegmentId(targetSeg.id);
                }}
              >
                修改第{menu.segment.order + 1}段时长
              </button>
              <hr />
              <button
                type="button"
                role="menuitem"
                className="danger"
                onClick={() => {
                  const targetSeg = menu.segment!;
                  setMenu(null);
                  setConfirmingRemoveSegment(targetSeg);
                }}
              >
                删除第{menu.segment.order + 1}段（移出时间线）
              </button>
            </>
          ) : (
            <button type="button" role="menuitem" onClick={() => void openEditor(null, menu.time)}>
              {sceneMode ? '在此处拆分段' : '在当前位置新增节点'}
            </button>
          )}
        </div>
      )}
      {confirmingRemoveSegment && (
        <PortfolioConfirmModal
          title={`删除第${confirmingRemoveSegment.order + 1}段`}
          body="将从本场时间线移出该制作段并重新顺排后续时间（原段及其绑定会归档保留历史）。确认删除？"
          okLabel="删除此段"
          danger
          onConfirm={() => {
            const target = confirmingRemoveSegment;
            if (!scope) return;
            void store
              .mutate({
                action: 'remove-segment',
                ...scope,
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
                        item.workId === scope.workId &&
                        item.actOrEpisodeId === scope.actOrEpisodeId &&
                        item.state === 'ACTIVE',
                    )
                    .sort((a, b) => a.order - b.order) ?? [];
                const fallback =
                  remaining.find((item) => item.order >= target.order) ?? remaining.at(-1) ?? null;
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
          onClose={() => setConfirmingRemoveSegment(null)}
        />
      )}
      {confirmingClearSegments && (
        <PortfolioConfirmModal
          title="清空本场全部制作段"
          body={`将归档本场全部 ${segments.length} 个制作段（历史仍保留），清空后可直接由剧本重新生成导入或新建段。确认清空？`}
          okLabel="清空全部段"
          danger
          onConfirm={() => {
            if (!scope) return;
            void store
              .mutate({
                action: 'clear-scene-segments',
                ...scope,
                confirmArchive: true,
              })
              .then((ok) => {
                if (!ok) return;
                void store.navigate({
                  selectedSegmentId: null,
                  selectedNodeId: null,
                });
              });
          }}
          onClose={() => setConfirmingClearSegments(false)}
        />
      )}
      {confirmingNode && (
        <PortfolioConfirmModal
          title="删除节点"
          body={`将删除节点“${confirmingNode.label}”，相邻制作段及其绑定会归档保留历史并合并。确认删除？`}
          okLabel="删除"
          danger
          onConfirm={() => {
            if (scope)
              void store.mutate({
                action: 'delete-node',
                ...scope,
                nodeId: confirmingNode.id,
                confirmArchive: true,
              });
          }}
          onClose={() => setConfirmingNode(null)}
        />
      )}
      {editor && (
        <PortfolioNodeEditor
          key={editor.node?.id ?? `new-${editor.time}`}
          state={state}
          store={store}
          {...editor}
          onClose={() => setEditor(null)}
        />
      )}
      {durationSegment && (
        <PortfolioSegmentDurationEditor
          key={durationSegment.id}
          state={state}
          store={store}
          segment={durationSegment}
          onClose={() => setDurationSegmentId(null)}
        />
      )}
      {snapshotsOpen && scope && (
        <PortfolioModal title="历史分段快照 · 回退与删除" wide onClose={closeSnapshotsModal}>
          <p className="muted" style={{ margin: 0, fontSize: 12.5 }}>
            每次覆盖分段、清空或回退前都会自动保留完整快照（含原有段时长、采用提示词、镜头与素材）；可一键回退，也可永久删除不再需要的旧版本快照。
          </p>
          {(snapshotError ?? state.error) && (
            <div className="pf-snapshot-error" role="alert" data-od-id="pf-snapshot-error">
              {snapshotError ?? state.error}
            </div>
          )}
          <div className="pf-snapshot-list" data-od-id="pf-scene-snapshots-dialog">
            {sceneSnapshots.length === 0 ? (
              <p className="muted" style={{ margin: 0 }}>
                当前场次暂无历史快照。
              </p>
            ) : (
              sceneSnapshots.map((snap) => {
                const durations = snap.segments.map(
                  (seg) => `${Math.round(seg.durationSeconds * 10) / 10}s`,
                );
                const totalLabel = `${Math.round(snap.totalDurationSeconds * 10) / 10}s`;
                const isConfirming = confirmingDeleteSnapshotId === snap.id;
                return (
                  <div
                    key={snap.id}
                    className="pf-snapshot-card"
                    data-od-id="pf-scene-snapshot-row"
                  >
                    <div className="pf-snapshot-card-head">
                      <div className="pf-snapshot-meta">
                        <strong style={{ fontSize: 13.5 }}>{snap.reason}</strong>
                        <span className="muted" style={{ fontSize: 12 }}>
                          {formatSnapshotTime(snap.createdAt)} · 共 {snap.segments.length} 段 ·{' '}
                          {totalLabel}
                        </span>
                      </div>
                      <div className="pf-snapshot-actions">
                        <button
                          type="button"
                          className="btn btn-secondary sm"
                          data-od-id="pf-restore-snapshot-btn"
                          disabled={disabled || snapshotActionBusy}
                          onClick={() => {
                            setSnapshotActionBusy(true);
                            setSnapshotError(null);
                            void store
                              .mutate({
                                action: 'restore-scene-snapshot',
                                ...scope,
                                snapshotId: snap.id,
                              })
                              .then((ok) => {
                                setSnapshotActionBusy(false);
                                if (!ok) {
                                  setSnapshotError(
                                    store.getState().error ?? '回退快照失败，请重试。',
                                  );
                                  return;
                                }
                                closeSnapshotsModal();
                                void store.navigate({
                                  selectedSegmentId: snap.segments[0]?.id ?? null,
                                  selectedNodeId: null,
                                });
                              });
                          }}
                        >
                          回退到此版本
                        </button>
                        <button
                          type="button"
                          className="btn pf-btn-danger-outline sm"
                          data-od-id="pf-delete-snapshot-btn"
                          disabled={disabled || snapshotActionBusy}
                          onClick={() => {
                            setSnapshotError(null);
                            setConfirmingDeleteAllSnapshots(false);
                            setConfirmingDeleteSnapshotId(snap.id);
                          }}
                        >
                          <Icon name="trash" size={13} />
                          <span>删除快照</span>
                        </button>
                      </div>
                    </div>
                    {durations.length <= 8 ? (
                      <div className="pf-snapshot-dur-inline muted">
                        分段时长：{durations.join(' / ')}
                      </div>
                    ) : (
                      <details className="pf-snapshot-dur-details">
                        <summary>
                          查看全部 {durations.length} 段时长分布（前 6 段：
                          {durations.slice(0, 6).join(' / ')} …）
                        </summary>
                        <div className="pf-snapshot-dur-full">{durations.join(' / ')}</div>
                      </details>
                    )}
                    {isConfirming && (
                      <div
                        className="pf-inline-confirm"
                        data-od-id="pf-delete-snapshot-confirm-bar"
                      >
                        <span>确认永久删除这条快照？删除后将无法再通过该快照回退。</span>
                        <div className="pf-inline-confirm-actions">
                          <button
                            type="button"
                            className="btn btn-secondary sm"
                            disabled={snapshotActionBusy}
                            onClick={() => setConfirmingDeleteSnapshotId(null)}
                          >
                            取消
                          </button>
                          <button
                            type="button"
                            className="btn btn-danger sm"
                            data-od-id="pf-delete-snapshot-confirm"
                            disabled={disabled || snapshotActionBusy}
                            onClick={() => void deleteSingleSnapshot(snap.id)}
                          >
                            {snapshotActionBusy ? '删除中…' : '确认删除'}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
          {confirmingDeleteAllSnapshots && (
            <div className="pf-inline-confirm" data-od-id="pf-delete-all-snapshots-confirm-bar">
              <span>
                确认永久删除本场全部 {sceneSnapshots.length} 条历史分段快照？删除后均无法再回退。
              </span>
              <div className="pf-inline-confirm-actions">
                <button
                  type="button"
                  className="btn btn-secondary sm"
                  disabled={snapshotActionBusy}
                  onClick={() => setConfirmingDeleteAllSnapshots(false)}
                >
                  取消
                </button>
                <button
                  type="button"
                  className="btn btn-danger sm"
                  data-od-id="pf-delete-all-snapshots-confirm"
                  disabled={disabled || snapshotActionBusy}
                  onClick={() => void deleteAllSnapshots()}
                >
                  {snapshotActionBusy ? '删除中…' : '确认全部删除'}
                </button>
              </div>
            </div>
          )}
          <div className="foot pf-snapshot-foot">
            {sceneSnapshots.length > 1 && !confirmingDeleteAllSnapshots ? (
              <button
                type="button"
                className="btn pf-btn-danger-outline sm"
                data-od-id="pf-delete-all-snapshots-btn"
                disabled={disabled || snapshotActionBusy}
                onClick={() => {
                  setConfirmingDeleteSnapshotId(null);
                  setSnapshotError(null);
                  setConfirmingDeleteAllSnapshots(true);
                }}
              >
                <Icon name="trash" size={13} />
                <span>删除全部快照</span>
              </button>
            ) : (
              <span />
            )}
            <button
              type="button"
              className="btn btn-secondary"
              disabled={snapshotActionBusy}
              onClick={closeSnapshotsModal}
            >
              关闭
            </button>
          </div>
        </PortfolioModal>
      )}
      {regeneratingSegment && (
        <PortfolioRegenerateSegmentModal
          state={state}
          store={store}
          segment={regeneratingSegment}
          onOpenPrompt={onOpenPrompt}
          onClose={() => setRegeneratingSegment(null)}
        />
      )}
    </section>
  );
}
