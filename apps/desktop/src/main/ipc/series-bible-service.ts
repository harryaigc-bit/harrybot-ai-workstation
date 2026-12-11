import type Database from 'better-sqlite3';
import { CharacterRepository, CharacterService, CharacterStateRepository } from '@hairuibo/character-core';
import { AssetReferenceService } from '@hairuibo/asset-core';
import { generateUuid, nowIso } from '@hairuibo/database';
import { HairuiboError, STORY_ERROR_CODES } from '@hairuibo/error-codes';
import type {
  SeriesArcPlan,
  SeriesBibleGetResponse,
  SeriesBibleListResponse,
  SeriesBibleMaterializePartsRequest,
  SeriesBibleMaterializePartsResponse,
  SeriesBibleSaveRequest,
  SeriesBibleSaveResponse,
  SeriesCastAssignment,
  SeriesPartPlan,
  SeriesPlatform,
  SeriesSharedWorld,
  WorkSeriesBibleDto,
  WorkSeriesSummaryDto,
} from '@hairuibo/ipc-contracts';
import {
  WorkLinkService,
  normalizeWorkName,
  type WorkView,
} from '@hairuibo/portfolio-production';
import {
  StoryCastService,
  StoryProfileService,
  StoryService,
  WritingWorldService,
} from '@hairuibo/story-engine';
import { readWorkPackPart } from '../../shared/work-pack';
import {
  WORLD_BIBLE_PREFIX,
  WORLD_SECTIONS,
  decodeWorldSection,
  encodeWorldSection,
} from '../../shared/world-bible';
import { castWorkLocalCharacter } from './work-local-cast';
import { transferCharacterIp, type CharacterIpScope } from './character-ip-transfer';

interface SeriesMaterializeScope {
  readonly work: CharacterIpScope;
  readonly general: () => CharacterIpScope;
  readonly check: () => void;
}
interface DeferredMasterCast {
  readonly characterId: string;
  readonly storyId: string;
  readonly collectionId: string;
  readonly name: string;
  readonly roleLabel: string;
  readonly lookName: string;
}


interface SeriesBibleRow {
  id: string;
  project_id: string;
  platform: SeriesPlatform;
  series_name: string;
  target_parts_count: number;
  total_target_minutes: number | null;
  genre: string;
  tone: string;
  series_premise: string;
  arcs_json: string;
  parts_plan_json: string;
  shared_world_json: string;
  shared_asset_ids_json: string;
  cast_matrix_json: string;
  revision: number;
  created_at: string;
  updated_at: string;
}

function parseJson<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export interface SeriesTitleStyle {
  readonly compact?: boolean;
  readonly padDigits?: number;
}

function detectSeriesTitleStyle(works: ReadonlyArray<{ readonly title: string }>): SeriesTitleStyle {
  const zeroPadded = works.some((w) => /第\s*0\d+\s*部/u.test(w.title));
  const compact = works.some((w) => /第\d+部[·・]/u.test(w.title));
  return {
    ...(compact ? { compact: true } : {}),
    ...(zeroPadded ? { padDigits: 2 } : {}),
  };
}

export function formatSeriesPartTitle(
  seriesName: string,
  ordinal: number,
  subtitle: string,
  style?: SeriesTitleStyle,
): string {
  const cleanSeries = seriesName.trim();
  const cleanSub = subtitle.trim() || '待定篇';
  const padDigits = style?.padDigits ?? (style?.compact ? 2 : 1);
  const numStr = padDigits > 1 ? String(ordinal).padStart(padDigits, '0') : String(ordinal);
  if (style?.compact || padDigits > 1) {
    return `${cleanSeries}：第${numStr}部·${cleanSub}`;
  }
  return `${cleanSeries}：第 ${numStr} 部 · ${cleanSub}`;
}

function normalizePartsPlan(
  targetPartsCount: number,
  rawParts: readonly SeriesPartPlan[],
  matchedWorks: ReadonlyArray<{ work: WorkView; ordinal: number; subtitle: string }>,
  existingStoryIds: ReadonlySet<string>,
): SeriesPartPlan[] {
  const byOrdinal = new Map<number, SeriesPartPlan>();
  for (const part of rawParts) {
    if (Number.isInteger(part.ordinal) && part.ordinal >= 1) {
      byOrdinal.set(part.ordinal, {
        ordinal: part.ordinal,
        subtitle: part.subtitle,
        targetMinutes: part.targetMinutes,
        targetEpisodes: part.targetEpisodes,
        synopsis: part.synopsis,
        hookNote: part.hookNote,
        boundStoryId:
          part.boundStoryId && existingStoryIds.has(part.boundStoryId) ? part.boundStoryId : null,
      });
    }
  }
  for (const item of matchedWorks) {
    const cur = byOrdinal.get(item.ordinal);
    if (cur) {
      if (!cur.boundStoryId) {
        byOrdinal.set(item.ordinal, {
          ...cur,
          subtitle: cur.subtitle || item.subtitle,
          boundStoryId: item.work.storyId,
        });
      }
    } else {
      byOrdinal.set(item.ordinal, {
        ordinal: item.ordinal,
        subtitle: item.subtitle,
        targetMinutes: null,
        targetEpisodes: null,
        synopsis: '',
        hookNote: '',
        boundStoryId: item.work.storyId,
      });
    }
  }
  const maxOrdinal = Math.max(targetPartsCount, 1, ...Array.from(byOrdinal.keys()));
  const result: SeriesPartPlan[] = [];
  for (let ordinal = 1; ordinal <= maxOrdinal; ordinal += 1) {
    result.push(
      byOrdinal.get(ordinal) ?? {
        ordinal,
        subtitle: '',
        targetMinutes: null,
        targetEpisodes: null,
        synopsis: '',
        hookNote: '',
        boundStoryId: null,
      },
    );
  }
  return result;
}

export class SeriesBibleService {
  private readonly works: WorkLinkService;
  private readonly stories: StoryService;
  private readonly profiles: StoryProfileService;

  constructor(private readonly db: Database.Database) {
    this.works = new WorkLinkService(db);
    this.stories = new StoryService(db);
    this.profiles = new StoryProfileService(db);
  }

  private matchedWorksFor(
    allWorks: readonly WorkView[],
    platform: SeriesPlatform,
    seriesName: string,
  ): Array<{ work: WorkView; ordinal: number; subtitle: string }> {
    const result: Array<{ work: WorkView; ordinal: number; subtitle: string }> = [];
    for (const work of allWorks) {
      const workPlatform: SeriesPlatform =
        work.category === 'SHORT_DRAMA' ? 'SHORT_DRAMA' : 'MOVIE';
      if (workPlatform !== platform) continue;
      const part = readWorkPackPart(work.title);
      if (part && part.name === seriesName) {
        result.push({ work, ordinal: part.ordinal, subtitle: part.subtitle });
      }
    }
    return result.sort((a, b) => a.ordinal - b.ordinal);
  }

  private rowToDto(row: SeriesBibleRow, allWorks: readonly WorkView[]): WorkSeriesBibleDto {
    const existingStoryIds = new Set(allWorks.map((w) => w.storyId));
    const matched = this.matchedWorksFor(allWorks, row.platform, row.series_name);
    const rawParts = parseJson<SeriesPartPlan[]>(row.parts_plan_json, []);
    const partsPlan = normalizePartsPlan(
      row.target_parts_count,
      rawParts,
      matched,
      existingStoryIds,
    );
    return {
      id: row.id,
      projectId: row.project_id,
      platform: row.platform,
      seriesName: row.series_name,
      targetPartsCount: Math.max(row.target_parts_count, partsPlan.length),
      totalTargetMinutes: row.total_target_minutes,
      genre: row.genre,
      tone: row.tone,
      seriesPremise: row.series_premise,
      arcs: parseJson<SeriesArcPlan[]>(row.arcs_json, []),
      partsPlan,
      sharedWorld: parseJson<SeriesSharedWorld>(row.shared_world_json, {}),
      sharedAssetIds: parseJson<string[]>(row.shared_asset_ids_json, []),
      castMatrix: parseJson<SeriesCastAssignment[]>(row.cast_matrix_json, []),
      revision: row.revision,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  list(projectId: string, platform?: SeriesPlatform): SeriesBibleListResponse {
    const rows = (
      platform
        ? this.db
            .prepare(
              `SELECT * FROM t_work_series_bible WHERE project_id = ? AND platform = ? ORDER BY updated_at DESC`,
            )
            .all(projectId, platform)
        : this.db
            .prepare(
              `SELECT * FROM t_work_series_bible WHERE project_id = ? ORDER BY updated_at DESC`,
            )
            .all(projectId)
    ) as SeriesBibleRow[];
    const allWorks = this.works.list(projectId);
    const seen = new Set<string>();
    const records: WorkSeriesSummaryDto[] = [];

    for (const row of rows) {
      const dto = this.rowToDto(row, allWorks);
      seen.add(`${dto.platform}::${dto.seriesName}`);
      const materializedCount = dto.partsPlan.filter((p) => p.boundStoryId !== null).length;
      records.push({
        id: dto.id,
        projectId: dto.projectId,
        platform: dto.platform,
        seriesName: dto.seriesName,
        targetPartsCount: dto.targetPartsCount,
        materializedCount,
        totalTargetMinutes: dto.totalTargetMinutes,
        genre: dto.genre,
        tone: dto.tone,
        revision: dto.revision,
        hasExplicitBible: true,
      });
    }

    const implicitGroups = new Map<
      string,
      { platform: SeriesPlatform; seriesName: string; works: WorkView[]; maxOrdinal: number }
    >();
    for (const work of allWorks) {
      const workPlatform: SeriesPlatform =
        work.category === 'SHORT_DRAMA' ? 'SHORT_DRAMA' : 'MOVIE';
      if (platform && workPlatform !== platform) continue;
      const part = readWorkPackPart(work.title);
      if (!part) continue;
      const key = `${workPlatform}::${part.name}`;
      if (seen.has(key)) continue;
      const group = implicitGroups.get(key) ?? {
        platform: workPlatform,
        seriesName: part.name,
        works: [],
        maxOrdinal: 0,
      };
      group.works.push(work);
      group.maxOrdinal = Math.max(group.maxOrdinal, part.ordinal);
      implicitGroups.set(key, group);
    }

    for (const group of implicitGroups.values()) {
      records.push({
        id: null,
        projectId,
        platform: group.platform,
        seriesName: group.seriesName,
        targetPartsCount: Math.max(group.works.length, group.maxOrdinal),
        materializedCount: group.works.length,
        totalTargetMinutes: null,
        genre: '',
        tone: '',
        revision: 0,
        hasExplicitBible: false,
      });
    }

    return { records };
  }

  get(projectId: string, platform: SeriesPlatform, seriesName: string): SeriesBibleGetResponse {
    const cleanName = seriesName.trim();
    if (!cleanName) {
      throw new HairuiboError(STORY_ERROR_CODES.WORK_TITLE_INVALID, '系列名称不能为空');
    }
    const row = this.db
      .prepare(
        `SELECT * FROM t_work_series_bible WHERE project_id = ? AND platform = ? AND series_name = ?`,
      )
      .get(projectId, platform, cleanName) as SeriesBibleRow | undefined;
    const allWorks = this.works.list(projectId);
    if (row) {
      return { record: this.rowToDto(row, allWorks) };
    }
    const matched = this.matchedWorksFor(allWorks, platform, cleanName);
    const maxOrdinal = Math.max(1, ...matched.map((item) => item.ordinal));
    const existingIds = new Set(allWorks.map((w) => w.storyId));
    const partsPlan = normalizePartsPlan(maxOrdinal, [], matched, existingIds);
    const now = nowIso();
    return {
      record: {
        id: '',
        projectId,
        platform,
        seriesName: cleanName,
        targetPartsCount: partsPlan.length,
        totalTargetMinutes: null,
        genre: '',
        tone: '',
        seriesPremise: '',
        arcs: [],
        partsPlan,
        sharedWorld: {},
        sharedAssetIds: [],
        castMatrix: [],
        revision: 0,
        createdAt: now,
        updatedAt: now,
      },
    };
  }

  save(req: SeriesBibleSaveRequest): SeriesBibleSaveResponse {
    const cleanName = req.seriesName.trim();
    if (!cleanName || cleanName.length > 160) {
      throw new HairuiboError(
        STORY_ERROR_CODES.WORK_TITLE_INVALID,
        '系列名称不能为空，且不超过 160 个字',
      );
    }
    const lookupName = req.previousSeriesName?.trim() || cleanName;
    const now = nowIso();

    return this.db.transaction(() => {
      const existing = this.db
        .prepare(
          `SELECT * FROM t_work_series_bible WHERE project_id = ? AND platform = ? AND series_name = ?`,
        )
        .get(req.projectId, req.platform, lookupName) as SeriesBibleRow | undefined;

      if (
        existing &&
        req.expectedRevision !== undefined &&
        req.expectedRevision !== existing.revision
      ) {
        throw new HairuiboError(
          STORY_ERROR_CODES.STORY_VERSION_CONFLICT,
          '系列总纲已被其他窗口更新，请刷新后重试',
          { expectedRevision: req.expectedRevision, actualRevision: existing.revision },
        );
      }

      if (lookupName !== cleanName) {
        const conflict = this.db
          .prepare(
            `SELECT id FROM t_work_series_bible WHERE project_id = ? AND platform = ? AND series_name = ?`,
          )
          .get(req.projectId, req.platform, cleanName) as { id: string } | undefined;
        if (conflict && conflict.id !== existing?.id) {
          throw new HairuiboError(
            STORY_ERROR_CODES.WORK_COLLECTION_NAME_TAKEN,
            '同名系列已存在，请更换系列名称',
          );
        }
      }

      const allWorks = this.works.list(req.projectId);
      const existingIds = new Set(allWorks.map((w) => w.storyId));
      const matched = this.matchedWorksFor(allWorks, req.platform, lookupName);
      const titleStyle = detectSeriesTitleStyle(matched.map((item) => item.work));
      const targetPartsCount = Math.max(1, Math.min(200, Math.round(req.targetPartsCount)));

      const baseParts =
        req.partsPlan ??
        (existing ? parseJson<SeriesPartPlan[]>(existing.parts_plan_json, []) : []);
      const partsPlan = normalizePartsPlan(targetPartsCount, baseParts, matched, existingIds);

      if (lookupName !== cleanName) {
        for (const part of partsPlan) {
          if (!part.boundStoryId) continue;
          const existingWork = allWorks.find((w) => w.storyId === part.boundStoryId);
          const parsedExisting = existingWork ? readWorkPackPart(existingWork.title) : null;
          const nextTitle = formatSeriesPartTitle(
            cleanName,
            part.ordinal,
            part.subtitle || parsedExisting?.subtitle || '',
            titleStyle,
          );
          try {
            this.works.rename(req.projectId, part.boundStoryId, nextTitle);
          } catch {
            // Keep rename best-effort if a bound work was externally deleted or conflicts.
          }
        }
      }

      const arcs = req.arcs ?? (existing ? parseJson<SeriesArcPlan[]>(existing.arcs_json, []) : []);
      const sharedWorld =
        req.sharedWorld ??
        (existing ? parseJson<SeriesSharedWorld>(existing.shared_world_json, {}) : {});
      const sharedAssetIds =
        req.sharedAssetIds ??
        (existing ? parseJson<string[]>(existing.shared_asset_ids_json, []) : []);
      const castMatrix =
        req.castMatrix ??
        (existing ? parseJson<SeriesCastAssignment[]>(existing.cast_matrix_json, []) : []);
      const totalTargetMinutes =
        req.totalTargetMinutes !== undefined
          ? req.totalTargetMinutes
          : (existing?.total_target_minutes ?? null);
      const genre = req.genre ?? existing?.genre ?? '';
      const tone = req.tone ?? existing?.tone ?? '';
      const seriesPremise = req.seriesPremise ?? existing?.series_premise ?? '';

      if (existing) {
        const nextRevision = existing.revision + 1;
        this.db
          .prepare(
            `UPDATE t_work_series_bible
             SET series_name = ?,
                 target_parts_count = ?,
                 total_target_minutes = ?,
                 genre = ?,
                 tone = ?,
                 series_premise = ?,
                 arcs_json = ?,
                 parts_plan_json = ?,
                 shared_world_json = ?,
                 shared_asset_ids_json = ?,
                 cast_matrix_json = ?,
                 revision = ?,
                 updated_at = ?
             WHERE id = ?`,
          )
          .run(
            cleanName,
            targetPartsCount,
            totalTargetMinutes,
            genre,
            tone,
            seriesPremise,
            JSON.stringify(arcs),
            JSON.stringify(partsPlan),
            JSON.stringify(sharedWorld),
            JSON.stringify(sharedAssetIds),
            JSON.stringify(castMatrix),
            nextRevision,
            now,
            existing.id,
          );
      } else {
        const id = generateUuid();
        this.db
          .prepare(
            `INSERT INTO t_work_series_bible (
              id, project_id, platform, series_name, target_parts_count, total_target_minutes,
              genre, tone, series_premise, arcs_json, parts_plan_json, shared_world_json,
              shared_asset_ids_json, cast_matrix_json, revision, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
          )
          .run(
            id,
            req.projectId,
            req.platform,
            cleanName,
            targetPartsCount,
            totalTargetMinutes,
            genre,
            tone,
            seriesPremise,
            JSON.stringify(arcs),
            JSON.stringify(partsPlan),
            JSON.stringify(sharedWorld),
            JSON.stringify(sharedAssetIds),
            JSON.stringify(castMatrix),
            now,
            now,
          );
      }

      return { record: this.get(req.projectId, req.platform, cleanName).record };
    })();
  }

  private copySeriesLook(projectId: string, sourceId: string, targetId: string, lookName: string): void {
    if (!lookName) return;
    const characters = new CharacterService(this.db);
    const source = characters.getCharacter(projectId, sourceId);
    const sourceLook = characters.listStates(projectId, sourceId).find((state) => state.name.trim() === lookName) ??
      characters.getState(projectId, source.defaultStateId);
    const knownTarget = characters.listStates(projectId, targetId).find((state) => state.name.trim() === lookName);
    if (knownTarget?.id === sourceLook.id) return;
    const target = knownTarget ?? new CharacterStateRepository(this.db).copyFromState(
      sourceLook.id, targetId, lookName, projectId,
    );
    const refs = new AssetReferenceService(this.db);
    const activeImages = this.db.prepare(`SELECT a.id FROM t_asset a
      JOIN t_asset_version v ON v.id = a.current_version_id AND v.asset_id = a.id
      WHERE a.project_id = ? AND a.id = ? AND a.type = 'IMAGE' AND a.deleted_at IS NULL
      AND a.lifecycle_state = 'ACTIVE' AND a.health_state IN ('HEALTHY', 'UNKNOWN')`);
    const alreadyAttached = refs.list(projectId, undefined, 'CHARACTER_STATE', target.id).references
      .filter((ref) => activeImages.get(projectId, ref.assetId));
    const protectedRoles = new Set(alreadyAttached.map(({ role }) => role));
    for (const ref of refs.list(projectId, undefined, 'CHARACTER_STATE', sourceLook.id).references) {
      if (protectedRoles.has(ref.role) || !activeImages.get(projectId, ref.assetId)) continue;
      let context: Record<string, unknown> = {};
      try { context = JSON.parse(ref.context ?? '{}') as Record<string, unknown>; } catch { /* legacy references */ }
      const { workEntryId: _oldWork, ...portable } = context ?? {};
      refs.attach(projectId, ref.assetId, 'CHARACTER', 'CHARACTER_STATE', target.id, ref.role,
        { ...portable, characterId: targetId, stateId: target.id });
    }
  }

  async materializeParts(req: SeriesBibleMaterializePartsRequest, scope?: SeriesMaterializeScope): Promise<SeriesBibleMaterializePartsResponse> {
    const deferred: DeferredMasterCast[] = [];
    let general: CharacterIpScope | undefined;
    const result = this.db.transaction(() => {
      let current = this.get(req.projectId, req.platform, req.seriesName).record;
      if (!current.id) {
        current = this.save({
          projectId: req.projectId,
          platform: req.platform,
          seriesName: req.seriesName,
          targetPartsCount: current.targetPartsCount,
          partsPlan: current.partsPlan,
        }).record;
      }

      const targetSet = req.ordinals && req.ordinals.length > 0 ? new Set(req.ordinals) : null;
      const createdStoryIds: string[] = [];
      const updatedStoryIds: string[] = [];
      const allWorks = this.works.list(req.projectId);
      const existingIds = new Set(allWorks.map((w) => w.storyId));
      const seriesWorks = this.matchedWorksFor(allWorks, current.platform, current.seriesName);
      const titleStyle = detectSeriesTitleStyle(seriesWorks.map((item) => item.work));
      const worldService = new WritingWorldService(this.db);
      const characters = new CharacterService(this.db);
      const storyCast = new StoryCastService(this.db);
      const projectChars = characters.listCharacters(req.projectId, { archiveFilter: 'ACTIVE' });

      const syncSharedWorldToStory = (storyId: string): void => {
        const hasAnySharedWorld = Object.values(current.sharedWorld).some((sec) =>
          Object.values(sec ?? {}).some((val) => typeof val === 'string' && val.trim().length > 0),
        );
        if (!hasAnySharedWorld) return;
        const existingEntries = worldService.list(req.projectId, storyId, { kind: 'SETTING' });
        for (const section of WORLD_SECTIONS) {
          const sectionFields = current.sharedWorld[section.id];
          if (!sectionFields) continue;
          const hasSectionContent = Object.values(sectionFields).some(
            (val) => typeof val === 'string' && val.trim().length > 0,
          );
          if (!hasSectionContent) continue;
          const subtype = `${WORLD_BIBLE_PREFIX}${section.id}`;
          const encodedBody = encodeWorldSection(section, sectionFields);
          const existing = existingEntries.find((entry) => entry.subtype === subtype);
          if (!existing) {
            worldService.create(req.projectId, storyId, {
              kind: 'SETTING',
              title: section.title,
              subtype,
              body: encodedBody,
              status: 'DRAFT',
              origin: 'IMPORTED',
            });
          } else {
            let localEmpty = !existing.body?.trim();
            if (!localEmpty && existing.body) {
              try {
                const decoded = decodeWorldSection(existing.body, section);
                localEmpty = Object.values(decoded.fields).every((val) => !val.trim());
              } catch {
                localEmpty = false;
              }
            }
            if (localEmpty) {
              worldService.update(req.projectId, existing.id, { body: encodedBody });
            }
          }
        }
      };

      const syncCastMatrixToStory = (storyId: string, ordinal: number): void => {
        const partAssignments = current.castMatrix.filter((assignment) =>
          assignment.partBindings.some((binding) => binding.ordinal === ordinal),
        );
        if (partAssignments.length === 0) return;

        let targetCollectionId: string | null = null;
        try {
          targetCollectionId = this.works.get(req.projectId, storyId).collectionId;
        } catch {
          targetCollectionId = null;
        }
        for (const assignment of partAssignments) {
          const binding = assignment.partBindings.find((b) => b.ordinal === ordinal);
          const cleanCharName = assignment.characterName.trim();
          if (!cleanCharName) continue;
          const normCharName = normalizeWorkName(cleanCharName);

          const exact = projectChars.find((c) => c.id === assignment.characterKey);
          if (!exact && scope && targetCollectionId && assignment.characterKey &&
              assignment.characterKey !== cleanCharName) {
            general ??= scope.general();
            const master = new CharacterRepository(general.db).findByIdAndProject(assignment.characterKey, general.projectId);
            if (master?.archiveStatus === 'ACTIVE') {
              deferred.push({
                characterId: master.id, storyId, collectionId: targetCollectionId,
                name: cleanCharName, roleLabel: assignment.roleLabel.trim(), lookName: binding?.lookName.trim() ?? '',
              });
              continue;
            }
          }
          const byName = projectChars.filter((c) => normalizeWorkName(c.name) === normCharName);
          const local = byName.filter((c) => c.collectionId === targetCollectionId);
          const sourceChar = exact ?? (local.length === 1 ? local[0] : undefined) ??
            (byName.length === 1 ? byName[0] : undefined);

          let targetActorId: string | null = null;
          if (sourceChar && targetCollectionId) {
            const linked = castWorkLocalCharacter(
              this.db,
              req.projectId,
              storyId,
              targetCollectionId,
              sourceChar.id,
            );
            targetActorId = linked.characterId;
          } else if (sourceChar) {
            const members = storyCast.list(req.projectId, storyId);
            if (!members.some((m) => m.characterId === sourceChar.id)) {
              storyCast.add(
                req.projectId,
                storyId,
                sourceChar.id,
                );
            }
            targetActorId = sourceChar.id;
          } else if (targetCollectionId) {
            const created = characters.createCharacter({
              projectId: req.projectId,
              collectionId: targetCollectionId,
              name: cleanCharName,
              ...(assignment.roleLabel.trim() ? { roleLabel: assignment.roleLabel.trim() } : {}),
            });
            projectChars.push(created.character);
            storyCast.add(
              req.projectId,
              storyId,
              created.character.id,
            );
            targetActorId = created.character.id;
          }

          if (targetActorId) {
            this.copySeriesLook(req.projectId, sourceChar?.id ?? targetActorId, targetActorId, binding?.lookName.trim() ?? '');
          }

        }
      };

      const nextPartsPlan: SeriesPartPlan[] = current.partsPlan.map((part) => {
        if (targetSet && !targetSet.has(part.ordinal)) {
          return part;
        }
        const desiredTitle = formatSeriesPartTitle(
          current.seriesName,
          part.ordinal,
          part.subtitle,
          titleStyle,
        );
        let storyId =
          part.boundStoryId && existingIds.has(part.boundStoryId) ? part.boundStoryId : null;

        if (!storyId) {
          const created = this.works.createWithCategory(
            req.projectId,
            desiredTitle,
            current.platform,
          );
          storyId = created.storyId;
          existingIds.add(storyId);
          createdStoryIds.push(storyId);
        } else {
          const existingWork = allWorks.find((w) => w.storyId === storyId);
          const existingParsed = existingWork ? readWorkPackPart(existingWork.title) : null;
          const cleanSub = part.subtitle.trim();
          const shouldRename =
            Boolean(existingWork) &&
            cleanSub.length > 0 &&
            existingParsed?.subtitle !== cleanSub &&
            existingWork?.title !== desiredTitle;
          if (shouldRename) {
            try {
              this.works.rename(req.projectId, storyId, desiredTitle);
            } catch {
              // Ignore title collision if user renamed manually.
            }
          }
          updatedStoryIds.push(storyId);
        }

        const storyUpdates: {
          synopsis?: string;
          genre?: string;
          tone?: string;
        } = {};
        if (part.synopsis.trim()) storyUpdates.synopsis = part.synopsis.trim();
        if (current.genre.trim()) storyUpdates.genre = current.genre.trim();
        if (current.tone.trim()) storyUpdates.tone = current.tone.trim();
        if (Object.keys(storyUpdates).length > 0) {
          this.stories.updateStory(storyId, req.projectId, storyUpdates);
        }

        const profileUpdates: {
          targetDurationMinutes?: number | null;
          targetEpisodeCount?: number | null;
        } = {};
        if (part.targetMinutes && part.targetMinutes >= 1) {
          profileUpdates.targetDurationMinutes = part.targetMinutes;
        }
        if (part.targetEpisodes && part.targetEpisodes >= 1) {
          profileUpdates.targetEpisodeCount = part.targetEpisodes;
        }
        if (Object.keys(profileUpdates).length > 0) {
          this.profiles.setStoryProfile(req.projectId, storyId, profileUpdates);
        }

        syncSharedWorldToStory(storyId);
        syncCastMatrixToStory(storyId, part.ordinal);

        return { ...part, boundStoryId: storyId };
      });

      const saved = this.save({
        projectId: current.projectId,
        platform: current.platform,
        seriesName: current.seriesName,
        targetPartsCount: Math.max(current.targetPartsCount, nextPartsPlan.length),
        partsPlan: nextPartsPlan,
        expectedRevision: current.revision,
      });

      return {
        record: saved.record,
        createdStoryIds,
        updatedStoryIds,
      };
    })();
    if (deferred.length && scope && general) {
      const grouped = new Map<string, DeferredMasterCast[]>();
      for (const item of deferred) {
        const key = JSON.stringify([item.characterId, item.name, item.roleLabel]);
        const group = grouped.get(key) ?? [];
        group.push(item);
        grouped.set(key, group);
      }
      for (const group of grouped.values()) {
        const [master] = group;
        if (!master) continue;
        scope.check();
        const { copies } = await transferCharacterIp(scope.work, general, {
          projectId: req.projectId, direction: 'to_work', characterId: master.characterId,
          mode: 'full_copy', inWorkName: master.name,
          ...(master.roleLabel ? { inWorkRoleLabel: master.roleLabel } : {}),
          targetCollectionIds: [...new Set(group.map(({ collectionId }) => collectionId))],
        }, scope.check);
        scope.check();
        this.db.transaction(() => {
          const cast = new StoryCastService(this.db);
          for (const item of group) {
            const actor = copies.find(({ collectionId }) => collectionId === item.collectionId);
            if (!actor) continue;
            if (!cast.list(req.projectId, item.storyId).some(({ characterId }) => characterId === actor.characterId)) {
              cast.add(req.projectId, item.storyId, actor.characterId);
            }
            this.copySeriesLook(req.projectId, actor.characterId, actor.characterId, item.lookName);
          }
        })();
      }
    }
    return result;
  }
}

export function findSeriesBibleForStory(
  db: Database.Database,
  projectId: string,
  storyTitle: string,
  category?: string | null,
): WorkSeriesBibleDto | null {
  const part = readWorkPackPart(storyTitle);
  if (!part) return null;
  const platform: SeriesPlatform = category === 'SHORT_DRAMA' ? 'SHORT_DRAMA' : 'MOVIE';
  const row = db
    .prepare(
      `SELECT id FROM t_work_series_bible WHERE project_id = ? AND platform = ? AND series_name = ?`,
    )
    .get(projectId, platform, part.name) as { id: string } | undefined;
  if (!row) return null;
  return new SeriesBibleService(db).get(projectId, platform, part.name).record;
}
