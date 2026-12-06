import type Database from 'better-sqlite3';
import { AssetReferenceService } from '@hairuibo/asset-core';
import { CharacterAssetService, CharacterService, CharacterStateRepository } from '@hairuibo/character-core';
import { normalizeWorkName } from '@hairuibo/portfolio-production';
import {
  characterBehaviors, characterLookScenes, withCharacterBehaviors, withCharacterLookScenes,
  type CharacterBehavior, type CharacterState,
} from '@hairuibo/shared-types';
import { StoryCastService, type CastFields } from '@hairuibo/story-engine';
import { copyCharacterTimeline, portableCharacterStateMetadata } from './character-ip-transfer';

function metadata(value: string | null | undefined): Record<string, unknown> {
  try {
    const parsed: unknown = value ? JSON.parse(value) : {};
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
  } catch { return {}; }
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function origins(state: CharacterState): string[] {
  const ids = metadata(state.metadata)['seriesSourceCharacterIds'];
  return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : [];
}

function safeLookScenes(raw: string | null) {
  try { return characterLookScenes(raw); } catch { return []; }
}

function safeBehaviors(raw: string | null): CharacterBehavior[] {
  try { return characterBehaviors(raw); } catch { return []; }
}

function hasStrings(value: unknown): boolean {
  return Array.isArray(value) && value.some((item) => typeof item === 'string' && item.length > 0);
}

function ownedLookRefs(state: CharacterState, sceneIds: ReadonlySet<string>): string[] {
  const look = record(metadata(state.metadata)['geminiExchangeLook']);
  const refs = [
    ...(Array.isArray(look['boundSceneRefs']) ? look['boundSceneRefs'] : []),
    ...(Array.isArray(look['pendingSceneRefs']) ? look['pendingSceneRefs'] : []),
  ];
  return refs.filter((id): id is string => typeof id === 'string' && sceneIds.has(id));
}

const workScenes = `SELECT s.id FROM t_story_scene s
  JOIN t_story_sequence q ON s.sequence_id=q.id JOIN t_story_act a ON q.act_id=a.id
  WHERE a.story_id=? AND a.project_id=?`;
const workScripts = `SELECT id FROM t_script_document WHERE story_id=? AND project_id=? AND status='ACTIVE'`;

export function localCastCollection(db: Database.Database, projectId: string, storyId: string, sourceId: string): string | null {
  const work = db.prepare(`SELECT l.collection_id FROM t_work_link l
    JOIN t_character c ON c.id=? AND c.project_id=l.project_id
    WHERE l.project_id=? AND l.story_id=? AND l.collection_id IS NOT NULL AND c.collection_id<>l.collection_id`)
    .get(sourceId, projectId, storyId) as { collection_id: string } | undefined;
  if (!work) return null;
  const characters = new CharacterService(db);
  const source = characters.getCharacter(projectId, sourceId);
  const previous = characters.getCollection(projectId, source.collectionId);
  const destination = characters.getCollection(projectId, work.collection_id);
  return previous.platform === destination.platform ? work.collection_id : null;
}

/** Promote an existing cast membership or cast a new local copy, in the caller's transaction. */
export function castWorkLocalCharacter(
  db: Database.Database, projectId: string, storyId: string, collectionId: string, sourceId: string, fields: CastFields = {},
): { characterId: string; changed: boolean } {
  return db.transaction(() => {
    const characters = new CharacterService(db);
    const cast = new StoryCastService(db);
    const source = characters.getCharacter(projectId, sourceId);
    const members = cast.list(projectId, storyId);
    const oldMember = members.find(({ characterId }) => characterId === sourceId);
    if (source.collectionId === collectionId) {
      if (!oldMember) cast.add(projectId, storyId, sourceId, fields);
      const edited = Boolean(oldMember && Object.entries(fields).some(([key, value]) => oldMember[key as keyof CastFields] !== value));
      if (oldMember && edited) cast.update(projectId, oldMember.id, fields);
      return { characterId: sourceId, changed: !oldMember || edited };
    }

    const candidates = characters.listCharacters(projectId, { collectionId, archiveFilter: 'ACTIVE' });
    const reused = candidates.find((actor) => origins(characters.getState(projectId, actor.defaultStateId)).includes(sourceId));
    const sameName = candidates.filter(({ name }) => normalizeWorkName(name) === normalizeWorkName(source.name));
    const existing = reused ?? (sameName.length === 1 ? sameName[0] : undefined);
    const stateRepository = new CharacterStateRepository(db);
    const sourceStates = characters.listStates(projectId, sourceId);
    const sceneIds = new Set((db.prepare(workScenes).all(storyId, projectId) as { id: string }[]).map(({ id }) => id));
    const scriptIds = new Set((db.prepare(workScripts).all(storyId, projectId) as { id: string }[]).map(({ id }) => id));
    const headings = new Set((db.prepare(`SELECT b.id FROM t_script_block b
      WHERE b.type='SCENE_HEADING' AND b.document_id IN (${workScripts})`).all(storyId, projectId) as { id: string }[]).map(({ id }) => id));
    const scopes = (state: CharacterState) => safeLookScenes(state.metadata)
      .filter(({ scriptId, headingBlockId }) => scriptIds.has(scriptId) && headings.has(headingBlockId));
    const belongsToWork = (state: CharacterState) => scopes(state).length > 0 || ownedLookRefs(state, sceneIds).length > 0;
    const idMap = new Map<string, string>();
    const fresh = new Set<string>();
    let createdNew = false;
    let actor = existing;
    if (!actor) {
      const created = characters.createCharacter({
        projectId,
        collectionId,
        name: source.name,
        ...(source.aliases !== null ? { aliases: source.aliases } : {}),
        ...(source.roleLabel !== null ? { roleLabel: source.roleLabel } : {}),
      });
      const defaultSource = sourceStates.find(({ id }) => id === source.defaultStateId) ?? sourceStates[0]!;
      const copiedDefault = stateRepository.copyFromState(
        defaultSource.id, created.character.id, `__copy_default_${created.defaultState.id}`, projectId,
      );
      characters.setDefaultState(projectId, created.character.id, copiedDefault.id);
      characters.deleteState(projectId, created.defaultState.id);
      characters.updateState(projectId, copiedDefault.id, { name: defaultSource.name });
      idMap.set(defaultSource.id, copiedDefault.id);
      fresh.add(copiedDefault.id);
      for (const state of sourceStates) {
        if (state.id === defaultSource.id || !belongsToWork(state)) continue;
        const copiedState = stateRepository.copyFromState(state.id, created.character.id, state.name, projectId);
        idMap.set(state.id, copiedState.id);
        fresh.add(copiedState.id);
      }
      actor = characters.getCharacter(projectId, created.character.id);
      createdNew = true;
    } else {
      const existingStates = characters.listStates(projectId, actor.id);
      idMap.set(source.defaultStateId, actor.defaultStateId);
      for (const state of sourceStates) {
        if (state.id === source.defaultStateId) continue;
        const target = existingStates.find(({ name }) => name === state.name);
        if (target) idMap.set(state.id, target.id);
        else if (belongsToWork(state)) {
          const made = stateRepository.copyFromState(state.id, actor.id, state.name, projectId);
          idMap.set(state.id, made.id);
          fresh.add(made.id);
        }
      }
    }
    const sourceScope = { projectId };
    const timelineMap = createdNew ? copyCharacterTimeline(sourceScope, sourceScope, characters, characters, sourceId, actor.id, idMap)
      : new Map<string, string>();
    const assets = new CharacterAssetService(db, new AssetReferenceService(db));
    const isAssetAvailable = db.prepare('SELECT 1 FROM t_asset WHERE id=? AND project_id=? AND deleted_at IS NULL');
    const targets = characters.listStates(projectId, actor.id);
    const originatedHere = targets.some((state) => state.id === actor.defaultStateId && origins(state).includes(sourceId));
    const usedHeadings = new Set(targets.flatMap((state) => scopes(state).map(({ headingBlockId }) => headingBlockId)));
    for (const sourceState of sourceStates) {
      const target = targets.find(({ id }) => id === idMap.get(sourceState.id));
      if (!target) continue;
      const localScenes = scopes(sourceState).filter(({ headingBlockId }) => !usedHeadings.has(headingBlockId));
      for (const { headingBlockId } of localScenes) usedHeadings.add(headingBlockId);
      let next = target.metadata;
      if (fresh.has(target.id)) {
        const referenceMap = new Map<string, string>();
        const assetMap = new Map<string, string>();
        for (const ref of assets.listStateReferences(projectId, sourceState.id).references) {
          if (!isAssetAvailable.get(ref.assetId, projectId)) continue;
          // The project's media is reused by value; each state owns its own attachment.
          const { workEntryId: _workEntryId, ...context } = metadata(ref.context);
          const attached = assets.bindAssetToState(projectId, ref.assetId, target.id, ref.role,
            { ...context, characterId: actor.id, stateId: target.id });
          referenceMap.set(ref.referenceId, attached.referenceId);
          assetMap.set(ref.assetId, ref.assetId);
        }
        for (const behavior of safeBehaviors(sourceState.metadata)) {
          for (const assetId of behavior.referenceAssetIds ?? [])
            if (isAssetAvailable.get(assetId, projectId)) assetMap.set(assetId, assetId);
        }
        const cleaned = metadata(portableCharacterStateMetadata(sourceState, 'full_copy', idMap, timelineMap, assetMap, referenceMap));
        delete cleaned['seriesSourceCharacterIds'];
        delete cleaned['seriesUnboundLooksPruned'];
        next = JSON.stringify(cleaned);
      }
      const sourceLook = metadata(sourceState.metadata)['geminiExchangeLook'];
      if (sourceLook && typeof sourceLook === 'object') {
        const look = sourceLook as { boundSceneRefs?: unknown; pendingSceneRefs?: unknown };
        const ownedRefs = (value: unknown) =>
          Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string' && sceneIds.has(id)) : [];
        if (fresh.has(target.id) || ownedRefs(look.boundSceneRefs).length > 0) next = JSON.stringify({
          ...metadata(next), geminiExchangeLook: {
            ...(fresh.has(target.id) ? look : metadata(next)['geminiExchangeLook'] as object | undefined),
            boundSceneRefs: [...new Set([...ownedRefs(look.boundSceneRefs),
              ...ownedRefs((metadata(next)['geminiExchangeLook'] as typeof look | undefined)?.boundSceneRefs)])],
            pendingSceneRefs: ownedRefs(look.pendingSceneRefs),
          },
        });
      }
      if (localScenes.length) next = withCharacterLookScenes(next, [...scopes(target), ...localScenes]);
      if (target.id === actor.defaultStateId) {
        const currentMeta = metadata(next);
        const currentOrigins = Array.isArray(currentMeta['seriesSourceCharacterIds'])
          ? currentMeta['seriesSourceCharacterIds'].filter((id): id is string => typeof id === 'string') : [];
        if (!currentOrigins.includes(sourceId) || currentMeta['seriesUnboundLooksPruned'] !== true) {
          next = JSON.stringify({
            ...currentMeta,
            seriesSourceCharacterIds: currentOrigins.includes(sourceId) ? currentOrigins : [...currentOrigins, sourceId],
            seriesUnboundLooksPruned: true,
          });
        }
      }
      if (next !== target.metadata) characters.updateState(projectId, target.id, { metadata: next });
    }
    const localMember = members.find(({ characterId }) => characterId === actor.id);
    const merged: CastFields = {
      positioning: fields.positioning === undefined ? localMember?.positioning ?? oldMember?.positioning ?? null : fields.positioning,
      goal: fields.goal === undefined ? localMember?.goal ?? oldMember?.goal ?? null : fields.goal,
    };
    const changedFields = !localMember || localMember.positioning !== merged.positioning || localMember.goal !== merged.goal;
    if (localMember) {
      if (oldMember) cast.remove(projectId, oldMember.id);
      if (changedFields) cast.update(projectId, localMember.id, merged);
    } else if (oldMember) {
      db.prepare('UPDATE t_cast_member SET character_id=? WHERE id=?').run(actor.id, oldMember.id);
      cast.update(projectId, oldMember.id, merged);
    } else {
      cast.add(projectId, storyId, actor.id, merged);
    }
    db.prepare(`UPDATE t_scene_character_reference AS local
      SET deleted_at=NULL, role=COALESCE(local.role, old.role), note=COALESCE(local.note, old.note)
      FROM t_scene_character_reference AS old
      WHERE local.character_id=? AND old.character_id=? AND local.project_id=? AND old.project_id=local.project_id
        AND local.scene_id=old.scene_id AND old.deleted_at IS NULL AND local.scene_id IN (${workScenes})`)
      .run(actor.id, sourceId, projectId, storyId, projectId);
    db.prepare(`UPDATE OR IGNORE t_scene_character_reference SET character_id=?
      WHERE character_id=? AND project_id=? AND scene_id IN (${workScenes})`).run(actor.id, sourceId, projectId, storyId, projectId);
    db.prepare(`UPDATE t_scene_character_reference SET deleted_at=COALESCE(deleted_at, datetime('now'))
      WHERE character_id=? AND project_id=? AND scene_id IN (${workScenes})`).run(sourceId, projectId, storyId, projectId);
    db.prepare(`UPDATE t_script_reference SET entity_id=? WHERE entity_type='CHARACTER' AND entity_id=?
      AND document_id IN (${workScripts})`).run(actor.id, sourceId, storyId, projectId);
    return { characterId: actor.id, changed: Boolean(createdNew || oldMember || changedFields || !originatedHere) };
  }).immediate();
}

function rebindBehaviorsFromRemovedStates(
  behaviors: readonly CharacterBehavior[],
  removedIds: ReadonlySet<string>,
  fallbackStateId: string,
): { changed: boolean; items: CharacterBehavior[] } {
  let changed = false;
  const items = behaviors.map((item): CharacterBehavior => {
    let next = item;
    if (item.targetStateId && removedIds.has(item.targetStateId)) {
      changed = true;
      next = { ...next, targetStateId: null };
    }
    const binding = item.lookBinding;
    if (binding?.mode === 'SPECIFIC' && binding.stateIds.some((id) => removedIds.has(id))) {
      changed = true;
      const kept = binding.stateIds.filter((id) => !removedIds.has(id));
      next = { ...next, lookBinding: { mode: 'SPECIFIC', stateIds: kept.length ? kept : [fallbackStateId] } };
    } else if (binding?.mode === 'FROM_TIMELINE' && binding.fromStateId && removedIds.has(binding.fromStateId)) {
      changed = true;
      if (binding.fromTimelineEventId) {
        const { fromStateId: _removed, ...rest } = binding;
        next = { ...next, lookBinding: rest };
      } else {
        next = { ...next, lookBinding: { mode: 'SPECIFIC', stateIds: [fallbackStateId] } };
      }
    }
    return next;
  });
  return { changed, items };
}

/** One-time safe cleanup of previously cloned unbound, assetless sub-states on series sequel characters. */
export function pruneUnboundCopiedSeriesLooks(db: Database.Database, projectId: string, collectionId?: string): number {
  if (db.readonly) return 0;
  const rows = db.prepare(`SELECT c.id, c.default_state_id, ds.metadata
    FROM t_character c JOIN t_character_state ds ON ds.id = c.default_state_id
    WHERE c.project_id = ? AND c.archive_status = 'ACTIVE' AND c.archived_at IS NULL
      AND (? IS NULL OR c.collection_id = ?) AND ds.metadata LIKE '%seriesSourceCharacterIds%'`)
    .all(projectId, collectionId ?? null, collectionId ?? null) as {
      id: string; default_state_id: string; metadata: string | null;
    }[];
  const candidates = rows.filter((row) => {
    const meta = metadata(row.metadata);
    const src = meta['seriesSourceCharacterIds'];
    return Array.isArray(src) && src.some((id) => typeof id === 'string') && meta['seriesUnboundLooksPruned'] !== true;
  });
  if (!candidates.length) return 0;

  return db.transaction(() => {
    const characters = new CharacterService(db);
    const hasAssetRef = db.prepare('SELECT 1 FROM t_asset_reference WHERE target_id=? LIMIT 1');
    let pruned = 0;
    for (const candidate of candidates) {
      const meta = metadata(candidate.metadata);
      const sourceIds = (meta['seriesSourceCharacterIds'] as unknown[])
        .filter((id): id is string => typeof id === 'string');
      const sourceStateNames = new Set<string>();
      for (const srcId of sourceIds) {
        try {
          for (const s of characters.listStates(projectId, srcId)) sourceStateNames.add(s.name);
        } catch { /* Source character may have been removed separately. */ }
      }
      const states = characters.listStates(projectId, candidate.id);
      const removedIds = new Set<string>();
      for (const state of states) {
        if (state.id === candidate.default_state_id) continue;
        const sm = metadata(state.metadata);
        const exchangeLook = record(sm['geminiExchangeLook']);
        if (safeLookScenes(state.metadata).length > 0) continue;
        if (hasStrings(exchangeLook['boundSceneRefs']) || hasStrings(exchangeLook['pendingSceneRefs'])) continue;
        if (sm['lookReuseOrigin']) continue;
        if (hasAssetRef.get(state.id)) continue;
        if (!sourceStateNames.has(state.name)) continue;
        removedIds.add(state.id);
      }
      if (removedIds.size > 0) {
        const placeholders = [...removedIds].map(() => '?').join(',');
        db.prepare(`UPDATE t_character_timeline_event_participant SET resulting_state_id=NULL
          WHERE character_id=? AND resulting_state_id IN (${placeholders})`).run(candidate.id, ...removedIds);
        for (const state of states) {
          if (removedIds.has(state.id)) continue;
          const existingBehaviors = safeBehaviors(state.metadata);
          if (!existingBehaviors.length) continue;
          const rebound = rebindBehaviorsFromRemovedStates(existingBehaviors, removedIds, candidate.default_state_id);
          if (rebound.changed) {
            characters.updateState(projectId, state.id, { metadata: withCharacterBehaviors(state.metadata, rebound.items) });
          }
        }
        for (const removedId of removedIds) {
          characters.deleteState(projectId, removedId);
        }
        pruned += removedIds.size;
      }
      const latestDefault = characters.getState(projectId, candidate.default_state_id);
      characters.updateState(projectId, candidate.default_state_id, {
        metadata: JSON.stringify({ ...metadata(latestDefault.metadata), seriesUnboundLooksPruned: true }),
      });
    }
    return pruned;
  }).immediate();
}

/** Upgrade previously shared cast rows, including works whose titles changed after linking. */
export function localizeLegacyWorkCast(db: Database.Database, projectId: string, collectionId?: string): void {
  if (db.readonly) return;
  const rows = db.prepare(`SELECT l.story_id, l.collection_id, m.character_id
    FROM t_cast_member m JOIN t_work_link l ON l.story_id=m.story_id AND l.project_id=m.project_id
    JOIN t_story s ON s.id=l.story_id AND s.project_id=l.project_id AND s.deleted_at IS NULL
    JOIN t_character c ON c.id=m.character_id AND c.project_id=m.project_id
    WHERE m.project_id=? AND l.collection_id IS NOT NULL AND c.collection_id<>l.collection_id
      AND (? IS NULL OR l.collection_id=?) ORDER BY l.story_id, m.created_at, m.id`)
    .all(projectId, collectionId ?? null, collectionId ?? null) as { story_id: string; collection_id: string; character_id: string }[];
  if (rows.length) {
    db.transaction(() => {
      for (const row of rows) {
        if (localCastCollection(db, projectId, row.story_id, row.character_id))
          castWorkLocalCharacter(db, projectId, row.story_id, row.collection_id, row.character_id);
      }
    }).immediate();
  }
  pruneUnboundCopiedSeriesLooks(db, projectId, collectionId);
}
