/**
 * Writing Desk — world entries (Pre-M14 DEC-01 + G-11)
 *
 * 世界观 tab: 世界规则 (RULE), 阵营 / 组织 (FACTION, members are Character links with a role) and
 * background setting (SETTING, free `subtype`). Locations and characters are linked, never copied.
 * Canon / draft / superseded and the origin of a record follow `writing-desk-common.ts`.
 */

import type Database from 'better-sqlite3';
import { generateUuid, nowIso } from '@hairuibo/database';
import { HairuiboError, STORY_ERROR_CODES } from '@hairuibo/error-codes';
import {
  WD_LIMITS,
  canonForCreate,
  canonForUpdate,
  listFilterStatuses,
  oneOfValue,
  optionalText,
  requireCharacter,
  requireLiveStory,
  requireLocation,
  requiredText,
  wdInvalid,
  type WdOrigin,
  type WdStatus,
} from './writing-desk-common';

export const WORLD_KINDS = ['RULE', 'FACTION', 'SETTING'] as const;
export type WorldKind = (typeof WORLD_KINDS)[number];

export interface WorldLinkView {
  readonly id: string;
  readonly characterId: string | null;
  readonly characterName: string | null;
  readonly locationId: string | null;
  readonly locationName: string | null;
  readonly role: string | null;
}

export interface WorldEntryView {
  readonly id: string;
  readonly projectId: string;
  readonly storyId: string;
  readonly kind: WorldKind;
  readonly title: string;
  readonly body: string | null;
  readonly subtype: string | null;
  readonly status: WdStatus;
  readonly origin: WdOrigin;
  readonly confirmedAt: string | null;
  readonly sortOrder: number;
  readonly links: readonly WorldLinkView[];
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface WorldEntryCreate {
  readonly kind: unknown;
  readonly title: unknown;
  readonly body?: unknown;
  readonly subtype?: unknown;
  readonly status?: unknown;
  /** Service-level only; the IPC layer never passes it (always USER). */
  readonly origin?: unknown;
}

export interface WorldEntryPatch {
  readonly title?: unknown;
  readonly body?: unknown;
  readonly subtype?: unknown;
  readonly status?: unknown;
}

export interface WorldLinkInput {
  readonly characterId?: string;
  readonly locationId?: string;
  readonly role?: unknown;
}

interface EntryRow {
  id: string;
  project_id: string;
  story_id: string;
  kind: WorldKind;
  title: string;
  body: string | null;
  subtype: string | null;
  status: WdStatus;
  origin: WdOrigin;
  confirmed_at: string | null;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

function notFound(entryId: string): HairuiboError {
  return new HairuiboError(STORY_ERROR_CODES.WD_ENTRY_NOT_FOUND, '世界观条目不存在', { entryId });
}

export class WritingWorldService {
  constructor(private readonly db: Database.Database) {}

  list(
    projectId: string,
    storyId: string,
    filter: { kind?: unknown; status?: unknown; includeSuperseded?: unknown } = {},
  ): WorldEntryView[] {
    requireLiveStory(this.db, projectId, storyId);
    const statuses = listFilterStatuses(filter.status, filter.includeSuperseded);
    const kinds =
      filter.kind === undefined ? WORLD_KINDS : [oneOfValue('kind', filter.kind, WORLD_KINDS)];
    const rows = this.db
      .prepare(
        `SELECT * FROM t_wd_world_entry WHERE project_id = ? AND story_id = ?
           AND kind IN (${kinds.map(() => '?').join(',')})
           AND status IN (${statuses.map(() => '?').join(',')})
         ORDER BY kind ASC, sort_order ASC, rowid ASC`,
      )
      .all(projectId, storyId, ...kinds, ...statuses) as EntryRow[];
    return rows.map((row) => this.toView(row));
  }

  get(projectId: string, entryId: string): WorldEntryView {
    return this.toView(this.row(projectId, entryId));
  }

  create(projectId: string, storyId: string, input: WorldEntryCreate): WorldEntryView {
    requireLiveStory(this.db, projectId, storyId);
    const kind = oneOfValue('kind', input.kind, WORLD_KINDS);
    const title = requiredText('title', input.title, WD_LIMITS.title);
    const body = input.body === undefined ? null : optionalText('body', input.body, WD_LIMITS.body);
    const subtype =
      input.subtype === undefined ? null : optionalText('subtype', input.subtype, WD_LIMITS.short);
    const now = nowIso();
    const canon = canonForCreate(input, now);
    const id = generateUuid();
    this.db.transaction(() => {
      const next = this.db
        .prepare(
          'SELECT COALESCE(MAX(sort_order), -1) + 1 AS next FROM t_wd_world_entry WHERE story_id = ? AND kind = ?',
        )
        .get(storyId, kind) as { next: number };
      this.db
        .prepare(
          `INSERT INTO t_wd_world_entry
             (id, project_id, story_id, kind, title, body, subtype, status, origin, confirmed_at, sort_order, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          projectId,
          storyId,
          kind,
          title,
          body,
          subtype,
          canon.status,
          canon.origin,
          canon.confirmedAt,
          next.next,
          now,
          now,
        );
    })();
    return this.get(projectId, id);
  }

  update(projectId: string, entryId: string, patch: WorldEntryPatch): WorldEntryView {
    const row = this.row(projectId, entryId);
    const title =
      patch.title === undefined ? row.title : requiredText('title', patch.title, WD_LIMITS.title);
    const body =
      patch.body === undefined ? row.body : optionalText('body', patch.body, WD_LIMITS.body);
    const subtype =
      patch.subtype === undefined
        ? row.subtype
        : optionalText('subtype', patch.subtype, WD_LIMITS.short);
    const now = nowIso();
    const canon =
      patch.status === undefined
        ? { status: row.status, confirmedAt: row.confirmed_at }
        : canonForUpdate({ status: row.status, confirmedAt: row.confirmed_at }, patch.status, now);
    this.db
      .prepare(
        `UPDATE t_wd_world_entry SET title = ?, body = ?, subtype = ?, status = ?, confirmed_at = ?, updated_at = ?
         WHERE id = ? AND project_id = ?`,
      )
      .run(title, body, subtype, canon.status, canon.confirmedAt, now, entryId, projectId);
    return this.get(projectId, entryId);
  }

  delete(projectId: string, entryId: string): void {
    this.row(projectId, entryId);
    this.db
      .prepare('DELETE FROM t_wd_world_entry WHERE id = ? AND project_id = ?')
      .run(entryId, projectId);
  }

  addLink(projectId: string, entryId: string, input: WorldLinkInput): WorldEntryView {
    const entry = this.row(projectId, entryId);
    const hasCharacter = typeof input.characterId === 'string';
    const hasLocation = typeof input.locationId === 'string';
    if (hasCharacter === hasLocation) throw wdInvalid('target');
    const role =
      input.role === undefined ? null : optionalText('role', input.role, WD_LIMITS.short);
    if (hasCharacter) requireCharacter(this.db, projectId, input.characterId);
    else requireLocation(this.db, projectId, input.locationId as string);
    const exists = hasCharacter
      ? this.db
          .prepare('SELECT id FROM t_wd_world_link WHERE entry_id = ? AND character_id = ?')
          .get(entryId, input.characterId)
      : this.db
          .prepare('SELECT id FROM t_wd_world_link WHERE entry_id = ? AND location_id = ?')
          .get(entryId, input.locationId);
    if (exists !== undefined) {
      throw new HairuiboError(STORY_ERROR_CODES.WD_LINK_EXISTS, '该关联已存在', { entryId });
    }
    this.db
      .prepare(
        `INSERT INTO t_wd_world_link (id, project_id, entry_id, character_id, location_id, role, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        generateUuid(),
        projectId,
        entryId,
        hasCharacter ? input.characterId : null,
        hasLocation ? input.locationId : null,
        role,
        nowIso(),
      );
    this.db
      .prepare('UPDATE t_wd_world_entry SET updated_at = ? WHERE id = ?')
      .run(nowIso(), entry.id);
    return this.get(projectId, entryId);
  }

  removeLink(projectId: string, linkId: string): WorldEntryView {
    const link = this.db
      .prepare('SELECT entry_id FROM t_wd_world_link WHERE id = ? AND project_id = ?')
      .get(linkId, projectId) as { entry_id: string } | undefined;
    if (link === undefined) {
      throw new HairuiboError(STORY_ERROR_CODES.WD_LINK_NOT_FOUND, '关联不存在', { linkId });
    }
    this.db.prepare('DELETE FROM t_wd_world_link WHERE id = ?').run(linkId);
    this.db
      .prepare('UPDATE t_wd_world_entry SET updated_at = ? WHERE id = ?')
      .run(nowIso(), link.entry_id);
    return this.get(projectId, link.entry_id);
  }

  private row(projectId: string, entryId: string): EntryRow {
    const row = this.db
      .prepare(
        `SELECT e.* FROM t_wd_world_entry e
         JOIN t_story s ON s.id = e.story_id AND s.deleted_at IS NULL
         WHERE e.id = ? AND e.project_id = ?`,
      )
      .get(entryId, projectId) as EntryRow | undefined;
    if (row === undefined) throw notFound(entryId);
    return row;
  }

  private toView(row: EntryRow): WorldEntryView {
    const links = this.db
      .prepare(
        `SELECT l.id AS id, l.character_id AS character_id, c.name AS character_name,
                l.location_id AS location_id, loc.name AS location_name, l.role AS role
         FROM t_wd_world_link l
         LEFT JOIN t_character c ON c.id = l.character_id
         LEFT JOIN t_location loc ON loc.id = l.location_id
         WHERE l.entry_id = ? ORDER BY l.rowid ASC`,
      )
      .all(row.id) as Array<{
      id: string;
      character_id: string | null;
      character_name: string | null;
      location_id: string | null;
      location_name: string | null;
      role: string | null;
    }>;
    return {
      id: row.id,
      projectId: row.project_id,
      storyId: row.story_id,
      kind: row.kind,
      title: row.title,
      body: row.body,
      subtype: row.subtype,
      status: row.status,
      origin: row.origin,
      confirmedAt: row.confirmed_at,
      sortOrder: row.sort_order,
      links: links.map((link) => ({
        id: link.id,
        characterId: link.character_id,
        characterName: link.character_name,
        locationId: link.location_id,
        locationName: link.location_name,
        role: link.role,
      })),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }
}
