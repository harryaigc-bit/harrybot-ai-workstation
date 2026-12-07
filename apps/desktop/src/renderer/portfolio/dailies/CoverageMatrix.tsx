import type { PortfolioSegment, SegmentShotBinding } from '@hairuibo/portfolio-domain';
import type { DailiesTakeDto } from '@hairuibo/ipc-contracts';

export interface CoverageMatrixProps {
  readonly segments: readonly PortfolioSegment[];
  readonly shotsBySegment: ReadonlyMap<string, readonly SegmentShotBinding[]>;
  readonly takes: readonly DailiesTakeDto[];
  readonly selectedSegmentId: string | null;
  readonly selectedShotId: string | null;
  readonly onSelectSetup: (segmentId: string, shotId: string | null) => void;
}

export function CoverageMatrix({
  segments,
  shotsBySegment,
  takes,
  selectedSegmentId,
  selectedShotId,
  onSelectSetup,
}: CoverageMatrixProps): React.ReactElement {
  return (
    <div className="dailies-matrix" data-testid="coverage-matrix">
      {segments.map((seg, segIndex) => {
        const shots = (shotsBySegment.get(seg.id) ?? []).slice().sort((a, b) => a.order - b.order);
        const cells: readonly {
          readonly key: string;
          readonly shotId: string | null;
          readonly title: string;
          readonly meta: string;
        }[] =
          shots.length > 0
            ? shots.map((shot) => ({
                key: shot.shotId,
                shotId: shot.shotId,
                title: shot.label,
                meta: [
                  shot.coverageRole,
                  shot.cameraSlot,
                  shot.lensMm !== undefined ? `${shot.lensMm}mm` : null,
                  shot.axisSide,
                ]
                  .filter(Boolean)
                  .join(' · '),
              }))
            : [
                {
                  key: `${seg.id}:linear`,
                  shotId: null,
                  title: '线性分段成片',
                  meta: `${seg.durationSeconds}s`,
                },
              ];

        return (
          <div key={seg.id} className="dailies-matrix-row">
            <div className="dailies-matrix-beat">
              <strong>第 {segIndex + 1} 段 / Beat</strong>
              <span>{seg.durationSeconds}s</span>
              <span className="dailies-mode-pill">
                {seg.productionMode === 'COVERAGE' ? '多机位' : '线性'}
              </span>
            </div>
            <div className="dailies-matrix-cells">
              {cells.map((cell) => {
                const slotTakes = takes.filter((take) =>
                  cell.shotId
                    ? take.shotId === cell.shotId
                    : take.segmentId === seg.id && take.shotId === null,
                );
                const circled = slotTakes.find((take) => take.isCircleTake);
                const issueCount = slotTakes.reduce(
                  (sum, take) =>
                    sum +
                    take.issueMarkers.filter((m) => m.severity === 'BLOCKER' || m.severity === 'ARTIFACT')
                      .length,
                  0,
                );
                const active =
                  selectedSegmentId === seg.id && (selectedShotId ?? null) === cell.shotId;
                return (
                  <button
                    key={cell.key}
                    type="button"
                    className={`dailies-matrix-cell${active ? ' is-selected' : ''}${
                      circled ? ' has-circle' : ''
                    }`}
                    onClick={() => onSelectSetup(seg.id, cell.shotId)}
                  >
                    <div className="dailies-cell-title">
                      <span>{cell.title}</span>
                      {circled && <span className="dailies-circle-badge">★ 保底</span>}
                    </div>
                    {cell.meta && <div className="dailies-cell-meta">{cell.meta}</div>}
                    <div className="dailies-cell-stats">
                      <span>{slotTakes.length} Take</span>
                      {issueCount > 0 && <span className="dailies-issue-badge">{issueCount} 标</span>}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}
