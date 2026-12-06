/**
 * What the 角色库 shows on this device, per project: the chosen 功能, 合集, 角色 and tab. A convenience
 * only (device-local, never project data); anything unreadable falls back to the first level.
 */
import type { CharacterPlatform } from '@hairuibo/shared-types';

export type CharacterSection = 'base' | 'assets' | 'behavior' | 'tl';

export const CHARACTER_SECTIONS: readonly CharacterSection[] = [
  'base',
  'assets',
  'behavior',
  'tl',
];

export interface CharacterSelection {
  readonly platform: CharacterPlatform | null;
  readonly collectionId: string | null;
  readonly characterId: string | null;
  readonly section: CharacterSection;
}

const EMPTY: CharacterSelection = {
  platform: null,
  collectionId: null,
  characterId: null,
  section: 'base',
};

const keyOf = (projectId: string): string => `hairuibo.characters.selection.${projectId}`;

export function characterWorkRoute(storyId: string, characterId: string): string {
  return `work/${encodeURIComponent(storyId)}/character/${encodeURIComponent(characterId)}`;
}

export function characterWorkRouteTarget(subRoute: string | null): { storyId: string; characterId: string } | null {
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
const text = (value: unknown): string | null =>
  typeof value === 'string' && value !== '' ? value : null;

export function readSelection(projectId: string): CharacterSelection {
  try {
    const raw = window.localStorage.getItem(keyOf(projectId));
    if (raw === null) return EMPTY;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return EMPTY;
    const record = parsed as Record<string, unknown>;
    const platform = record['platform'];
    return {
      platform: platform === 'MOVIE' || platform === 'SHORT_DRAMA' ? platform : null,
      collectionId: text(record['collectionId']),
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
