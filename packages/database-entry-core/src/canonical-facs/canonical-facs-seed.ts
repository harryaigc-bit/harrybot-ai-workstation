/**
 * Canonical FACS seed engine — the only trusted write path for built-in
 * (is_built_in=1) FACS units.
 *
 * validate → transaction → version check → conflict check → insert/upgrade
 * → version record → post-write database validation. Any failure rolls the
 * whole transaction back. Never overwrites, restores, renames, or deletes
 * user (custom) FACS rows: a code collision is an explicit failure.
 */

import type Database from 'better-sqlite3';
import { HairuiboError, DATABASE_ENTRY_ERROR_CODES } from '@hairuibo/error-codes';
import { generateUuid, nowIso } from '@hairuibo/database';
import { FACSStandardService } from '../facs-standard-service';
import { FACSUnitRepository } from '../facs-unit-repository';
import {
  CANONICAL_FACS_ROW_METADATA_SCHEMA,
  CANONICAL_FACS_SCHEMA_NAME,
  type CanonicalFACSConflict,
  type CanonicalFACSDataPackage,
  type CanonicalFACSInstalledStatus,
  type CanonicalFACSRowSourceMetadata,
  type CanonicalFACSSeedResult,
  type CanonicalFACSUnitDefinition,
} from './canonical-facs-types';
import {
  parseCanonicalRowSourceMetadata,
  readInstalledCanonicalFacsVersion,
  validateCanonicalFacsDatabase,
  validateCanonicalFacsPackage,
} from './canonical-facs-validator';

export interface SeedCanonicalFacsOptions {
  /** Only tests may seed TEST_ONLY fixtures. Production never sets this. */
  readonly allowTestOnly?: boolean;
}

interface ExistingRow {
  readonly id: string;
  readonly is_built_in: number;
  readonly deleted_at: string | null;
}

function rowSourceMetadata(
  pkg: CanonicalFACSDataPackage,
  unit: CanonicalFACSUnitDefinition,
): string {
  const metadata: CanonicalFACSRowSourceMetadata = {
    schema: CANONICAL_FACS_ROW_METADATA_SCHEMA,
    classification: pkg.classification,
    datasetVersion: pkg.datasetVersion,
    provenance: pkg.provenance,
    unitSource: unit.unitSource ?? null,
  };
  return JSON.stringify(metadata);
}

function findConflicts(
  db: Database.Database,
  pkg: CanonicalFACSDataPackage,
): CanonicalFACSConflict[] {
  const lookup = db.prepare(
    'SELECT id, is_built_in, deleted_at FROM t_facs_unit WHERE au_number = ?',
  );
  const conflicts: CanonicalFACSConflict[] = [];
  for (const unit of pkg.units) {
    const row = lookup.get(unit.auNumber) as ExistingRow | undefined;
    if (row === undefined) {
      continue;
    }
    if (row.is_built_in !== 1) {
      conflicts.push({
        auNumber: unit.auNumber,
        kind: row.deleted_at === null ? 'ACTIVE_CUSTOM' : 'DELETED_CUSTOM',
        existingId: row.id,
      });
    } else if (row.deleted_at !== null) {
      conflicts.push({ auNumber: unit.auNumber, kind: 'DELETED_CANONICAL', existingId: row.id });
    }
  }
  return conflicts;
}

function writeInstalledVersion(db: Database.Database, version: number): void {
  db.prepare(
    `INSERT INTO t_schema_version (id, schema_name, version, applied_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(schema_name) DO UPDATE SET version = excluded.version, applied_at = excluded.applied_at`,
  ).run(generateUuid(), CANONICAL_FACS_SCHEMA_NAME, version, nowIso());
}

/**
 * Install or upgrade a Canonical FACS data package. Idempotent: the same
 * version is a no-op (after confirming database consistency).
 */
export function seedCanonicalFacsPackage(
  db: Database.Database,
  input: unknown,
  options: SeedCanonicalFacsOptions = {},
): CanonicalFACSSeedResult {
  const validation = validateCanonicalFacsPackage(input);
  if (!validation.valid) {
    throw new HairuiboError(
      DATABASE_ENTRY_ERROR_CODES.FACS_CANONICAL_PACKAGE_INVALID,
      `Canonical FACS package is invalid: ${validation.issues.map((i) => `${i.path} ${i.message}`).join('; ')}`,
      { issues: validation.issues },
    );
  }
  const pkg = input as CanonicalFACSDataPackage;
  if (pkg.classification === 'TEST_ONLY' && options.allowTestOnly !== true) {
    throw new HairuiboError(
      DATABASE_ENTRY_ERROR_CODES.FACS_CANONICAL_TEST_ONLY_REJECTED,
      'TEST_ONLY FACS fixtures are not canonical and cannot be seeded outside tests.',
    );
  }

  const standard = new FACSStandardService(db);
  const repo = new FACSUnitRepository(db);

  const run = db.transaction((): CanonicalFACSSeedResult => {
    const installed = readInstalledCanonicalFacsVersion(db);
    if (installed !== null && installed > pkg.datasetVersion) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.FACS_CANONICAL_DOWNGRADE_REFUSED,
        `Installed canonical FACS version ${installed} is newer than package version ${pkg.datasetVersion}.`,
        { installedVersion: installed, packageVersion: pkg.datasetVersion },
      );
    }
    if (installed === pkg.datasetVersion) {
      const current = validateCanonicalFacsDatabase(db, pkg);
      if (!current.valid) {
        throw new HairuiboError(
          DATABASE_ENTRY_ERROR_CODES.FACS_CANONICAL_DATABASE_INVALID,
          `Canonical FACS version ${installed} is installed but the database does not match it.`,
          { issues: current.issues },
        );
      }
      return {
        action: 'NOOP',
        fromVersion: installed,
        toVersion: installed,
        inserted: [],
        updated: [],
      };
    }

    const conflicts = findConflicts(db, pkg);
    if (conflicts.length > 0) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.FACS_CANONICAL_SEED_CONFLICT,
        `Canonical FACS codes collide with existing rows: ${conflicts.map((c) => `${c.auNumber} (${c.kind})`).join(', ')}. Nothing was changed.`,
        { conflicts },
      );
    }

    const packageCodes = new Set(pkg.units.map((unit) => unit.auNumber));
    const existingCanonical = standard.findAllCanonical();
    const removed = existingCanonical
      .map((u) => u.auNumber)
      .filter((code) => !packageCodes.has(code));
    if (removed.length > 0) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.FACS_CANONICAL_REMOVAL_NOT_SUPPORTED,
        `Package would remove canonical codes still referenced by stable identity: ${removed.join(', ')}.`,
        { removed },
      );
    }

    const existingByCode = new Map(existingCanonical.map((u) => [u.auNumber, u]));
    const inserted: string[] = [];
    const updated: string[] = [];
    pkg.units.forEach((unit, index) => {
      const fields = {
        name: unit.name,
        description: unit.description ?? null,
        muscleGroup: unit.muscleGroup ?? null,
        facialRegion: unit.facialRegion ?? null,
        laterality: null,
        notes: unit.notes ?? null,
        sortOrder: unit.sortOrder ?? index,
        sourceMetadata: rowSourceMetadata(pkg, unit),
      };
      const existing = existingByCode.get(unit.auNumber);
      if (existing === undefined) {
        standard.seedCanonical({
          auNumber: unit.auNumber,
          name: fields.name,
          description: unit.description ?? undefined,
          muscleGroup: unit.muscleGroup ?? undefined,
          facialRegion: unit.facialRegion ?? undefined,
          notes: unit.notes ?? undefined,
          sortOrder: fields.sortOrder,
          sourceMetadata: fields.sourceMetadata,
        });
        inserted.push(unit.auNumber);
      } else {
        // Trusted seed path: the repository bypasses the user-facing read-only guard.
        repo.update(existing.id, fields);
        updated.push(unit.auNumber);
      }
    });

    writeInstalledVersion(db, pkg.datasetVersion);

    const after = validateCanonicalFacsDatabase(db, pkg);
    if (!after.valid) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.FACS_CANONICAL_DATABASE_INVALID,
        'Canonical FACS database validation failed after seeding; transaction rolled back.',
        { issues: after.issues },
      );
    }

    return {
      action: installed === null ? 'INSTALLED' : 'UPGRADED',
      fromVersion: installed,
      toVersion: pkg.datasetVersion,
      inserted,
      updated,
    };
  });

  return run();
}

/** Read installed canonical version, built-in count, and distinct provenance records. */
export function readCanonicalFacsStatus(db: Database.Database): CanonicalFACSInstalledStatus {
  const rows = db
    .prepare('SELECT source_metadata FROM t_facs_unit WHERE is_built_in = 1 AND deleted_at IS NULL')
    .all() as { source_metadata: string | null }[];
  const distinct = new Map<string, CanonicalFACSRowSourceMetadata>();
  for (const row of rows) {
    const metadata = parseCanonicalRowSourceMetadata(row.source_metadata);
    if (metadata !== null) {
      distinct.set(
        JSON.stringify({
          classification: metadata.classification,
          datasetVersion: metadata.datasetVersion,
          provenance: metadata.provenance,
        }),
        metadata,
      );
    }
  }
  return {
    installedVersion: readInstalledCanonicalFacsVersion(db),
    builtInCount: rows.length,
    provenance: [...distinct.values()],
  };
}
