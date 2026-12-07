import { useEffect, useState } from 'react';
import type { DailiesTakeDto, FilmProductionApi } from '@hairuibo/ipc-contracts';
import type { PortfolioSegment } from '@hairuibo/portfolio-domain';
import { PortfolioVideo } from '../portfolio-video';
import type { PortfolioViewProps } from '../portfolio-view-props';
import type { FilmShootingMode } from './PortfolioFilmStepper';

function getOptionalFilmApi(): Partial<FilmProductionApi> | undefined {
  return (globalThis as unknown as { hairuiboAPI?: { film?: Partial<FilmProductionApi> } })
    .hairuiboAPI?.film;
}

export interface FilmShootStepProps {
  readonly state: PortfolioViewProps['state'];
  readonly store: PortfolioViewProps['store'];
  readonly sceneMode: boolean;
  readonly shootingMode: FilmShootingMode;
  readonly segments: readonly PortfolioSegment[];
  readonly onGoDailies: () => void;
  readonly onGoAssembly: () => void;
  readonly onBackStoryboard: () => void;
}

export function FilmShootStep({
  state,
  store,
  sceneMode,
  shootingMode,
  segments,
  onGoDailies,
  onGoAssembly,
  onBackStoryboard,
}: FilmShootStepProps): React.ReactElement {
  const projectId = state.project?.projectId ?? '';
  const workId = state.navigation?.workId ?? '';
  const divisionId = state.navigation?.actOrEpisodeId ?? '';
  const selectedSegmentId = state.navigation?.selectedSegmentId ?? segments[0]?.id ?? null;

  const [takes, setTakes] = useState<readonly DailiesTakeDto[]>([]);

  useEffect(() => {
    let alive = true;
    const filmApi = getOptionalFilmApi();
    if (!projectId || !divisionId || typeof filmApi?.listDailies !== 'function') {
      setTakes([]);
      return undefined;
    }
    void filmApi
      .listDailies({ projectId, divisionId })
      .then((res) => {
        if (alive) setTakes(res.takes);
      })
      .catch(() => {
        if (alive) setTakes([]);
      });
    return () => {
      alive = false;
    };
  }, [projectId, workId, divisionId]);

  return (
    <div className="film-step-panel" data-testid="film-shoot-step">
      <div className="film-card">
        <div className="film-card-header">
          <div>
            <strong>本场拍摄任务清单（共 {segments.length} 个分段）</strong>
            <div className="muted" style={{ fontSize: 12 }}>
              {shootingMode === 'single'
                ? '省心单机位模式：每个分镜首条生成或导入的视频将自动标为保底条，可直接进入合片。'
                : '导演多机位模式：同一分镜可拍多条候选取舍，之后在「④ 挑好片」对比定保底条。'}
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-secondary sm" onClick={onBackStoryboard}>
              ← 回改分镜
            </button>
            <button
              type="button"
              className="btn btn-secondary sm"
              data-testid="film-shoot-to-dailies-btn"
              onClick={onGoDailies}
            >
              下一步：去挑好片 →
            </button>
            {shootingMode === 'single' && (
              <button
                type="button"
                className="btn btn-primary sm"
                data-testid="film-shoot-quick-assembly-btn"
                onClick={onGoAssembly}
              >
                跳过选片，直接剪辑合片 →
              </button>
            )}
          </div>
        </div>

        {segments.length > 0 && (
          <div className="film-shoot-checklist">
            {segments.map((seg) => {
              const segTakes = takes.filter(
                (t) => t.segmentId === seg.id || t.segmentIds.includes(seg.id),
              );
              const circled = segTakes.some((t) => t.isCircleTake);
              const isSelected = seg.id === selectedSegmentId;
              return (
                <button
                  key={seg.id}
                  type="button"
                  className={`film-shoot-item${isSelected ? ' is-selected' : ''}`}
                  onClick={() => void store.navigate({ selectedSegmentId: seg.id })}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}>
                    <strong>
                      第 {seg.order + 1} 段 · {seg.durationSeconds}s
                    </strong>
                    <span
                      className={`film-voice-tag${circled ? ' is-locked' : ''}`}
                    >
                      {circled
                        ? `★ 已选定 (${segTakes.length}条)`
                        : segTakes.length > 0
                          ? `已拍 ${segTakes.length} 条`
                          : '待拍摄'}
                    </span>
                  </div>
                  <div className="muted" style={{ fontSize: 11, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {seg.adoptedPromptBindingId ? '提示词已就绪' : '提示词待采用'}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      <PortfolioVideo
        state={state}
        store={store}
        title="本场视频生成与实拍队列"
        sceneMode={sceneMode}
      />
    </div>
  );
}
