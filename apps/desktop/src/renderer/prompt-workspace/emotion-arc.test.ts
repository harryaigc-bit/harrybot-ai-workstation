import { describe, expect, it } from 'vitest';
import { emotionCurves } from './emotion-arc';

const stage = (
  timeStart: number,
  timeEnd: number,
  emotion: string,
  intensity: number,
): unknown => ({
  timeStart,
  timeEnd,
  emotion,
  intensity,
});

describe('emotionCurves', () => {
  it('reads one curve per subject from the IR, named from the subject list, intensities on a 0–100 scale', () => {
    const ir = {
      legacy: {
        subjects: [{ id: 's1', identity: { name: '林见月' } }],
        emotionArcs: [
          { subjectId: 's1', stages: [stage(0, 3, '警觉', 4), stage(3, 6, '愤怒', 8)] },
        ],
      },
    };
    expect(emotionCurves(ir)).toEqual([
      {
        subject: '林见月',
        points: [
          { label: '0–3s', value: 40, emotion: '警觉' },
          { label: '3–6s', value: 80, emotion: '愤怒' },
        ],
      },
    ]);
  });

  it('scales unit intensities and falls back to the flat IR and to the id', () => {
    const ir = {
      emotionArcs: [
        { subjectId: 'x9', stages: [stage(0, 1, '平静', 0.2), stage(1, 2, '惊', 0.8)] },
      ],
    };
    const [curve] = emotionCurves(ir);
    expect(curve?.subject).toBe('x9');
    expect(curve?.points.map((point) => point.value)).toEqual([20, 80]);
  });

  it('anything without a readable arc is no curve at all', () => {
    expect(emotionCurves(null)).toEqual([]);
    expect(emotionCurves({})).toEqual([]);
    expect(
      emotionCurves({ emotionArcs: [{ subjectId: 'a', stages: [] }, 'x', { stages: 4 }] }),
    ).toEqual([]);
    expect(
      emotionCurves({ emotionArcs: [{ subjectId: 'a', stages: [{ emotion: '无强度' }] }] }),
    ).toEqual([]);
  });
});
