import { characterLookNotes, type CharacterState } from '@hairuibo/shared-types';
import type { LinkedWorkCardSnapshot } from './GeneralWorksDialogs';
import { parseJsonRecord, readVisualMetadata } from './character-visual-meta';
import { summarizeWorkLook } from './general-profile-meta';

export interface BoundWorkStateMember {
  readonly snapshot: LinkedWorkCardSnapshot;
  readonly look: CharacterState;
  readonly isDefault: boolean;
  readonly summary: string;
}

export interface BoundWorkStateGroup {
  readonly groupKey: string;
  readonly bindKey: string | null;
  readonly name: string;
  readonly primary: BoundWorkStateMember;
  readonly members: readonly BoundWorkStateMember[];
  readonly isDefaultAny: boolean;
}

export interface GeminiExchangeLook {
  readonly visualPromptZh?: string;
  readonly profileFields?: Readonly<Record<string, string>>;
}

export function readStateBindKey(metadata: string | null | undefined): string | null {
  const rec = parseJsonRecord(metadata ?? null);
  const raw = rec?.['ipStateBindKey'];
  return typeof raw === 'string' && raw.trim() !== '' ? raw.trim() : null;
}

export function withStateBindKey(
  metadata: string | null | undefined,
  bindKey: string | null,
): string {
  const base = parseJsonRecord(metadata ?? null) ?? {};
  const next: Record<string, unknown> = { ...base };
  const clean = bindKey?.trim() ?? '';
  if (clean) next['ipStateBindKey'] = clean;
  else delete next['ipStateBindKey'];
  return JSON.stringify(next);
}

export function normalizeStateBindName(name: string): string {
  return name.trim().replace(/\s+/gu, ' ').toLocaleLowerCase();
}

export function resolveStateGroupKey(look: CharacterState): string {
  const bindKey = readStateBindKey(look.metadata);
  if (bindKey) {
    if (bindKey.startsWith('detached:')) return `detached:${look.id}`;
    return `bind:${bindKey}`;
  }
  return `name:${normalizeStateBindName(look.name || '未命名状态')}`;
}

export function readGeminiExchangeLook(
  metadata: string | null | undefined,
): GeminiExchangeLook | null {
  const rec = parseJsonRecord(metadata ?? null);
  const raw = rec?.['geminiExchangeLook'];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const visualPromptZh =
    typeof obj['visualPromptZh'] === 'string' && obj['visualPromptZh'].trim() !== ''
      ? obj['visualPromptZh'].trim()
      : undefined;
  const rawPf = obj['profileFields'];
  let profileFields: Record<string, string> | undefined;
  if (rawPf && typeof rawPf === 'object' && !Array.isArray(rawPf)) {
    const clean: Record<string, string> = {};
    for (const [key, value] of Object.entries(rawPf as Record<string, unknown>)) {
      if (typeof value === 'string' && value.trim() !== '') {
        clean[key] = value.trim();
      }
    }
    if (Object.keys(clean).length > 0) profileFields = clean;
  }
  if (!visualPromptZh && !profileFields) return null;
  return { visualPromptZh, profileFields };
}

export function mergeVisualMetadata(
  raw: string | null | undefined,
  patch: Readonly<Record<string, string>>,
): string | null {
  const base = parseJsonRecord(raw ?? null) ?? {};
  const next: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(patch)) {
    const clean = value.trim();
    if (clean) next[key] = clean;
    else delete next[key];
  }
  return Object.keys(next).length > 0 ? JSON.stringify(next) : null;
}

function richnessScore(look: CharacterState): number {
  let score = 0;
  if (characterLookNotes(look.metadata)?.trim()) score += 4;
  const exchange = readGeminiExchangeLook(look.metadata);
  if (exchange?.visualPromptZh) score += 2;
  if (exchange?.profileFields) score += Object.keys(exchange.profileFields).length;
  if (look.profileFields) {
    for (const value of Object.values(look.profileFields)) {
      if (value.trim()) score += 2;
    }
  }
  const vm = readVisualMetadata(look.visualMetadata);
  score += Object.keys(vm).length;
  if (look.ageLabel?.trim()) score += 1;
  return score;
}

export function buildBoundWorkStateGroups(
  linkedList: readonly LinkedWorkCardSnapshot[],
): readonly BoundWorkStateGroup[] {
  const bucketMap = new Map<string, BoundWorkStateMember[]>();
  const orderedKeys: string[] = [];

  for (const snapshot of linkedList) {
    for (const look of snapshot.workStates) {
      const isDefault = look.id === snapshot.workCharacter?.defaultStateId;
      const key = resolveStateGroupKey(look);
      let list = bucketMap.get(key);
      if (!list) {
        list = [];
        bucketMap.set(key, list);
        orderedKeys.push(key);
      }
      list.push({
        snapshot,
        look,
        isDefault,
        summary: summarizeWorkLook(look),
      });
    }
  }

  const groups: BoundWorkStateGroup[] = [];
  for (const groupKey of orderedKeys) {
    const members = bucketMap.get(groupKey);
    const first = members?.[0];
    if (!members || !first) continue;
    let primary = first;
    let bestScore = richnessScore(primary.look);
    for (const candidate of members.slice(1)) {
      const score = richnessScore(candidate.look);
      if (score > bestScore) {
        bestScore = score;
        primary = candidate;
      }
    }
    const bindKey = groupKey.startsWith('bind:') ? groupKey.slice('bind:'.length) : null;
    groups.push({
      groupKey,
      bindKey,
      name: primary.look.name || '未命名状态',
      primary,
      members,
      isDefaultAny: members.some((item) => item.isDefault),
    });
  }

  return groups.sort((a, b) => {
    if (a.isDefaultAny !== b.isDefaultAny) return a.isDefaultAny ? -1 : 1;
    return 0;
  });
}

export function findGroupForState(
  groups: readonly BoundWorkStateGroup[],
  stateId: string,
): BoundWorkStateGroup | null {
  return groups.find((group) => group.members.some((m) => m.look.id === stateId)) ?? null;
}
