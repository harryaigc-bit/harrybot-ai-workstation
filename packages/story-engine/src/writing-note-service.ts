/**
 * Writing Desk — notes (Pre-M14 DEC-01 + G-11)
 *
 * One typed `Note` replaces separate tables for research (资料), author notes, scene comments /
 * review remarks (评论 / 备注), continuity observations and analysis the author chose to SAVE.
 * Actual files stay in the Asset Engine: an attachment is an `AssetReference` (domain STORY,
 * target type STORY_NOTE) and the Asset itself is never touched. A note may be anchored to ONE
 * object of its story (scene, beat, character, world entry, event, script document); when that
 * object disappears the note is kept as a story-level note. The ephemeral overview of the 分析 tab
 * is computed elsewhere and is never stored as a note.
 */

import type Database from 'better-sqlite3';
import { AssetReferenceService } from '@hairuibo/asset-core';
import { generateUuid, nowIso } from '@hairuibo/database';
import { ASSET_ERROR_CODES, HairuiboError, STORY_ERROR_CODES } from '@hairuibo/error-codes';
import {
  WD_LIMITS,
  oneOfValue,
  optionalText,
  requireCharacter,
  requireLiveStory,
  requireStoryBeat,
  requireStoryScene,
  targetInvalid,
  wdInvalid,
  WD_ORIGINS,
  type WdOrigin,
} from './writing-desk-common';

export const NOTE_KINDS = ['RESEARCH', 'NOTE', 'COMMENT', 'CONTINUITY', 'ANALYSIS'] as const;
export type NoteKind = (typeof NOTE_KINDS)[number];
const RESOLVABLE: readonly NoteKind[] = ['COMMENT', 'CONTINUITY'];

export const NOTE_ATTACHMENT_ROLES = ['REFERENCE', 'ATTACHMENT'] as const;
export type NoteAttachmentRole = (typeof NOTE_ATTACHMENT_ROLES)[number];

export type NoteAnchorType =
  'STORY' | 'SCENE' | 'BEAT' | 'CHARACTER' | 'WORLD_ENTRY' | 'EVENT' | 'SCRIPT_DOCUMENT';

export interface NoteAnchorInput {
  readonly sceneId?: string;
  readonly beatId?: string;
  readonly characterId?: string;
  readonly worldEntryId?: string;
  readonly eventId?: string;
  readonly scriptDocumentId?: string;
}

export interface NoteAttachmentView {
  readonly referenceId: string;
  readonly assetId: string;
  readonly assetName: string;
  readonly mimeType: string;
  readonly sizeBytes: number;
  readonly role: string;
}

export interface NoteView {
  readonly id: string;
  readonly projectId: string;
  readonly storyId: string;
  readonly kind: NoteKind;
  readonly title: string | null;
  readonly body: string;
  readonly origin: WdOrigin;
  readonly resolvedAt: string | null;
  readonly anchorType: NoteAnchorType;
  readonly anchorId: string | null;
  readonly attachments: readonly NoteAttachmentView[];
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface NoteCreate {
  readonly kind: unknown;
  readonly title?: unknown;
  readonly body?: unknown;
  readonly anchor?: NoteAnchorInput;
  /** Service-level only; the IPC layer never passes it (always USER). */
  readonly origin?: unknown;
}

export interface NotePatch {
  readonly title?: unknown;
  readonly body?: unknown;
  readonly resolved?: unknown;
}

export interface NoteFilter {
  readonly kind?: unknown;
  readonly resolved?: unknown;
  readonly anchor?: NoteAnchorInput;
}

interface NoteRow {
  id: string;
  project_id: string;
  story_id: string;
  kind: NoteKind;
  title: string | null;
  body: string;
  origin: WdOrigin;
  resolved_at: string | null;
  scene_id: string | null;
  beat_id: string | null;
  character_id: string | null;
  world_entry_id: string | null;
  event_id: string | null;
  script_document_id: string | null;
  created_at: string;
  updated_at: string;
}

const ANCHOR_COLUMNS: ReadonlyArray<readonly [keyof NoteAnchorInput, string, NoteAnchorType]> = [
  ['sceneId', 'scene_id', 'SCENE'],
  ['beatId', 'beat_id', 'BEAT'],
  ['characterId', 'character_id', 'CHARACTER'],
  ['worldEntryId', 'world_entry_id', 'WORLD_ENTRY'],
  ['eventId', 'event_id', 'EVENT'],
  ['scriptDocumentId', 'script_document_id', 'SCRIPT_DOCUMENT'],
];

function notFound(noteId: string): HairuiboError {
  return new HairuiboError(STORY_ERROR_CODES.WD_NOTE_NOT_FOUND, '备注不存在', { noteId });
}

export class WritingNoteService {
  private readonly references: AssetReferenceService;

  constructor(private readonly db: Database.Database) {
    this.references = new AssetReferenceService(db);
  }

  list(projectId: string, storyId: string, filter: NoteFilter = {}): NoteView[] {
    requireLiveStory(this.db, projectId, storyId);
    const clauses = ['n.project_id = ?', 'n.story_id = ?'];
    const params: unknown[] = [projectId, storyId];
    if (filter.kind !== undefined) {
      clauses.push('n.kind = ?');
      params.push(oneOfValue('kind', filter.kind, NOTE_KINDS));
    }
    if (filter.resolved !== undefined) {
      if (typeof filter.resolved !== 'boolean') throw wdInvalid('resolved');
      clauses.push(filter.resolved ? 'n.resolved_at IS NOT NULL' : 'n.resolved_at IS NULL');
    }
    const anchor = this.singleAnchor(filter.anchor);
    if (anchor !== null) {
      clauses.push(`n.${anchor.column} = ?`);
      params.push(anchor.id);
    }
    const rows = this.db
      .prepare(
        `SELECT n.* FROM t_wd_note n WHERE ${clauses.join(' AND ')} ORDER BY n.created_at ASC, n.rowid ASC`,
      )
      .all(...params) as NoteRow[];
    return rows.map((row) => this.toView(row));
  }

  get(projectId: string, noteId: string): NoteView {
    return this.toView(this.row(projectId, noteId));
  }

  create(projectId: string, storyId: string, input: NoteCreate): NoteView {
    requireLiveStory(this.db, projectId, storyId);
    const kind = oneOfValue('kind', input.kind, NOTE_KINDS);
    const title =
      input.title === undefined ? null : optionalText('title', input.title, WD_LIMITS.title);
    const body =
      input.body === undefined ? '' : (optionalText('body', input.body, WD_LIMITS.noteBody) ?? '');
    if (title === null && body === '') throw wdInvalid('body');
    if (kind !== 'RESEARCH' && body === '') throw wdInvalid('body');
    const origin =
      input.origin === undefined ? 'USER' : oneOfValue('origin', input.origin, WD_ORIGINS);
    const anchor = this.singleAnchor(input.anchor);
    if (anchor !== null) this.checkAnchor(projectId, storyId, anchor.column, anchor.id);
    const id = generateUuid();
    const now = nowIso();
    const columns = ANCHOR_COLUMNS.map(([, column]) => column);
    this.db
      .prepare(
        `INSERT INTO t_wd_note (id, project_id, story_id, kind, title, body, origin, ${columns.join(', ')}, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ${columns.map(() => '?').join(', ')}, ?, ?)`,
      )
      .run(
        id,
        projectId,
        storyId,
        kind,
        title,
        body,
        origin,
        ...columns.map((column) =>
          anchor !== null && anchor.column === column ? anchor.id : null,
        ),
        now,
        now,
      );
    return this.get(projectId, id);
  }

  update(projectId: string, noteId: string, patch: NotePatch): NoteView {
    const row = this.row(projectId, noteId);
    const title =
      patch.title === undefined ? row.title : optionalText('title', patch.title, WD_LIMITS.title);
    const body =
      patch.body === undefined
        ? row.body
        : (optionalText('body', patch.body, WD_LIMITS.noteBody) ?? '');
    if (title === null && body === '') throw wdInvalid('body');
    if (row.kind !== 'RESEARCH' && body === '') throw wdInvalid('body');
    let resolvedAt = row.resolved_at;
    if (patch.resolved !== undefined) {
      if (typeof patch.resolved !== 'boolean' || !RESOLVABLE.includes(row.kind)) {
        throw wdInvalid('resolved');
      }
      resolvedAt = patch.resolved ? (row.resolved_at ?? nowIso()) : null;
    }
    this.db
      .prepare(
        'UPDATE t_wd_note SET title = ?, body = ?, resolved_at = ?, updated_at = ? WHERE id = ? AND project_id = ?',
      )
      .run(title, body, resolvedAt, nowIso(), noteId, projectId);
    return this.get(projectId, noteId);
  }

  /** Deletes the note and its attachment references; the Assets themselves are kept. */
  delete(projectId: string, noteId: string): void {
    this.row(projectId, noteId);
    this.db.transaction(() => {
      this.db
        .prepare(
          `DELETE FROM t_asset_reference WHERE project_id = ? AND domain_type = 'STORY'
             AND target_type = 'STORY_NOTE' AND target_id = ?`,
        )
        .run(projectId, noteId);
      this.db
        .prepare('DELETE FROM t_wd_note WHERE id = ? AND project_id = ?')
        .run(noteId, projectId);
    })();
  }

  attachAsset(
    projectId: string,
    noteId: string,
    assetId: string,
    role: unknown = 'REFERENCE',
  ): NoteView {
    this.row(projectId, noteId);
    const attachmentRole = oneOfValue('role', role, NOTE_ATTACHMENT_ROLES);
    const asset = this.db
      .prepare(
        `SELECT id FROM t_asset WHERE id = ? AND project_id = ? AND lifecycle_state = 'ACTIVE' AND deleted_at IS NULL`,
      )
      .get(assetId, projectId);
    if (asset === undefined) {
      throw new HairuiboError(ASSET_ERROR_CODES.ASSET_NOT_FOUND, '素材不存在', { assetId });
    }
    const exists = this.db
      .prepare(
        `SELECT id FROM t_asset_reference WHERE project_id = ? AND domain_type = 'STORY'
           AND target_type = 'STORY_NOTE' AND target_id = ? AND asset_id = ?`,
      )
      .get(projectId, noteId, assetId);
    if (exists !== undefined) {
      throw new HairuiboError(STORY_ERROR_CODES.WD_LINK_EXISTS, '该关联已存在', { noteId });
    }
    this.references.attach(projectId, assetId, 'STORY', 'STORY_NOTE', noteId, attachmentRole);
    this.db.prepare('UPDATE t_wd_note SET updated_at = ? WHERE id = ?').run(nowIso(), noteId);
    return this.get(projectId, noteId);
  }

  detachAsset(projectId: string, referenceId: string): NoteView {
    const reference = this.db
      .prepare(
        `SELECT target_id FROM t_asset_reference WHERE id = ? AND project_id = ?
           AND domain_type = 'STORY' AND target_type = 'STORY_NOTE'`,
      )
      .get(referenceId, projectId) as { target_id: string } | undefined;
    if (reference === undefined) {
      throw new HairuiboError(STORY_ERROR_CODES.WD_LINK_NOT_FOUND, '关联不存在', { referenceId });
    }
    this.references.detach(projectId, referenceId);
    this.db
      .prepare('UPDATE t_wd_note SET updated_at = ? WHERE id = ?')
      .run(nowIso(), reference.target_id);
    return this.get(projectId, reference.target_id);
  }

  /** Scenes and beats are soft-deleted by the Story Engine; documents by status. */
  private anchorAlive(column: string, id: string): boolean {
    const sql: Record<string, string> = {
      scene_id: 'SELECT 1 AS ok FROM t_story_scene WHERE id = ? AND deleted_at IS NULL',
      beat_id: 'SELECT 1 AS ok FROM t_story_beat WHERE id = ? AND deleted_at IS NULL',
      script_document_id:
        "SELECT 1 AS ok FROM t_script_document WHERE id = ? AND status <> 'DELETED'",
    };
    const query = sql[column];
    return query === undefined ? true : this.db.prepare(query).get(id) !== undefined;
  }

  private singleAnchor(
    anchor: NoteAnchorInput | undefined,
  ): { column: string; id: string; type: NoteAnchorType } | null {
    if (anchor === undefined) return null;
    const present = ANCHOR_COLUMNS.filter(([key]) => anchor[key] !== undefined);
    if (present.length === 0) return null;
    if (present.length > 1) {
      throw new HairuiboError(
        STORY_ERROR_CODES.WD_ANCHOR_INVALID,
        '备注只能关联到当前作品中的一个对象',
      );
    }
    const [key, column, type] = present[0] as (typeof ANCHOR_COLUMNS)[number];
    const id = anchor[key];
    if (typeof id !== 'string') throw wdInvalid(String(key));
    return { column, id, type };
  }

  private checkAnchor(projectId: string, storyId: string, column: string, id: string): void {
    switch (column) {
      case 'scene_id':
        requireStoryScene(this.db, projectId, storyId, id);
        return;
      case 'beat_id':
        requireStoryBeat(this.db, projectId, storyId, id);
        return;
      case 'character_id':
        requireCharacter(this.db, projectId, id);
        return;
      case 'world_entry_id':
        this.requireOwned('t_wd_world_entry', projectId, storyId, id);
        return;
      case 'event_id':
        this.requireOwned('t_wd_event', projectId, storyId, id);
        return;
      default: {
        const document = this.db
          .prepare(
            `SELECT id FROM t_script_document WHERE id = ? AND project_id = ? AND story_id = ? AND status <> 'DELETED'`,
          )
          .get(id, projectId, storyId);
        if (document === undefined) throw targetInvalid('scriptDocument');
      }
    }
  }

  private requireOwned(table: string, projectId: string, storyId: string, id: string): void {
    const row = this.db
      .prepare(`SELECT id FROM ${table} WHERE id = ? AND project_id = ? AND story_id = ?`)
      .get(id, projectId, storyId);
    if (row === undefined) throw targetInvalid(table);
  }

  private row(projectId: string, noteId: string): NoteRow {
    const row = this.db
      .prepare(
        `SELECT n.* FROM t_wd_note n
         JOIN t_story s ON s.id = n.story_id AND s.deleted_at IS NULL
         WHERE n.id = ? AND n.project_id = ?`,
      )
      .get(noteId, projectId) as NoteRow | undefined;
    if (row === undefined) throw notFound(noteId);
    return row;
  }

  private toView(row: NoteRow): NoteView {
    let anchorType: NoteAnchorType = 'STORY';
    let anchorId: string | null = null;
    for (const [, column, type] of ANCHOR_COLUMNS) {
      const value = (row as unknown as Record<string, string | null>)[column];
      if (value !== null && value !== undefined && this.anchorAlive(column, value)) {
        anchorType = type;
        anchorId = value;
      }
    }
    const attachments = this.db
      .prepare(
        `SELECT r.id AS reference_id, r.asset_id AS asset_id, a.name AS name, a.mime_type AS mime_type,
                a.size_bytes AS size_bytes, r.role AS role
         FROM t_asset_reference r JOIN t_asset a ON a.id = r.asset_id
         WHERE r.project_id = ? AND r.domain_type = 'STORY' AND r.target_type = 'STORY_NOTE' AND r.target_id = ?
         ORDER BY r.rowid ASC`,
      )
      .all(row.project_id, row.id) as Array<{
      reference_id: string;
      asset_id: string;
      name: string;
      mime_type: string;
      size_bytes: number;
      role: string;
    }>;
    return {
      id: row.id,
      projectId: row.project_id,
      storyId: row.story_id,
      kind: row.kind,
      title: row.title,
      body: row.body,
      origin: row.origin,
      resolvedAt: row.resolved_at,
      anchorType,
      anchorId,
      attachments: attachments.map((item) => ({
        referenceId: item.reference_id,
        assetId: item.asset_id,
        assetName: item.name,
        mimeType: item.mime_type,
        sizeBytes: item.size_bytes,
        role: item.role,
      })),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }
}
