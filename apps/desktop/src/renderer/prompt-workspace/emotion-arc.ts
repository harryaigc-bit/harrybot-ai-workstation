/**
 * 情绪弧线 of the 提示词 page: read from the Director IR of the latest generation (never invented).
 * The IR keeps one arc per subject, each a list of stages with an intensity; the page draws the
 * intensities as a curve. The IR is read defensively because it comes from the vendored Director
 * Core: anything that does not have the expected shape yields no curve (and an honest empty state).
 */
export interface ArcPoint {
  readonly label: string;
  /** 0–100, the intensity scaled to the chart. */
  readonly value: number;
  readonly emotion: string;
}

export interface ArcCurve {
  readonly subject: string;
  readonly points: readonly ArcPoint[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function scale(intensities: readonly number[]): (value: number) => number {
  const top = Math.max(...intensities, 0);
  const divisor = top <= 1 ? 1 : top <= 10 ? 10 : top <= 100 ? 100 : top;
  return (value) => Math.max(0, Math.min(100, Math.round((value / divisor) * 100)));
}

export function emotionCurves(directorIR: unknown): readonly ArcCurve[] {
  if (!isRecord(directorIR)) return [];
  const source = isRecord(directorIR['legacy']) ? directorIR['legacy'] : directorIR;
  const arcs = source['emotionArcs'];
  if (!Array.isArray(arcs)) return [];
  const names = new Map<string, string>();
  const subjects = source['subjects'];
  if (Array.isArray(subjects)) {
    for (const subject of subjects) {
      if (isRecord(subject) && typeof subject['id'] === 'string') {
        const identity = subject['identity'];
        const name =
          isRecord(identity) && typeof identity['name'] === 'string' ? identity['name'] : null;
        if (name) names.set(subject['id'], name);
      }
    }
  }
  const curves: ArcCurve[] = [];
  for (const arc of arcs) {
    if (!isRecord(arc) || !Array.isArray(arc['stages'])) continue;
    const stages = arc['stages'].filter(
      (stage): stage is Record<string, unknown> =>
        isRecord(stage) &&
        typeof stage['intensity'] === 'number' &&
        typeof stage['emotion'] === 'string',
    );
    if (stages.length === 0) continue;
    const toChart = scale(stages.map((stage) => Number(stage['intensity'])));
    const id = typeof arc['subjectId'] === 'string' ? arc['subjectId'] : '';
    curves.push({
      subject: names.get(id) ?? (id || '未命名对象'),
      points: stages.map((stage) => ({
        label:
          typeof stage['timeStart'] === 'number' && typeof stage['timeEnd'] === 'number'
            ? `${stage['timeStart']}–${stage['timeEnd']}s`
            : String(stage['emotion']),
        value: toChart(Number(stage['intensity'])),
        emotion: String(stage['emotion']),
      })),
    });
  }
  return curves;
}
