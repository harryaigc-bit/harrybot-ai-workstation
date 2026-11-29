/**
 * Script Version Repository (M07)
 *
 * CRUD operations for the t_script_version table.
 * Follows the pattern from StorySceneRepository (M06).
 *
 * Versions are immutable snapshots — once created they are never updated.
 * Only create and find operations are needed.
 *
 * Uses row['column'] bracket notation for TS4111 compatibility.
 */

import type Database from 'better-sqlite3';
import { generateUuid, nowIso } from '@hairuibo/database';
import type { ScriptVersion, CreateScriptVersionInput } from './types';
import { assertDefined } from '@hairuibo/shared-types';

export class ScriptVersionRepository {
  private readonly db: Database.Database;
  private readonly tableName = 't_script_version';

  constructor(db: Database.Database) {
    this.db = db;
  }

  // ---- Mapping ----

  private mapRow(row: Record<string, unknown>): ScriptVersion {
    return {
      id: row['id'] as string,
      documentId: row['document_id'] as string,
      versionNumber: row['version_number'] as number,
      label: row['label'] as string | null,
      snapshot: row['snapshot'] as string,
      checksum: row['checksum'] as string,
      reason: row['reason'] as ScriptVersion['reason'],
      createdAt: row['created_at'] as string,
    };
  }

  // ---- Find ----

  findById(id: string): ScriptVersion | null {
    const row = this.db.prepare(`SELECT * FROM ${this.tableName} WHERE id = ?`).get(id) as
      Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  listByDocument(documentId: string): ScriptVersion[] {
    const rows = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE document_id = ? ORDER BY version_number DESC`)
      .all(documentId) as Record<string, unknown>[];
    return rows.map((row) => this.mapRow(row));
  }

  findByDocumentAndVersion(documentId: string, versionNumber: number): ScriptVersion | null {
    const row = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE document_id = ? AND version_number = ?`)
      .get(documentId, versionNumber) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  getLatestVersion(documentId: string): ScriptVersion | null {
    const row = this.db
      .prepare(
        `SELECT * FROM ${this.tableName} WHERE document_id = ? ORDER BY version_number DESC LIMIT 1`,
      )
      .get(documentId) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  // ---- Create ----

  insert(input: CreateScriptVersionInput): ScriptVersion {
    const id = generateUuid();
    const now = nowIso();

    // Auto-increment version number if not provided
    let versionNumber = input.versionNumber;
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
    if (versionNumber === undefined || versionNumber === null) {
      const latest = this.getLatestVersion(input.documentId);
      versionNumber = latest ? latest.versionNumber + 1 : 1;
    }

    this.db
      .prepare(
        `INSERT INTO ${this.tableName} (id, document_id, version_number, label, snapshot, checksum, reason, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.documentId,
        versionNumber,
        input.label ?? null,
        input.snapshot,
        input.checksum,
        input.reason,
        now,
      );

    const row = this.db.prepare(`SELECT * FROM ${this.tableName} WHERE id = ?`).get(id) as
      Record<string, unknown> | undefined;
    return this.mapRow(
      assertDefined(row, 'Expected defined value (row) in script-version-repository.ts'),
    );
  }

  // ---- Delete ----

  delete(id: string): void {
    this.db.prepare(`DELETE FROM ${this.tableName} WHERE id = ?`).run(id);
  }

  deleteByDocument(documentId: string): void {
    this.db.prepare(`DELETE FROM ${this.tableName} WHERE document_id = ?`).run(documentId);
  }

  // ---- Utility ----

  getNextVersionNumber(documentId: string): number {
    const latest = this.getLatestVersion(documentId);
    return latest ? latest.versionNumber + 1 : 1;
  }

  countByDocument(documentId: string): number {
    const row = this.db
      .prepare(`SELECT COUNT(*) as cnt FROM ${this.tableName} WHERE document_id = ?`)
      .get(documentId) as Record<string, unknown> | undefined;
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
    return (row?.['cnt'] as number) ?? 0;
  }
}
