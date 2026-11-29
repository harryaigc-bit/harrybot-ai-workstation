import {
  MIN_TIMELINE_NODE_GAP_SECONDS,
  MAX_TIMELINE_SEGMENT_SECONDS,
} from '@hairuibo/portfolio-domain';
import { Icon } from '../shell/Icon';
import { useEffect, useId, useRef, useState } from 'react';
import { divisionScope, portfolioDisabled } from './portfolio-view-props';
import type { PortfolioViewProps } from './portfolio-view-props';

export function PortfolioTimelineTotalDuration({
  state,
  store,
  compact = false,
}: PortfolioViewProps & { compact?: boolean }): React.ReactElement | null {
  const scope = divisionScope(state);
  const timeline = state.production?.state.timelines.find(
    (item) => item.actOrEpisodeId === scope?.actOrEpisodeId,
  );
  const hasActiveSegments = Boolean(
    timeline &&
      state.production?.state.segments.some(
        (item) => item.timelineId === timeline.id && item.state === 'ACTIVE',
      ),
  );
  const [total, setTotal] = useState(String(timeline?.totalDurationSeconds ?? 600));
  useEffect(
    () => setTotal(String(timeline?.totalDurationSeconds ?? 600)),
    [timeline?.id, timeline?.totalDurationSeconds],
  );
  const last = Math.max(
    0,
    ...(state.production?.state.nodes
      .filter((item) => item.timelineId === timeline?.id && item.state === 'ACTIVE')
      .map((item) => item.timeSeconds) ?? []),
  );
  const value = Math.round(Number(total) * 10) / 10;
  const invalid = portfolioDisabled(state) || !Number.isFinite(value) || value < last || value <= 0;
  if (!timeline || !scope || !hasActiveSegments) return null;
  return (
    <form
      className={`pf-total-duration-form${compact ? ' pf-total-duration-inline' : ''}`}
      onSubmit={(event) => {
        event.preventDefault();
        if (invalid || value === timeline.totalDurationSeconds) return;
        void store.mutate({
          action: 'timeline-settings',
          ...scope,
          timelineId: timeline.id,
          patch: { totalDurationSeconds: value },
        });
      }}
    >
      <label>
        总时长
        <input
          aria-label="总时长"
          type="number"
          min={last}
          step="0.1"
          value={total}
          disabled={portfolioDisabled(state)}
          onChange={(event) => setTotal(event.target.value)}
        />
        <span>秒</span>
      </label>
      <button
        type="submit"
        aria-label="保存总时长"
        disabled={invalid || value === timeline.totalDurationSeconds}
      >
        {compact ? '保存' : '保存时长'}
      </button>
    </form>
  );
}

export function PortfolioTimelineSettings({
  state,
  store,
  sceneMode = false,
  children,
}: PortfolioViewProps & {
  sceneMode?: boolean;
  children?: React.ReactNode;
}): React.ReactElement {
  const scope = divisionScope(state),
    timeline = state.production?.state.timelines.find(
      (item) => item.actOrEpisodeId === scope?.actOrEpisodeId,
    );
  const hasActiveSegments = Boolean(
    timeline &&
      state.production?.state.segments.some(
        (item) => item.timelineId === timeline.id && item.state === 'ACTIVE',
      ),
  );
  const [duration, setDuration] = useState(sceneMode ? '10' : '30');
  const [custom, setCustom] = useState(!sceneMode);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuId = useId();
  const menu = useRef<HTMLDivElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!menuOpen) return;
    const dismiss = (event: PointerEvent): void => {
      if (event.target instanceof Node && !menu.current?.contains(event.target)) setMenuOpen(false);
    };
    const escape = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        setMenuOpen(false);
        menuButton.current?.focus();
      }
    };
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('keydown', escape);
    };
  }, [menuOpen]);
  const disabled = portfolioDisabled(state);
  return (
    <div
      className={
        sceneMode && !hasActiveSegments
          ? 'pf-timeline-settings pf-first-segment'
          : 'pf-timeline-settings'
      }
    >
      {!sceneMode && <PortfolioTimelineTotalDuration state={state} store={store} />}
      {children}
      <form
        className="pf-add-segment-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (
            scope &&
            !disabled &&
            Number.isFinite(Number(duration)) &&
            Number(duration) >= MIN_TIMELINE_NODE_GAP_SECONDS &&
            Number(duration) <= MAX_TIMELINE_SEGMENT_SECONDS
          )
            void store
              .mutate({
                action: 'create-segment',
                ...scope,
                durationSeconds: Math.round(Number(duration) * 10) / 10,
              })
              .then(async (success) => {
                if (success) {
                  setMenuOpen(false);
                  const segment = store
                    .getState()
                    .production?.state.segments.filter(
                      (item) =>
                        item.actOrEpisodeId === scope.actOrEpisodeId && item.state === 'ACTIVE',
                    )
                    .at(-1);
                  if (segment) await store.selectSegment(segment.id);
                }
              });
        }}
      >
        <div className="pf-add-segment-control" ref={menu}>
          <button
            className="pf-create-segment"
            aria-label={sceneMode && !hasActiveSegments ? '创建首段' : '添加段'}
            title={sceneMode && !hasActiveSegments ? '创建首段' : '添加段'}
            disabled={
              disabled ||
              !scope ||
              Number(duration) < MIN_TIMELINE_NODE_GAP_SECONDS ||
              Number(duration) > MAX_TIMELINE_SEGMENT_SECONDS ||
              !Number.isFinite(Number(duration))
            }
          >
            <Icon name="plus" size={14} />
            <span>
              {sceneMode && !hasActiveSegments ? '创建首段' : sceneMode ? '添加段' : '添加'}{' '}
              {duration || '—'}秒
            </span>
          </button>
          <button
            ref={menuButton}
            type="button"
            className="pf-add-duration-toggle"
            aria-label="选择新增段时长"
            aria-haspopup="dialog"
            aria-expanded={menuOpen}
            aria-controls={menuId}
            disabled={disabled}
            onClick={() => setMenuOpen((open) => !open)}
          >
            <Icon name="chevD" size={14} />
          </button>
          {menuOpen && (
            <div
              className="pf-duration-popover"
              id={menuId}
              role="dialog"
              aria-label="新增段时长设置"
            >
              <div className="pf-duration-presets" role="group" aria-label="段时长">
                {[5, 10, 15, 30].map((seconds) => (
                  <button
                    key={seconds}
                    type="button"
                    disabled={disabled}
                    aria-pressed={!custom && Number(duration) === seconds}
                    onClick={() => {
                      setDuration(String(seconds));
                      setCustom(false);
                      setMenuOpen(false);
                      menuButton.current?.focus();
                    }}
                  >
                    {seconds} 秒
                  </button>
                ))}
                <button
                  type="button"
                  disabled={disabled}
                  aria-pressed={custom}
                  onClick={() => setCustom(true)}
                >
                  自定义
                </button>
              </div>
              {custom && (
                <label>
                  {sceneMode ? '段时长（秒）' : '新增尾部段时长（秒）'}
                  <input
                    aria-label="新增段时长"
                    type="number"
                    min={MIN_TIMELINE_NODE_GAP_SECONDS}
                    max={MAX_TIMELINE_SEGMENT_SECONDS}
                    step="0.1"
                    value={duration}
                    onChange={(event) => setDuration(event.target.value)}
                  />
                </label>
              )}
              <button
                type="button"
                className="pf-duration-done"
                onClick={() => {
                  setMenuOpen(false);
                  menuButton.current?.focus();
                }}
              >
                完成
              </button>
            </div>
          )}
        </div>
      </form>
    </div>
  );
}
