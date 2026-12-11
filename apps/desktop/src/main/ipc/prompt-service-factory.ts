import { resolveCoverageCharacters } from './coverage-character-names';
import { findSeriesBibleForStory } from './series-bible-service';
import { app, powerSaveBlocker } from 'electron';
import { join } from 'node:path';
import { mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { PromptWorkspaceRepository } from '@hairuibo/prompt-workspace';
import { createAntigravityPlanningAdapter } from '../agent/antigravity-planning';
import { findGeminiCommand, launchGemini } from '../agent/gemini-rpc';
import { CharacterService } from '@hairuibo/character-core';
import { AssetReferenceService, AssetRepository } from '@hairuibo/asset-core';
import { LocationRepository } from '@hairuibo/database';
import { readPromptMedia } from '@hairuibo/prompt-engine';
import type { PromptRequestScope } from '@hairuibo/ipc-contracts';
import {
  getSharedProjectSession,
  getGlobalDatabase,
  getRegistryDatabase,
} from './project-session-access';
import { PromptSessionGuard } from './prompt-session-guard';
import { PromptWorkspaceService } from './prompt-workspace-service';
import { createPromptFactReaders } from './prompt-fact-readers';
import { createPromptModelProfiles } from './prompt-model-profiles';
import { readReferencedPromptVersionIds } from './prompt-referenced-versions';
import { getReferenceLibraryHost } from './reference-library-handlers';
import { trackForWork } from '../reference-library/format-track';
import { retrieveCustomLibraryFacts } from '../reference-library/custom-retrieval';
import {
  PortfolioCoverageService,
  PortfolioProductionRepository,
  PortfolioProductionService,
  PortfolioPromptFillService,
  PortfolioStructureSync,
} from '@hairuibo/portfolio-production';
import { MAX_TIMELINE_SEGMENT_SECONDS } from '@hairuibo/portfolio-domain';
import { HairuiboError } from '@hairuibo/error-codes';
function listWorkScopedActiveCharacters(
  db: ReturnType<ReturnType<typeof getSharedProjectSession>['getDb']>,
  projectId: string,
  workId: string,
) {
  const charSvc = new CharacterService(db);
  const workRow = db
    .prepare('SELECT collection_id AS collectionId FROM t_work_link WHERE project_id = ? AND story_id = ?')
    .get(projectId, workId) as { collectionId: string | null } | undefined;
  if (workRow?.collectionId) {
    return charSvc.listCharacters(projectId, {
      collectionId: workRow.collectionId,
      archiveFilter: 'ACTIVE',
    });
  }
  const castRows = db
    .prepare('SELECT character_id AS characterId FROM t_cast_member WHERE project_id = ? AND story_id = ?')
    .all(projectId, workId) as Array<{ characterId: string }>;
  const allActive = charSvc.listCharacters(projectId, { archiveFilter: 'ACTIVE' });
  if (castRows.length > 0) {
    const castIds = new Set(castRows.map((r) => r.characterId));
    const filtered = allActive.filter((c) => castIds.has(c.id));
    if (filtered.length > 0) return filtered;
  }
  return allActive;
}

function buildWorkCharacterNameLookup(
  db: ReturnType<ReturnType<typeof getSharedProjectSession>['getDb']>,
  projectId: string,
  chars: readonly ReturnType<CharacterService['listCharacters']>[number][],
): Map<string, string> {
  const normalizeKey = (raw: string): string => raw.normalize('NFKC').trim().toLowerCase();
  const formalByKey = new Map<string, string>();
  const ambiguousFormal = new Set<string>();
  for (const c of chars) {
    const key = normalizeKey(c.name);
    if (!key) continue;
    const prev = formalByKey.get(key);
    if (prev && prev !== c.id) {
      ambiguousFormal.add(key);
      formalByKey.delete(key);
    } else if (!ambiguousFormal.has(key)) {
      formalByKey.set(key, c.id);
    }
  }
  const defaultStateAliases = new Map<string, string>();
  const stateRows = db
    .prepare(
      'SELECT id, aliases_override AS aliasesOverride FROM t_character_state WHERE project_id = ? AND aliases_override IS NOT NULL',
    )
    .all(projectId) as Array<{ id: string; aliasesOverride: string | null }>;
  for (const row of stateRows) {
    if (row.aliasesOverride?.trim()) defaultStateAliases.set(row.id, row.aliasesOverride);
  }
  const aliasByKey = new Map<string, string>();
  const ambiguousAlias = new Set<string>();
  const registerAlias = (rawAlias: string, charId: string): void => {
    const key = normalizeKey(rawAlias);
    if (!key || formalByKey.has(key) || ambiguousFormal.has(key)) return;
    const prev = aliasByKey.get(key);
    if (prev && prev !== charId) {
      ambiguousAlias.add(key);
      aliasByKey.delete(key);
    } else if (!ambiguousAlias.has(key)) {
      aliasByKey.set(key, charId);
    }
  };
  for (const c of chars) {
    const bare = c.name.replace(/[（(].*?[)）]/g, '').trim();
    if (bare) registerAlias(bare, c.id);
    const aliasSources = [
      c.aliases,
      c.defaultStateId ? defaultStateAliases.get(c.defaultStateId) : undefined,
    ];
    for (const src of aliasSources) {
      if (!src) continue;
      for (const part of src.split(/[,，、;/|]+/)) {
        const trimmed = part.trim();
        if (trimmed) registerAlias(trimmed, c.id);
      }
    }
  }
  const merged = new Map<string, string>(formalByKey);
  for (const [k, v] of aliasByKey) merged.set(k, v);
  return merged;
}

let cached: {
  sessionId: string;
  service: Promise<PromptWorkspaceService>;
  guard: PromptSessionGuard;
} | null = null;
export async function getPromptWorkspaceService(
  request: PromptRequestScope,
): Promise<PromptWorkspaceService> {
  const owner = getSharedProjectSession();
  const current = (): ReturnType<typeof owner.getCurrentContext> => owner.getCurrentContext();
  if (cached && cached.sessionId !== current()?.sessionId) disposePromptWorkspaceService();
  const guard = cached?.guard ?? new PromptSessionGuard(current);
  const token = guard.begin(request, false);
  if (!cached) {
    const context = current();
    guard.check(token);
    if (!context) guard.check(token);
    const db = owner.getDb();
    const service = Promise.all([getGlobalDatabase(), getRegistryDatabase()]).then(
      ([globalDb, registryDb]) => {
        guard.check(token);
        return new PromptWorkspaceService({
          repository: new PromptWorkspaceRepository(db),
          referenceTrack: (scope) => trackForWork(db, request.projectId, scope),
          production: () =>
            new PortfolioProductionRepository(db).load(request.projectId)?.state ?? null,
          sceneMaterialCatalog: ({ projectId, workId }) => {
            const pushUnique = (list: string[], value: string | null | undefined): void => {
              const trimmed = value?.trim();
              if (trimmed && !list.includes(trimmed)) list.push(trimmed);
            };
            const characters: string[] = [];
            const scenes: string[] = [];
            const props: string[] = [];
            try {
              for (const char of listWorkScopedActiveCharacters(db, projectId, workId)) {
                pushUnique(characters, char.name);
              }
            } catch {
              /* Optional character catalog. */
            }
            try {
              const rows = db
                .prepare(
                  `SELECT library_key AS libraryKey, name
                   FROM t_work_entry
                   WHERE project_id = ? AND (work_id = ? OR work_id IS NULL)
                     AND library_key IN ('SCENE', 'PROP', 'COSTUME')
                   ORDER BY updated_at DESC`,
                )
                .all(projectId, workId) as { libraryKey: string; name: string }[];
              for (const row of rows) {
                if (row.libraryKey === 'SCENE') pushUnique(scenes, row.name);
                else pushUnique(props, row.name);
              }
            } catch {
              /* Optional work entry catalog. */
            }
            try {
              const storyRow = db
                .prepare('SELECT title FROM t_story WHERE project_id = ? AND id = ? AND deleted_at IS NULL')
                .get(projectId, workId) as { title: string } | undefined;
              const linkRow = db
                .prepare('SELECT category FROM t_work_link WHERE project_id = ? AND story_id = ?')
                .get(projectId, workId) as { category: string | null } | undefined;
              const series = storyRow
                ? findSeriesBibleForStory(db, projectId, storyRow.title, linkRow?.category)
                : null;
              if (series && series.sharedAssetIds.length > 0) {
                const placeholders = series.sharedAssetIds.map(() => '?').join(',');
                const sharedRows = db
                  .prepare(
                    `SELECT library_key AS libraryKey, name
                     FROM t_work_entry
                     WHERE project_id = ? AND id IN (${placeholders})
                       AND library_key IN ('SCENE', 'PROP', 'COSTUME')`,
                  )
                  .all(projectId, ...series.sharedAssetIds) as { libraryKey: string; name: string }[];
                for (const row of sharedRows) {
                  if (row.libraryKey === 'SCENE') pushUnique(scenes, row.name);
                  else pushUnique(props, row.name);
                }
              }
            } catch {
              /* Optional series shared asset catalog. */
            }
            try {
              const locs = new LocationRepository(db).findByProjectId(projectId, {
                includeArchived: false,
                limit: 500,
              }).records;
              for (const loc of locs) pushUnique(scenes, loc.name);
            } catch {
              /* Optional location catalog. */
            }
            return { characters, scenes, props };
          },
          syncSceneSegments: async (input) => {
            if (current()?.readOnly) {
              return { changed: false, count: 0, totalSeconds: 0, skippedReason: '项目当前为只读模式' };
            }
            const productionService = new PortfolioProductionService(
              db,
              undefined,
              MAX_TIMELINE_SEGMENT_SECONDS,
            );
            let existing = productionService.repository.load(input.projectId);
            if (
              !existing ||
              !existing.state.divisions.some(
                (item) =>
                  item.id === input.actOrEpisodeId &&
                  item.workId === input.workId &&
                  !item.detachedAt,
              )
            ) {
              existing = new PortfolioStructureSync(db).reconcile(input.projectId);
            }
            const loaded = existing;
            if (
              !loaded ||
              !loaded.state.divisions.some(
                (item) =>
                  item.id === input.actOrEpisodeId &&
                  item.workId === input.workId &&
                  !item.detachedAt,
              )
            ) {
              return {
                changed: false,
                count: 0,
                totalSeconds: 0,
                skippedReason: '作品集中尚未找到对应场次',
              };
            }
            const totalSeconds =
              Math.round(input.segmentDurations.reduce((sum, d) => sum + d, 0) * 10) / 10;
            try {
              const clampedMax = Math.min(
                MAX_TIMELINE_SEGMENT_SECONDS,
                Math.max(5, input.maxSegmentSeconds),
              );
              const saved = input.overwriteExisting
                ? productionService.overwriteSceneSegments(
                    input.projectId,
                    loaded.revision,
                    input.workId,
                    input.actOrEpisodeId,
                    input.segmentDurations,
                    {
                      maxSegmentSeconds: clampedMax,
                      reason: input.snapshotReason ?? '覆盖生成前自动备份',
                      ...(input.segmentEntities ? { segmentEntities: input.segmentEntities } : {}),
                    },
                  )
                : productionService.alignSceneDuration(
                    input.projectId,
                    loaded.revision,
                    input.workId,
                    input.actOrEpisodeId,
                    totalSeconds,
                    {
                      maxSegmentSeconds: clampedMax,
                      segmentDurations: input.segmentDurations,
                      replaceEmptySegments: true,
                      ...(input.segmentEntities ? { segmentEntities: input.segmentEntities } : {}),
                    },
                  );
              if (input.segmentEntities && input.segmentEntities.length > 0) {
                try {
                  await productionService.syncSceneAssets(
                    input.projectId,
                    saved.revision,
                    input.workId,
                    input.actOrEpisodeId,
                  );
                } catch {
                  /* Best-effort immediate per-segment character & material sync after segmentation. */
                }
              }
              return {
                changed: saved.revision !== loaded.revision,
                count: input.segmentDurations.length,
                totalSeconds,
                segmentIds: saved.state.segments
                  .filter(
                    (segment) =>
                      segment.workId === input.workId &&
                      segment.actOrEpisodeId === input.actOrEpisodeId &&
                      segment.state === 'ACTIVE',
                  )
                  .sort((a, b) => a.order - b.order)
                  .map((segment) => segment.id),
              };
            } catch (err) {
              if (err instanceof HairuiboError) {
                return {
                  changed: false,
                  count: input.segmentDurations.length,
                  totalSeconds,
                  skippedReason: err.message,
                };
              }
              throw err;
            }
          },
          guard,
          readers: createPromptFactReaders(db, globalDb),
          ...createPromptModelProfiles(registryDb, request.projectId),
          media: (asset) => readPromptMedia(request.projectId, asset, context?.projectRoot ?? ''),
          referencedVersionIds: (projectId) => readReferencedPromptVersionIds(db, projectId),
          referenceLibrary: () => getReferenceLibraryHost().library(),
          customLibrary: (briefText, workId) =>
            retrieveCustomLibraryFacts({
              projectDb: db,
              globalDb,
              projectId: request.projectId,
              workId,
              briefText,
            }),
          acquireWakeLock: () => {
            try {
              const blockerId = powerSaveBlocker.start('prevent-app-suspension');
              return () => {
                try {
                  if (powerSaveBlocker.isStarted(blockerId)) powerSaveBlocker.stop(blockerId);
                } catch {
                  /* ignore */
                }
              };
            } catch {
              return () => undefined;
            }
          },
          fillPortfolioBatch: async (input) => {
            if (current()?.readOnly) return;
            const repo = new PortfolioProductionRepository(db);
            const loaded = repo.load(input.projectId);
            if (!loaded) return;
            await new PortfolioPromptFillService(db).fill(
              input.projectId,
              loaded.revision,
              input.workId,
              input.actOrEpisodeId,
              input.resultId,
              input.versionIds,
              'update-existing',
            );
          },
          describeImageAsset: async (input) => {
            const extractFromMeta = (raw: unknown): string | null => {
              let obj: Record<string, unknown> | null = null;
              if (typeof raw === 'string') {
                try {
                  const parsed: unknown = JSON.parse(raw);
                  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
                    obj = parsed as Record<string, unknown>;
                  }
                } catch {
                  return null;
                }
              } else if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
                obj = raw as Record<string, unknown>;
              }
              if (!obj) return null;
              for (const key of [
                'generationPrompt',
                'prompt',
                'visualDescription',
                'positivePrompt',
                'caption',
              ]) {
                const value = obj[key];
                if (typeof value === 'string' && value.trim()) return value.trim();
              }
              return null;
            };
            try {
              const row = db
                .prepare('SELECT description, metadata FROM t_asset WHERE id = ? AND project_id = ?')
                .get(input.assetId, input.projectId) as
                | { description: string | null; metadata: string | null }
                | undefined;
              const existingDesc = row?.description?.trim();
              if (existingDesc) return existingDesc;
              const metaDesc = extractFromMeta(row?.metadata);
              if (metaDesc) return metaDesc;
              try {
                findGeminiCommand();
              } catch {
                return null;
              }
              const cwd = join(app.getPath('userData'), 'director-planning');
              mkdirSync(cwd, { recursive: true });
              const directory =
                'hairuibo-director-' +
                createHash('sha256').update(app.getPath('userData')).digest('hex').slice(0, 12);
              const captionAdapter = await createAntigravityPlanningAdapter({
                cwd,
                signal: input.signal,
                preferredModel: 'gemini-3.8-flash-low',
                launch: () => launchGemini(cwd, directory),
              });
              try {
                if (
                  captionAdapter.capabilities?.supportsImages !== true &&
                  captionAdapter.capabilities?.multimodal !== true
                ) {
                  return null;
                }
                const res = await captionAdapter.generate({
                  purpose: 'quick_generate',
                  responseFormat: 'json',
                  systemPrompt:
                    '你是资深影视美术监督。请观察附带参考图并只返回一个 JSON 对象：{"description":"..."}。description 需用 60-120 字简洁中文准确概括画面主体特征、场景环境、光线色调与核心道具，不得包含 Markdown 或多余解释。',
                  prompt: `请为参考图（名称：${input.label}）生成客观视觉描述。`,
                  attachments: [
                    { kind: 'image', mimeType: input.mimeType, data: input.base64 },
                  ],
                  metadata: { stage: 'image_caption' },
                });
                const cleaned = (res.text ?? '')
                  .trim()
                  .replace(/^```(?:json)?\s*/i, '')
                  .replace(/\s*```$/i, '')
                  .trim();
                let caption = '';
                try {
                  const parsed = JSON.parse(cleaned) as { description?: unknown };
                  if (typeof parsed.description === 'string') caption = parsed.description.trim();
                } catch {
                  if (cleaned.length <= 300) caption = cleaned;
                }
                if (!caption) return null;
                if (!current()?.readOnly) {
                  db.prepare('UPDATE t_asset SET description = ? WHERE id = ? AND project_id = ?').run(
                    caption,
                    input.assetId,
                    input.projectId,
                  );
                }
                return caption;
              } finally {
                captionAdapter.dispose();
              }
            } catch {
              return null;
            }
          },
          blockingCameraHints: (projectId, presetId) => {
            const rows = db
              .prepare(
                `SELECT bcs.id, bcs.camera_slot AS cameraSlot, bcs.shot_size AS shotSize, bcs.lens_ref AS lensRef
                 FROM t_blocking_camera_setup bcs
                 JOIN t_blocking_preset bp ON bp.id = bcs.preset_id
                 WHERE bcs.preset_id = ? AND bp.project_id = ? AND bp.deleted_at IS NULL
                 ORDER BY bcs.rowid ASC`,
              )
              .all(presetId, projectId) as Array<{
              id: string;
              cameraSlot: string;
              shotSize: string | null;
              lensRef: string | null;
            }>;
            return rows;
          },
          seriesBible: (projId, storyTitle, category) =>
            findSeriesBibleForStory(db, projId, storyTitle, category),
          resolveSeriesSharedAssets: (projId, sharedAssetIds) => {
            if (sharedAssetIds.length === 0) return [];
            const assetRepo = new AssetRepository(db);
            const assetRefs = new AssetReferenceService(db);
            const resolved: Array<{ assetId: string; name: string; libraryKey?: string }> = [];
            const seenAssetIds = new Set<string>();
            const isHealthyImage = (assetId: string): { id: string; name: string } | null => {
              const asset = assetRepo.findByIdAndProject(assetId, projId);
              if (
                !asset ||
                asset.deletedAt !== null ||
                asset.lifecycleState !== 'ACTIVE' ||
                asset.type !== 'IMAGE'
              ) {
                return null;
              }
              return { id: asset.id, name: asset.name };
            };
            const findEntryStmt = db.prepare(
              `SELECT id, name, library_key AS libraryKey FROM t_work_entry WHERE project_id = ? AND id = ?`,
            );
            for (const sharedId of sharedAssetIds) {
              const entry = findEntryStmt.get(projId, sharedId) as
                | { id: string; name: string; libraryKey: string }
                | undefined;
              if (entry) {
                const refs = assetRefs.list(projId, undefined, 'WORK_ENTRY', entry.id).references;
                for (const ref of refs) {
                  if (seenAssetIds.has(ref.assetId)) continue;
                  const img = isHealthyImage(ref.assetId);
                  if (!img) continue;
                  seenAssetIds.add(img.id);
                  resolved.push({
                    assetId: img.id,
                    name: entry.name,
                    libraryKey: entry.libraryKey,
                  });
                }
                continue;
              }
              if (seenAssetIds.has(sharedId)) continue;
              const directImg = isHealthyImage(sharedId);
              if (directImg) {
                seenAssetIds.add(directImg.id);
                resolved.push({ assetId: directImg.id, name: directImg.name });
              }
            }
            return resolved;
          },
          applyCoverageSheet: async (input) => {
            if (current()?.readOnly) return undefined;
            const prodRepo = new PortfolioProductionRepository(db);
            let existing = prodRepo.load(input.projectId);
            if (
              !existing ||
              !existing.state.divisions.some(
                (item) =>
                  item.id === input.actOrEpisodeId &&
                  item.workId === input.workId &&
                  !item.detachedAt,
              )
            ) {
              existing = new PortfolioStructureSync(db).reconcile(input.projectId);
            }
            if (!existing) return undefined;
            const chars = listWorkScopedActiveCharacters(db, input.projectId, input.workId);
            const charIdByName = buildWorkCharacterNameLookup(db, input.projectId, chars);
            const droppedCharacterNames = new Set<string>();
            const beats = input.beats.map((beat) => ({
              ...(beat.sourceBeatId ? { sourceBeatId: beat.sourceBeatId } : {}),
              durationSeconds: beat.durationSeconds,
              ...(beat.characters ? { plannedCharacters: [...beat.characters] } : {}),
              ...(beat.scenes ? { plannedScenes: [...beat.scenes] } : {}),
              ...(beat.props ? { plannedProps: [...beat.props] } : {}),
              setups: beat.setups.map((setup) => {
                const resolved = resolveCoverageCharacters(setup.targetCharacterNames ?? [], charIdByName);
                const { targetCharacterIds } = resolved;
                for (const name of resolved.droppedCharacterNames) droppedCharacterNames.add(name);
                return {
                  label: setup.label,
                  ...(setup.notes ? { notes: setup.notes } : {}),
                  coverageRole: setup.coverageRole,
                  ...(setup.cameraSlot ? { cameraSlot: setup.cameraSlot } : {}),
                  ...(setup.blockingCameraSetupId
                    ? { blockingCameraSetupId: setup.blockingCameraSetupId }
                    : {}),
                  ...(setup.lensMm !== undefined ? { lensMm: setup.lensMm } : {}),
                  ...(setup.axisSide !== undefined ? { axisSide: setup.axisSide } : {}),
                  ...(setup.targetCharacterNames !== undefined ? { targetCharacterIds } : {}),
                  coverageStartOffsetSec: setup.coverageStartOffsetSec,
                  coverageDurationSec: setup.coverageDurationSec,
                };
              }),
            }));
            const saved = new PortfolioCoverageService(db).applyCoverageSheet(
              input.projectId,
              existing.revision,
              input.workId,
              input.actOrEpisodeId,
              {
                reason: input.reason ?? 'AI 多机位拆表同步',
                ...(input.maxSegmentSeconds !== undefined
                  ? { maxSegmentSeconds: input.maxSegmentSeconds }
                  : {}),
                beats,
              },
            );
            const activeSegs = saved.state.segments.filter(
              (s) =>
                s.workId === input.workId &&
                s.actOrEpisodeId === input.actOrEpisodeId &&
                s.state === 'ACTIVE',
            );
            const segIds = new Set(activeSegs.map((s) => s.id));
            const setupCount = saved.state.shots.filter(
              (sh) => sh.state === 'ACTIVE' && segIds.has(sh.segmentId),
            ).length;
            const totalSeconds =
              Math.round(activeSegs.reduce((sum, s) => sum + s.durationSeconds, 0) * 10) / 10;
            const dropped = [...droppedCharacterNames];
            if (dropped.length) console.warn('[coverage] Unknown character names omitted:', dropped);
            return { segmentCount: activeSegs.length, setupCount, totalSeconds, droppedCharacterNames: dropped };
          },
        });
      },
    );
    cached = { sessionId: request.sessionId, service, guard };
    void service.catch(() => {
      if (cached?.service === service) cached = null;
    });
  }
  const service = await cached.service;
  guard.check(token);
  return service;
}
export function disposePromptWorkspaceService(): void {
  const previous = cached;
  cached = null;
  previous?.guard.dispose();
  void previous?.service.then((service) => service.dispose()).catch(() => undefined);
}
