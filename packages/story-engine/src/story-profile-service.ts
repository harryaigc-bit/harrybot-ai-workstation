/**
 * Story Profile Service — Pre-M14 G-11
 *
 * Validated persistence for the approved writing-desk fields that the Story tables have no
 * column for:
 *   - Story: 主题 (theme), 核心冲突 (coreConflict), 目标时长 (targetDurationMinutes),
 *            目标集数 (targetEpisodeCount), 目标观众 (targetAudience)
 *   - Scene: 场景目的 (purpose)
 *   - Beat: Beat 标题 (title)
 *
 * They live in the existing `metadata` JSON column of t_story / t_story_scene under the keys
 * `profile` / `purpose` / `title`, so no migration is needed and every other key in `metadata` is kept
 * as written. A `metadata` value that is not a JSON object (legacy free text) is never
 * overwritten: the write is refused instead.
 */

import type Database from 'better-sqlite3';
import { nowIso } from '@hairuibo/database';
import { HairuiboError, STORY_ERROR_CODES } from '@hairuibo/error-codes';

export const STORY_PROFILE_LIMITS = {
  textMax: 2000,
  audienceMax: 200,
  durationMinutesMax: 100_000,
  episodeCountMax: 10_000,
  purposeMax: 1000,
  beatTitleMax: 200,
} as const;

export interface StoryProfile {
  readonly storyId: string;
  readonly theme: string | null;
  readonly coreConflict: string | null;
  readonly targetDurationMinutes: number | null;
  readonly targetEpisodeCount: number | null;
  readonly targetAudience: string | null;
  readonly updatedAt: string;
}

export type StoryProfileFields = Partial<
  Pick<
    StoryProfile,
    'theme' | 'coreConflict' | 'targetDurationMinutes' | 'targetEpisodeCount' | 'targetAudience'
  >
>;

export interface ScenePurpose {
  readonly sceneId: string;
  readonly purpose: string | null;
  readonly updatedAt: string;
}

export interface BeatTitle {
  readonly beatId: string;
  readonly title: string | null;
  readonly updatedAt: string;
}

const PROFILE_KEY = 'profile';
const PURPOSE_KEY = 'purpose';
const TITLE_KEY = 'title';

function invalid(field: string): HairuiboError {
  return new HairuiboError(STORY_ERROR_CODES.STORY_PROFILE_INVALID, '故事资料不符合要求', {
    field,
  });
}

function cleanText(field: string, value: unknown, max: number): string | null {
  if (value === null) return null;
  if (typeof value !== 'string') throw invalid(field);
  const trimmed = value.trim();
  if (trimmed.length > max) throw invalid(field);
  return trimmed === '' ? null : trimmed;
}

function cleanCount(field: string, value: unknown, max: number): number | null {
  if (value === null) return null;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > max) {
    throw invalid(field);
  }
  return value;
}

function readObject(raw: string | null): Record<string, unknown> {
  if (raw === null || raw.trim() === '') return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new HairuiboError(
      STORY_ERROR_CODES.STORY_PROFILE_METADATA_UNREADABLE,
      '扩展资料的格式无法识别，未作任何修改',
    );
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new HairuiboError(
      STORY_ERROR_CODES.STORY_PROFILE_METADATA_UNREADABLE,
      '扩展资料的格式无法识别，未作任何修改',
    );
  }
  return parsed as Record<string, unknown>;
}

function ownRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

const textOrNull = (value: unknown): string | null => (typeof value === 'string' ? value : null);
const countOrNull = (value: unknown): number | null =>
  typeof value === 'number' && Number.isInteger(value) ? value : null;

export class StoryProfileService {
  constructor(private readonly db: Database.Database) {}

  getStoryProfile(projectId: string, storyId: string): StoryProfile {
    const row = this.storyRow(projectId, storyId);
    const stored = ownRecord(readObject(row.metadata)[PROFILE_KEY]);
    return {
      storyId,
      theme: textOrNull(stored['theme']),
      coreConflict: textOrNull(stored['coreConflict']),
      targetDurationMinutes: countOrNull(stored['targetDurationMinutes']),
      targetEpisodeCount: countOrNull(stored['targetEpisodeCount']),
      targetAudience: textOrNull(stored['targetAudience']),
      updatedAt: row.updated_at,
    };
  }

  /** Merge the given fields (null clears one); fields not given keep their value. */
  setStoryProfile(projectId: string, storyId: string, fields: StoryProfileFields): StoryProfile {
    const row = this.storyRow(projectId, storyId);
    const metadata = readObject(row.metadata);
    const profile = { ...ownRecord(metadata[PROFILE_KEY]) };
    const L = STORY_PROFILE_LIMITS;
    if (fields.theme !== undefined) profile['theme'] = cleanText('theme', fields.theme, L.textMax);
    if (fields.coreConflict !== undefined) {
      profile['coreConflict'] = cleanText('coreConflict', fields.coreConflict, L.textMax);
    }
    if (fields.targetAudience !== undefined) {
      profile['targetAudience'] = cleanText('targetAudience', fields.targetAudience, L.audienceMax);
    }
    if (fields.targetDurationMinutes !== undefined) {
      profile['targetDurationMinutes'] = cleanCount(
        'targetDurationMinutes',
        fields.targetDurationMinutes,
        L.durationMinutesMax,
      );
    }
    if (fields.targetEpisodeCount !== undefined) {
      profile['targetEpisodeCount'] = cleanCount(
        'targetEpisodeCount',
        fields.targetEpisodeCount,
        L.episodeCountMax,
      );
    }
    for (const key of Object.keys(profile)) if (profile[key] === null) delete profile[key];
    if (Object.keys(profile).length === 0) delete metadata[PROFILE_KEY];
    else metadata[PROFILE_KEY] = profile;
    this.db
      .prepare('UPDATE t_story SET metadata = ?, updated_at = ? WHERE id = ? AND project_id = ?')
      .run(
        Object.keys(metadata).length === 0 ? null : JSON.stringify(metadata),
        nowIso(),
        storyId,
        projectId,
      );
    return this.getStoryProfile(projectId, storyId);
  }

  getScenePurpose(projectId: string, sceneId: string): ScenePurpose {
    const row = this.sceneRow(projectId, sceneId);
    return {
      sceneId,
      purpose: textOrNull(readObject(row.metadata)[PURPOSE_KEY]),
      updatedAt: row.updated_at,
    };
  }

  setScenePurpose(projectId: string, sceneId: string, purpose: string | null): ScenePurpose {
    const row = this.sceneRow(projectId, sceneId);
    const metadata = readObject(row.metadata);
    const clean = cleanText('purpose', purpose, STORY_PROFILE_LIMITS.purposeMax);
    if (clean === null) delete metadata[PURPOSE_KEY];
    else metadata[PURPOSE_KEY] = clean;
    this.db
      .prepare(
        'UPDATE t_story_scene SET metadata = ?, updated_at = ? WHERE id = ? AND project_id = ?',
      )
      .run(
        Object.keys(metadata).length === 0 ? null : JSON.stringify(metadata),
        nowIso(),
        sceneId,
        projectId,
      );
    return this.getScenePurpose(projectId, sceneId);
  }

  /** The titles of one scene's beats, in beat order. */
  listBeatTitles(projectId: string, sceneId: string): BeatTitle[] {
    this.sceneRow(projectId, sceneId);
    const rows = this.db
      .prepare(
        `SELECT id, metadata, updated_at FROM t_story_beat
         WHERE scene_id = ? AND project_id = ? AND deleted_at IS NULL
         ORDER BY sort_order ASC, rowid ASC`,
      )
      .all(sceneId, projectId) as Array<{
      id: string;
      metadata: string | null;
      updated_at: string;
    }>;
    return rows.map((row) => ({
      beatId: row.id,
      title: textOrNull(readObject(row.metadata)[TITLE_KEY]),
      updatedAt: row.updated_at,
    }));
  }

  setBeatTitle(projectId: string, beatId: string, title: string | null): BeatTitle {
    const row = this.db
      .prepare(
        'SELECT metadata FROM t_story_beat WHERE id = ? AND project_id = ? AND deleted_at IS NULL',
      )
      .get(beatId, projectId) as { metadata: string | null } | undefined;
    if (row === undefined) {
      throw new HairuiboError(STORY_ERROR_CODES.STORY_BEAT_NOT_FOUND, 'Beat 不存在', { beatId });
    }
    const metadata = readObject(row.metadata);
    const clean = cleanText('title', title, STORY_PROFILE_LIMITS.beatTitleMax);
    if (clean === null) delete metadata[TITLE_KEY];
    else metadata[TITLE_KEY] = clean;
    const now = nowIso();
    this.db
      .prepare(
        'UPDATE t_story_beat SET metadata = ?, updated_at = ? WHERE id = ? AND project_id = ?',
      )
      .run(
        Object.keys(metadata).length === 0 ? null : JSON.stringify(metadata),
        now,
        beatId,
        projectId,
      );
    return { beatId, title: clean, updatedAt: now };
  }

  private storyRow(
    projectId: string,
    storyId: string,
  ): { metadata: string | null; updated_at: string } {
    const row = this.db
      .prepare(
        'SELECT metadata, updated_at FROM t_story WHERE id = ? AND project_id = ? AND deleted_at IS NULL',
      )
      .get(storyId, projectId) as { metadata: string | null; updated_at: string } | undefined;
    if (row === undefined) {
      throw new HairuiboError(STORY_ERROR_CODES.STORY_NOT_FOUND, '故事不存在', { storyId });
    }
    return row;
  }

  private sceneRow(
    projectId: string,
    sceneId: string,
  ): { metadata: string | null; updated_at: string } {
    const row = this.db
      .prepare(
        'SELECT metadata, updated_at FROM t_story_scene WHERE id = ? AND project_id = ? AND deleted_at IS NULL',
      )
      .get(sceneId, projectId) as { metadata: string | null; updated_at: string } | undefined;
    if (row === undefined) {
      throw new HairuiboError(STORY_ERROR_CODES.STORY_SCENE_NOT_FOUND, '场景不存在', { sceneId });
    }
    return row;
  }
}
