/**
 * Writing Desk — 分析 overview (Pre-M14 DEC-01 + G-11)
 *
 * The 分析 tab of the approved design is a COMPUTED overview of the current 作品 ("分析项与自动检查的内容
 * 尚未冻结"). It is derived on every call from canonical data and is never stored; analysis the author
 * wants to keep is a `Note` of kind ANALYSIS.
 */

import type Database from 'better-sqlite3';
import { requireLiveStory } from './writing-desk-common';

export interface WritingOverview {
  readonly storyId: string;
  readonly acts: number;
  readonly sequences: number;
  readonly scenes: number;
  readonly beats: number;
  /** Characters (whitespace removed) of the MAIN screenplay document; 0 when there is none. */
  readonly scriptCharacters: number;
  readonly cast: number;
  readonly worldRules: number;
  readonly factions: number;
  readonly settings: number;
  /** 资料: research notes. */
  readonly research: number;
  readonly events: number;
  readonly arcPoints: number;
  /** Comments / continuity observations that are not resolved yet. */
  readonly openRemarks: number;
}

function count(db: Database.Database, sql: string, ...params: unknown[]): number {
  return (db.prepare(sql).get(...params) as { n: number }).n;
}

export class WritingOverviewService {
  constructor(private readonly db: Database.Database) {}

  get(projectId: string, storyId: string): WritingOverview {
    requireLiveStory(this.db, projectId, storyId);
    const db = this.db;
    const outline = `FROM t_story_act a WHERE a.story_id = ? AND a.project_id = ? AND a.deleted_at IS NULL`;
    const sceneJoin = `FROM t_story_scene sc
       JOIN t_story_sequence q ON q.id = sc.sequence_id AND q.deleted_at IS NULL
       JOIN t_story_act a ON a.id = q.act_id AND a.deleted_at IS NULL
       WHERE a.story_id = ? AND sc.project_id = ? AND sc.deleted_at IS NULL`;
    const world = (kind: string): number =>
      count(
        db,
        `SELECT COUNT(*) AS n FROM t_wd_world_entry WHERE project_id = ? AND story_id = ? AND kind = ? AND status <> 'SUPERSEDED'`,
        projectId,
        storyId,
        kind,
      );
    const document = db
      .prepare(
        `SELECT id FROM t_script_document WHERE project_id = ? AND story_id = ? AND document_type = 'MAIN' AND status <> 'DELETED'`,
      )
      .get(projectId, storyId) as { id: string } | undefined;
    let scriptCharacters = 0;
    if (document !== undefined) {
      const blocks = db
        .prepare('SELECT text FROM t_script_block WHERE document_id = ?')
        .all(document.id) as Array<{ text: string }>;
      for (const block of blocks) scriptCharacters += block.text.replace(/\s+/g, '').length;
    }
    return {
      storyId,
      acts: count(db, `SELECT COUNT(*) AS n ${outline}`, storyId, projectId),
      sequences: count(
        db,
        `SELECT COUNT(*) AS n FROM t_story_sequence q JOIN t_story_act a ON a.id = q.act_id AND a.deleted_at IS NULL
         WHERE a.story_id = ? AND q.project_id = ? AND q.deleted_at IS NULL`,
        storyId,
        projectId,
      ),
      scenes: count(db, `SELECT COUNT(*) AS n ${sceneJoin}`, storyId, projectId),
      beats: count(
        db,
        `SELECT COUNT(*) AS n FROM t_story_beat b
         JOIN t_story_scene sc ON sc.id = b.scene_id AND sc.deleted_at IS NULL
         JOIN t_story_sequence q ON q.id = sc.sequence_id AND q.deleted_at IS NULL
         JOIN t_story_act a ON a.id = q.act_id AND a.deleted_at IS NULL
         WHERE a.story_id = ? AND b.project_id = ? AND b.deleted_at IS NULL`,
        storyId,
        projectId,
      ),
      scriptCharacters,
      cast: count(
        db,
        'SELECT COUNT(*) AS n FROM t_cast_member WHERE project_id = ? AND story_id = ?',
        projectId,
        storyId,
      ),
      worldRules: world('RULE'),
      factions: world('FACTION'),
      settings: world('SETTING'),
      research: count(
        db,
        `SELECT COUNT(*) AS n FROM t_wd_note WHERE project_id = ? AND story_id = ? AND kind = 'RESEARCH'`,
        projectId,
        storyId,
      ),
      events: count(
        db,
        `SELECT COUNT(*) AS n FROM t_wd_event WHERE project_id = ? AND story_id = ? AND status <> 'SUPERSEDED'`,
        projectId,
        storyId,
      ),
      arcPoints: count(
        db,
        `SELECT COUNT(*) AS n FROM t_wd_arc_point WHERE project_id = ? AND story_id = ? AND status <> 'SUPERSEDED'`,
        projectId,
        storyId,
      ),
      openRemarks: count(
        db,
        `SELECT COUNT(*) AS n FROM t_wd_note WHERE project_id = ? AND story_id = ?
           AND kind IN ('COMMENT', 'CONTINUITY') AND resolved_at IS NULL`,
        projectId,
        storyId,
      ),
    };
  }
}
