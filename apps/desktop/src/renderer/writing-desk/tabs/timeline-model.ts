/** Wording and grouping for the 时间线 tab. */
import type { ArcDimensionDto, ArcPointDto } from '@hairuibo/ipc-contracts';

export const DIMENSION_LABELS: Readonly<Record<ArcDimensionDto, string>> = {
  EMOTION: '情绪',
  GOAL: '目标',
  BELIEF: '信念',
  RELATIONSHIP: '关系',
  STATUS: '处境',
  PHYSICAL: '身体',
  OTHER: '其他',
};

export const DIMENSION_ORDER: readonly ArcDimensionDto[] = [
  'EMOTION',
  'GOAL',
  'BELIEF',
  'RELATIONSHIP',
  'STATUS',
  'PHYSICAL',
  'OTHER',
];

export interface Lane {
  readonly characterId: string;
  readonly characterName: string;
  readonly points: readonly ArcPointDto[];
}

/** One lane per character, in the order the service lists them (character creation, then position). */
export function lanesOf(arcs: readonly ArcPointDto[]): readonly Lane[] {
  const lanes = new Map<string, { characterName: string; points: ArcPointDto[] }>();
  for (const arc of arcs) {
    const lane = lanes.get(arc.characterId) ?? { characterName: arc.characterName, points: [] };
    lane.points.push(arc);
    lanes.set(arc.characterId, lane);
  }
  return [...lanes.entries()].map(([characterId, lane]) => ({ characterId, ...lane }));
}

/** `left` offset (percent) of the n-th of `count` events on the axis, as the design places them. */
export function axisPosition(index: number, count: number): number {
  return count === 1 ? 50 : 8 + index * (84 / (count - 1));
}

/** The axis is drawn for 1 to 7 events; more than that the list alone is clearer. */
export const AXIS_MAX_EVENTS = 7;
