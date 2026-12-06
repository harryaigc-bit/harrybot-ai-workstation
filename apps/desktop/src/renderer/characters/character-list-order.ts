import { useEffect, useState } from 'react';
import {
  CHARACTER_TAG_TIERS,
  CHARACTER_TAG_TIER_LABELS,
  resolveCharacterTags,
  tierSortWeight,
  type CharacterTagTier,
  type ResolvedCharacterTags,
} from '@hairuibo/shared-types';
import {
  readCharacterPrefs,
  subscribeCharacterPrefs,
  type CharacterListGroupMode,
  type CharacterPrefs,
} from '../settings/settings-preferences';

type CharacterListItem = Parameters<typeof resolveCharacterTags>[0] & {
  readonly id: string;
  readonly characterId?: string;
  readonly name: string;
};

const names = new Intl.Collator('zh-CN', { numeric: true });

function compareCharacters(a: CharacterListItem, b: CharacterListItem): number {
  return names.compare(a.name, b.name) || (a.characterId ?? a.id).localeCompare(b.characterId ?? b.id);
}

export function useCharacterListPreferences(): CharacterPrefs {
  const [prefs, setPrefs] = useState(readCharacterPrefs);
  useEffect(() => subscribeCharacterPrefs(setPrefs), []);
  return prefs;
}

interface EnrichedCharacterRow<T extends CharacterListItem> {
  readonly item: T;
  readonly resolved: ResolvedCharacterTags;
}

interface CharacterListSection<T extends CharacterListItem> {
  readonly key: string;
  readonly title: string | null;
  readonly tier: CharacterTagTier | null;
  readonly rows: readonly EnrichedCharacterRow<T>[];
}

function sortByTier<T extends CharacterListItem>(rows: readonly EnrichedCharacterRow<T>[]): EnrichedCharacterRow<T>[] {
  return [...rows].sort((a, b) => tierSortWeight(a.resolved.tier) - tierSortWeight(b.resolved.tier));
}

export function buildCharacterSections<T extends CharacterListItem>(
  list: readonly T[],
  mode: CharacterListGroupMode,
): readonly CharacterListSection<T>[] {
  const enriched: EnrichedCharacterRow<T>[] = [...list].sort(compareCharacters).map((item) => ({
    item,
    resolved: resolveCharacterTags(item),
  }));
  if (enriched.length === 0) return [];

  if (mode === 'flat') {
    return [{ key: 'flat', title: null, tier: null, rows: enriched }];
  }

  if (mode === 'group') {
    const named = new Map<string, EnrichedCharacterRow<T>[]>();
    const unassigned: EnrichedCharacterRow<T>[] = [];
    for (const row of enriched) {
      if (row.resolved.group) {
        const bucket = named.get(row.resolved.group) ?? [];
        bucket.push(row);
        named.set(row.resolved.group, bucket);
      } else {
        unassigned.push(row);
      }
    }
    if (named.size === 0) {
      return [{ key: 'flat', title: null, tier: null, rows: sortByTier(enriched) }];
    }
    const sections: CharacterListSection<T>[] = [...named.entries()]
      .sort(([a], [b]) => a.localeCompare(b, 'zh-CN'))
      .map(([groupName, rows]) => ({
        key: `group:${groupName}`,
        title: groupName,
        tier: null,
        rows: sortByTier(rows),
      }));
    if (unassigned.length > 0) {
      sections.push({
        key: 'group:unassigned',
        title: '未分阵营',
        tier: null,
        rows: sortByTier(unassigned),
      });
    }
    return sections;
  }

  // mode === 'tier'
  const byTier = new Map<CharacterTagTier | 'UNSET', EnrichedCharacterRow<T>[]>([
    ['LEAD', []],
    ['MAIN', []],
    ['SUPPORT', []],
    ['MINOR', []],
    ['UNSET', []],
  ]);
  for (const row of enriched) {
    const bucketKey = row.resolved.tier ?? 'UNSET';
    byTier.get(bucketKey)?.push(row);
  }
  const unsetRows = byTier.get('UNSET') ?? [];
  if (unsetRows.length === enriched.length) {
    return [{ key: 'all', title: null, tier: null, rows: enriched }];
  }
  const sections: CharacterListSection<T>[] = [];
  for (const tierKey of CHARACTER_TAG_TIERS) {
    const rows = byTier.get(tierKey) ?? [];
    if (rows.length === 0) continue;
    sections.push({
      key: `tier:${tierKey}`,
      title: CHARACTER_TAG_TIER_LABELS[tierKey],
      tier: tierKey,
      rows,
    });
  }
  if (unsetRows.length > 0) {
    sections.push({
      key: 'tier:UNSET',
      title: '未分级',
      tier: null,
      rows: unsetRows,
    });
  }
  return sections;
}
