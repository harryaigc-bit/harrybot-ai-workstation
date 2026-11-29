import type { LibraryKeyDto, WorkEntryDto } from '@hairuibo/ipc-contracts';
import type { CharacterBehaviorBeat } from '@hairuibo/shared-types';
import { LIBRARY_BY_KEY } from './library-meta';

export interface PromoteWorkEntryResult {
  readonly globalEntryId: string;
  readonly globalRecordId: string | null;
  readonly updated: boolean;
}

function parseBeats(raw: string | undefined): CharacterBehaviorBeat[] {
  if (!raw?.trim()) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is CharacterBehaviorBeat =>
        typeof item === 'object' &&
        item !== null &&
        typeof (item as Record<string, unknown>)['title'] === 'string' &&
        typeof (item as Record<string, unknown>)['action'] === 'string',
    );
  } catch {
    return [];
  }
}

function parseDurationMs(hint: string | undefined): number {
  if (!hint) return 1500;
  const match = /(\d+(?:\.\d+)?)\s*(ms|毫秒|s|秒)?/iu.exec(hint.trim());
  if (!match) return 1500;
  const n = Number(match[1]);
  if (!Number.isFinite(n) || n <= 0) return 1500;
  return /^(ms|毫秒)$/iu.test(match[2] ?? '') ? Math.round(n) : Math.round(n * 1000);
}

function cleanGenericFields(
  libraryKey: LibraryKeyDto,
  sourceFields: Readonly<Record<string, string>>,
): Record<string, unknown> {
  const meta = LIBRARY_BY_KEY.get(libraryKey);
  if (!meta) return {};
  const out: Record<string, unknown> = {};
  for (const field of meta.fields) {
    const raw = sourceFields[field.key]?.trim();
    if (!raw) continue;
    if (field.kind === 'text') {
      out[field.key] = raw;
    } else if (field.kind === 'textList') {
      const items = raw
        .split(/[,，、;\n]+/u)
        .map((part) => part.trim())
        .filter(Boolean)
        .slice(0, 20);
      if (items.length > 0) out[field.key] = items;
    } else if (field.kind === 'parts') {
      if (raw.startsWith('[')) {
        try {
          const parsed = JSON.parse(raw) as unknown;
          if (Array.isArray(parsed)) out[field.key] = parsed.slice(0, 20);
          continue;
        } catch {
          // fall through to line parser
        }
      }
      const items = raw
        .split(/\n+/u)
        .map((line) => line.trim())
        .filter(Boolean)
        .slice(0, 20)
        .map((line) => {
          const [name, ...rest] = line.split(/[:：-]/u);
          return {
            name: (name ?? line).trim().slice(0, 40),
            ...(rest.length ? { note: rest.join('：').trim().slice(0, 200) } : {}),
          };
        })
        .filter((part) => part.name.length > 0);
      if (items.length > 0) out[field.key] = items;
    }
  }
  return out;
}

/**
 * Promote a project-scoped WorkEntry (`数据库 › 作品集`) into the cross-project Global Library
 * (`数据库 › 通用总库`), creating or updating both its catalog entry (`t_database_entry`) and its
 * domain record (`t_action` / `t_expression` / `t_global_scene_template`).
 */
export async function promoteWorkEntryToGlobal({
  entry,
  categoryId,
  mode = 'create',
}: {
  readonly entry: WorkEntryDto;
  readonly categoryId: string | null;
  readonly mode?: 'create' | 'update';
}): Promise<PromoteWorkEntryResult> {
  const api = window.hairuiboAPI;
  const existingEntryId = entry.fields['syncedGlobalEntryId']?.trim() || null;
  const existingRecordId = entry.fields['syncedGlobalRecordId']?.trim() || null;
  const isUpdate = mode === 'update' && existingEntryId !== null;
  const name = entry.name.trim();
  const description = entry.description?.trim() || undefined;
  const triggersTagList = entry.tags.map((tag) => ({ namespace: 'trigger', tag }));

  if (entry.libraryKey === 'ACTION') {
    const beats = parseBeats(entry.fields['beatsJson']);
    const actionMode: 'SINGLE' | 'SEQUENCE' = beats.length > 0 ? 'SEQUENCE' : 'SINGLE';
    const category = entry.categoryPath[0] || '作品动作';
    const bodyRegion = entry.fields['bodyRegion']?.trim() || '全身';
    const promptDescription = entry.fields['promptDescription']?.trim() || description || name;
    const emotionContext =
      entry.fields['emotionContext']?.trim() || entry.fields['triggerContext']?.trim() || undefined;

    if (isUpdate) {
      await api.updateDbEntry({
        id: existingEntryId,
        name,
        ...(description !== undefined ? { description } : {}),
      });
      if (existingRecordId) {
        await api.updateAction({
          id: existingRecordId,
          name,
          ...(description !== undefined ? { description } : {}),
          category,
          bodyRegion,
          mode: actionMode,
          promptDescription,
          ...(emotionContext !== undefined ? { emotionContext } : {}),
        });
      }
      await api.setLibraryEntryCategory({ entryId: existingEntryId, categoryId });
      return { globalEntryId: existingEntryId, globalRecordId: existingRecordId, updated: true };
    }

    const dbEntry = await api.createDbEntry({
      category: 'ACTION',
      name,
      ...(description !== undefined ? { description } : {}),
      sourceIdentity: 'USER_CREATED',
    });
    const action = await api.createAction({
      entryId: dbEntry.id,
      name,
      ...(description !== undefined ? { description } : {}),
      category,
      bodyRegion,
      mode: actionMode,
      promptDescription,
      ...(emotionContext !== undefined ? { emotionContext } : {}),
    });
    if (categoryId !== null) {
      await api.setLibraryEntryCategory({ entryId: dbEntry.id, categoryId });
    }
    if (beats.length > 0) {
      try {
        let cursor = 0;
        const durations = beats.map((b) => parseDurationMs(b.durationHint));
        const total = Math.max(
          durations.reduce((sum, d) => sum + d, 0),
          1000,
        );
        const seq = await api.createActionSequence({
          actionId: action.id,
          duration: total,
          description: promptDescription,
        });
        for (const [index, beat] of beats.entries()) {
          const step = durations[index] ?? 1500;
          await api.createActionPhase({
            sequenceId: seq.id,
            name: beat.title.trim() || `第${index + 1}拍`,
            description: [beat.action.trim(), beat.cameraOrVfx?.trim()]
              .filter(Boolean)
              .join('；'),
            orderIndex: index,
            startTime: cursor,
            endTime: cursor + step,
            phaseType: 'MAIN',
          });
          cursor += step;
        }
      } catch {
        // Optional timeline phase breakdown never blocks core action promotion.
      }
    }
    return { globalEntryId: dbEntry.id, globalRecordId: action.id, updated: false };
  }

  if (entry.libraryKey === 'EXPRESSION') {
    const category = entry.categoryPath[0] || '作品表情';
    const promptDescription = entry.fields['promptDescription']?.trim() || description || name;
    const emotionContext =
      entry.fields['emotionContext']?.trim() || entry.fields['triggerContext']?.trim() || undefined;

    if (isUpdate) {
      await api.updateDbEntry({
        id: existingEntryId,
        name,
        ...(description !== undefined ? { description } : {}),
      });
      if (existingRecordId) {
        await api.updateExpression({
          id: existingRecordId,
          name,
          ...(description !== undefined ? { description } : {}),
          category,
          mode: 'STATIC',
          promptDescription,
          ...(emotionContext !== undefined ? { emotionContext } : {}),
        });
      }
      await api.setLibraryEntryCategory({ entryId: existingEntryId, categoryId });
      return { globalEntryId: existingEntryId, globalRecordId: existingRecordId, updated: true };
    }

    const dbEntry = await api.createDbEntry({
      category: 'EXPRESSION',
      name,
      ...(description !== undefined ? { description } : {}),
      sourceIdentity: 'USER_CREATED',
    });
    const expr = await api.createExpression({
      entryId: dbEntry.id,
      name,
      ...(description !== undefined ? { description } : {}),
      category,
      mode: 'STATIC',
      promptDescription,
      ...(emotionContext !== undefined ? { emotionContext } : {}),
    });
    if (categoryId !== null) {
      await api.setLibraryEntryCategory({ entryId: dbEntry.id, categoryId });
    }
    return { globalEntryId: dbEntry.id, globalRecordId: expr.id, updated: false };
  }

  if (entry.libraryKey === 'SCENE') {
    const locationHint = entry.fields['locationHint']?.trim() || undefined;
    const timeOfDay = entry.fields['timeOfDay']?.trim() || undefined;
    if (isUpdate) {
      await api.updateDbEntry({
        id: existingEntryId,
        name,
        ...(description !== undefined ? { description } : {}),
      });
      if (existingRecordId) {
        await api.updateGlobalSceneTemplate({
          id: existingRecordId,
          name,
          ...(description !== undefined ? { description } : {}),
          ...(locationHint !== undefined ? { locationHint } : {}),
          ...(timeOfDay !== undefined ? { timeOfDay } : {}),
        });
      }
      await api.setLibraryEntryCategory({ entryId: existingEntryId, categoryId });
      return { globalEntryId: existingEntryId, globalRecordId: existingRecordId, updated: true };
    }
    const created = await api.createGlobalSceneTemplate({
      name,
      ...(description !== undefined ? { description } : {}),
      ...(locationHint !== undefined ? { locationHint } : {}),
      ...(timeOfDay !== undefined ? { timeOfDay } : {}),
    });
    const raw = created as unknown as {
      template?: { id: string; entryId?: string | null };
      id?: string;
      entryId?: string | null;
    };
    const tpl = raw.template ?? raw;
    const entryId = tpl.entryId ?? null;
    const recordId = tpl.id ?? null;
    if (entryId && categoryId !== null) {
      await api.setLibraryEntryCategory({ entryId, categoryId });
    }
    return {
      globalEntryId: entryId ?? recordId ?? '',
      globalRecordId: recordId,
      updated: false,
    };
  }

  if (entry.libraryKey === 'DIALOGUE') {
    if (isUpdate) {
      await api.updateDbEntry({
        id: existingEntryId,
        name,
        ...(description !== undefined ? { description } : {}),
      });
      await api.setLibraryEntryCategory({ entryId: existingEntryId, categoryId });
      return { globalEntryId: existingEntryId, globalRecordId: null, updated: true };
    }
    const dbEntry = await api.createDbEntry({
      category: 'DIALOGUE',
      name,
      ...(description !== undefined ? { description } : {}),
      sourceIdentity: 'USER_CREATED',
    });
    if (categoryId !== null) {
      await api.setLibraryEntryCategory({ entryId: dbEntry.id, categoryId });
    }
    return { globalEntryId: dbEntry.id, globalRecordId: null, updated: false };
  }

  // Generic 6 libraries: SHOT, LIGHTING, COSTUME, PROP, SOUND, IDIOM
  const fields = cleanGenericFields(entry.libraryKey, entry.fields);
  if (isUpdate) {
    const updated = await api.updateLibraryEntry({
      entryId: existingEntryId,
      name,
      description: description ?? null,
      fields,
      categoryId,
      ...(triggersTagList.length > 0 ? { tags: triggersTagList } : {}),
    });
    return { globalEntryId: updated.id, globalRecordId: null, updated: true };
  }

  const created = await api.createLibraryEntry({
    libraryKey: entry.libraryKey,
    categoryId,
    name,
    description: description ?? null,
    fields,
    ...(triggersTagList.length > 0 ? { tags: triggersTagList } : {}),
  });
  return { globalEntryId: created.id, globalRecordId: null, updated: false };
}
