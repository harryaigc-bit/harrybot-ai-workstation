import { useEffect, useMemo, useState } from 'react';
import type { SegmentShotBinding } from '@hairuibo/portfolio-domain';
import type { PortfolioViewProps } from '../portfolio-view-props';
import { portfolioDisabled } from '../portfolio-view-props';
import { CoverageMatrix } from './CoverageMatrix';
import { SlateMarkerBar } from './SlateMarkerBar';
import { TakeComparePlayer } from './TakeComparePlayer';
import { useDailies } from './use-dailies';
import './dailies.css';

export interface DailiesRoomProps {
  readonly state: PortfolioViewProps['state'];
  readonly initialShotId?: string | null;
  readonly shootingMode?: 'single' | 'multi';
  readonly onNextStep?: () => void;
}

export function DailiesRoom({
  state,
  initialShotId = null,
  shootingMode = 'multi',
  onNextStep,
}: DailiesRoomProps): React.ReactElement {
  const projectId = state.project?.projectId ?? '';
  const workId = state.navigation?.workId ?? '';
  const divisionId = state.navigation?.actOrEpisodeId ?? '';
  const readOnly = portfolioDisabled(state);

  const segments = useMemo(
    () =>
      (state.production?.state.segments ?? [])
        .filter((item) => item.actOrEpisodeId === divisionId && item.state === 'ACTIVE')
        .sort((a, b) => a.order - b.order),
    [state.production?.state.segments, divisionId],
  );

  const shotsBySegment = useMemo(() => {
    const map = new Map<string, SegmentShotBinding[]>();
    for (const shot of state.production?.state.shots ?? []) {
      if (shot.state !== 'ACTIVE') continue;
      const bucket = map.get(shot.segmentId) ?? [];
      bucket.push(shot);
      map.set(shot.segmentId, bucket);
    }
    return map;
  }, [state.production?.state.shots]);

  const [selectedSegmentId, setSelectedSegmentId] = useState<string | null>(
    () => state.navigation?.selectedSegmentId ?? segments[0]?.id ?? null,
  );
  const [selectedShotId, setSelectedShotId] = useState<string | null>(initialShotId);

  useEffect(() => {
    if (initialShotId) {
      const targetShot = state.production?.state.shots.find((sh) => sh.shotId === initialShotId);
      if (targetShot) {
        setSelectedSegmentId(targetShot.segmentId);
        setSelectedShotId(targetShot.shotId);
      }
    }
  }, [initialShotId, state.production?.state.shots]);

  const { takes, loading, busy, error, readOnlyFallback, refresh, setCircleTake, updateReview, archiveTake } =
    useDailies({
      projectId,
      workId,
      divisionId,
      readOnly,
    });

  const slotTakes = useMemo(() => {
    const filtered = takes.filter((take) => {
      if (selectedShotId) return take.shotId === selectedShotId;
      if (selectedSegmentId) {
        return take.segmentId === selectedSegmentId || take.segmentIds.includes(selectedSegmentId);
      }
      return true;
    });
    return filtered.length > 0 ? filtered : takes;
  }, [takes, selectedSegmentId, selectedShotId]);

  const [primaryTakeId, setPrimaryTakeId] = useState<string | null>(null);
  const [secondaryTakeId, setSecondaryTakeId] = useState<string | null>(null);
  const [currentTimeMs, setCurrentTimeMs] = useState(0);

  useEffect(() => {
    const preferred =
      slotTakes.find((t) => t.isCircleTake) ?? slotTakes[0] ?? null;
    setPrimaryTakeId((prev) =>
      prev && slotTakes.some((t) => t.id === prev) ? prev : (preferred?.id ?? null),
    );
    setSecondaryTakeId((prev) =>
      prev && slotTakes.some((t) => t.id === prev) ? prev : (slotTakes[1]?.id ?? null),
    );
  }, [slotTakes]);

  const primaryTake = slotTakes.find((t) => t.id === primaryTakeId) ?? slotTakes[0] ?? null;
  const secondaryTake = slotTakes.find((t) => t.id === secondaryTakeId) ?? null;

  return (
    <section className="dailies-room" data-testid="dailies-room" aria-label="场记选片室">
      <header className="dailies-room-header">
        <div>
          <h3>场记选片室（Dailies）</h3>
          <span className="dailies-room-sub">
            共 {takes.length} 条样片 · {takes.filter((t) => t.isCircleTake).length} 条已标保底
            {shootingMode === 'single'
              ? '（单机位模式下首条视频已自动设为保底条，确认无误即可直接合片）'
              : '（快捷键 M 打穿帮标 / C 定保底条）'}
          </span>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          {readOnlyFallback && (
            <span className="dailies-ro-banner">只读模式：展示缓存切片记忆预览（未写入库）</span>
          )}
          <button
            type="button"
            className="btn btn-secondary sm"
            disabled={loading}
            onClick={() => void refresh()}
          >
            {loading ? '刷新中…' : '刷新样片'}
          </button>
          {onNextStep && (
            <button
              type="button"
              className="btn btn-primary sm"
              data-testid="dailies-goto-assembly-btn"
              onClick={onNextStep}
            >
              下一步：去剪辑合片 →
            </button>
          )}
        </div>
      </header>

      {error && (
        <div className="dailies-error" role="alert">
          {error}
        </div>
      )}

      <CoverageMatrix
        segments={segments}
        shotsBySegment={shotsBySegment}
        takes={takes}
        selectedSegmentId={selectedSegmentId}
        selectedShotId={selectedShotId}
        onSelectSetup={(segId, shotId) => {
          setSelectedSegmentId(segId);
          setSelectedShotId(shotId);
        }}
      />

      <TakeComparePlayer
        projectId={projectId}
        primaryTake={primaryTake}
        secondaryTake={secondaryTake}
        onTimeChange={setCurrentTimeMs}
      />

      <div className="dailies-take-strip" aria-label="Take 列表">
        {slotTakes.map((take) => (
          <div
            key={take.id}
            className={`dailies-take-chip${primaryTake?.id === take.id ? ' is-primary' : ''}${
              take.isCircleTake ? ' is-circle' : ''
            }`}
          >
            <button
              type="button"
              className="dailies-take-select"
              onClick={() => setPrimaryTakeId(take.id)}
            >
              <span>
                T#{take.takeNumber} · {take.label}
              </span>
              <span>
                {take.isCircleTake ? '★ ' : ''}
                {take.rating > 0 ? `${take.rating}分 ` : ''}
                {take.issueMarkers.length > 0 ? `${take.issueMarkers.length}标` : ''}
              </span>
            </button>
            <div className="dailies-take-chip-actions">
              <button
                type="button"
                className="btn btn-secondary sm"
                onClick={() => setSecondaryTakeId(take.id)}
                title="设为 B 轨对比"
              >
                {secondaryTakeId === take.id ? 'B轨✓' : '设B轨'}
              </button>
              <button
                type="button"
                className="btn btn-secondary sm"
                disabled={readOnly || busy || readOnlyFallback}
                onClick={() => void archiveTake(take.id)}
              >
                归档
              </button>
            </div>
          </div>
        ))}
      </div>

      <SlateMarkerBar
        take={primaryTake}
        readOnly={readOnly || readOnlyFallback}
        busy={busy}
        currentTimeMs={currentTimeMs}
        onSetCircleTake={(takeId) => void setCircleTake(takeId)}
        onUpdateReview={(takeId, patch) => void updateReview(takeId, patch)}
      />
    </section>
  );
}
