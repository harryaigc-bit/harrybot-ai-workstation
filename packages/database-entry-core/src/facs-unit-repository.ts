/**
 * FACS Unit Repository
 *
 * Data access layer for FACSUnit entities in database.db (GLOBAL scope).
 * Provides CRUD, search, and soft-delete operations for facial action units.
 *
 * M08-A09: Enriched with canonical FACS Standard fields:
 *   laterality, facialRegion, intensityDefinition, combinationRule,
 *   conflictIncompatibility, notes, sourceMetadata
 *
 * Canonical FACS (is_built_in=1) is READ-ONLY at the service level.
 * This repository does NOT enforce read-only — that is FACSStandardService's job.
 */

import type Database from 'better-sqlite3';
import { HairuiboError, DATABASE_ENTRY_ERROR_CODES } from '@hairuibo/error-codes';
import { generateUuid, nowIso } from '@hairuibo/database';
import type { FACSUnit, CreateFACSUnitInput, UpdateFACSUnitInput } from './types';
import { assertDefined } from '@hairuibo/shared-types';

export class FACSUnitRepository {
  private readonly db: Database.Database;
  private readonly tableName = 't_facs_unit';

  constructor(db: Database.Database) {
    this.db = db;
  }

  // ---- Mapping ----

  private mapRow(row: Record<string, unknown>): FACSUnit {
    return {
      id: row['id'] as string,
      auNumber: row['au_number'] as string,
      name: row['name'] as string,
      description: row['description'] as string | null,
      muscleGroup: row['muscle_group'] as string | null,
      laterality: (row['laterality'] as string | null) ?? null,
      facialRegion: (row['facial_region'] as string | null) ?? null,
      intensityDefinition: (row['intensity_definition'] as string | null) ?? null,
      combinationRule: (row['combination_rule'] as string | null) ?? null,
      conflictIncompatibility: (row['conflict_incompatibility'] as string | null) ?? null,
      notes: (row['notes'] as string | null) ?? null,
      sourceMetadata: (row['source_metadata'] as string | null) ?? null,
      contentJson: row['content_json'] as string | null,
      isBuiltIn: row['is_built_in'] as number,
      sortOrder: row['sort_order'] as number,
      metadata: row['metadata'] as string | null,
      createdAt: row['created_at'] as string,
      updatedAt: row['updated_at'] as string,
    };
  }

  // ---- Find ----

  findById(id: string): FACSUnit | null {
    const row = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE id = ? AND deleted_at IS NULL`)
      .get(id) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  findByAuNumber(auNumber: string): FACSUnit | null {
    const row = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE au_number = ? AND deleted_at IS NULL`)
      .get(auNumber) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  findAll(): FACSUnit[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM ${this.tableName} WHERE deleted_at IS NULL ORDER BY sort_order ASC, au_number ASC`,
      )
      .all() as Record<string, unknown>[];
    return rows.map((r) => this.mapRow(r));
  }

  findByMuscleGroup(muscleGroup: string): FACSUnit[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM ${this.tableName} WHERE muscle_group = ? AND deleted_at IS NULL ORDER BY sort_order ASC, au_number ASC`,
      )
      .all(muscleGroup) as Record<string, unknown>[];
    return rows.map((r) => this.mapRow(r));
  }

  /** Find FACS units by laterality (left|right|bilateral|unilateral) */
  findByLaterality(laterality: string): FACSUnit[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM ${this.tableName} WHERE laterality = ? AND deleted_at IS NULL ORDER BY sort_order ASC, au_number ASC`,
      )
      .all(laterality) as Record<string, unknown>[];
    return rows.map((r) => this.mapRow(r));
  }

  /** Find FACS units by facial region (upper|lower|midface|neck) */
  findByFacialRegion(facialRegion: string): FACSUnit[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM ${this.tableName} WHERE facial_region = ? AND deleted_at IS NULL ORDER BY sort_order ASC, au_number ASC`,
      )
      .all(facialRegion) as Record<string, unknown>[];
    return rows.map((r) => this.mapRow(r));
  }

  /** Find all canonical (is_built_in=1) FACS units */
  findAllCanonical(): FACSUnit[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM ${this.tableName} WHERE is_built_in = 1 AND deleted_at IS NULL ORDER BY sort_order ASC, au_number ASC`,
      )
      .all() as Record<string, unknown>[];
    return rows.map((r) => this.mapRow(r));
  }

  /** Find all user-created (is_built_in=0) FACS units */
  findAllUserCreated(): FACSUnit[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM ${this.tableName} WHERE is_built_in = 0 AND deleted_at IS NULL ORDER BY sort_order ASC, au_number ASC`,
      )
      .all() as Record<string, unknown>[];
    return rows.map((r) => this.mapRow(r));
  }

  // ---- Create ----

  create(input: CreateFACSUnitInput): FACSUnit {
    // Check for AU number conflict
    const existing = this.findByAuNumber(input.auNumber);
    if (existing) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.FACS_UNIT_AU_NUMBER_CONFLICT,
        `FACS Unit with AU number "${input.auNumber}" already exists`,
      );
    }

    const id = generateUuid();
    const now = nowIso();

    this.db
      .prepare(
        `
        INSERT INTO ${this.tableName} (id, au_number, name, description, muscle_group, laterality, facial_region, intensity_definition, combination_rule, conflict_incompatibility, notes, source_metadata, content_json, is_built_in, sort_order, metadata, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
      )
      .run(
        id,
        input.auNumber,
        input.name,
        input.description ?? null,
        input.muscleGroup ?? null,
        input.laterality ?? null,
        input.facialRegion ?? null,
        input.intensityDefinition ?? null,
        input.combinationRule ?? null,
        input.conflictIncompatibility ?? null,
        input.notes ?? null,
        input.sourceMetadata ?? null,
        input.contentJson ?? null,
        input.isBuiltIn ?? 0,
        input.sortOrder ?? 0,
        input.metadata ?? null,
        now,
        now,
      );

    return assertDefined(
      this.findById(id),
      'Expected defined value (this.findById(id)) in facs-unit-repository.ts',
    );
  }

  // ---- Update ----

  update(id: string, input: UpdateFACSUnitInput): FACSUnit {
    const existing = this.findById(id);
    if (!existing) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.FACS_UNIT_NOT_FOUND,
        `FACS Unit not found: ${id}`,
      );
    }

    // Check AU number conflict if changing
    if (input.auNumber !== undefined && input.auNumber !== existing.auNumber) {
      const conflict = this.findByAuNumber(input.auNumber);
      if (conflict) {
        throw new HairuiboError(
          DATABASE_ENTRY_ERROR_CODES.FACS_UNIT_AU_NUMBER_CONFLICT,
          `FACS Unit with AU number "${input.auNumber}" already exists`,
        );
      }
    }

    const now = nowIso();
    const sets: string[] = [];
    const params: unknown[] = [];

    if (input.auNumber !== undefined) {
      sets.push('au_number = ?');
      params.push(input.auNumber);
    }
    if (input.name !== undefined) {
      sets.push('name = ?');
      params.push(input.name);
    }
    if (input.description !== undefined) {
      sets.push('description = ?');
      params.push(input.description);
    }
    if (input.muscleGroup !== undefined) {
      sets.push('muscle_group = ?');
      params.push(input.muscleGroup);
    }
    if (input.laterality !== undefined) {
      sets.push('laterality = ?');
      params.push(input.laterality);
    }
    if (input.facialRegion !== undefined) {
      sets.push('facial_region = ?');
      params.push(input.facialRegion);
    }
    if (input.intensityDefinition !== undefined) {
      sets.push('intensity_definition = ?');
      params.push(input.intensityDefinition);
    }
    if (input.combinationRule !== undefined) {
      sets.push('combination_rule = ?');
      params.push(input.combinationRule);
    }
    if (input.conflictIncompatibility !== undefined) {
      sets.push('conflict_incompatibility = ?');
      params.push(input.conflictIncompatibility);
    }
    if (input.notes !== undefined) {
      sets.push('notes = ?');
      params.push(input.notes);
    }
    if (input.sourceMetadata !== undefined) {
      sets.push('source_metadata = ?');
      params.push(input.sourceMetadata);
    }
    if (input.contentJson !== undefined) {
      sets.push('content_json = ?');
      params.push(input.contentJson);
    }
    if (input.isBuiltIn !== undefined) {
      sets.push('is_built_in = ?');
      params.push(input.isBuiltIn);
    }
    if (input.sortOrder !== undefined) {
      sets.push('sort_order = ?');
      params.push(input.sortOrder);
    }
    if (input.metadata !== undefined) {
      sets.push('metadata = ?');
      params.push(input.metadata);
    }

    if (sets.length === 0) {
      return existing;
    }

    sets.push('updated_at = ?');
    params.push(now);
    params.push(id);

    this.db.prepare(`UPDATE ${this.tableName} SET ${sets.join(', ')} WHERE id = ?`).run(...params);

    return assertDefined(
      this.findById(id),
      'Expected defined value (this.findById(id)) in facs-unit-repository.ts',
    );
  }

  // ---- Soft Delete ----

  softDelete(id: string): void {
    const now = nowIso();
    this.db
      .prepare(`UPDATE ${this.tableName} SET deleted_at = ?, updated_at = ? WHERE id = ?`)
      .run(now, now, id);
  }
}
