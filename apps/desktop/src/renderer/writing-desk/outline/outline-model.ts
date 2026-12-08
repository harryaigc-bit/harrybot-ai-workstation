import type { WorkCategoryDto } from '@hairuibo/ipc-contracts';
import type { StoryAct, StoryScene, StorySequence } from '@hairuibo/shared-types';
export interface SceneCastEntry {
  readonly refId: string;
  readonly characterId: string;
  readonly name: string;
}
export interface OutlineScene {
  readonly scene: StoryScene;
  readonly sequence: StorySequence;
  readonly cast: readonly SceneCastEntry[];
}
export interface OutlineUnit {
  readonly act: StoryAct;
  readonly sequences: readonly StorySequence[];
  readonly scenes: readonly OutlineScene[];
}
export interface Outline {
  readonly units: readonly OutlineUnit[];
}
export function unitLabel(category: WorkCategoryDto | null): string {
  return category === 'SHORT_DRAMA' ? '集' : '幕';
}
export function unitAddLabel(category: WorkCategoryDto | null): string {
  return category === null ? '幕/集' : unitLabel(category);
}
const DIGITS = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九'];
export function chineseNumber(value: number): string {
  if (value < 10) return DIGITS[value] ?? String(value);
  if (value < 20) return `十${value % 10 ? (DIGITS[value % 10] ?? '') : ''}`;
  if (value < 100) {
    return `${DIGITS[Math.floor(value / 10)] ?? ''}十${value % 10 ? (DIGITS[value % 10] ?? '') : ''}`;
  }
  return String(value);
}
export function suggestUnitTitle(category: WorkCategoryDto | null, existing: number): string {
  const next = existing + 1;
  return `${category === 'SHORT_DRAMA' ? `第${next}集` : `第${chineseNumber(next)}幕`} · 未命名`;
}
const PREFIXED = /^\s*(第[一-龥\d]+[幕集]|场\s*\d+)\s*[·・]\s*(.*)$/;
export function splitTitle(title: string | null): {
  readonly prefix: string;
  readonly rest: string;
} {
  const text = title ?? '';
  const match = PREFIXED.exec(text);
  return match
    ? { prefix: (match[1] ?? '').replace(/\s+/g, ' '), rest: match[2] ?? '' }
    : { prefix: '', rest: text };
}
export function joinTitle(prefix: string, rest: string): string {
  const head = prefix.trim();
  const tail = rest.trim();
  return head && tail ? `${head} · ${tail}` : head || tail;
}
export function sceneNumber(title: string | null): number | null {
  const match = /^\s*场\s*(\d+)\b/.exec(title ?? '');
  return match?.[1] ? Number(match[1]) : null;
}
export function stripNumber(title: string | null): string {
  return splitTitle(title).rest;
}
export function nextSceneNumber(scenes: readonly OutlineScene[]): number {
  const numbers = scenes
    .map((item) => sceneNumber(item.scene.title))
    .filter((value): value is number => value !== null && value > 0);
  return numbers.length > 0 ? Math.max(...numbers) + 1 : scenes.length + 1;
}
export const MAX_TITLE_LENGTH = 80;
export function titleError(
  title: string,
  units: readonly OutlineUnit[],
  options: { readonly unitLabel: string; readonly isUnit: boolean; readonly exceptActId?: string },
): string | null {
  const value = title.trim();
  if (!value) return '名称不能为空，请填写后再确认。';
  if (value.length > MAX_TITLE_LENGTH) return `名称不能超过 ${MAX_TITLE_LENGTH} 个字符。`;
  if (
    options.isUnit &&
    units.some(
      (unit) => unit.act.id !== options.exceptActId && (unit.act.title ?? '').trim() === value,
    )
  ) {
    return `已有同名的${options.unitLabel}，请换一个名称。`;
  }
  return null;
}
export function metadataObject(raw: string | null): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(raw ?? '{}');
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      ? { ...parsed }
      : {};
  } catch {
    return {};
  }
}
