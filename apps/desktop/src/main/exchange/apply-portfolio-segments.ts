import { randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import { AssetReferenceService, AssetRepository } from '@hairuibo/asset-core';
import { CharacterService } from '@hairuibo/character-core';
import { DailiesTakeRepository, nowIso } from '@hairuibo/database';
import {
  PortfolioProductionRepository,
  PortfolioStructureSync,
  WorkEntryService,
  appendPortfolioCharacterBinding,
  appendPortfolioShot,
  bindPortfolioPrompt,
  hashCoverageSetupSpec,
  normalizeWorkName,
  overwriteSceneSegmentsInState,
  resolveCharacterStateForSegment,
  resolveCharacterStateMaterials,
  type PlannedSegmentEntities,
  type WorkEntry,
} from '@hairuibo/portfolio-production';
import type { PortfolioProductionState, ShotPromptBinding } from '@hairuibo/portfolio-domain';
import type {
  PromptConfiguration,
  PromptWorkspaceState,
} from '@hairuibo/prompt-domain';
import type { DirectorCorePublicApi } from '@hairuibo/prompt-engine';
import { assertWorkspaceStateShape } from '@hairuibo/prompt-workspace';
import type { CreativeReplyPatches } from '@hairuibo/shared-types';
import { StoryService } from '@hairuibo/story-engine';
import { findSeriesBibleForStory } from '../ipc/series-bible-service';
import type {
  DirectorIRV2,
  ModelAdapter,
  ModelAdapterOptions,
  TargetVideoModelDefinition,
} from '@prompt-skills/h3-prompt-director';

export type SegmentAndPromptPatch = NonNullable<
  CreativeReplyPatches['segmentAndPromptPatches']
>[number];

export interface ResolvedSegmentPromptPatch {
  readonly sceneId: string;
  readonly patch: SegmentAndPromptPatch;
}

export interface PortfolioSegmentsApplySummary {
  readonly divisionIds: readonly string[];
  readonly segmentCount: number;
  readonly adoptedPromptCount: number;
  readonly beatCount: number;
  readonly setupCount: number;
  readonly editDurationSec: number;
  readonly rawFootageDurationSec: number;
  readonly shootingRatio: number;
  readonly segmentIdsByScene: Readonly<Record<string, readonly string[]>>;
}

export class PortfolioVideoLockedError extends Error {
  readonly code = 'CREATIVE_PORTFOLIO_VIDEO_LOCKED' as const;

  constructor(message: string) {
    super(message);
    this.name = 'PortfolioVideoLockedError';
  }
}

function buildInitialPromptWorkspaceSync(
  projectId: string,
  directorCore: DirectorCorePublicApi,
  creativeProfile?: PromptConfiguration['creativeProfile'],
): PromptWorkspaceState {
  const definitions = directorCore
    .defaultTargetModelDefinitions()
    .filter((entry) => entry.status === 'active');
  const preferred =
    definitions.find((entry) => entry.id === 'minimax_h3') ?? definitions[0];
  if (!preferred) {
    throw new Error('没有可用的目标视频模型编译器定义，无法保存分镜提示词。');
  }
  const outputMode =
    preferred.defaultOutputMode || preferred.supportedOutputModes[0]?.id || 'hairuibo_native';
  return {
    schemaVersion: 'hairuibo-prompt-workspace/1',
    projectId,
    configuration: {
      ...(creativeProfile ? { creativeProfile } : {}),
      professionalLevel: 'director',
      tokenMode: 'balanced',
      generationMode: 't2v',
      targetModel: preferred.id,
      modelVersion: preferred.version,
      outputMode,
    },
    input: { kind: 'NATURAL_LANGUAGE', text: '' },
    controls: {},
    selection: { characters: [], assets: [] },
    context: null,
    director: null,
    history: {
      core: directorCore.createPromptVersionHistory(),
      origins: {},
      needsRegeneration: false,
    },
    executionPackages: [],
  };
}

function loadOrCreatePromptWorkspaceSync(
  db: Database.Database,
  projectId: string,
  directorCore: DirectorCorePublicApi,
  creativeProfile?: PromptConfiguration['creativeProfile'],
): {
  id: string | null;
  revision: number;
  state: PromptWorkspaceState;
} {
  const row = db
    .prepare(
      'SELECT id, revision, workspace_json FROM t_prompt_workspace WHERE project_id = ? LIMIT 1',
    )
    .get(projectId) as
    | { id: string; revision: number; workspace_json: string }
    | undefined;
  if (!row) {
    return {
      id: null,
      revision: 0,
      state: buildInitialPromptWorkspaceSync(projectId, directorCore, creativeProfile),
    };
  }
  const parsed: unknown = JSON.parse(row.workspace_json);
  assertWorkspaceStateShape(parsed, projectId);
  return {
    id: row.id,
    revision: row.revision,
    state: globalThis.structuredClone(parsed),
  };
}

function savePromptWorkspaceSync(
  db: Database.Database,
  projectId: string,
  expectedRevision: number,
  existingId: string | null,
  state: PromptWorkspaceState,
): void {
  const json = JSON.stringify(state);
  const timestamp = nowIso();
  if (expectedRevision > 0 && existingId) {
    const info = db
      .prepare(
        `UPDATE t_prompt_workspace
         SET creative_profile = ?, revision = revision + 1, workspace_schema = ?, workspace_json = ?, updated_at = ?
         WHERE project_id = ? AND revision = ?`,
      )
      .run(
        state.configuration.creativeProfile ?? null,
        state.schemaVersion,
        json,
        timestamp,
        projectId,
        expectedRevision,
      );
    if (info.changes !== 1) {
      throw new Error('提示词库版本在保存分镜提示词期间发生并发变更，请重试。');
    }
    return;
  }
  db.prepare(
    `INSERT INTO t_prompt_workspace
      (id, project_id, creative_profile, revision, workspace_schema, workspace_json, created_at, updated_at)
     VALUES (?, ?, ?, 1, ?, ?, ?, ?)`,
  ).run(
    randomUUID(),
    projectId,
    state.configuration.creativeProfile ?? null,
    state.schemaVersion,
    json,
    timestamp,
    timestamp,
  );
}

function resolveModelAndAdapter(
  directorCore: DirectorCorePublicApi,
  requestedModel: SegmentAndPromptPatch['targetVideoModel'],
  requestedMode: SegmentAndPromptPatch['generationMode'],
): {
  definition: TargetVideoModelDefinition;
  adapter: ModelAdapter;
  adapterOptions: ModelAdapterOptions;
  generationMode: PromptConfiguration['generationMode'];
  outputMode: string;
} {
  const activeDefs = directorCore
    .defaultTargetModelDefinitions()
    .filter((entry) => entry.status === 'active');
  const definition =
    activeDefs.find((entry) => entry.id === requestedModel) ??
    activeDefs.find((entry) => entry.id === 'minimax_h3') ??
    activeDefs[0];
  if (!definition) {
    throw new Error('当前环境缺少可用的视频目标模型定义。');
  }
  const requestedModeValid: PromptConfiguration['generationMode'] =
    definition.supportedGenerationModes.includes(requestedMode) ? requestedMode : 't2v';
  const outputMode =
    definition.defaultOutputMode || definition.supportedOutputModes[0]?.id || 'hairuibo_native';
  // Neutral V2 bridge compiles base envelope cleanly in 't2v' (pre-asset stage);
  // requested generationMode is preserved on workspace origin metadata.
  const adapterOptions: ModelAdapterOptions = {
    outputMode,
    generationMode: 't2v',
    controls: { languagePolicy: 'zh' },
  };
  let adapter: ModelAdapter;
  switch (definition.id) {
    case 'minimax_h3':
      adapter = new directorCore.H3Adapter(adapterOptions);
      break;
    case 'seedance_2_0':
    case 'seedance_2_5':
      adapter = new directorCore.SeedanceAdapter(definition.id, adapterOptions);
      break;
    case 'kling_3_0':
      adapter = new directorCore.KlingAdapter(adapterOptions);
      break;
    case 'veo_3_1':
      adapter = new directorCore.VeoAdapter(adapterOptions);
      break;
    case 'google_omni_flash_1_2':
      adapter = new directorCore.OmniAdapter(adapterOptions);
      break;
    default:
      adapter = new directorCore.H3Adapter(adapterOptions);
      break;
  }
  return {
    definition,
    adapter,
    adapterOptions,
    generationMode: requestedModeValid,
    outputMode,
  };
}

function listAllWorkEntries(
  service: WorkEntryService,
  projectId: string,
  workId: string,
  libraryKey: 'SCENE' | 'PROP',
): WorkEntry[] {
  const out: WorkEntry[] = [];
  for (let offset = 0; ; offset += 100) {
    const page = service.list({ projectId, workId, libraryKey, limit: 100, offset });
    out.push(...page.entries);
    if (out.length >= page.total || page.entries.length === 0) return out;
  }
}

function resolveSegmentDivisionMap(
  db: Database.Database,
  projectId: string,
  storyId: string,
  portfolioState: PortfolioProductionState,
  sceneIds: readonly string[],
): {
  sceneToDivision: Map<string, string>;
  sceneOrderInStory: Map<string, number>;
  sceneTitleById: Map<string, string>;
} {
  const activeDivisions = new Map(
    portfolioState.divisions
      .filter((item) => item.workId === storyId && !item.detachedAt)
      .map((item) => [item.id, item]),
  );
  const snapshot = new StoryService(db).getStorySnapshot(storyId, projectId);
  const sceneToAct = new Map<string, string>();
  const sceneOrderInStory = new Map<string, number>();
  const sceneTitleById = new Map<string, string>();
  let orderCounter = 0;
  for (const actWrap of snapshot.acts) {
    for (const seqWrap of actWrap.sequences) {
      for (const sceneWrap of seqWrap.scenes) {
        const sId = sceneWrap.scene.id;
        sceneToAct.set(sId, actWrap.act.id);
        sceneOrderInStory.set(sId, orderCounter++);
        sceneTitleById.set(sId, sceneWrap.scene.title || '');
      }
    }
  }
  const sceneToDivision = new Map<string, string>();
  for (const sceneId of sceneIds) {
    if (activeDivisions.has(sceneId)) {
      sceneToDivision.set(sceneId, sceneId);
      continue;
    }
    const parentActId = sceneToAct.get(sceneId);
    if (parentActId && activeDivisions.has(parentActId)) {
      sceneToDivision.set(sceneId, parentActId);
      continue;
    }
    throw new Error(`分镜引用的场次（${sceneId}）尚未在作品集时间线结构中就绪，请先保存剧本与大纲。`);
  }
  return { sceneToDivision, sceneOrderInStory, sceneTitleById };
}

function divisionHasExistingVideos(
  db: Database.Database,
  projectId: string,
  portfolioState: PortfolioProductionState,
  divisionId: string,
): boolean {
  const dailies = new DailiesTakeRepository(db).listByDivision(projectId, divisionId);
  if (dailies.some((take) => take.archivedAt === null)) {
    return true;
  }
  const activeSegIds = new Set(
    portfolioState.segments
      .filter((seg) => seg.actOrEpisodeId === divisionId && seg.state === 'ACTIVE')
      .map((seg) => seg.id),
  );
  const activeShotIds = new Set(
    portfolioState.shots
      .filter((sh) => sh.actOrEpisodeId === divisionId && sh.state === 'ACTIVE')
      .map((sh) => sh.shotId),
  );
  if (activeSegIds.size === 0 && activeShotIds.size === 0) return false;
  if (
    portfolioState.results.some(
      (res) =>
        (res.actOrEpisodeId === divisionId || (res.shotId !== undefined && activeShotIds.has(res.shotId))) &&
        res.assetId,
    )
  ) {
    return true;
  }
  return portfolioState.generationSegments.some(
    (seg) =>
      (activeSegIds.has(seg.segmentId) || (seg.shotId !== undefined && activeShotIds.has(seg.shotId))) &&
      seg.status !== 'STALE',
  );
}

export function assertPortfolioDivisionsUnlockedForSegments(
  db: Database.Database,
  projectId: string,
  workId: string,
  divisionIds: readonly string[],
  overwriteExistingVideos: boolean,
  existingState?: PortfolioProductionState,
): void {
  if (overwriteExistingVideos) return;
  const portfolioState =
    existingState ?? new PortfolioProductionRepository(db).load(projectId)?.state;
  if (!portfolioState) return;
  for (const divisionId of divisionIds) {
    if (
      portfolioState.divisions.some(
        (unit) => unit.id === divisionId && unit.workId === workId && !unit.detachedAt,
      ) &&
      divisionHasExistingVideos(db, projectId, portfolioState, divisionId)
    ) {
      throw new PortfolioVideoLockedError(
        `目标制作单元（${divisionId}）已存在手动生成的视频成片。为保护已生成成片不被覆盖，未传 overwriteExistingVideos: true 时拒绝重写该分段。`,
      );
    }
  }
}

export function applyDirectPortfolioSegmentsAndPrompts(
  db: Database.Database,
  projectId: string,
  storyId: string,
  entries: readonly ResolvedSegmentPromptPatch[],
  directorCore: DirectorCorePublicApi,
  creativeProfile?: PromptConfiguration['creativeProfile'],
): PortfolioSegmentsApplySummary {
  if (entries.length === 0) {
    return {
      divisionIds: [],
      segmentCount: 0,
      adoptedPromptCount: 0,
      beatCount: 0,
      setupCount: 0,
      editDurationSec: 0,
      rawFootageDurationSec: 0,
      shootingRatio: 0,
      segmentIdsByScene: {},
    };
  }

  new PortfolioStructureSync(db).reconcile(projectId);
  const portfolioRepo = new PortfolioProductionRepository(db);
  const loadedPortfolio = portfolioRepo.load(projectId);
  if (!loadedPortfolio) {
    throw new Error('作品集工程尚未初始化，无法写入分镜分段。');
  }
  const portfolioState = globalThis.structuredClone(loadedPortfolio.state);
  const workKind = portfolioState.works.find((w) => w.id === storyId)?.kind ?? creativeProfile;
  if (workKind === 'SHORT_DRAMA' && entries.some((entry) => (entry.patch.setups?.length ?? 0) > 0)) {
    throw new Error('短剧台仅支持线性分段（LINEAR），禁止传入多机位 setups[]。');
  }
  const uniqueSceneIds = [...new Set(entries.map((entry) => entry.sceneId))];
  const { sceneToDivision, sceneOrderInStory, sceneTitleById } = resolveSegmentDivisionMap(
    db,
    projectId,
    storyId,
    portfolioState,
    uniqueSceneIds,
  );

  const groupedByDivision = new Map<string, ResolvedSegmentPromptPatch[]>();
  for (const entry of entries) {
    const divisionId = sceneToDivision.get(entry.sceneId)!;
    const list = groupedByDivision.get(divisionId) ?? [];
    list.push(entry);
    groupedByDivision.set(divisionId, list);
  }
  for (const list of groupedByDivision.values()) {
    list.sort((a, b) => {
      const sceneOrderDiff =
        (sceneOrderInStory.get(a.sceneId) ?? 0) - (sceneOrderInStory.get(b.sceneId) ?? 0);
      if (sceneOrderDiff !== 0) return sceneOrderDiff;
      return a.patch.segmentIndex - b.patch.segmentIndex;
    });
  }

  for (const [divisionId, list] of groupedByDivision.entries()) {
    const allowOverwrite = list.every((item) => item.patch.overwriteExistingVideos === true);
    assertPortfolioDivisionsUnlockedForSegments(
      db,
      projectId,
      storyId,
      [divisionId],
      allowOverwrite,
      portfolioState,
    );
  }

  const assetsRepo = new AssetRepository(db);
  const assetRefs = new AssetReferenceService(db);
  const workEntries = new WorkEntryService(db);
  const sceneEntries = listAllWorkEntries(workEntries, projectId, storyId, 'SCENE');
  const propEntries = listAllWorkEntries(workEntries, projectId, storyId, 'PROP');
  const storyRow = db
    .prepare('SELECT title FROM t_story WHERE project_id = ? AND id = ? AND deleted_at IS NULL')
    .get(projectId, storyId) as { title: string } | undefined;
  const globalRows = db
    .prepare(
      `SELECT id FROM t_work_entry
       WHERE project_id = ? AND work_id IS NULL AND library_key IN ('SCENE', 'PROP')`,
    )
    .all(projectId) as Array<{ id: string }>;
  const globalEntries: WorkEntry[] = [];
  for (const row of globalRows) {
    try {
      globalEntries.push(workEntries.get(projectId, row.id));
    } catch {
      /* ignore unavailable entry */
    }
  }
  const seriesSharedEntries: WorkEntry[] = [];
  if (storyRow) {
    const series = findSeriesBibleForStory(db, projectId, storyRow.title, workKind);
    if (series && series.sharedAssetIds.length > 0) {
      for (const sharedId of series.sharedAssetIds) {
        try {
          const entry = workEntries.get(projectId, sharedId);
          if (entry && (entry.libraryKey === 'SCENE' || entry.libraryKey === 'PROP')) {
            seriesSharedEntries.push(entry);
          }
        } catch {
          /* ignore raw asset IDs or missing entries */
        }
      }
    }
  }
  const seenEntryIds = new Set<string>();
  const allWorkEntries: WorkEntry[] = [];
  for (const entry of [...sceneEntries, ...propEntries, ...seriesSharedEntries, ...globalEntries]) {
    if (seenEntryIds.has(entry.id)) continue;
    seenEntryIds.add(entry.id);
    allWorkEntries.push(entry);
  }

  const isActiveProjectImage = (assetId: string): boolean => {
    const asset = assetsRepo.findByIdAndProject(assetId, projectId);
    return (
      asset !== null &&
      asset.deletedAt === null &&
      asset.lifecycleState === 'ACTIVE' &&
      asset.type === 'IMAGE'
    );
  };

  const resolveSceneOrPropEntry = (ref: string): WorkEntry | undefined => {
    const trimmed = ref.trim();
    const norm = normalizeWorkName(trimmed);
    return (
      allWorkEntries.find((entry) => entry.id === trimmed) ??
      allWorkEntries.find((entry) => entry.fields['geminiAssetKey'] === trimmed) ??
      allWorkEntries.find((entry) => normalizeWorkName(entry.name) === norm)
    );
  };

  const characterService = new CharacterService(db);
  const workLink = db
    .prepare('SELECT collection_id AS collectionId FROM t_work_link WHERE project_id = ? AND story_id = ?')
    .get(projectId, storyId) as { collectionId: string | null } | undefined;
  let formalChars = characterService
    .listCharacters(
      projectId,
      workLink?.collectionId
        ? { collectionId: workLink.collectionId, archiveFilter: 'ACTIVE' }
        : { archiveFilter: 'ACTIVE' },
    )
    .filter((char) => char.archiveStatus === 'ACTIVE');
  if (!workLink?.collectionId) {
    const castRows = db
      .prepare('SELECT character_id AS characterId FROM t_cast_member WHERE project_id = ? AND story_id = ?')
      .all(projectId, storyId) as Array<{ characterId: string }>;
    if (castRows.length > 0) {
      const castIds = new Set(castRows.map((row) => row.characterId));
      const scoped = formalChars.filter((char) => castIds.has(char.id));
      if (scoped.length > 0) formalChars = scoped;
    }
  }
  const statesByCharId = new Map(
    formalChars.map((char) => [char.id, characterService.listStates(projectId, char.id)] as const),
  );

  const normalizeNameKey = (raw: string): string => raw.normalize('NFKC').trim().toLowerCase();
  const charByExactOrAlias = new Map<string, string>();
  const ambiguousCharKeys = new Set<string>();
  const registerCharKey = (rawKey: string, charId: string, overwrite = false): void => {
    const key = normalizeNameKey(rawKey);
    if (!key) return;
    if (overwrite) {
      const prev = charByExactOrAlias.get(key);
      if (prev && prev !== charId) {
        ambiguousCharKeys.add(key);
        charByExactOrAlias.delete(key);
      } else if (!ambiguousCharKeys.has(key)) {
        charByExactOrAlias.set(key, charId);
      }
      return;
    }
    if (charByExactOrAlias.has(key) || ambiguousCharKeys.has(key)) return;
    charByExactOrAlias.set(key, charId);
  };
  for (const char of formalChars) {
    registerCharKey(char.name, char.id, true);
  }
  for (const char of formalChars) {
    const bare = char.name.replace(/[（(].*?[)）]/g, '').trim();
    if (bare) registerCharKey(bare, char.id);
    const states = statesByCharId.get(char.id) ?? [];
    const defaultState = states.find((st) => st.id === char.defaultStateId);
    const aliasSources = [char.aliases, defaultState?.aliasesOverride];
    for (const src of aliasSources) {
      if (!src) continue;
      for (const token of src.split(/[,，、;/|]+/)) {
        const clean = token.trim();
        if (clean) registerCharKey(clean, char.id);
      }
    }
  }

  const findScopedCharacter = (rawName: string) => {
    const norm = normalizeNameKey(rawName);
    const matchedId = charByExactOrAlias.get(norm);
    if (matchedId) {
      return formalChars.find((char) => char.id === matchedId);
    }
    const workNorm = normalizeWorkName(rawName);
    return formalChars.find((char) => normalizeWorkName(char.name) === workNorm);
  };

  const stateMatchesLookKey = (metadataRaw: string | null | undefined, targetKey: string): boolean => {
    if (!metadataRaw) return false;
    try {
      const parsed = JSON.parse(metadataRaw) as Record<string, unknown>;
      if (parsed['lookKey'] === targetKey) return true;
      const geminiLook = parsed['geminiExchangeLook'] as Record<string, unknown> | undefined;
      if (geminiLook?.['lookKey'] === targetKey) return true;
      const wardrobe = parsed['wardrobe'] as Record<string, unknown> | undefined;
      if (wardrobe?.['lookKey'] === targetKey) return true;
    } catch {
      /* ignore metadata parse failures */
    }
    return false;
  };

  const resolveCharacterRef = (
    ref: string,
  ): { characterId: string; explicitStateId?: string } | null => {
    const trimmed = ref.trim();
    const byCharId = formalChars.find((char) => char.id === trimmed);
    if (byCharId) return { characterId: byCharId.id };

    const colonIdx = trimmed.indexOf(':');
    if (colonIdx > 0) {
      const charPartRaw = trimmed.slice(0, colonIdx).trim();
      const lookPart = trimmed.slice(colonIdx + 1).trim();
      const matchedChar =
        formalChars.find((char) => char.id === charPartRaw) ?? findScopedCharacter(charPartRaw);
      if (matchedChar) {
        const states = statesByCharId.get(matchedChar.id) ?? [];
        const matchedState = states.find(
          (st) =>
            st.id === lookPart ||
            st.name === lookPart ||
            stateMatchesLookKey(st.metadata, lookPart),
        );
        return matchedState
          ? { characterId: matchedChar.id, explicitStateId: matchedState.id }
          : { characterId: matchedChar.id };
      }
    }

    for (const char of formalChars) {
      const states = statesByCharId.get(char.id) ?? [];
      for (const st of states) {
        if (st.id === trimmed || stateMatchesLookKey(st.metadata, trimmed)) {
          return { characterId: char.id, explicitStateId: st.id };
        }
      }
    }

    const byNameOrAlias = findScopedCharacter(trimmed);
    return byNameOrAlias ? { characterId: byNameOrAlias.id } : null;
  };

  const loadedPrompt = loadOrCreatePromptWorkspaceSync(
    db,
    projectId,
    directorCore,
    creativeProfile,
  );
  const promptState = loadedPrompt.state;
  const originsMap = { ...promptState.history.origins };

  const createdDivisionIds: string[] = [];
  const segmentIdsByScene: Record<string, string[]> = {};
  let totalSegmentCount = 0;
  let totalSetupCount = 0;
  let totalAdoptedCount = 0;
  let totalEditDurationSec = 0;
  let totalRawFootageSec = 0;
  let versionCounter = 0;

  const compileAndPersistDirectPrompt = (params: {
    targetVideoModel: SegmentAndPromptPatch['targetVideoModel'];
    generationMode: SegmentAndPromptPatch['generationMode'];
    durationSec: number;
    finalCompiledPromptZh: string;
    sceneId: string;
    beatId: string;
    coreShotId: string;
    sourceFingerprint: string;
  }): string => {
    const { definition, adapter, adapterOptions, generationMode, outputMode } =
      resolveModelAndAdapter(directorCore, params.targetVideoModel, params.generationMode);
    const baseMs = Date.now() + versionCounter * 2;
    const compiledAt = new Date(baseMs).toISOString();
    const editedAt = new Date(baseMs + 1).toISOString();
    versionCounter += 1;

    const shotInput: DirectorIRV2['scenes'][number]['shots'][number] = {
      id: params.coreShotId,
      purpose: params.finalCompiledPromptZh.slice(0, 120) || 'Gemini 直写分镜',
      duration: params.durationSec,
      camera: {
        shotSize: 'medium_shot',
        movement: 'static',
      },
    };
    const directorIR: DirectorIRV2 = {
      irVersion: directorCore.DIRECTOR_IR_V2_VERSION,
      scenes: [
        {
          id: params.sceneId,
          title: sceneTitleById.get(params.sceneId) || '当前场次',
          beats: [
            {
              id: params.beatId,
              purpose: shotInput.purpose,
              event: params.finalCompiledPromptZh.slice(0, 200) || '分镜事件',
            },
          ],
          shots: [shotInput],
        },
      ],
    };
    const generationPlan = directorCore.createGenerationPlanFromShot(shotInput);
    const planSegment = generationPlan.segments[0];
    if (!planSegment) {
      throw new Error('生成导演核心片段计划失败。');
    }
    const compiled = directorCore.compilePromptVariant({
      adapter,
      adapterOptions,
      compilation: {
        directorIR,
        generationPlan,
        segment: planSegment,
      },
      history: promptState.history.core,
      createdAt: compiledAt,
    });
    const editedHistory = directorCore.editPromptVersion(
      compiled.history,
      compiled.version.id,
      params.finalCompiledPromptZh,
      editedAt,
    );
    const editedVersion = editedHistory.versions.at(-1);
    if (!editedVersion) {
      throw new Error('保存分镜提示词编辑版本失败。');
    }
    const activatedHistory = directorCore.activatePromptVersion(editedHistory, editedVersion.id);
    const versionConfig: PromptConfiguration = {
      ...(creativeProfile ? { creativeProfile } : {}),
      professionalLevel: 'director',
      tokenMode: 'balanced',
      generationMode,
      targetModel: definition.id,
      modelVersion: definition.version,
      outputMode,
      outputLanguages: { final: 'zh', dimensions: 'zh', emotion: 'zh' },
    };
    const originMeta = {
      projectId,
      sourceFingerprint: params.sourceFingerprint,
      configuration: versionConfig,
    };
    originsMap[compiled.version.id] = globalThis.structuredClone(originMeta);
    originsMap[editedVersion.id] = globalThis.structuredClone(originMeta);
    promptState.history = {
      ...promptState.history,
      core: activatedHistory,
      origins: originsMap,
      needsRegeneration: false,
    };
    return editedVersion.id;
  };

  const resolveLinkedImageAssetIds = (refs: readonly string[]): string[] => {
    const out = new Set<string>();
    for (const ref of refs) {
      if (isActiveProjectImage(ref)) {
        out.add(ref);
        continue;
      }
      const entry = resolveSceneOrPropEntry(ref);
      if (!entry) continue;
      const entryRefs = assetRefs.list(projectId, undefined, 'WORK_ENTRY', entry.id).references;
      for (const assetRef of entryRefs) {
        if (isActiveProjectImage(assetRef.assetId)) {
          out.add(assetRef.assetId);
        }
      }
    }
    return [...out];
  };

  for (const [divisionId, list] of groupedByDivision.entries()) {
    const durations = list.map((item) => item.patch.durationSec);
    const segmentEntities: PlannedSegmentEntities[] = list.map((item) => {
      const scenes: string[] = [];
      const props: string[] = [];
      for (const ref of item.patch.referenceBindings.sceneAndPropsFirst) {
        const entry = resolveSceneOrPropEntry(ref);
        if (entry) {
          if (entry.libraryKey === 'SCENE') scenes.push(entry.name);
          else if (entry.libraryKey === 'PROP') props.push(entry.name);
        }
      }
      const chars: string[] = [];
      for (const ref of item.patch.referenceBindings.charactersAndLooksSecond) {
        const resolved = resolveCharacterRef(ref);
        const char = resolved
          ? formalChars.find((candidate) => candidate.id === resolved.characterId)
          : undefined;
        if (char && !chars.includes(char.name)) chars.push(char.name);
      }
      return {
        characters: chars,
        scenes,
        props,
      };
    });

    const { segments } = overwriteSceneSegmentsInState(
      portfolioState,
      storyId,
      divisionId,
      durations,
      {
        reason: 'Gemini MCP 直接分段写入',
        maxSegmentSeconds: 30,
        segmentEntities,
      },
    );
    createdDivisionIds.push(divisionId);
    totalSegmentCount += segments.length;

    for (const [idx, item] of list.entries()) {
      const segment = segments[idx]!;
      totalEditDurationSec += item.patch.durationSec;
      const sceneSegs = segmentIdsByScene[item.sceneId] ?? [];
      sceneSegs.push(segment.id);
      segmentIdsByScene[item.sceneId] = sceneSegs;

      const linkedAssets = resolveLinkedImageAssetIds(
        item.patch.referenceBindings.sceneAndPropsFirst,
      );
      if (linkedAssets.length > 0) {
        segment.linkedAssetIds = linkedAssets;
      }

      const boundCharIds = new Set<string>();
      const bindCharacterToSegment = (ref: string): string | null => {
        const resolved = resolveCharacterRef(ref);
        if (!resolved) return null;
        if (boundCharIds.has(resolved.characterId)) return resolved.characterId;
        boundCharIds.add(resolved.characterId);
        const stateSel = resolveCharacterStateForSegment(db, projectId, resolved.characterId, {
          ...(resolved.explicitStateId ? { explicitStateId: resolved.explicitStateId } : {}),
          sceneId: item.sceneId,
        });
        const buckets = resolveCharacterStateMaterials(
          db,
          projectId,
          resolved.characterId,
          stateSel.stateId,
        );
        appendPortfolioCharacterBinding(db, portfolioState, segment.id, resolved.characterId, {
          role: '出场角色',
          ...(stateSel.stateId ? { stateId: stateSel.stateId } : {}),
          selectedAssetIds: [...buckets.allAssetIds],
          ...(buckets.costumeAssetIds.length > 0
            ? { costumeAssetIds: [...buckets.costumeAssetIds] }
            : {}),
          ...(buckets.propAssetIds.length > 0
            ? { propAssetIds: [...buckets.propAssetIds] }
            : {}),
          usage: '出场角色',
        });
        return resolved.characterId;
      };
      for (const ref of item.patch.referenceBindings.charactersAndLooksSecond) {
        bindCharacterToSegment(ref);
      }

      const segVersionId = compileAndPersistDirectPrompt({
        targetVideoModel: item.patch.targetVideoModel,
        generationMode: item.patch.generationMode,
        durationSec: item.patch.durationSec,
        finalCompiledPromptZh: item.patch.finalCompiledPromptZh,
        sceneId: item.sceneId,
        beatId: `beat-${segment.id}`,
        coreShotId: `gemini-shot-${segment.id}`,
        sourceFingerprint: `gemini-mcp:${storyId}:${item.sceneId}:${segment.id}`,
      });

      bindPortfolioPrompt(portfolioState, promptState, segment.id, segVersionId, {
        adopt: true,
        confirmReplace: true,
      });

      const setups = item.patch.setups;
      if (setups && setups.length > 0) {
        const sortedSetups = [...setups].sort((a, b) => a.setupIndex - b.setupIndex);
        const seenIndices = new Set<number>();
        segment.productionMode = 'COVERAGE';
        for (const setup of sortedSetups) {
          if (seenIndices.has(setup.setupIndex)) {
            throw new Error(
              `场次 ${item.sceneId} 第 ${item.patch.segmentIndex + 1} 拍机位编号 setupIndex=${setup.setupIndex} 重复。`,
            );
          }
          seenIndices.add(setup.setupIndex);
          if (setup.coverageStartOffsetSec + setup.coverageDurationSec > item.patch.durationSec + 1e-6) {
            throw new Error(
              `机位「${setup.label}」覆盖区间（${setup.coverageStartOffsetSec}s + ${setup.coverageDurationSec}s）超出所属 Beat 时长（${item.patch.durationSec}s）。`,
            );
          }
          const shot = appendPortfolioShot(portfolioState, segment.id, setup.label);
          shot.manualConfirmed = true;
          shot.coverageRole = setup.coverageRole;
          if (setup.cameraSlot) shot.cameraSlot = setup.cameraSlot;
          if (setup.lensMm !== undefined) shot.lensMm = setup.lensMm;
          if (setup.axisSide !== undefined) shot.axisSide = setup.axisSide;
          shot.coverageStartOffsetSec = setup.coverageStartOffsetSec;
          shot.coverageDurationSec = setup.coverageDurationSec;

          if (setup.referenceBindings) {
            shot.linkedAssetIds = resolveLinkedImageAssetIds(
              setup.referenceBindings.sceneAndPropsFirst,
            );
            const shotCharIds: string[] = [];
            for (const ref of setup.referenceBindings.charactersAndLooksSecond) {
              const resolved = resolveCharacterRef(ref);
              if (!resolved || shotCharIds.includes(resolved.characterId)) continue;
              shotCharIds.push(resolved.characterId);
              const { stateId } = resolveCharacterStateForSegment(db, projectId, resolved.characterId, {
                ...(resolved.explicitStateId ? { explicitStateId: resolved.explicitStateId } : {}),
                sceneId: item.sceneId,
              });
              const materials = resolveCharacterStateMaterials(db, projectId, resolved.characterId, stateId);
              shot.linkedAssetIds.push(...materials.allAssetIds.filter((id) => !shot.linkedAssetIds.includes(id)));
            }
            shot.targetCharacterIds = shotCharIds;
          } else {
            shot.linkedAssetIds = [...linkedAssets];
            if (boundCharIds.size > 0) {
              shot.targetCharacterIds = [...boundCharIds];
            }
          }

          const setupVersionId = compileAndPersistDirectPrompt({
            targetVideoModel: setup.targetVideoModel,
            generationMode: setup.generationMode,
            durationSec: setup.coverageDurationSec,
            finalCompiledPromptZh: setup.finalCompiledPromptZh,
            sceneId: item.sceneId,
            beatId: `beat-${segment.id}`,
            coreShotId: `gemini-setup-${shot.shotId}`,
            sourceFingerprint: `gemini-mcp:${storyId}:${item.sceneId}:${segment.id}:${shot.shotId}`,
          });

          const segBinding = bindPortfolioPrompt(
            portfolioState,
            promptState,
            segment.id,
            setupVersionId,
            { adopt: false },
          );
          const shotPromptBinding: ShotPromptBinding = {
            id: randomUUID(),
            projectId,
            workId: storyId,
            actOrEpisodeId: divisionId,
            segmentId: segment.id,
            shotId: shot.shotId,
            promptBindingId: segBinding.id,
            setupSpecHash: hashCoverageSetupSpec(shot),
            provenance: {
              sourceId: segBinding.id,
              sourceRevision: segBinding.provenance.sourceRevision,
              ...(segBinding.provenance.sourceFingerprint
                ? { sourceFingerprint: segBinding.provenance.sourceFingerprint }
                : {}),
              createdAt: nowIso(),
              confirmed: true,
            },
          };
          portfolioState.shotPromptBindings.push(shotPromptBinding);
          shot.adoptedShotPromptBindingId = shotPromptBinding.id;

          totalSetupCount += 1;
          totalAdoptedCount += 1;
          totalRawFootageSec += setup.coverageDurationSec;
        }
      } else {
        totalAdoptedCount += 1;
        totalRawFootageSec += item.patch.durationSec;
      }
    }
  }

  const validation = directorCore.validatePromptVersionHistory(promptState.history.core);
  if (!validation.valid) {
    throw new Error(
      `分镜提示词历史校验失败：${validation.errors.map((e) => `${e.path}: ${e.message}`).join('; ')}`,
    );
  }

  savePromptWorkspaceSync(
    db,
    projectId,
    loadedPrompt.revision,
    loadedPrompt.id,
    promptState,
  );
  portfolioRepo.save(projectId, portfolioState, loadedPortfolio.revision);

  const round2 = (v: number): number => Math.round(v * 100) / 100;
  const editDurationSec = round2(totalEditDurationSec);
  const rawFootageDurationSec = round2(totalRawFootageSec);
  const shootingRatio = editDurationSec > 0 ? round2(rawFootageDurationSec / editDurationSec) : 0;

  return {
    divisionIds: createdDivisionIds,
    segmentCount: totalSegmentCount,
    adoptedPromptCount: totalAdoptedCount,
    beatCount: totalSegmentCount,
    setupCount: totalSetupCount,
    editDurationSec,
    rawFootageDurationSec,
    shootingRatio,
    segmentIdsByScene,
  };
}
