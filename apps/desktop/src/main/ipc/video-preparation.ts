import { CharacterService } from '@hairuibo/character-core';
import {
  DailiesTakeRepository,
  SceneDpLockRepository,
  type DatabaseClient,
} from '@hairuibo/database';
import type {
  VideoPreparationCharacter,
  VideoPreparationProfile,
  VideoPreparationScene,
  VideoPreparationSegment,
  VideoPreparationSetup,
  VideoPreparationView,
} from '@hairuibo/ipc-contracts';
import type { PortfolioProductionState, PortfolioSegment } from '@hairuibo/portfolio-domain';
import { PortfolioStructureSync, hashCoverageSetupSpec } from '@hairuibo/portfolio-production';
import { parseSceneOrdinal, promptScriptScenes } from '@hairuibo/prompt-domain';
import { ScriptService } from '@hairuibo/screenplay-engine';
import { characterLookScenes } from '@hairuibo/shared-types';
type Db = ReturnType<DatabaseClient['getDb']>;
type Scene = { id: string; actId: string; title: string; location: string | null };
type Cast = { id: string; name: string; defaultStateId: string | null };
type Look = { id: string; characterId: string; name: string; metadata: string | null };
type AssetRef = { assetId: string; targetId: string; role: string; source: string | null };
type Material = {
  assetId: string | null;
  name: string;
  kind: 'SCENE' | 'PROP' | 'COSTUME' | 'SOUND';
  role: string | null;
  source: string | null;
};
const SHEET_VIEWS = [
  ['TURNAROUND', '四视图总图'],
  ['FACE_CLOSEUP', '面部特写'],
  ['PORTRAIT', '正面'],
  ['SIDE_VIEW', '侧面'],
  ['BACK_VIEW', '背面'],
] as const;
const normalize = (value: string): string => value.normalize('NFKC').trim().toLowerCase();
function group<T>(rows: readonly T[], key: (row: T) => string): Map<string, T[]> {
  const result = new Map<string, T[]>();
  for (const row of rows) {
    const id = key(row);
    const bucket = result.get(id);
    if (bucket) bucket.push(row);
    else result.set(id, [row]);
  }
  return result;
}
function lookCovers(look: Look, scriptId: string, headingBlockId: string): boolean {
  try {
    return (
      look.metadata !== null &&
      characterLookScenes(look.metadata).some(
        (item) => item.scriptId === scriptId && item.headingBlockId === headingBlockId,
      )
    );
  } catch {
    return false;
  }
}
const evidenceCollections = [
  'works', 'divisions', 'segments', 'promptBindings', 'characterBindings', 'shots',
  'shotPromptBindings', 'packageBindings', 'results', 'generationSegments',
] as const;
type WorkProductionEvidence = Pick<PortfolioProductionState, (typeof evidenceCollections)[number]>;

export function readWorkProductionEvidence(db: Db, projectId: string, workId: string): WorkProductionEvidence {
  const rows = db.prepare(`SELECT groups.key AS key, json_group_array(json(items.value)) AS data
    FROM t_portfolio_production p
    JOIN json_each(p.production_json) AS groups
    JOIN json_each(CASE WHEN groups.type = 'array' THEN groups.value ELSE '[]' END) AS items
    WHERE p.project_id = ? AND groups.key IN (SELECT value FROM json_each(?))
      AND json_extract(items.value, CASE WHEN groups.key = 'works' THEN '$.id' ELSE '$.workId' END) = ?
    GROUP BY groups.key`).all(projectId, JSON.stringify(evidenceCollections), workId) as
    { key: string; data: string }[];
  const data = new Map(rows.map(({ key, data: json }) => [key, json]));
  return Object.fromEntries(evidenceCollections.map((key) => [key, JSON.parse(data.get(key) ?? '[]')])) as
    WorkProductionEvidence;
}

export function readVideoPreparation(
  db: Db,
  projectId: string,
  requestedWorkId?: string,
  scopedState?: WorkProductionEvidence,
): VideoPreparationView {
  const works = scopedState && requestedWorkId
    ? db.prepare('SELECT id, title FROM t_story WHERE project_id = ? AND id = ? AND deleted_at IS NULL')
        .all(projectId, requestedWorkId) as { id: string; title: string }[]
    : db.prepare('SELECT id, title FROM t_story WHERE project_id = ? AND deleted_at IS NULL ORDER BY sort_order, created_at, id')
        .all(projectId) as { id: string; title: string }[];
  const work =
    works.find((item) => item.id === requestedWorkId) ??
    (!requestedWorkId && works.length === 1 ? works[0] : undefined);
  if (!work) return { works, work: null };
  const workId = work.id;
  const state = scopedState ?? new PortfolioStructureSync(db).view(projectId)?.state;
  const units =
    state?.divisions.filter((item) => item.workId === work.id && !item.detachedAt) ?? [];
  const unitById = new Map(units.map((item) => [item.id, item]));
  const scenes = db
    .prepare(
      `SELECT s.id, a.id AS actId, coalesce(s.title, '未命名分场') AS title, s.location
      FROM t_story_scene s
      JOIN t_story_sequence q ON s.sequence_id = q.id AND s.project_id = q.project_id
      JOIN t_story_act a ON q.act_id = a.id AND a.project_id = q.project_id
      WHERE a.story_id = ? AND a.project_id = ?
        AND a.deleted_at IS NULL AND q.deleted_at IS NULL AND s.deleted_at IS NULL
      ORDER BY a.sort_order, q.sort_order, s.sort_order, s.created_at, s.id`,
    )
    .all(work.id, projectId) as Scene[];
  const storyScenes = new Map(scenes.map((scene) => [scene.id, scene]));
  const scripts = new ScriptService(db);
  const activeScripts = scripts
    .listDocumentsByStory(projectId, work.id)
    .filter((doc) => doc.status === 'ACTIVE');
  const script = activeScripts.find((doc) => doc.documentType === 'MAIN') ?? activeScripts[0];
  const headings = script
    ? promptScriptScenes(scripts.getDocumentWithBlocks(script.id, projectId).blocks)
    : [];
  const headingByScene = new Map(
    headings.flatMap((heading) =>
      heading.sceneId && storyScenes.has(heading.sceneId)
        ? [[heading.sceneId, heading] as const]
        : [],
    ),
  );
  const matchedHeadings = new Set(
    [...headingByScene.values()].map((heading) => heading.headingBlockId),
  );
  const outlineByOrdinal = group(scenes, (scene) => String(parseSceneOrdinal(scene.title)));
  const scriptByOrdinal = group(headings, (heading) => String(heading.sceneNumber));
  for (const [ordinal, outline] of outlineByOrdinal) {
    if (ordinal === 'null' || outline.length !== 1) continue;
    const scene = outline[0]!;
    const authored = scriptByOrdinal.get(ordinal);
    const heading = authored?.length === 1 ? authored[0] : undefined;
    if (heading && !heading.sceneId && !headingByScene.has(scene.id)) {
      headingByScene.set(scene.id, heading);
      matchedHeadings.add(heading.headingBlockId);
    }
  }
  const segments = (state?.segments ?? []).filter(
    (part) =>
      part.workId === work.id && part.state === 'ACTIVE' && unitById.has(part.actOrEpisodeId),
  );
  const sceneOf = (segment: PortfolioSegment): string => {
    const unit = unitById.get(segment.actOrEpisodeId);
    if (unit?.kind === 'SCENE') return unit.id;
    const source = segment.sourceSceneId && storyScenes.get(segment.sourceSceneId);
    return source && source.actId === segment.actOrEpisodeId ? source.id : segment.actOrEpisodeId;
  };
  const partsByScene = group(segments, sceneOf);
  const bindings = group(
    (state?.promptBindings ?? []).filter(
      (item) => item.workId === work.id && item.state !== 'ARCHIVED',
    ),
    (item) => item.segmentId,
  );
  const castBindings = group(
    (state?.characterBindings ?? []).filter(
      (item) => item.workId === work.id && item.state !== 'ARCHIVED',
    ),
    (item) => item.segmentId,
  );
  const activeShots = group(
    (state?.shots ?? []).filter((item) => item.workId === work.id && item.state === 'ACTIVE'),
    (item) => item.segmentId,
  );
  const workLink = db
    .prepare('SELECT category FROM t_work_link WHERE project_id = ? AND story_id = ?')
    .get(projectId, work.id) as { category: 'MOVIE' | 'SHORT_DRAMA' } | undefined;
  const workKind =
    workLink?.category ?? state?.works.find((item) => item.id === work.id)?.kind ?? 'MOVIE';
  const isMovieWork = workKind === 'MOVIE';
  const dpLockBySceneId = isMovieWork
    ? new Map(
        new SceneDpLockRepository(db)
          .listByWorkId(projectId, work.id)
          .map((row) => [row.sceneId, row] as const),
      )
    : new Map<string, ReturnType<SceneDpLockRepository['listByWorkId']>[number]>();
  const dailiesByShotId = isMovieWork
    ? group(
        new DailiesTakeRepository(db)
          .listByWorkId(projectId, work.id)
          .filter((take) => take.shotId !== null),
        (take) => take.shotId!,
      )
    : new Map<string, ReturnType<DailiesTakeRepository['listByWorkId']>[number][]>();
  const promptBindingsById = new Map(
    (state?.promptBindings ?? [])
      .filter((item) => item.workId === work.id && item.state !== 'ARCHIVED')
      .map((item) => [item.id, item] as const),
  );
  const shotPromptBindingsById = new Map(
    (state?.shotPromptBindings ?? [])
      .filter((item) => item.workId === work.id)
      .map((item) => [item.id, item] as const),
  );
  const shotPromptBindingsByShotId = group(
    (state?.shotPromptBindings ?? []).filter((item) => item.workId === work.id),
    (item) => item.shotId,
  );
  const prepared = new Set(
    (state?.packageBindings ?? [])
      .filter((item) => item.workId === work.id && item.status === 'PREPARED')
      .map((item) => item.promptBindingId),
  );
  const versions = new Map(
    segments.length
      ? (
          db
            .prepare(
              `SELECT json_extract(v.value, '$.id') AS id,
                       json_type(v.value, '$.stale') = 'true' AS stale
      FROM t_prompt_workspace w, json_each(w.workspace_json, '$.history.core.versions') v
      WHERE w.project_id = ? AND json_type(v.value, '$.prompt') = 'text'
        AND trim(json_extract(v.value, '$.prompt')) <> ''`,
            )
            .all(projectId) as { id: string; stale: number | null }[]
        ).map((item) => [item.id, Boolean(item.stale)] as const)
      : [],
  );
  const assets = new Map(
    (
      db
        .prepare(
          `SELECT a.id, a.type FROM t_asset a JOIN t_asset_version v
        ON a.current_version_id = v.id AND v.asset_id = a.id
      WHERE a.project_id = ? AND a.deleted_at IS NULL AND a.lifecycle_state = 'ACTIVE'
        AND a.health_state IN ('HEALTHY', 'UNKNOWN')`,
        )
        .all(projectId) as { id: string; type: string }[]
    ).map((row) => [row.id, row.type]),
  );
  const cast = new Map(
    (
      db
        .prepare(
          `SELECT id, name, default_state_id AS defaultStateId FROM t_character
      WHERE project_id = ? AND archived_at IS NULL`,
        )
        .all(projectId) as Cast[]
    ).map((row) => [row.id, row]),
  );
  const looks = db
    .prepare(
      'SELECT id, character_id AS characterId, name, metadata FROM t_character_state WHERE project_id = ?',
    )
    .all(projectId) as Look[];
  const looksById = new Map(looks.map((look) => [look.id, look]));
  const looksByCharacter = group(looks, (look) => look.characterId);
  const stateRefs = group(
    db
      .prepare(
        `SELECT target_id AS targetId, asset_id AS assetId, role,
          CASE WHEN json_valid(context) THEN json_extract(context, '$.source') END AS source
          FROM t_asset_reference
      WHERE project_id = ? AND target_type = 'CHARACTER_STATE'`,
      )
      .all(projectId) as AssetRef[],
    (item) => item.targetId,
  );
  const sceneCast = group(
    db
      .prepare(
        `SELECT r.scene_id AS sceneId, r.character_id AS characterId
      FROM t_scene_character_reference r
      JOIN t_story_scene s ON s.id = r.scene_id AND s.project_id = r.project_id
      JOIN t_story_sequence q ON q.id = s.sequence_id AND q.project_id = s.project_id
      JOIN t_story_act a ON a.id = q.act_id AND a.project_id = q.project_id
      WHERE r.project_id = ? AND a.story_id = ? AND r.deleted_at IS NULL`,
      )
      .all(projectId, work.id) as { sceneId: string; characterId: string }[],
    (item) => item.sceneId,
  );
  const materials = db
    .prepare(
      `SELECT r.asset_id AS assetId, w.name, w.library_key AS kind, r.role,
        CASE WHEN json_valid(r.context) THEN json_extract(r.context, '$.source') END AS source
      FROM t_work_entry w
      LEFT JOIN t_asset_reference r ON r.target_type = 'WORK_ENTRY' AND r.target_id = w.id AND r.project_id = w.project_id
      WHERE w.project_id = ? AND w.work_id = ? AND w.library_key IN ('SCENE', 'PROP', 'COSTUME', 'SOUND')`,
    )
    .all(projectId, work.id) as Material[];
  const materialsByName = group(materials, (item) => `${item.kind}:${normalize(item.name)}`);
  function describeLook(characterId: string, sceneId: string, stateId?: string) {
    const character = cast.get(characterId);
    const heading = headingByScene.get(sceneId);
    const sceneLook =
      heading && script
        ? looksByCharacter
            .get(characterId)
            ?.find((look) => lookCovers(look, script.id, heading.headingBlockId))
        : undefined;
    const desired = sceneLook?.id ?? stateId ?? character?.defaultStateId;
    const look = desired ? looksById.get(desired) : undefined;
    const refs = (look?.characterId === characterId ? stateRefs.get(look.id) : undefined) ?? [];
    const imageRefs = refs.filter((item) => assets.get(item.assetId) === 'IMAGE');
    const roles = new Set(imageRefs.map((item) => item.role));
    const description: VideoPreparationCharacter = {
      name: character?.name ?? '角色已不可用',
      look: look?.name ?? null,
      nanoRefined: imageRefs.some(
        (ref) => ref.role === 'TURNAROUND' && ref.source === 'nano-refined-sheet',
      ),
      missingViews: look
        ? SHEET_VIEWS.filter(([role]) => !roles.has(role)).map(([, title]) => title)
        : ['未设定角色形象'],
    };
    return {
      description,
      imageIds: new Set(imageRefs.map((item) => item.assetId)),
    };
  }
  const matchingMaterial = (kind: Material['kind'], name: string) =>
    (materialsByName.get(`${kind}:${normalize(name)}`) ?? []).flatMap((item) =>
      item.assetId && assets.get(item.assetId) === 'IMAGE' ? [item.assetId] : [],
    );
  function segmentView(segment: PortfolioSegment, sceneId: string): VideoPreparationSegment {
    const segmentPrompts = bindings.get(segment.id) ?? [];
    const adopted = segmentPrompts.find((item) => item.id === segment.adoptedPromptBindingId);
    const prompt = adopted
      ? !versions.has(adopted.promptVersionId)
        ? 'missing'
        : adopted.stale || adopted.needsRegeneration || versions.get(adopted.promptVersionId) ||
            adopted.provenance.sourceRevision !== String(segment.sourceRevision)
          ? 'stale'
          : 'ready'
      : segmentPrompts.some((item) => versions.has(item.promptVersionId))
        ? 'unadopted'
        : 'missing';
    const assigned = castBindings.get(segment.id) ?? [];
    const byCharacter = new Map(assigned.map((item) => [item.characterId, item]));
    const planned = segment.plannedCharacters?.map(normalize);
    const sceneCharacters = (sceneCast.get(sceneId) ?? []).filter(
      (item) => !planned || planned.includes(normalize(cast.get(item.characterId)?.name ?? '')),
    );
    const required = new Set([
      ...assigned.map((item) => item.characterId),
      ...sceneCharacters.map((item) => item.characterId),
    ]);
    const characters: VideoPreparationSegment['characters'][number][] = [...required].map((id) => {
      const binding = byCharacter.get(id);
      const { description, imageIds } = describeLook(id, sceneId, binding?.stateId);
      return {
        ...description,
        linked: Boolean(
          cast.has(id) &&
          binding &&
          binding.selectedAssetIds.some((assetId) => imageIds.has(assetId)),
        ),
      };
    });
    const names = new Set(characters.map((item) => normalize(item.name)));
    for (const name of new Set(segment.plannedCharacters ?? [])) {
      if (name.trim() && !names.has(normalize(name)))
        characters.push({ name, look: null, missingViews: ['尚未对应已建角色'], linked: false });
    }
    const linked = new Set(
      segment.linkedAssetIds ??
        (activeShots.get(segment.id) ?? []).flatMap((shot) => shot.linkedAssetIds),
    );
    const selected = new Set([
      ...linked,
      ...assigned.flatMap((item) => [
        ...item.selectedAssetIds,
        ...(item.costumeAssetIds ?? []),
        ...(item.propAssetIds ?? []),
      ]),
    ]);
    const references = { images: 0, videos: 0, audio: 0 };
    for (const id of selected) {
      const kind = assets.get(id);
      if (kind === 'IMAGE') references.images += 1;
      if (kind === 'VIDEO') references.videos += 1;
      if (kind === 'AUDIO') references.audio += 1;
    }
    const materialGaps: string[] = [];
    for (const [kind, plans, label] of [
      ['SCENE', segment.plannedScenes, '场景'],
      ['PROP', segment.plannedProps, '道具'],
    ] as const) {
      for (const name of new Set(plans ?? [])) {
        if (!name.trim()) continue;
        const candidates = matchingMaterial(kind, name);
        if (!candidates.length) materialGaps.push(`${label}「${name}」缺入库参考`);
        else if (!candidates.some((id) => selected.has(id)))
          materialGaps.push(`${label}「${name}」已入库，待绑定本段`);
      }
    }
    if ([...selected].some((id) => !assets.has(id))) materialGaps.push('已关联素材含失效版本');
    let setups: VideoPreparationSetup[] | undefined;
    if (isMovieWork) {
      const segmentShots = (activeShots.get(segment.id) ?? [])
        .slice()
        .sort((a, b) => a.order - b.order);
      if (
        segment.productionMode === 'COVERAGE' ||
        segmentShots.some((item) => item.coverageRole !== undefined)
      ) {
        setups = segmentShots.map((shot) => {
          const adoptedShotBinding = shot.adoptedShotPromptBindingId
            ? shotPromptBindingsById.get(shot.adoptedShotPromptBindingId)
            : undefined;
          const promptBinding = adoptedShotBinding
            ? promptBindingsById.get(adoptedShotBinding.promptBindingId)
            : undefined;
          const hasAnyCandidate = (shotPromptBindingsByShotId.get(shot.shotId) ?? []).some(
            (row) => promptBindingsById.has(row.promptBindingId),
          );
          const setupPrompt: VideoPreparationSetup['prompt'] = adoptedShotBinding
            ? !promptBinding || !versions.has(promptBinding.promptVersionId)
              ? 'missing'
              : promptBinding.stale ||
                  promptBinding.needsRegeneration ||
                  versions.get(promptBinding.promptVersionId) ||
                  promptBinding.provenance.sourceRevision !== String(segment.sourceRevision) ||
                  (adoptedShotBinding.setupSpecHash !== undefined &&
                    adoptedShotBinding.setupSpecHash !== hashCoverageSetupSpec(shot))
                ? 'stale'
                : 'ready'
            : hasAnyCandidate
              ? 'unadopted'
              : 'missing';
          const takesForShot = (dailiesByShotId.get(shot.shotId) ?? []).filter(
            (item) => item.scope === 'SETUP',
          );
          return {
            shotId: shot.shotId,
            order: shot.order,
            label: shot.label,
            coverageRole: shot.coverageRole ?? 'CUSTOM',
            ...(shot.cameraSlot !== undefined ? { cameraSlot: shot.cameraSlot } : {}),
            ...(shot.blockingCameraSetupId !== undefined
              ? { blockingCameraSetupId: shot.blockingCameraSetupId }
              : {}),
            ...(shot.lensMm !== undefined ? { lensMm: shot.lensMm } : {}),
            ...(shot.axisSide !== undefined ? { axisSide: shot.axisSide } : {}),
            ...(shot.targetCharacterIds !== undefined
              ? { targetCharacterIds: shot.targetCharacterIds }
              : {}),
            ...(shot.coverageStartOffsetSec !== undefined
              ? { coverageStartOffsetSec: shot.coverageStartOffsetSec }
              : {}),
            ...(shot.coverageDurationSec !== undefined
              ? { coverageDurationSec: shot.coverageDurationSec }
              : {}),
            manualConfirmed: shot.manualConfirmed,
            prompt: setupPrompt,
            circleTakeId: takesForShot.find((item) => item.isCircleTake)?.id ?? null,
            takeCount: takesForShot.length,
          };
        });
      }
    }
    return {
      id: segment.id,
      divisionId: segment.actOrEpisodeId,
      order: segment.order,
      durationSeconds: segment.durationSeconds,
      ...(isMovieWork ? { productionMode: segment.productionMode ?? 'LINEAR' } : {}),
      prompt,
      characters,
      references,
      materialGaps,
      castReview: !characters.length && segment.plannedCharacters === undefined,
      materialReview: segment.plannedScenes === undefined || segment.plannedProps === undefined,
      preparedWorkflow: prompt === 'ready' && Boolean(adopted && prepared.has(adopted.id)),
      ...(setups ? { setups } : {}),
    };
  }
  const unitRows: VideoPreparationScene[] = scenes.map((scene) => {
    const division = unitById.get(scene.id) ?? unitById.get(scene.actId);
    const location = scene.location?.trim();
    const sceneCharacters = (sceneCast.get(scene.id) ?? []).map(
      ({ characterId }) => describeLook(characterId, scene.id).description,
    );
    const mappedSegments = (partsByScene.get(scene.id) ?? [])
      .sort((a, b) => a.order - b.order)
      .map((part) => segmentView(part, scene.id));
    const allSetups = isMovieWork ? mappedSegments.flatMap((seg) => seg.setups ?? []) : [];
    const coverageSummary =
      isMovieWork && allSetups.length > 0
        ? (() => {
            const editDurationSec = Number(
              mappedSegments.reduce((sum, seg) => sum + seg.durationSeconds, 0).toFixed(2),
            );
            const rawFootageDurationSec = Number(
              allSetups
                .reduce((sum, sh) => sum + (sh.coverageDurationSec ?? 0), 0)
                .toFixed(2),
            );
            const shootingRatio =
              editDurationSec > 0
                ? Number((rawFootageDurationSec / editDurationSec).toFixed(2))
                : 0;
            return {
              totalSetups: allSetups.length,
              circledSetups: allSetups.filter((item) => Boolean(item.circleTakeId)).length,
              filmedSetups: allSetups.filter(
                (item) => item.takeCount > 0 || Boolean(item.circleTakeId),
              ).length,
              readyPrompts: allSetups.filter((item) => item.prompt === 'ready').length,
              coverageBeats: mappedSegments.filter((seg) => seg.productionMode === 'COVERAGE')
                .length,
              editDurationSec,
              rawFootageDurationSec,
              shootingRatio,
            };
          })()
        : undefined;
    return {
      id: scene.id,
      title: scene.title,
      divisionId: division?.id ?? null,
      ...(division && division.kind !== 'ACT' ? { divisionKind: division.kind } : {}),
      script: headingByScene.has(scene.id) ? 'saved' : 'missing',
      cast: sceneCharacters,
      location: location
        ? { name: location, assetSaved: matchingMaterial('SCENE', location).length > 0 }
        : null,
      segments: mappedSegments,
      ...(isMovieWork
        ? {
            dpLock: dpLockBySceneId.get(scene.id) ?? null,
            ...(coverageSummary ? { coverageSummary } : {}),
          }
        : {}),
    };
  });
  for (const unit of units) {
    if (storyScenes.has(unit.id)) continue;
    const parts = partsByScene.get(unit.id) ?? [];
    if (!parts.length && scenes.some((scene) => scene.actId === unit.id)) continue;
    const act = db
      .prepare(
        'SELECT title FROM t_story_act WHERE project_id = ? AND id = ? AND deleted_at IS NULL',
      )
      .get(projectId, unit.id) as { title: string } | undefined;
    unitRows.push({
      id: unit.id,
      title: act?.title ?? '未归属分场的制作段',
      divisionId: unit.id,
      ...(unit.kind !== 'ACT' ? { divisionKind: unit.kind } : {}),
      script: 'unlinked',
      cast: [],
      location: null,
      segments: parts.sort((a, b) => a.order - b.order).map((part) => segmentView(part, unit.id)),
    });
  }
  for (const heading of headings) {
    if (
      !matchedHeadings.has(heading.headingBlockId) &&
      (!heading.sceneId || !storyScenes.has(heading.sceneId))
    )
      unitRows.push({
        id: heading.headingBlockId,
        title: heading.title,
        divisionId: null,
        script: 'unlinked',
        cast: [],
        location: null,
        segments: [],
      });
  }
  function preparationProfile(): VideoPreparationProfile {
    const overview = db
      .prepare(
        `SELECT length(trim(coalesce(logline, ''))) > 0 AS loglineSaved,
              length(trim(coalesce(synopsis, ''))) > 0 AS synopsisSaved
       FROM t_story WHERE project_id = ? AND id = ?`,
      )
      .get(projectId, workId) as { loglineSaved: number; synopsisSaved: number };
    const { acts } = db
      .prepare(
        'SELECT count(*) AS acts FROM t_story_act WHERE project_id = ? AND story_id = ? AND deleted_at IS NULL',
      )
      .get(projectId, workId) as { acts: number };
    const { purposes } = db
      .prepare(
        `SELECT count(*) AS purposes
         FROM t_story_scene s
         JOIN t_story_sequence q ON s.sequence_id = q.id AND s.project_id = q.project_id
         JOIN t_story_act a ON q.act_id = a.id AND a.project_id = q.project_id
         WHERE a.story_id = ? AND a.project_id = ?
           AND a.deleted_at IS NULL AND q.deleted_at IS NULL AND s.deleted_at IS NULL
           AND json_valid(s.metadata)
           AND length(trim(coalesce(json_extract(s.metadata, '$.purpose'), ''))) > 0`,
      )
      .get(workId, projectId) as { purposes: number };
    const { beats, scenesWithBeats } = db
      .prepare(
        `SELECT count(*) AS beats, count(DISTINCT b.scene_id) AS scenesWithBeats
         FROM t_story_beat b
         JOIN t_story_scene s ON b.scene_id = s.id AND b.project_id = s.project_id
         JOIN t_story_sequence q ON s.sequence_id = q.id AND s.project_id = q.project_id
         JOIN t_story_act a ON q.act_id = a.id AND a.project_id = q.project_id
         WHERE a.story_id = ? AND a.project_id = ?
           AND b.deleted_at IS NULL AND s.deleted_at IS NULL AND q.deleted_at IS NULL AND a.deleted_at IS NULL
           AND (length(trim(coalesce(b.content, ''))) > 0
                OR CASE WHEN json_valid(b.metadata)
                     THEN length(trim(coalesce(json_extract(b.metadata, '$.title'), ''))) > 0
                     ELSE 0 END)`,
      )
       .get(workId, projectId) as { beats: number; scenesWithBeats: number };
    const { worldEntries } = db
      .prepare(
        `SELECT count(*) AS worldEntries FROM t_wd_world_entry
       WHERE project_id = ? AND story_id = ? AND status != 'SUPERSEDED'
         AND length(trim(coalesce(body, ''))) > 0`,
      )
      .get(projectId, workId) as { worldEntries: number };
    const notes = db
      .prepare(
        `SELECT title FROM t_wd_note WHERE project_id = ? AND story_id = ?
        AND kind = 'NOTE' AND title IS NOT NULL AND length(trim(body)) > 0`,
      )
      .all(projectId, workId) as { title: string }[];
    const draftedPeople = new Map<string, string>();
    const planMaterials = new Map<string, { name: string; kind: 'SCENE' | 'PROP' | 'SOUND' }>();
    for (const { title } of notes) {
      const match = /^(人物设定|场景需求|道具需求)[：:]\s*(.+)$/u.exec(title.trim());
      if (!match) continue;
      const name = match[2]!.trim();
      if (match[1] === '人物设定') draftedPeople.set(normalize(name), name);
      else {
        const kind = match[1] === '场景需求' ? 'SCENE' : 'PROP';
        planMaterials.set(`${kind}:${normalize(name)}`, { name, kind });
      }
    }
    for (const part of segments) {
      for (const [kind, names] of [
        ['SCENE', part.plannedScenes],
        ['PROP', part.plannedProps],
      ] as const) {
        for (const name of names ?? [])
          if (name.trim()) planMaterials.set(`${kind}:${normalize(name)}`, { name, kind });
      }
    }
    for (const material of materials)
      if (material.kind !== 'COSTUME')
        planMaterials.set(`${material.kind}:${normalize(material.name)}`, {
          name: material.name,
          kind: material.kind,
        });
    const characterIds = new Set([
      ...(
        db
          .prepare(
            `SELECT c.id FROM t_character c JOIN t_work_link w ON w.collection_id = c.collection_id AND w.project_id = c.project_id
         WHERE c.project_id = ? AND w.story_id = ? AND c.archived_at IS NULL
         UNION
         SELECT character_id AS id FROM t_cast_member WHERE project_id = ? AND story_id = ?`,
          )
          .all(projectId, workId, projectId, workId) as { id: string }[]
      ).map(({ id }) => id),
      ...[...sceneCast.values()].flatMap((items) => items.map(({ characterId }) => characterId)),
    ]);
    const profiles = new CharacterService(db);
    const people: VideoPreparationProfile['people'][number][] = [];
    for (const id of characterIds) {
      const person = cast.get(id);
      if (!person) continue;
      const drafted = draftedPeople.delete(normalize(person.name));
      const detail = profiles.getEffectiveProfile(projectId, id);
      const missing = [
        ['背景经历', detail.coreBiography],
        ['人物性格', detail.corePersonality],
        ['说话方式', detail.baseSpeechStyle],
        ['行为习惯', detail.baseBehaviorHabits],
      ].flatMap(([label, value]) => (value?.trim() ? [] : [label!]));
      const charLooks = looksByCharacter.get(id) ?? [];
      const voiceprintSaved = charLooks.some((look) =>
        (stateRefs.get(look.id) ?? []).some(
          (ref) =>
            (ref.role === 'VOICEPRINT' && assets.get(ref.assetId) === 'IMAGE') ||
            (ref.role === 'VOICE_SAMPLE' && assets.get(ref.assetId) === 'AUDIO'),
        ),
      );
      people.push({
        name: person.name,
        draftSaved: drafted || missing.length < 4,
        created: true,
        profileGaps: missing,
        looks: charLooks.map((look) => describeLook(id, '', look.id).description),
        voiceprintSaved,
      });
    }
    for (const name of draftedPeople.values()) {
      people.push({
        name,
        draftSaved: true,
        created: false,
        profileGaps: [],
        looks: [],
        voiceprintSaved: false,
      });
    }
    const assetStages = [...planMaterials.entries()].map(([key, item]) => {
      const rows = materialsByName.get(key) ?? [];
      const images = rows.filter((row) => row.assetId && assets.get(row.assetId) === 'IMAGE');
      return {
        ...item,
        entrySaved: rows.length > 0,
        imageSaved: images.length > 0,
        nanoRefined: images.some(
          (row) => row.role === 'COVER' && row.source === 'nano-refined-reference',
        ),
      };
    });
    return {
      introductionSaved: Boolean(overview.loglineSaved || overview.synopsisSaved),
      outline: { acts, scenes: scenes.length, purposes, beats, scenesWithBeats },
      worldEntries,
      people,
      materials: assetStages,
    };
  }
  return {
    works,
    work: {
      ...work,
      formatTrack: workKind,
      authoredSceneCount: headings.length,
      profile: preparationProfile(),
      scenes: unitRows,
    },
  };
}
