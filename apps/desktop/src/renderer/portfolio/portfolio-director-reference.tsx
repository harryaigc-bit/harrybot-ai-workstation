import { useEffect, useState } from 'react';
import { directorDimensions } from '../prompt-workspace/director-dimensions';
import { DirectorDimensionsGrid } from '../prompt-workspace/DirectorDimensionsGrid';
import { emotionCurves } from '../prompt-workspace/emotion-arc';
import { EmotionCurveChart } from '../prompt-workspace/EmotionCurveChart';
import { partitionSegmentPromptBindings } from './portfolio-prompt-panel';
import type { PortfolioUiState } from './portfolio-ui-state';

/** Resolves the Director IR for any segment in the scene (either active segmentView or stored history). */
export function resolveSegmentDirectorIR(
  state: PortfolioUiState,
  segmentId: string | null | undefined,
): unknown {
  if (!segmentId) return undefined;

  if (
    state.segmentView &&
    state.segmentView.prompt.bindings.length > 0 &&
    (state.segmentView.prompt.segmentId === segmentId ||
      segmentId === state.navigation?.selectedSegmentId)
  ) {
    const { currentBindings } = partitionSegmentPromptBindings(
      state.segmentView.prompt.bindings,
      state.segmentView.shots,
      state.sources?.promptHistory?.origins,
    );
    const activeIR =
      currentBindings.find((item) => item.version?.sourceDirectorIR)?.version?.sourceDirectorIR ??
      state.segmentView.prompt.bindings.find(
        (item) => item.adopted && item.version?.sourceDirectorIR,
      )?.version?.sourceDirectorIR ??
      state.segmentView.prompt.bindings.find((item) => item.version?.sourceDirectorIR)?.version
        ?.sourceDirectorIR;
    if (activeIR) return activeIR;
  }

  const segment = state.production?.state.segments.find(
    (item) => item.id === segmentId && item.state === 'ACTIVE',
  );
  const segBindings = (state.production?.state.promptBindings ?? []).filter(
    (item) => item.segmentId === segmentId && item.state !== 'ARCHIVED',
  );
  const preferred =
    segBindings.find((item) => item.id === segment?.adoptedPromptBindingId) ?? segBindings.at(-1);
  if (!preferred) return undefined;
  const version = state.sources?.promptHistory?.core.versions.find(
    (item) => item.id === preferred.promptVersionId,
  );
  return version?.sourceDirectorIR;
}

export function PortfolioDirectorReference({
  state,
  segmentId,
  segmentLabel,
  isComparingOtherSegment = false,
  wide = false,
}: {
  state: PortfolioUiState;
  segmentId: string | null | undefined;
  segmentLabel?: string;
  isComparingOtherSegment?: boolean;
  wide?: boolean;
}): React.ReactElement {
  const [view, setView] = useState<'arc' | 'dims'>('arc');
  const [selectedSubject, setSelectedSubject] = useState<string>('');
  const sourceIR = resolveSegmentDirectorIR(state, segmentId);
  const curves = sourceIR ? emotionCurves(sourceIR) : [];
  const primaryDimensions = sourceIR
    ? directorDimensions(sourceIR, { language: 'zh', includeShotFallback: false })
    : [];
  const dimensions =
    primaryDimensions.length > 0 || !sourceIR
      ? primaryDimensions
      : directorDimensions(sourceIR, { language: 'zh', includeShotFallback: true });

  useEffect(() => {
    setSelectedSubject((cur) => {
      if (cur === '__ALL__') return cur;
      if (cur && curves.some((item) => item.subject === cur)) return cur;
      return curves[0]?.subject ?? '';
    });
  }, [segmentId, curves]);

  const displayedCurves =
    selectedSubject === '__ALL__' || curves.length <= 1
      ? curves
      : curves.filter((item) => item.subject === (selectedSubject || curves[0]?.subject));

  const subjectSelector =
    view === 'arc' && curves.length > 1 ? (
      <div
        className="pf-arc-subject-bar"
        role="tablist"
        aria-label="选择角色情绪曲线"
        data-od-id="pf-arc-subject-bar"
      >
        {curves.map((curve) => {
          const active = selectedSubject === curve.subject;
          return (
            <button
              key={curve.subject}
              type="button"
              role="tab"
              className="pf-arc-subject-chip"
              aria-selected={active}
              onClick={() => setSelectedSubject(curve.subject)}
            >
              {curve.subject}
            </button>
          );
        })}
        <button
          type="button"
          role="tab"
          className="pf-arc-subject-chip"
          aria-selected={selectedSubject === '__ALL__'}
          onClick={() => setSelectedSubject('__ALL__')}
        >
          全部 ({curves.length})
        </button>
      </div>
    ) : null;

  return (
    <section
      className={wide ? 'pf-director-ref is-wide' : 'pf-director-ref'}
      aria-label="导演对照参考"
      data-od-id="pf-director-reference"
    >
      <header className="pf-director-ref-head">
        <div className="pf-director-ref-head-left">
          <div className="pf-seg-switch" role="group" aria-label="导演对照视图">
            <button
              type="button"
              data-od-id="pf-director-ref-arc"
              aria-pressed={view === 'arc'}
              onClick={() => setView('arc')}
            >
              情绪弧线{curves.length > 0 ? ` (${curves.length})` : ''}
            </button>
            <button
              type="button"
              data-od-id="pf-director-ref-dims"
              aria-pressed={view === 'dims'}
              onClick={() => setView('dims')}
            >
              八维公式
            </button>
          </div>
          {wide && subjectSelector}
        </div>
        {segmentLabel && (
          <div className="pf-director-ref-seg">
            <span>{segmentLabel}</span>
            {isComparingOtherSegment && <span className="pf-compare-pill">对照中</span>}
          </div>
        )}
      </header>

      <div className="pf-director-ref-body">
        {view === 'arc' ? (
          curves.length > 0 ? (
            <>
              {!wide && subjectSelector}
              <div
                className={displayedCurves.length === 1 ? 'pf-arc-list is-single' : 'pf-arc-list'}
              >
                {displayedCurves.map((curve) => (
                  <EmotionCurveChart
                    key={curve.subject}
                    subject={curve.subject}
                    points={curve.points}
                    compact
                  />
                ))}
              </div>
            </>
          ) : (
            <p className="muted pf-director-ref-empty">当前段暂无情绪弧线。</p>
          )
        ) : dimensions.length > 0 ? (
          <div className="pf-scrollpane" aria-label="八维规划">
            <DirectorDimensionsGrid dimensions={dimensions} compact hideEmptyCards />
          </div>
        ) : (
          <p className="muted pf-director-ref-empty">当前段暂无八维规划内容。</p>
        )}
      </div>
    </section>
  );
}
