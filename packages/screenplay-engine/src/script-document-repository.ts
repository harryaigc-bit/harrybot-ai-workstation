/**
 * Script Document Repository (M07)
 *
 * CRUD operations for the t_script_document table.
 * Follows the pattern from StoryRepository (M06).
 *
 * Uses row['column'] bracket notation for TS4111 compatibility.
 */

import type Database from 'better-sqlite3';
import { HairuiboError, DB_ERROR_CODES } from '@hairuibo/error-codes';
import { generateUuid, nowIso } from '@hairuibo/database';
import type { ScriptDocument, CreateScriptDocumentInput, UpdateScriptDocumentInput } from './types';
import { assertDefined } from '@hairuibo/shared-types';

export class ScriptDocumentRepository {
  private readonly db: Database.Database;
  private readonly tableName = 't_script_document';

  constructor(db: Database.Database) {
    this.db = db;
  }

  // ---- Mapping ----

  private mapRow(row: Record<string, unknown>): ScriptDocument {
    return {
      id: row['id'] as string,
      projectId: row['project_id'] as string,
      storyId: row['story_id'] as string,
      title: row['title'] as string,
      documentType: row['document_type'] as ScriptDocument['documentType'],
      schemaVersion: row['schema_version'] as number,
      contentVersion: row['content_version'] as number,
      status: row['status'] as ScriptDocument['status'],
      currentVersionId: row['current_version_id'] as string | null,
      metadata: row['metadata'] as string | null,
      createdAt: row['created_at'] as string,
      updatedAt: row['updated_at'] as string,
    };
  }

  // ---- Find ----

  findById(id: string, projectId: string): ScriptDocument | null {
    const row = this.db
      .prepare(
        `SELECT * FROM ${this.tableName} WHERE id = ? AND project_id = ? AND status != 'DELETED'`,
      )
      .get(id, projectId) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  findByStory(projectId: string, storyId: string): ScriptDocument[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM ${this.tableName} WHERE project_id = ? AND story_id = ? AND status != 'DELETED' ORDER BY created_at ASC`,
      )
      .all(projectId, storyId) as Record<string, unknown>[];
    return rows.map((row) => this.mapRow(row));
  }

  findByProject(projectId: string): ScriptDocument[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM ${this.tableName} WHERE project_id = ? AND status != 'DELETED' ORDER BY updated_at DESC`,
      )
      .all(projectId) as Record<string, unknown>[];
    return rows.map((row) => this.mapRow(row));
  }

  // ---- Create ----

  create(input: CreateScriptDocumentInput): ScriptDocument {
    const id = generateUuid();
    const now = nowIso();

    this.db
      .prepare(
        `INSERT INTO ${this.tableName} (id, project_id, story_id, title, document_type, schema_version, content_version, status, current_version_id, metadata, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.projectId,
        input.storyId,
        input.title,
        input.documentType ?? 'MAIN',
        input.schemaVersion ?? 1,
        input.contentVersion ?? 1,
        input.status ?? 'ACTIVE',
        null, // current_version_id — no version yet
        input.metadata ?? null,
        now,
        now,
      );

    return assertDefined(
      this.findById(id, input.projectId),
      'Expected defined value (this.findById(id, input.projectId)) in script-document-repository.ts',
    );
  }

  // ---- Update ----

  update(id: string, projectId: string, input: UpdateScriptDocumentInput): ScriptDocument {
    const existing = this.findById(id, projectId);
    if (!existing) {
      throw new HairuiboError(DB_ERROR_CODES.RECORD_NOT_FOUND, `ScriptDocument not found: ${id}`, {
        id,
      });
    }

    const sets: string[] = [];
    const params: unknown[] = [];

    if (input.title !== undefined) {
      sets.push('title = ?');
      params.push(input.title);
    }
    if (input.documentType !== undefined) {
      sets.push('document_type = ?');
      params.push(input.documentType);
    }
    if (input.schemaVersion !== undefined) {
      sets.push('schema_version = ?');
      params.push(input.schemaVersion);
    }
    if (input.contentVersion !== undefined) {
      sets.push('content_version = ?');
      params.push(input.contentVersion);
    }
    if (input.status !== undefined) {
      sets.push('status = ?');
      params.push(input.status);
    }
    if (input.currentVersionId !== undefined) {
      sets.push('current_version_id = ?');
      params.push(input.currentVersionId);
    }
    if (input.metadata !== undefined) {
      sets.push('metadata = ?');
      params.push(input.metadata);
    }

    if (sets.length === 0) {
      return existing;
    }

    sets.push('updated_at = ?');
    params.push(nowIso());
    params.push(id);
    params.push(projectId);

    this.db
      .prepare(
        `UPDATE ${this.tableName} SET ${sets.join(', ')} WHERE id = ? AND project_id = ? AND status != 'DELETED'`,
      )
      .run(...params);

    return assertDefined(
      this.findById(id, projectId),
      'Expected defined value (this.findById(id, projectId)) in script-document-repository.ts',
    );
  }

  // ---- Partial Updates ----

  saveSnapshotMetadata(id: string, projectId: string, versionId: string): void {
    const now = nowIso();
    this.db
      .prepare(
        `UPDATE ${this.tableName} SET current_version_id = ?, updated_at = ? WHERE id = ? AND project_id = ?`,
      )
      .run(versionId, now, id, projectId);
  }

  updateMetadata(id: string, projectId: string, metadata: string): void {
    const now = nowIso();
    this.db
      .prepare(
        `UPDATE ${this.tableName} SET metadata = ?, updated_at = ? WHERE id = ? AND project_id = ?`,
      )
      .run(metadata, now, id, projectId);
  }

  updateContentVersion(id: string, projectId: string, version: number): void {
    const now = nowIso();
    this.db
      .prepare(
        `UPDATE ${this.tableName} SET content_version = ?, updated_at = ? WHERE id = ? AND project_id = ?`,
      )
      .run(version, now, id, projectId);
  }

  updateStatus(id: string, projectId: string, status: string): void {
    const now = nowIso();
    this.db
      .prepare(
        `UPDATE ${this.tableName} SET status = ?, updated_at = ? WHERE id = ? AND project_id = ?`,
      )
      .run(status, now, id, projectId);
  }
}
