import type Database from 'better-sqlite3';
import { AssetReferenceService, AssetRepository } from '@hairuibo/asset-core';
import { CharacterAssetService, CharacterService } from '@hairuibo/character-core';
import { LocationRepository } from '@hairuibo/database';
import { parseSceneOrdinal } from '@hairuibo/prompt-domain';
import { characterLookScenes, collectCharacterBehaviors } from '@hairuibo/shared-types';
import {
  bucketCharacterStateRefsPure,
  isCharacterSheetArtifactName,
  matchSegmentSceneAndPropAssetsPure,
  parseWorkEntryReferenceContext,
  resolveCharacterStateForSegmentPure,
  type CharacterStateMaterialBuckets,
  type ResolvedCharacterStateSelection,
  type SceneMaterialAssetTagItem,
  type SceneMaterialAssetVariant,
  type SceneMaterialLocationItem,
  type SceneMaterialProjectAssetItem,
  type SceneMaterialResearchNoteItem,
  type SceneMaterialWorkEntryItem,
  type SegmentBehaviorCueInput,
  type SegmentSceneAndPropAssetMatch,
  type StateReferenceItem,
} from './segment-material-matching';

export interface ResolveCharacterStateOptions {
  readonly explicitStateId?: string;
  readonly scriptId?: string;
  readonly headingBlockId?: string;
  readonly sceneId?: string;
  readonly segmentText?: string;
  readonly behaviorCues?: readonly SegmentBehaviorCueInput[];
}

export interface SceneMaterialCatalog {
  readonly directSceneAssetIds: readonly string[];
  readonly sceneLocationId?: string;
  readonly sceneContextText: string;
  readonly sceneNumber?: number;
  readonly locations: readonly SceneMaterialLocationItem[];
  readonly workEntries: readonly SceneMaterialWorkEntryItem[];
  readonly researchNotes: readonly SceneMaterialResearchNoteItem[];
  readonly projectAssets: readonly SceneMaterialProjectAssetItem[];
  readonly storyFallbackAssetIds: readonly string[];
}

function safeParseStringArray(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      : [];
  } catch {
    return [];
  }
}

/** Preserves order while deduplicating and filtering to active, non-deleted assets in the project. */
export function filterActiveProjectAssets(
  db: Database.Database,
  projectId: string,
  candidateIds: readonly string[],
): string[] {
  if (candidateIds.length === 0) return [];
  const assets = new AssetRepository(db);
  const seen = new Set<string>();
  const active: string[] = [];
  for (const id of candidateIds) {
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const asset = assets.findByIdAndProject(id, projectId);
    if (asset && asset.lifecycleState === 'ACTIVE' && asset.deletedAt === null) {
      active.push(id);
    }
  }
  return active;
}

function filterActiveImageAssets(
  db: Database.Database,
  projectId: string,
  candidateIds: readonly string[],
): string[] {
  const active = filterActiveProjectAssets(db, projectId, candidateIds);
  if (active.length === 0) return [];
  const assets = new AssetRepository(db);
  return active.filter((id) => assets.findByIdAndProject(id, projectId)?.type === 'IMAGE');
}

/**
 * Resolves the active character look state and any transition states for a scene or specific segment.
 */
export function resolveCharacterStateForSegment(
  db: Database.Database,
  projectId: string,
  characterId: string,
  options: ResolveCharacterStateOptions = {},
): ResolvedCharacterStateSelection {
  const characters = new CharacterService(db);
  const character = characters.getCharacter(projectId, characterId);
  const states = characters.listStates(projectId, characterId);

  let arcPointStateId: string | undefined;
  if (options.sceneId) {
    try {
      const row = db
        .prepare(
          `SELECT character_state_id AS stateId
           FROM t_wd_arc_point
           WHERE project_id = ? AND scene_id = ? AND character_id = ?
             AND character_state_id IS NOT NULL AND status <> 'SUPERSEDED'
           ORDER BY CASE WHEN status = 'CANONICAL' THEN 0 ELSE 1 END, ordinal ASC, updated_at DESC
           LIMIT 1`,
        )
        .get(projectId, options.sceneId, characterId) as { stateId?: string | null } | undefined;
      arcPointStateId = row?.stateId ?? undefined;
    } catch {
      arcPointStateId = undefined;
    }
  }

  const stateBehaviors: SegmentBehaviorCueInput[] = [];
  try {
    for (const behavior of collectCharacterBehaviors(states, character.defaultStateId)) {
      const inferredTarget =
        behavior.targetStateId ??
        (behavior.lookBinding?.mode === 'SPECIFIC' &&
        behavior.lookBinding.stateIds.length === 1 &&
        behavior.lookBinding.stateIds[0] !== character.defaultStateId
          ? behavior.lookBinding.stateIds[0]
          : undefined);
      if (inferredTarget) {
        stateBehaviors.push({
          name: behavior.name,
          triggers: behavior.triggers,
          targetStateId: inferredTarget,
        });
      }
    }
  } catch {
    /* Behavior parsing from metadata is best-effort. */
  }

  const combinedCues = [...(options.behaviorCues ?? []), ...stateBehaviors];
  return resolveCharacterStateForSegmentPure({
    defaultStateId: character.defaultStateId,
    states: states.map((state) => ({
      id: state.id,
      name: state.name,
      linkedScenes: characterLookScenes(state.metadata),
    })),
    segmentText: options.segmentText ?? '',
    ...(options.explicitStateId ? { explicitStateId: options.explicitStateId } : {}),
    ...(options.scriptId ? { scriptId: options.scriptId } : {}),
    ...(options.headingBlockId ? { headingBlockId: options.headingBlockId } : {}),
    ...(arcPointStateId ? { arcPointStateId } : {}),
    ...(combinedCues.length > 0 ? { behaviorCues: combinedCues } : {}),
  });
}

/** Resolves the most appropriate character state ID for the current script scene or explicit override. */
export function resolveCharacterStateForScene(
  db: Database.Database,
  projectId: string,
  characterId: string,
  options: ResolveCharacterStateOptions = {},
): string | undefined {
  return resolveCharacterStateForSegment(db, projectId, characterId, options).stateId;
}

/**
 * Collects MiniMax H3 / ComfyUI visual reference image assets for a character state,
 * prioritizing TURNAROUND while preserving OUTFIT_DETAIL / ACCESSORY (`costumeAssetIds`)
 * and `PROP` (`propAssetIds`) references.
 */
export function resolveCharacterStateMaterials(
  db: Database.Database,
  projectId: string,
  characterId: string,
  stateId?: string,
  extraStateIds: readonly string[] = [],
): CharacterStateMaterialBuckets {
  const characters = new CharacterService(db);
  const character = characters.getCharacter(projectId, characterId);
  const chosenStateId = stateId ?? character.defaultStateId;
  if (!chosenStateId) {
    return {
      turnaroundAssetIds: [],
      primaryAssetIds: [],
      costumeAssetIds: [],
      propAssetIds: [],
      allAssetIds: [],
    };
  }

  const references = new AssetReferenceService(db);
  const charAssets = new CharacterAssetService(db, references);
  const assetsRepo = new AssetRepository(db);

  const isActiveImage = (assetId: string): boolean => {
    const asset = assetsRepo.findByIdAndProject(assetId, projectId);
    return (
      asset !== null &&
      asset.lifecycleState === 'ACTIVE' &&
      asset.deletedAt === null &&
      asset.type === 'IMAGE'
    );
  };

  const stateIds = new Set<string>([
    chosenStateId,
    ...(character.defaultStateId ? [character.defaultStateId] : []),
    ...extraStateIds.filter(Boolean),
  ]);
  const refsByState = new Map<string, readonly StateReferenceItem[]>();
  for (const id of stateIds) {
    const refs = charAssets
      .listStateReferences(projectId, id)
      .references.filter((item) => isActiveImage(item.assetId))
      .map((item) => ({ assetId: item.assetId, role: item.role }));
    refsByState.set(id, refs);
  }

  return bucketCharacterStateRefsPure({
    primaryStateId: chosenStateId,
    defaultStateId: character.defaultStateId,
    extraStateIds,
    refsByState,
  });
}

/** Backwards-compatible wrapper returning all deduplicated active IMAGE refs for a character state. */
export function resolveCharacterStateAssetIds(
  db: Database.Database,
  projectId: string,
  characterId: string,
  stateId?: string,
  extraStateIds: readonly string[] = [],
): string[] {
  return [...resolveCharacterStateMaterials(db, projectId, characterId, stateId, extraStateIds).allAssetIds];
}

/**
 * Preloads scene, location, work library entries, research notes, and untyped project IMAGE assets
 * once per scene so every segment can match scenes and props without N+1 queries.
 */
export function loadSceneMaterialCatalog(
  db: Database.Database,
  projectId: string,
  workId: string,
  actOrEpisodeId: string,
): SceneMaterialCatalog {
  const references = new AssetReferenceService(db);

  let sceneLocationId: string | undefined;
  let sceneContextText = '';
  let sceneNumber: number | undefined;
  try {
    const row = db
      .prepare(
        `SELECT title, location, summary, location_id AS locationId
         FROM t_story_scene
         WHERE id = ? AND project_id = ? AND deleted_at IS NULL
         LIMIT 1`,
      )
      .get(actOrEpisodeId, projectId) as
      | {
          title: string | null;
          location: string | null;
          summary: string | null;
          locationId: string | null;
        }
      | undefined;
    if (row) {
      sceneLocationId = row.locationId ?? undefined;
      sceneContextText = [row.title, row.location].filter(Boolean).join('\n');
      const parsedNumber = parseSceneOrdinal(row.title ?? '');
      if (parsedNumber !== null) sceneNumber = parsedNumber;
    }
  } catch {
    sceneLocationId = undefined;
  }

  const directSceneAssetIds = filterActiveImageAssets(
    db,
    projectId,
    references.list(projectId, undefined, 'SCENE', actOrEpisodeId).references.map((r) => r.assetId),
  );

  const storyFallbackAssetIds = filterActiveImageAssets(
    db,
    projectId,
    references
      .list(projectId, undefined, 'STORY', workId)
      .references.filter((ref) => ref.role !== 'POSTER')
      .map((ref) => ref.assetId),
  );

  const locations: SceneMaterialLocationItem[] = [];
  try {
    const locationRows = new LocationRepository(db).findByProjectId(projectId, {
      includeArchived: false,
      limit: 500,
    }).records;
    for (const loc of locationRows) {
      const candidateIds = [
        ...(loc.coverAssetRef?.assetId ? [loc.coverAssetRef.assetId] : []),
        ...references.list(projectId, undefined, 'LOCATION', loc.id).references.map((r) => r.assetId),
      ];
      locations.push({
        id: loc.id,
        name: loc.name,
        assetIds: filterActiveImageAssets(db, projectId, candidateIds),
      });
    }
  } catch {
    /* Optional location catalog. */
  }

  const workEntries: SceneMaterialWorkEntryItem[] = [];
  try {
    const rows = db
      .prepare(
        `SELECT id, library_key AS libraryKey, name, description, tags_json AS tagsJson
         FROM t_work_entry
         WHERE project_id = ? AND (work_id = ? OR work_id IS NULL)
           AND library_key IN ('SCENE', 'PROP', 'COSTUME')
         ORDER BY updated_at DESC`,
      )
      .all(projectId, workId) as {
      id: string;
      libraryKey: string;
      name: string;
      description: string | null;
      tagsJson: string | null;
    }[];
    const assetsRepo = new AssetRepository(db);
    for (const row of rows) {
      const refs = references
        .list(projectId, undefined, 'WORK_ENTRY', row.id)
        .references.slice()
        .sort((a, b) => {
          if (a.role === 'COVER' && b.role !== 'COVER') return -1;
          if (b.role === 'COVER' && a.role !== 'COVER') return 1;
          return 0;
        });
      const entryAssetIds = filterActiveImageAssets(
        db,
        projectId,
        refs.map((ref) => ref.assetId),
      );
      const activeIdSet = new Set(entryAssetIds);
      const seenVariantAssets = new Set<string>();
      const variants: SceneMaterialAssetVariant[] = [];
      for (const ref of refs) {
        if (!activeIdSet.has(ref.assetId) || seenVariantAssets.has(ref.assetId)) continue;
        seenVariantAssets.add(ref.assetId);
        const asset = assetsRepo.findByIdAndProject(ref.assetId, projectId);
        const parsedCtx = parseWorkEntryReferenceContext(ref.context);
        const assetDesc = asset?.description?.trim();
        const note = parsedCtx.note ?? (assetDesc ? assetDesc : undefined);
        variants.push({
          assetId: ref.assetId,
          role: ref.role,
          assetName: asset?.name ?? '',
          ...(parsedCtx.stage ? { stage: parsedCtx.stage } : {}),
          ...(parsedCtx.scenes?.length ? { scenes: parsedCtx.scenes } : {}),
          ...(note ? { note } : {}),
        });
      }
      workEntries.push({
        id: row.id,
        libraryKey: row.libraryKey,
        name: row.name,
        description: row.description,
        tags: safeParseStringArray(row.tagsJson),
        assetIds: entryAssetIds,
        ...(variants.length > 0 ? { variants } : {}),
      });
    }
  } catch {
    /* Optional work library catalog. */
  }

  const researchNotes: SceneMaterialResearchNoteItem[] = [];
  try {
    const rows = db
      .prepare(
        `SELECT id, COALESCE(title, '') AS title
         FROM t_wd_note
         WHERE project_id = ? AND (story_id = ? OR story_id IS NULL) AND kind = 'RESEARCH'
         ORDER BY updated_at DESC`,
      )
      .all(projectId, workId) as { id: string; title: string }[];
    for (const row of rows) {
      const noteAssetIds = filterActiveImageAssets(
        db,
        projectId,
        references.list(projectId, undefined, 'STORY_NOTE', row.id).references.map((r) => r.assetId),
      );
      if (noteAssetIds.length > 0 && row.title.trim()) {
        researchNotes.push({ title: row.title, assetIds: noteAssetIds });
      }
    }
  } catch {
    /* Optional research note catalog. */
  }

  const projectAssets: SceneMaterialProjectAssetItem[] = [];
  try {
    const excludedIds = new Set<string>(
      (
        db
          .prepare(
            `SELECT DISTINCT asset_id AS assetId
             FROM t_asset_reference
             WHERE project_id = ?
               AND (target_type = 'CHARACTER_STATE' OR (target_type = 'STORY' AND role = 'POSTER'))`,
          )
          .all(projectId) as { assetId: string }[]
      ).map((row) => row.assetId),
    );

    const tagsByAsset = new Map<string, SceneMaterialAssetTagItem[]>();
    try {
      const tagRows = db
        .prepare(
          `SELECT t.asset_id AS assetId, t.namespace AS namespace, t.name AS name
           FROM t_asset_tag t
           INNER JOIN t_asset a ON a.id = t.asset_id
           WHERE a.project_id = ? AND a.type = 'IMAGE'`,
        )
        .all(projectId) as { assetId: string; namespace: string; name: string }[];
      for (const row of tagRows) {
        const list = tagsByAsset.get(row.assetId) ?? [];
        list.push({ namespace: row.namespace, name: row.name });
        tagsByAsset.set(row.assetId, list);
      }
    } catch {
      /* Optional asset tag index. */
    }

    const assetRows = db
      .prepare(
        `SELECT id, name, description
         FROM t_asset
         WHERE project_id = ? AND type = 'IMAGE' AND lifecycle_state = 'ACTIVE' AND deleted_at IS NULL
         ORDER BY updated_at DESC
         LIMIT 5000`,
      )
      .all(projectId) as { id: string; name: string; description: string | null }[];
    for (const row of assetRows) {
      if (excludedIds.has(row.id) || isCharacterSheetArtifactName(row.name)) continue;
      projectAssets.push({
        id: row.id,
        name: row.name,
        description: row.description,
        tags: tagsByAsset.get(row.id) ?? [],
      });
    }
  } catch {
    /* Optional untyped asset catalog. */
  }

  return {
    directSceneAssetIds,
    ...(sceneLocationId ? { sceneLocationId } : {}),
    sceneContextText,
    ...(sceneNumber !== undefined ? { sceneNumber } : {}),
    locations,
    workEntries,
    researchNotes,
    projectAssets,
    storyFallbackAssetIds,
  };
}

/** Matches scene/location and prop/costume visual assets for a specific segment. */
export function resolveSegmentSceneAndPropAssets(
  catalog: SceneMaterialCatalog,
  segmentText: string,
  extraSceneText?: string,
  planned?: {
    readonly scenes?: readonly string[];
    readonly props?: readonly string[];
  },
): SegmentSceneAndPropAssetMatch {
  const combinedSceneContext = [catalog.sceneContextText, extraSceneText].filter(Boolean).join('\n');
  const effectiveSceneNumber = catalog.sceneNumber ?? parseSceneOrdinal(combinedSceneContext);
  return matchSegmentSceneAndPropAssetsPure({
    segmentText,
    ...(combinedSceneContext ? { sceneContextText: combinedSceneContext } : {}),
    ...(effectiveSceneNumber !== null && effectiveSceneNumber !== undefined
      ? { sceneNumber: effectiveSceneNumber }
      : {}),
    directSceneAssetIds: catalog.directSceneAssetIds,
    ...(catalog.sceneLocationId ? { sceneLocationId: catalog.sceneLocationId } : {}),
    locations: catalog.locations,
    workEntries: catalog.workEntries,
    researchNotes: catalog.researchNotes,
    projectAssets: catalog.projectAssets,
    storyFallbackAssetIds: catalog.storyFallbackAssetIds,
    ...(planned?.scenes !== undefined ? { plannedScenes: planned.scenes } : {}),
    ...(planned?.props !== undefined ? { plannedProps: planned.props } : {}),
  });
}

/** Lists all active IMAGE asset IDs attached to any state of a character. */
export function listCharacterStateAssetIds(
  db: Database.Database,
  projectId: string,
  characterId: string,
): Set<string> {
  const out = new Set<string>();
  try {
    const states = new CharacterService(db).listStates(projectId, characterId);
    const references = new AssetReferenceService(db);
    const charAssets = new CharacterAssetService(db, references);
    const candidateIds: string[] = [];
    for (const state of states) {
      for (const ref of charAssets.listStateReferences(projectId, state.id).references) {
        candidateIds.push(ref.assetId);
      }
    }
    for (const activeId of filterActiveImageAssets(db, projectId, candidateIds)) {
      out.add(activeId);
    }
  } catch {
    /* Optional cleanup helper: missing character yields empty set. */
  }
  return out;
}

/**
 * Lists active IMAGE asset IDs referenced exclusively as non-TURNAROUND character assets
 * across the project (e.g., FACE_CLOSEUP, PORTRAIT, AVATAR, OUTFIT_DETAIL, ACCESSORY, PROP)
 * as well as unreferenced detached character-sheet/crop artifacts (`· sheet`, `· closeup`, `· front`, `· side`, `· back`),
 * so segment materials stay limited to clean active TURNAROUND sheets.
 */
export function listNonTurnaroundCharacterAssetIds(
  db: Database.Database,
  projectId: string,
): Set<string> {
  const protectedIds = new Set<string>();
  const nonTurnaroundCandidates: string[] = [];
  try {
    const rows = db
      .prepare(
        `SELECT asset_id AS assetId, target_type AS targetType, role
         FROM t_asset_reference
         WHERE project_id = ?`,
      )
      .all(projectId) as { assetId: string; targetType: string; role: string }[];
    for (const row of rows) {
      if (
        (row.targetType === 'CHARACTER_STATE' && row.role === 'TURNAROUND') ||
        row.targetType === 'WORK_ENTRY' ||
        row.targetType === 'LOCATION' ||
        row.targetType === 'SCENE' ||
        row.targetType === 'STORY_NOTE'
      ) {
        protectedIds.add(row.assetId);
      } else if (row.targetType === 'CHARACTER_STATE') {
        nonTurnaroundCandidates.push(row.assetId);
      }
    }
    const imageRows = db
      .prepare(
        `SELECT id, name
         FROM t_asset
         WHERE project_id = ? AND type = 'IMAGE' AND lifecycle_state = 'ACTIVE' AND deleted_at IS NULL`,
      )
      .all(projectId) as { id: string; name: string }[];
    for (const row of imageRows) {
      if (!protectedIds.has(row.id) && isCharacterSheetArtifactName(row.name)) {
        nonTurnaroundCandidates.push(row.id);
      }
    }
  } catch {
    /* Optional cleanup helper. */
  }
  const out = new Set<string>();
  for (const id of filterActiveImageAssets(db, projectId, nonTurnaroundCandidates)) {
    if (!protectedIds.has(id)) out.add(id);
  }
  return out;
}

/** Collects active image references linked directly to the target scene, location, or story (excluding posters unless needed). */
export function resolveSceneFallbackAssetIds(
  db: Database.Database,
  projectId: string,
  workId: string,
  actOrEpisodeId: string,
): string[] {
  const catalog = loadSceneMaterialCatalog(db, projectId, workId, actOrEpisodeId);
  return [...resolveSegmentSceneAndPropAssets(catalog, '').sceneAssetIds];
}
