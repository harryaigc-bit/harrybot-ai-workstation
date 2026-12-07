/**
 * What the 角色库 remembers on this device, per project: the active U2 platform tab and the last U3
 * workspace view (空白引导 / 通用角色库 / 合集影片墙 / 影片角色墙 / 角色详情).
 */
import type { CharacterPlatform } from '@hairuibo/shared-types';

export type CharacterSection = 'base' | 'assets' | 'behavior' | 'tl';
export type CharacterU3View = 'empty' | 'general' | 'pack' | 'collection';

export const CHARACTER_SECTIONS: readonly CharacterSection[] = ['base', 'assets', 'behavior', 'tl'];

export interface CharacterSelection {
  readonly u2Platform: CharacterPlatform;
  readonly view: CharacterU3View;
  readonly platform: CharacterPlatform | null;
  readonly packName: string | null;
  readonly collectionId: string | null;
  readonly characterId: string | null;
  readonly section: CharacterSection;
}

const EMPTY: CharacterSelection = {
  u2Platform: 'MOVIE',
  view: 'empty',
  platform: null,
  packName: null,
  collectionId: null,
  characterId: null,
  section: 'base',
};

const keyOf = (projectId: string): string => `hairuibo.characters.selection.${projectId}`;

export function characterWorkRoute(storyId: string, characterId: string): string {
  return `work/${encodeURIComponent(storyId)}/character/${encodeURIComponent(characterId)}`;
}

export function characterWorkRouteTarget(
  subRoute: string | null,
): { storyId: string; characterId: string } | null {
  const match = /^work\/([^/]+)\/character\/([^/]+)$/u.exec(subRoute ?? '');
  if (!match) return null;
  try {
    return { storyId: decodeURIComponent(match[1]!), characterId: decodeURIComponent(match[2]!) };
  } catch {
    return null;
  }
}

const normalizeSection = (value: unknown): CharacterSection => {
  if (value === 'expr' || value === 'move') return 'behavior';
  return CHARACTER_SECTIONS.some((section) => section === value)
    ? (value as CharacterSection)
    : 'base';
};

const normalizePlatform = (value: unknown): CharacterPlatform | null =>
  value === 'MOVIE' || value === 'SHORT_DRAMA' ? value : null;

const normalizeView = (
  value: unknown,
  collectionId: string | null,
  packName: string | null,
): CharacterU3View => {
  if (value === 'empty' || value === 'general' || value === 'pack' || value === 'collection') {
    return value;
  }
  if (collectionId !== null) return 'collection';
  if (packName !== null) return 'pack';
  return 'empty';
};

const text = (value: unknown): string | null =>
  typeof value === 'string' && value !== '' ? value : null;

export function readSelection(projectId: string): CharacterSelection {
  try {
    const raw = window.localStorage.getItem(keyOf(projectId));
    if (raw === null) return EMPTY;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return EMPTY;
    const record = parsed as Record<string, unknown>;
    const legacyPlatform = normalizePlatform(record['platform']);
    const u2Platform = normalizePlatform(record['u2Platform']) ?? legacyPlatform ?? 'MOVIE';
    const packName = text(record['packName']);
    const collectionId = text(record['collectionId']);
    const view = normalizeView(record['view'], collectionId, packName);
    const platform =
      view === 'pack' || view === 'collection' ? (legacyPlatform ?? u2Platform) : null;
    return {
      u2Platform,
      view,
      platform,
      packName,
      collectionId,
      characterId: text(record['characterId']),
      section: normalizeSection(record['section']),
    };
  } catch {
    return EMPTY;
  }
}

export function writeSelection(projectId: string, selection: CharacterSelection): void {
  try {
    window.localStorage.setItem(keyOf(projectId), JSON.stringify(selection));
  } catch {
    // Remembering the selection is a convenience only.
  }
}
