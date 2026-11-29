/**
 * View-only helpers drawn between the screenplay blocks, in outline order (never written to the
 * script): an act divider with its progress, a placeholder for every scene that has no heading yet
 * ("开始撰写本场"), "继续撰写下一场" after the last written scene and "这是目前最后一场" after the last
 * scene of the outline. Ported from the approved editor.
 */
import { sceneState } from './sheet-model';
import type { SheetBlock } from './sheet-model';

export interface OutlineScene {
  readonly id: string;
  readonly title: string;
  readonly location: string | null;
  readonly timeOfDay: string | null;
  readonly unitId: string;
  readonly unitTitle: string;
}

export type AuxItem =
  | {
      readonly kind: 'act';
      readonly unitId: string;
      readonly title: string;
      readonly total: number;
      readonly done: number;
      /** Insert before this block index; `null` = at the end. */
      readonly before: number | null;
      readonly beforeScene: string | null;
    }
  | {
      readonly kind: 'ph';
      readonly sceneId: string;
      readonly title: string;
      readonly unitTitle: string;
      readonly before: number | null;
      readonly order: number;
    }
  | {
      readonly kind: 'cont';
      readonly sceneId: string;
      readonly title: string;
      readonly unitTitle: string;
      readonly before: number | null;
    }
  | { readonly kind: 'none'; readonly unitId: string; readonly before: number | null };

interface Positioned {
  readonly item: AuxItem;
  readonly anchor: number;
  readonly rank: number;
  readonly order: number;
}

export function planAux(
  scenes: readonly OutlineScene[],
  blocks: readonly SheetBlock[],
): readonly AuxItem[] {
  const state = sceneState(blocks, new Set(scenes.map((scene) => scene.id)));
  const written = state.written;
  const positioned: Positioned[] = [];
  const beforeOf = (anchor: number): number | null =>
    anchor + 1 < blocks.length ? anchor + 1 : null;

  let previousEnd = -1;
  scenes.forEach((scene, order) => {
    const entry = written.get(scene.id);
    if (entry) {
      previousEnd = entry.end;
      return;
    }
    positioned.push({
      anchor: previousEnd,
      rank: 1,
      order,
      item: {
        kind: 'ph',
        sceneId: scene.id,
        title: scene.title,
        unitTitle: scene.unitTitle,
        before: beforeOf(previousEnd),
        order,
      },
    });
  });

  let found: { readonly order: number; readonly index: number; readonly end: number } | null = null;
  for (const [order, scene] of scenes.entries()) {
    const entry = written.get(scene.id);
    if (entry && (found === null || entry.index > found.index)) {
      found = { order, index: entry.index, end: entry.end };
    }
  }
  if (found) {
    const next = scenes[found.order + 1];
    const lastScene = scenes[found.order];
    if (!next) {
      positioned.push({
        anchor: found.end,
        rank: 0,
        order: 0,
        item: { kind: 'none', unitId: lastScene?.unitId ?? '', before: beforeOf(found.end) },
      });
    } else if (!written.has(next.id)) {
      positioned.push({
        anchor: found.end,
        rank: 0,
        order: found.order + 1,
        item: {
          kind: 'cont',
          sceneId: next.id,
          title: next.title,
          unitTitle: next.unitTitle,
          before: beforeOf(found.end),
        },
      });
    }
  }
  positioned.sort(
    (left, right) =>
      left.anchor - right.anchor || left.rank - right.rank || left.order - right.order,
  );

  const units = new Map<string, { title: string; scenes: OutlineScene[] }>();
  for (const scene of scenes) {
    const unit = units.get(scene.unitId) ?? { title: scene.unitTitle, scenes: [] };
    unit.scenes.push(scene);
    units.set(scene.unitId, unit);
  }
  const dividers: AuxItem[] = [];
  for (const [unitId, unit] of units) {
    const candidates: { position: number; before: number | null; beforeScene: string | null }[] =
      [];
    for (const scene of unit.scenes) {
      const entry = written.get(scene.id);
      if (entry)
        candidates.push({ position: entry.index * 1000, before: entry.index, beforeScene: null });
    }
    for (const placed of positioned) {
      const item = placed.item;
      if (item.kind === 'ph' && unit.scenes.some((scene) => scene.id === item.sceneId)) {
        candidates.push({
          position: placed.anchor * 1000 + 10 + placed.order,
          before: null,
          beforeScene: item.sceneId,
        });
      }
    }
    candidates.sort((left, right) => left.position - right.position);
    const first = candidates[0];
    dividers.push({
      kind: 'act',
      unitId,
      title: unit.title,
      total: unit.scenes.length,
      done: unit.scenes.filter((scene) => written.has(scene.id)).length,
      before: first?.before ?? null,
      beforeScene: first?.beforeScene ?? null,
    });
  }
  return [...dividers, ...positioned.map((entry) => entry.item)];
}

/** `1 渡轮站 — 清晨` (the number and the place are separated by an ideographic space): the heading text the approved editor writes when a scene is started. */
export function headingTextFor(scene: OutlineScene, position: number): string {
  const number = /^\s*场\s*(\d+)/.exec(scene.title)?.[1] ?? String(position + 1);
  const name = scene.title.replace(/^\s*场\s*\d+\s*·\s*/, '');
  let base = scene.location ?? name;
  if (!scene.location && scene.timeOfDay && base.endsWith(scene.timeOfDay)) {
    base = base.slice(0, base.length - scene.timeOfDay.length).trim();
  }
  return `${number}\u3000${base}${scene.timeOfDay ? ` — ${scene.timeOfDay}` : ''}`;
}
