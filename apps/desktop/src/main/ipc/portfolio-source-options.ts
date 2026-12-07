import { LocationRepository, type DatabaseClient } from '@hairuibo/database';
import { ScriptService } from '@hairuibo/screenplay-engine';
import { parseSceneOrdinal, promptScriptScenes } from '@hairuibo/prompt-domain';
import { CharacterService } from '@hairuibo/character-core';
import { AssetRepository } from '@hairuibo/asset-core';
import { readCharacterVoiceIdentity } from '../voice-engine/types';
import type { PortfolioProductionState } from '@hairuibo/portfolio-domain';
import type {
  PortfolioAssetCategoryKind,
  PortfolioAssetMeta,
  PortfolioSources,
} from '@hairuibo/ipc-contracts';
import {
  deriveWorkEntryVariantLabel,
  isCharacterSheetArtifactName,
  parseWorkEntryReferenceContext,
} from '@hairuibo/portfolio-production';
import { PromptWorkspaceRepository } from '@hairuibo/prompt-workspace';

const CHAR_ROLE_LABELS: Readonly<Record<string, string>> = {
  TURNAROUND: '四视图',
  FACE_CLOSEUP: '面部特写',
  FULL_BODY: '全身图',
  HALF_BODY: '半身图',
  PORTRAIT: '立绘',
  SIDE_VIEW: '侧面图',
  BACK_VIEW: '背面图',
  OUTFIT_DETAIL: '服装细节',
  ACCESSORY: '配饰',
  PROP: '角色道具',
  EXPRESSION_SHEET: '表情表',
  BACKGROUND: '背景',
  AVATAR: '头像',
};

export async function readPortfolioSources(
  db: ReturnType<DatabaseClient['getDb']>,
  state: PortfolioProductionState,
): Promise<PortfolioSources> {
  const scripts = new ScriptService(db),
    characters = new CharacterService(db),
    assetsRepo = new AssetRepository(db);

  const estimatedBySceneId = new Map<string, number>();
  const estimatedByWorkAndOrd = new Map<string, number>();
  for (const work of state.works) {
    try {
      const docs = scripts
        .listDocumentsByStory(state.projectId, work.id)
        .filter((doc) => doc.status === 'ACTIVE')
        .sort((a, b) => (a.documentType === 'MAIN' ? -1 : b.documentType === 'MAIN' ? 1 : 0));
      const primary = docs[0];
      if (!primary) continue;
      const { blocks } = scripts.getDocumentWithBlocks(primary.id, state.projectId);
      for (const parsed of promptScriptScenes(blocks)) {
        if (parsed.estimatedDurationSeconds === null) continue;
        if (parsed.sceneId)
          estimatedBySceneId.set(parsed.sceneId, parsed.estimatedDurationSeconds);
        if (parsed.sceneNumber !== null && !estimatedByWorkAndOrd.has(`${work.id}:${parsed.sceneNumber}`))
          estimatedByWorkAndOrd.set(
            `${work.id}:${parsed.sceneNumber}`,
            parsed.estimatedDurationSeconds,
          );
      }
    } catch {
      /* Missing/empty script for work leaves estimatedDurationSeconds null. */
    }
  }

  const assetRecords = [...assetsRepo.list(state.projectId, { lifecycleState: 'ACTIVE' }, 1000).records];
  const loadedAssetIds = new Set(assetRecords.map((item) => item.id));
  const referencedAssetIds = new Set<string>();
  for (const segment of state.segments) {
    for (const id of segment.linkedAssetIds ?? []) referencedAssetIds.add(id);
  }
  for (const binding of state.characterBindings) {
    for (const id of binding.selectedAssetIds) referencedAssetIds.add(id);
    for (const id of binding.costumeAssetIds ?? []) referencedAssetIds.add(id);
    for (const id of binding.propAssetIds ?? []) referencedAssetIds.add(id);
  }
  for (const shot of state.shots) {
    for (const id of shot.linkedAssetIds) referencedAssetIds.add(id);
  }

  const assetMeta: Record<string, PortfolioAssetMeta> = {};
  const setMeta = (assetId: string, nextMeta: PortfolioAssetMeta, overwrite = false): void => {
    if (!assetId) return;
    if (!overwrite && assetMeta[assetId]) return;
    assetMeta[assetId] = nextMeta;
  };

  type BulkRefRow = { assetId: string; targetType: string; targetId: string; role: string };
  const charStateRefsById = new Map<string, BulkRefRow[]>();
  const locationRefsById = new Map<string, BulkRefRow[]>();
  const sceneRefsById = new Map<string, BulkRefRow[]>();
  try {
    const refRows = db
      .prepare(
        `SELECT asset_id AS assetId, target_type AS targetType, target_id AS targetId, role
         FROM t_asset_reference
         WHERE project_id = ? AND target_type IN ('CHARACTER_STATE', 'LOCATION', 'SCENE')
         ORDER BY created_at DESC`,
      )
      .all(state.projectId) as BulkRefRow[];
    for (const ref of refRows) {
      const bucket =
        ref.targetType === 'CHARACTER_STATE'
          ? charStateRefsById
          : ref.targetType === 'LOCATION'
            ? locationRefsById
            : sceneRefsById;
      let list = bucket.get(ref.targetId);
      if (!list) {
        list = [];
        bucket.set(ref.targetId, list);
      }
      list.push(ref);
    }
  } catch {
    /* Optional asset reference metadata. */
  }

  const characterList = characters.listCharacters(state.projectId).slice(0, 500);
  const statesByCharId = new Map<string, { id: string; label: string }[]>();
  const characterVoiceSeeds: Record<
    string,
    { assetId: string; label: string; provider: string; speakerLabel?: string }
  > = {};
  try {
    const charIdSet = new Set(characterList.map((char) => char.id));
    const stateRows = db
      .prepare(
        `SELECT id, character_id AS characterId, name, metadata
         FROM t_character_state
         WHERE project_id = ?
         ORDER BY name ASC`,
      )
      .all(state.projectId) as {
      id: string;
      characterId: string;
      name: string;
      metadata: string | null;
    }[];
    const stateById = new Map<string, (typeof stateRows)[number]>();
    for (const st of stateRows) {
      if (!charIdSet.has(st.characterId)) continue;
      stateById.set(st.id, st);
      let list = statesByCharId.get(st.characterId);
      if (!list) {
        list = [];
        statesByCharId.set(st.characterId, list);
      }
      list.push({ id: st.id, label: st.name });
    }
    for (const char of characterList) {
      const charStates = statesByCharId.get(char.id) ?? [];
      const orderedStates = [
        ...charStates.filter((s) => s.id === char.defaultStateId),
        ...charStates.filter((s) => s.id !== char.defaultStateId),
      ];
      for (const st of orderedStates) {
        const fullState = stateById.get(st.id);
        const locked = readCharacterVoiceIdentity(fullState?.metadata ?? null);
        if (locked?.seedAudioAssetId && !characterVoiceSeeds[char.id]) {
          referencedAssetIds.add(locked.seedAudioAssetId);
          characterVoiceSeeds[char.id] = {
            assetId: locked.seedAudioAssetId,
            label: `${char.name}${locked.speakerLabel ? ` · ${locked.speakerLabel}` : ''}`,
            provider: locked.provider,
            ...(locked.speakerLabel ? { speakerLabel: locked.speakerLabel } : {}),
          };
        }
        for (const ref of charStateRefsById.get(st.id) ?? []) {
          referencedAssetIds.add(ref.assetId);
          const kind: PortfolioAssetCategoryKind =
            ref.role === 'PROP'
              ? 'PROP'
              : ref.role === 'OUTFIT_DETAIL' || ref.role === 'ACCESSORY'
                ? 'COSTUME'
                : ref.role === 'VOICE_SAMPLE'
                  ? 'OTHER'
                  : 'CHARACTER';
          setMeta(ref.assetId, {
            kind,
            ownerName: char.name,
            stateName: st.label,
            roleLabel:
              ref.role === 'VOICE_SAMPLE'
                ? '语音样本'
                : ref.role === 'VOICEPRINT'
                  ? '声纹频谱图'
                  : (CHAR_ROLE_LABELS[ref.role] ?? '角色参考图'),
            isTurnaround: ref.role === 'TURNAROUND',
          });
          if (ref.role === 'VOICE_SAMPLE' && !characterVoiceSeeds[char.id]) {
            characterVoiceSeeds[char.id] = {
              assetId: ref.assetId,
              label: char.name,
              provider: 'uploaded_seed',
            };
          }
        }
      }
    }
  } catch {
    /* Optional character asset metadata. */
  }

  try {
    const workEntryRows = db
      .prepare(
        `SELECT r.asset_id AS assetId, r.role AS role, r.context AS context,
                w.id AS entryId, w.library_key AS libraryKey, w.name AS name,
                a.name AS assetName, a.description AS assetDescription
         FROM t_asset_reference r
         INNER JOIN t_work_entry w ON w.id = r.target_id
         LEFT JOIN t_asset a ON a.id = r.asset_id
         WHERE r.project_id = ? AND r.target_type = 'WORK_ENTRY'
         ORDER BY CASE WHEN r.role = 'COVER' THEN 0 ELSE 1 END, r.created_at DESC`,
      )
      .all(state.projectId) as {
      assetId: string;
      role: string;
      context?: string | null;
      entryId: string;
      libraryKey: string;
      name: string;
      assetName?: string | null;
      assetDescription?: string | null;
    }[];
    const entryRefCounts = new Map<string, number>();
    for (const row of workEntryRows) {
      entryRefCounts.set(row.entryId, (entryRefCounts.get(row.entryId) ?? 0) + 1);
    }
    for (const row of workEntryRows) {
      referencedAssetIds.add(row.assetId);
      const kind: PortfolioAssetCategoryKind =
        row.libraryKey === 'SCENE'
          ? 'SCENE'
          : row.libraryKey === 'PROP'
            ? 'PROP'
            : row.libraryKey === 'COSTUME'
              ? 'COSTUME'
              : 'OTHER';
      const roleLabel =
        row.libraryKey === 'SCENE'
          ? '场景设定图'
          : row.libraryKey === 'PROP'
            ? '道具设定图'
            : row.libraryKey === 'COSTUME'
              ? '服装设定图'
              : '作品库参考图';
      const parsed = parseWorkEntryReferenceContext(row.context);
      const assetDesc =
        typeof row.assetDescription === 'string' && row.assetDescription.trim()
          ? row.assetDescription.trim()
          : undefined;
      const stateNote = parsed.note ?? assetDesc;
      const candidateLabel = deriveWorkEntryVariantLabel(
        row.name,
        row.assetName ?? '',
        row.role,
        parsed,
      );
      const entryCount = entryRefCounts.get(row.entryId) ?? 1;
      const includeStateName =
        Boolean(parsed.stage) ||
        entryCount > 1 ||
        (Boolean(row.assetName?.trim()) && candidateLabel !== '默认主图');
      setMeta(
        row.assetId,
        {
          kind,
          ownerName: row.name,
          roleLabel,
          entryId: row.entryId,
          ...(includeStateName ? { stateName: candidateLabel } : {}),
          ...(parsed.scenes?.length ? { sceneNumbers: [...parsed.scenes] } : {}),
          ...(stateNote ? { stateNote } : {}),
        },
        row.role === 'COVER',
      );
    }
  } catch {
    /* Optional work entry asset metadata. */
  }

  try {
    const locations = new LocationRepository(db).findByProjectId(state.projectId, {
      includeArchived: false,
      limit: 500,
    }).records;
    for (const loc of locations) {
      if (loc.coverAssetRef?.assetId) {
        referencedAssetIds.add(loc.coverAssetRef.assetId);
        setMeta(loc.coverAssetRef.assetId, {
          kind: 'SCENE',
          ownerName: loc.name,
          roleLabel: '场景封面图',
        });
      }
      for (const ref of locationRefsById.get(loc.id) ?? []) {
        referencedAssetIds.add(ref.assetId);
        setMeta(ref.assetId, {
          kind: 'SCENE',
          ownerName: loc.name,
          roleLabel: '地点参考图',
        });
      }
    }
  } catch {
    /* Optional location asset metadata. */
  }

  const storyTitleById = new Map<string, string>();
  for (const row of db
    .prepare('SELECT id, title FROM t_story WHERE project_id = ? AND deleted_at IS NULL')
    .all(state.projectId) as { id: string; title: string }[]) {
    storyTitleById.set(row.id, row.title);
  }
  const actTitleById = new Map<string, string | null>();
  for (const row of db
    .prepare('SELECT id, title FROM t_story_act WHERE project_id = ? AND deleted_at IS NULL')
    .all(state.projectId) as { id: string; title: string | null }[]) {
    actTitleById.set(row.id, row.title);
  }
  const sceneById = new Map<
    string,
    {
      id: string;
      title: string | null;
      location: string | null;
      timeOfDay: string | null;
      summary: string | null;
    }
  >();
  for (const row of db
    .prepare(
      `SELECT id, title, location, time_of_day AS timeOfDay, summary
       FROM t_story_scene
       WHERE project_id = ? AND deleted_at IS NULL`,
    )
    .all(state.projectId) as {
    id: string;
    title: string | null;
    location: string | null;
    timeOfDay: string | null;
    summary: string | null;
  }[]) {
    sceneById.set(row.id, row);
  }

  for (const division of state.divisions) {
    if (division.kind !== 'SCENE' || division.detachedAt) continue;
    const refs = sceneRefsById.get(division.id) ?? [];
    if (refs.length === 0) continue;
    const sceneRow = sceneById.get(division.id);
    if (!sceneRow) continue;
    const sceneTitle = sceneRow.title?.trim() || '场次场景';
    for (const ref of refs) {
      referencedAssetIds.add(ref.assetId);
      setMeta(ref.assetId, {
        kind: 'SCENE',
        ownerName: sceneTitle,
        roleLabel: '场次参考图',
      });
    }
  }

  for (const assetId of referencedAssetIds) {
    if (loadedAssetIds.has(assetId)) continue;
    const found = assetsRepo.findByIdAndProject(assetId, state.projectId);
    if (found && found.lifecycleState === 'ACTIVE' && found.deletedAt === null) {
      assetRecords.push(found);
      loadedAssetIds.add(assetId);
    }
  }

  for (const asset of assetRecords) {
    if (assetMeta[asset.id]) continue;
    if (isCharacterSheetArtifactName(asset.name)) {
      setMeta(asset.id, {
        kind: 'CHARACTER',
        roleLabel: '旧版裁切图',
        isTurnaround: false,
      });
    }
  }

  const versionIdsByAsset = new Map<string, string[]>();
  const versionRows = db
    .prepare(
      `SELECT v.asset_id AS assetId, v.id AS id
       FROM t_asset_version v
       INNER JOIN t_asset a ON a.id = v.asset_id
       WHERE a.project_id = ? AND a.deleted_at IS NULL
       ORDER BY v.asset_id, v.version_number DESC`,
    )
    .all(state.projectId) as { assetId: string; id: string }[];
  for (const row of versionRows) {
    let list = versionIdsByAsset.get(row.assetId);
    if (!list) {
      list = [];
      versionIdsByAsset.set(row.assetId, list);
    }
    list.push(row.id);
  }

  const canonical = await new PromptWorkspaceRepository(db).load(state.projectId);
  return {
    works: state.works.map((work) => {
      const title = storyTitleById.get(work.id);
      return title !== undefined
        ? { id: work.id, title, sourceGap: false }
        : { id: work.id, title: '来源已删除', sourceGap: true };
    }),
    divisions: state.divisions.map((division) => {
      const ref = { id: division.id, workId: division.workId };
      if (division.detachedAt)
        return { ...ref, title: division.detachedTitle ?? '已移除', sourceGap: true };
      if (division.kind !== 'SCENE') {
        if (!actTitleById.has(division.id)) {
          return { ...ref, title: '来源已删除', sourceGap: true };
        }
        return {
          ...ref,
          title: actTitleById.get(division.id)?.trim() || '未命名',
          sourceGap: false,
        };
      }
      const sceneRow = sceneById.get(division.id);
      if (!sceneRow) {
        return { ...ref, title: '来源已删除', sourceGap: true };
      }
      const trimmedTitle = sceneRow.title?.trim() || '未命名';
      const ordinal = parseSceneOrdinal(trimmedTitle);
      const estimatedDurationSeconds =
        estimatedBySceneId.get(division.id) ??
        (ordinal !== null
          ? (estimatedByWorkAndOrd.get(`${division.workId}:${ordinal}`) ?? null)
          : null);
      return {
        ...ref,
        title: trimmedTitle,
        sourceGap: false,
        scene: {
          location: sceneRow.location,
          timeOfDay: sceneRow.timeOfDay,
          summary: sceneRow.summary,
          estimatedDurationSeconds,
        },
      };
    }),
    characters: characterList.map((item) => ({
      id: item.id,
      label: item.name,
      states: statesByCharId.get(item.id) ?? [],
    })),
    ...(Object.keys(characterVoiceSeeds).length > 0 ? { characterVoiceSeeds } : {}),
    characterSnapshotNames: Object.fromEntries(
      (db.prepare(
        `SELECT id, json_extract(snapshot_json, '$.name') AS name
           FROM t_portfolio_character_snapshot
          WHERE project_id = ? AND json_valid(snapshot_json)`,
      ).all(state.projectId) as { id: string; name: string | null }[])
        .flatMap(({ id, name }) => name ? [[id, name]] : []),
    ),
    assets: assetRecords.map((item) => ({
      id: item.id,
      label: item.name,
      mimeType: item.mimeType,
      type: item.type,
      versionIds: versionIdsByAsset.get(item.id) ?? [],
      ...(item.currentVersionId ? { versionId: item.currentVersionId } : {}),
    })),
    assetMeta,
    promptHistory: canonical?.state.history ?? null,
  };
}
