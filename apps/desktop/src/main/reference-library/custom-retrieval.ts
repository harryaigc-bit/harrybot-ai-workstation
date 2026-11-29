/**
 * Custom library retrieval for 提示词 generation: searches the active work's 数据库 › 作品集 entries first, then
 * user-created entries promoted to the 通用总库 (DatabaseEntry / Action / Expression) so custom assets enter Director
 * Core context alongside the built-in reference library.
 */
import type { DatabaseClient } from '@hairuibo/database';
import {
  ActionService,
  ExpressionService,
  LibraryCatalogService,
  LIBRARY_KEYS,
  type LibraryKey,
} from '@hairuibo/database-entry-core';
import {
  WorkEntryService,
  WORK_ENTRY_LIBRARIES,
  type WorkEntryLibrary,
} from '@hairuibo/portfolio-production';
import type { PromptLibraryFact } from '@hairuibo/prompt-engine';

type DbHandle = ReturnType<DatabaseClient['getDb']>;

const LIBRARY_LABELS: Readonly<Record<WorkEntryLibrary, string>> = {
  ACTION: '动作库',
  EXPRESSION: '表情库',
  SCENE: '场景库',
  SHOT: '镜头库',
  LIGHTING: '光影库',
  COSTUME: '服装库',
  PROP: '道具库',
  SOUND: '声音库',
  IDIOM: '俗语库',
  DIALOGUE: '对话库',
};

const INTERNAL_WORK_KEYS = new Set([
  'syncedGlobalEntryId',
  'syncedGlobalRecordId',
  'syncedGlobalAt',
  'beatsJson',
  'behaviorKind',
  'sourceCharacterId',
  'sourceBehaviorId',
]);

const FIELD_LABELS: Readonly<Record<string, string>> = {
  promptDescription: 'Prompt 描述',
  triggers: '触发词',
  triggerContext: '触发情境',
  emotionContext: '情绪语境',
  bodyRegion: '动作部位',
  narrativeEffect: '叙事作用',
  usageNotes: '使用说明',
  definition: '定义',
  applicableScenes: '适用场景',
  meaning: '释意',
  promptNote: 'Prompt 语义',
};

const MAX_WORK_HITS = 6;
const MAX_GLOBAL_HITS = 6;

function clip(value: string, max = 320): string {
  const trimmed = value.trim();
  return trimmed.length > max ? `${trimmed.slice(0, max)}…` : trimmed;
}

function splitTriggers(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(/[,，、;；\s]+/u)
    .map((part) => part.trim())
    .filter((part) => Array.from(part).length >= 2);
}

function matchCandidate(
  lowerBrief: string,
  name: string,
  triggers: readonly string[] = [],
): { matched: string; via: 'name' | 'reference' } | null {
  for (const trigger of triggers) {
    const clean = trigger.trim();
    if (Array.from(clean).length >= 2 && lowerBrief.includes(clean.toLowerCase())) {
      return { matched: clean, via: 'name' };
    }
  }
  const cleanName = name.trim();
  if (Array.from(cleanName).length >= 2 && lowerBrief.includes(cleanName.toLowerCase())) {
    return { matched: cleanName, via: 'name' };
  }
  return null;
}

export function retrieveCustomLibraryFacts({
  projectDb,
  globalDb,
  projectId,
  workId,
  briefText,
}: {
  readonly projectDb: DbHandle;
  readonly globalDb: DbHandle;
  readonly projectId: string;
  readonly workId?: string | null;
  readonly briefText: string;
}): PromptLibraryFact[] {
  const lower = briefText.trim().toLowerCase();
  if (!lower) return [];

  const workFacts: PromptLibraryFact[] = [];
  const seenGlobalIds = new Set<string>();
  const seenNames = new Set<string>();

  if (workId) {
    const workService = new WorkEntryService(projectDb);
    for (const libraryKey of WORK_ENTRY_LIBRARIES) {
      if (workFacts.length >= MAX_WORK_HITS) break;
      const result = workService.list({
        projectId,
        workId,
        libraryKey,
        limit: 100,
        offset: 0,
      });
      for (const entry of result.entries) {
        if (workFacts.length >= MAX_WORK_HITS) break;
        const triggers = [
          ...entry.tags,
          ...splitTriggers(entry.fields['triggers']),
        ];
        const hit = matchCandidate(lower, entry.name, triggers);
        if (!hit) continue;

        const facts: { label: string; value: string }[] = [];
        if (entry.description?.trim()) {
          facts.push({ label: '描述', value: clip(entry.description) });
        }
        for (const [key, val] of Object.entries(entry.fields)) {
          if (INTERNAL_WORK_KEYS.has(key) || !val.trim()) continue;
          facts.push({ label: FIELD_LABELS[key] ?? key, value: clip(val) });
        }
        if (entry.fields['beatsJson']) {
          try {
            const parsed = JSON.parse(entry.fields['beatsJson']) as {
              title?: string;
              action?: string;
              cameraOrVfx?: string;
            }[];
            if (Array.isArray(parsed) && parsed.length > 0) {
              const summary = parsed
                .map(
                  (b, i) =>
                    `第${i + 1}拍(${b.title ?? ''}): ${b.action ?? ''}${b.cameraOrVfx ? ` [${b.cameraOrVfx}]` : ''}`,
                )
                .join('；');
              facts.push({ label: '分拍步骤', value: clip(summary, 500) });
            }
          } catch {
            // ignore malformed optional JSON
          }
        }
        if (entry.fields['syncedGlobalEntryId']) {
          seenGlobalIds.add(entry.fields['syncedGlobalEntryId']);
        }
        seenNames.add(`${libraryKey}:${entry.name.trim().toLowerCase()}`);

        workFacts.push({
          sourceId: `workentry:${entry.id}`,
          library: libraryKey,
          libraryLabel: `${LIBRARY_LABELS[libraryKey]}（本作品库）`,
          table: libraryKey === 'EXPRESSION' ? 'expressions' : 'actions',
          id: 0,
          title: entry.name,
          ...(entry.categoryPath.length ? { subtitle: entry.categoryPath.join(' / ') } : {}),
          via: hit.via,
          matched: hit.matched,
          facts,
        });
      }
    }
  }

  const globalFacts: PromptLibraryFact[] = [];
  const catalog = new LibraryCatalogService(globalDb);

  // 1. User-created entries across catalog libraries (exclude OFFICIAL built-ins & packs)
  for (const libraryKey of LIBRARY_KEYS) {
    if (globalFacts.length >= MAX_GLOBAL_HITS) break;
    const listed = catalog.listEntries({
      libraryKey: libraryKey as LibraryKey,
      excludeOfficial: true,
      limit: 100,
    });
    for (const summary of listed.entries) {
      if (globalFacts.length >= MAX_GLOBAL_HITS) break;
      if (summary.sourceIdentity !== 'USER_CREATED') continue;
      if (seenGlobalIds.has(summary.id)) continue;
      const nameKey = `${libraryKey}:${summary.name.trim().toLowerCase()}`;
      if (seenNames.has(nameKey)) continue;
      const hit = matchCandidate(lower, summary.name);
      if (!hit) continue;
      seenGlobalIds.add(summary.id);
      seenNames.add(nameKey);

      const detail = catalog.getEntry(summary.id);
      const facts: { label: string; value: string }[] = [];
      if (detail.description?.trim()) {
        facts.push({ label: '描述', value: clip(detail.description) });
      }
      for (const [k, v] of Object.entries(detail.fields)) {
        if (typeof v === 'string' && v.trim()) {
          facts.push({ label: FIELD_LABELS[k] ?? k, value: clip(v) });
        } else if (Array.isArray(v) && v.length > 0) {
          facts.push({ label: FIELD_LABELS[k] ?? k, value: clip(v.join('、')) });
        }
      }
      globalFacts.push({
        sourceId: `global:${summary.id}`,
        library: libraryKey,
        libraryLabel: `${LIBRARY_LABELS[libraryKey as WorkEntryLibrary] ?? libraryKey}（通用总库）`,
        table: libraryKey === 'EXPRESSION' ? 'expressions' : 'actions',
        id: 0,
        title: summary.name,
        ...(detail.categoryPath.length ? { subtitle: detail.categoryPath.join(' / ') } : {}),
        via: hit.via,
        matched: hit.matched,
        facts,
      });
    }
  }

  // 2. User-created dedicated Action & Expression rows (enriches or covers entries created directly without tags)
  const actions = new ActionService(globalDb).listActions();
  for (const action of actions) {
    if (globalFacts.length >= MAX_GLOBAL_HITS) break;
    if (action.isBuiltIn === 1) continue;
    if (action.entryId && seenGlobalIds.has(action.entryId)) {
      const existing = globalFacts.find((f) => f.sourceId === `global:${action.entryId}`);
      if (existing && action.promptDescription?.trim()) {
        existing.facts.push({ label: 'Prompt 描述', value: clip(action.promptDescription) });
      }
      continue;
    }
    const nameKey = `ACTION:${action.name.trim().toLowerCase()}`;
    if (seenNames.has(nameKey)) continue;
    const hit = matchCandidate(lower, action.name);
    if (!hit) continue;
    seenNames.add(nameKey);

    const facts: { label: string; value: string }[] = [];
    if (action.description?.trim()) facts.push({ label: '描述', value: clip(action.description) });
    if (action.promptDescription?.trim())
      facts.push({ label: 'Prompt 描述', value: clip(action.promptDescription) });
    if (action.emotionContext?.trim())
      facts.push({ label: '情绪语境', value: clip(action.emotionContext) });

    globalFacts.push({
      sourceId: `global:action:${action.id}`,
      library: 'ACTION',
      libraryLabel: '动作库（通用总库）',
      table: 'actions',
      id: 0,
      title: action.name,
      ...(action.category ? { subtitle: action.category } : {}),
      via: hit.via,
      matched: hit.matched,
      facts,
    });
  }

  const expressions = new ExpressionService(globalDb).list();
  for (const expr of expressions) {
    if (globalFacts.length >= MAX_GLOBAL_HITS) break;
    if (expr.isBuiltIn === 1) continue;
    if (expr.entryId && seenGlobalIds.has(expr.entryId)) {
      const existing = globalFacts.find((f) => f.sourceId === `global:${expr.entryId}`);
      if (existing && expr.promptDescription?.trim()) {
        existing.facts.push({ label: 'Prompt 描述', value: clip(expr.promptDescription) });
      }
      continue;
    }
    const nameKey = `EXPRESSION:${expr.name.trim().toLowerCase()}`;
    if (seenNames.has(nameKey)) continue;
    const hit = matchCandidate(lower, expr.name);
    if (!hit) continue;
    seenNames.add(nameKey);

    const facts: { label: string; value: string }[] = [];
    if (expr.description?.trim()) facts.push({ label: '描述', value: clip(expr.description) });
    if (expr.promptDescription?.trim())
      facts.push({ label: 'Prompt 描述', value: clip(expr.promptDescription) });
    if (expr.emotionContext?.trim())
      facts.push({ label: '情绪语境', value: clip(expr.emotionContext) });

    globalFacts.push({
      sourceId: `global:expression:${expr.id}`,
      library: 'EXPRESSION',
      libraryLabel: '表情库（通用总库）',
      table: 'expressions',
      id: 0,
      title: expr.name,
      ...(expr.category ? { subtitle: expr.category } : {}),
      via: hit.via,
      matched: hit.matched,
      facts,
    });
  }

  return [...workFacts, ...globalFacts];
}
