import { useState } from 'react';
import type { PromptOutputLanguage } from '@hairuibo/prompt-domain';

export interface EmotionCurvePoint {
  readonly label: string;
  readonly value: number;
  readonly emotion: string;
}

const MAX_SVG_LABEL_CHARS = 7;

function truncateSvgLabel(text: string): string {
  const trimmed = text.trim();
  if (trimmed.length <= MAX_SVG_LABEL_CHARS) return trimmed;
  return `${trimmed.slice(0, MAX_SVG_LABEL_CHARS - 1)}…`;
}

function intensityLevel(
  value: number,
  language: PromptOutputLanguage,
): { readonly label: string; readonly tier: 'low' | 'mid' | 'high'; readonly color: string } {
  if (value >= 70) {
    return {
      label: language === 'en' ? 'Strong' : '强',
      tier: 'high',
      color: 'var(--danger, #dc2626)',
    };
  }
  if (value >= 35) {
    return {
      label: language === 'en' ? 'Medium' : '中',
      tier: 'mid',
      color: 'var(--warn, #d97706)',
    };
  }
  return {
    label: language === 'en' ? 'Mild' : '弱',
    tier: 'low',
    color: 'var(--accent, #2563eb)',
  };
}

function summarizeTrend(
  points: readonly EmotionCurvePoint[],
  language: PromptOutputLanguage,
): string {
  if (points.length === 0) return language === 'en' ? 'No data' : '暂无';
  if (points.length === 1) {
    return intensityLevel(points[0]!.value, language).label;
  }
  const values = points.map((p) => p.value);
  const first = values[0]!;
  const last = values.at(-1)!;
  const maxVal = Math.max(...values);
  const minVal = Math.min(...values);
  const span = maxVal - minVal;
  if (span < 12) return language === 'en' ? 'Steady' : '整体平稳';

  const maxIdx = values.indexOf(maxVal);
  const minIdx = values.indexOf(minVal);
  if (maxIdx > 0 && maxIdx < values.length - 1 && maxVal - first >= 15 && maxVal - last >= 15) {
    return language === 'en' ? 'Peak & ease' : '先升后降';
  }
  if (minIdx > 0 && minIdx < values.length - 1 && first - minVal >= 15 && last - minVal >= 15) {
    return language === 'en' ? 'Dip & rise' : '先抑后扬';
  }
  if (last - first >= 15) return language === 'en' ? 'Rising' : '逐步升温';
  if (first - last >= 15) return language === 'en' ? 'Cooling' : '情绪回落';
  return language === 'en' ? 'Dynamic' : '起伏波动';
}

/**
 * Compact, plain-language emotion curve chart shared between Prompt OutputPanel and Portfolio
 * Director Reference. Preserves full stage labels below the curve so dense emotions never truncate.
 */
export function EmotionCurveChart({
  subject,
  points,
  language = 'zh',
  compact = false,
}: {
  readonly subject: string;
  readonly points: readonly EmotionCurvePoint[];
  readonly language?: PromptOutputLanguage;
  readonly compact?: boolean;
}): React.ReactElement {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

  const left = 36;
  const right = 20;
  const baseWidth = compact ? 520 : 620;
  const count = Math.max(points.length, 1);
  const slot = Math.max(compact ? 84 : 102, Math.floor((baseWidth - left - right) / count));
  const width = Math.max(baseWidth, left + count * slot + right);
  const topY = compact ? 18 : 22;
  const baselineY = compact ? 92 : 122;
  const height = compact ? 120 : 156;
  const scaleY = (baselineY - topY) / 100;

  const coords = points.map((point, index): [number, number] => [
    left + slot * (index + 0.5),
    Math.round((baselineY - point.value * scaleY) * 10) / 10,
  ]);
  const line = coords
    .map((point, index) => `${index ? 'L' : 'M'}${point[0]} ${point[1]}`)
    .join(' ');
  const first = coords[0];
  const last = coords.at(-1);
  const needsHorizontalScroll = points.length > (compact ? 6 : 6);

  const peakPoint =
    points.reduce<EmotionCurvePoint | null>(
      (best, cur) => (!best || cur.value > best.value ? cur : best),
      null,
    ) ?? null;
  const peakMeta = peakPoint ? intensityLevel(peakPoint.value, language) : null;
  const trendLabel = summarizeTrend(points, language);

  return (
    <div className={`arc-card${compact ? ' is-compact' : ''}`} data-subject={subject}>
      <div className="arc-card-head">
        <div className="arc-card-subject">
          <b>{subject}</b>
          <span className="arc-trend-pill">{trendLabel}</span>
        </div>
        {peakPoint && peakMeta && (
          <span className={`arc-peak-pill is-${peakMeta.tier}`}>
            {language === 'en' ? 'Peak' : '峰值'} {peakPoint.value}% · {peakMeta.label}
          </span>
        )}
      </div>

      <div className="arc-card-body">
        <div className="arc-chart-scroll">
          <svg
            className="arc"
            viewBox={`0 0 ${width} ${height}`}
            style={{
              width: needsHorizontalScroll ? width : '100%',
              minWidth: needsHorizontalScroll ? width : undefined,
              height: 'auto',
              display: 'block',
            }}
            role="img"
            aria-label={`${subject}的情绪弧线`}
          >
            {[0, 0.5, 1].map((ratio) => {
              const y = topY + (baselineY - topY) * ratio;
              return (
                <line
                  key={ratio}
                  x1={left}
                  x2={width - right}
                  y1={y}
                  y2={y}
                  stroke="var(--border-soft, var(--hairline))"
                  strokeDasharray={ratio === 0.5 ? '3 3' : undefined}
                />
              );
            })}
            {first && last && (
              <path
                d={`${line} L${last[0]} ${baselineY} L${first[0]} ${baselineY}Z`}
                fill="var(--fg)"
                opacity={0.08}
              />
            )}
            <path
              d={line}
              fill="none"
              stroke="var(--fg)"
              strokeWidth={compact ? 2.2 : 2.5}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
            {coords.map((point, index) => {
              const pt = points[index]!;
              const lvl = intensityLevel(pt.value, language);
              const active = activeIndex === index;
              const placeBelow = points.length > 3 && index % 2 === 1 && point[1] < baselineY - 24;
              const labelY = placeBelow ? point[1] + 16 : Math.max(12, point[1] - 9);
              return (
                <g
                  key={index}
                  style={{ cursor: 'pointer' }}
                  onMouseEnter={() => setActiveIndex(index)}
                  onMouseLeave={() => setActiveIndex((cur) => (cur === index ? null : cur))}
                  onClick={() => setActiveIndex((cur) => (cur === index ? null : index))}
                >
                  <circle
                    cx={point[0]}
                    cy={point[1]}
                    r={active ? 6.5 : 4.5}
                    fill="var(--bg)"
                    stroke={lvl.color}
                    strokeWidth={active ? 3 : 2.2}
                  >
                    <title>{`${pt.label ? `${pt.label} · ` : ''}${pt.emotion} (${pt.value}% ${lvl.label})`}</title>
                  </circle>
                  <text
                    x={point[0]}
                    y={labelY}
                    textAnchor="middle"
                    fontSize={compact ? 11 : 12}
                    fontWeight={active ? 700 : 600}
                    fill="var(--fg)"
                  >
                    <title>{pt.emotion}</title>
                    {truncateSvgLabel(pt.emotion)}
                  </text>
                  <text
                    className="seglbl"
                    x={point[0]}
                    y={baselineY + (compact ? 17 : 20)}
                    textAnchor="middle"
                  >
                    {pt.label}
                  </text>
                </g>
              );
            })}
            <text className="seglbl" x={left - 6} y={topY + 4} textAnchor="end">
              {language === 'en' ? 'High' : '强'}
            </text>
            <text className="seglbl" x={left - 6} y={(topY + baselineY) / 2 + 4} textAnchor="end">
              {language === 'en' ? 'Mid' : '中'}
            </text>
            <text className="seglbl" x={left - 6} y={baselineY + 3} textAnchor="end">
              {language === 'en' ? 'Low' : '弱'}
            </text>
          </svg>
        </div>

        <div className="arc-stage-list" aria-label={`${subject}分阶段情绪明细`}>
          {points.map((pt, index) => {
            const lvl = intensityLevel(pt.value, language);
            const active = activeIndex === index;
            return (
              <button
                key={`${pt.label}-${index}`}
                type="button"
                className={`arc-stage-item is-${lvl.tier}${active ? ' is-active' : ''}`}
                onMouseEnter={() => setActiveIndex(index)}
                onMouseLeave={() => setActiveIndex((cur) => (cur === index ? null : cur))}
                onClick={() => setActiveIndex((cur) => (cur === index ? null : index))}
              >
                <span className="arc-stage-time">{pt.label}</span>
                <span className="arc-stage-emo">{pt.emotion}</span>
                <span className={`arc-stage-lvl is-${lvl.tier}`}>
                  {pt.value}% {lvl.label}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
