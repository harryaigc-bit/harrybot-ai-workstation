/**
 * Canonical FACS Data Validator (structural).
 *
 * validateCanonicalFacsPackage: checks an input package before it may touch
 * the database. validateCanonicalFacsDatabase: checks database state against
 * the package it was seeded from. Neither hard-codes an AU count — the
 * verified dataset does not exist yet.
 */

import type Database from 'better-sqlite3';
import { FACSFACIAL_REGION_VALUES } from '../facs-standard-service';
import {
  CANONICAL_FACS_CODE_PATTERN,
  CANONICAL_FACS_PACKAGE_CLASSIFICATIONS,
  CANONICAL_FACS_REFERENCE_EDITION,
  CANONICAL_FACS_ROW_METADATA_SCHEMA,
  CANONICAL_FACS_SCHEMA_NAME,
  CANONICAL_FACS_STANDARD,
  CANONICAL_FACS_VERIFICATION_STATUSES,
  type CanonicalFACSDataPackage,
  type CanonicalFACSRowSourceMetadata,
  type CanonicalFACSValidationIssue,
  type CanonicalFACSValidationResult,
} from './canonical-facs-types';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '';
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0;
}

function isOptionalString(value: unknown): boolean {
  return value === undefined || value === null || typeof value === 'string';
}

function isStringArray(value: unknown): boolean {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

function result(issues: CanonicalFACSValidationIssue[]): CanonicalFACSValidationResult {
  return { valid: issues.length === 0, issues };
}

function validateProvenance(
  provenance: unknown,
  datasetVersion: unknown,
  classification: unknown,
  issues: CanonicalFACSValidationIssue[],
): void {
  if (!isRecord(provenance)) {
    issues.push({ path: 'provenance', message: 'provenance must be an object' });
    return;
  }
  if (provenance['standard'] !== CANONICAL_FACS_STANDARD) {
    issues.push({
      path: 'provenance.standard',
      message: `standard must be "${CANONICAL_FACS_STANDARD}"`,
    });
  }
  if (provenance['referenceEdition'] !== CANONICAL_FACS_REFERENCE_EDITION) {
    issues.push({
      path: 'provenance.referenceEdition',
      message: `referenceEdition must be "${CANONICAL_FACS_REFERENCE_EDITION}"`,
    });
  }
  if (provenance['internalDatasetVersion'] !== datasetVersion) {
    issues.push({
      path: 'provenance.internalDatasetVersion',
      message: 'internalDatasetVersion must equal datasetVersion',
    });
  }

  const status = provenance['verificationStatus'];
  if (!(CANONICAL_FACS_VERIFICATION_STATUSES as readonly unknown[]).includes(status)) {
    issues.push({
      path: 'provenance.verificationStatus',
      message: `verificationStatus must be one of ${CANONICAL_FACS_VERIFICATION_STATUSES.join(', ')}`,
    });
  }
  const verifiedBy = provenance['verifiedBy'];
  const verifiedAt = provenance['verifiedAt'];
  if (status === 'VERIFIED') {
    if (!isNonEmptyString(verifiedBy)) {
      issues.push({
        path: 'provenance.verifiedBy',
        message: 'VERIFIED provenance requires verifiedBy',
      });
    }
    if (!isNonEmptyString(verifiedAt) || Number.isNaN(Date.parse(verifiedAt))) {
      issues.push({
        path: 'provenance.verifiedAt',
        message: 'VERIFIED provenance requires an ISO date verifiedAt',
      });
    }
  } else if (status === 'UNVERIFIED') {
    if (verifiedBy !== null) {
      issues.push({
        path: 'provenance.verifiedBy',
        message: 'UNVERIFIED provenance must have verifiedBy=null',
      });
    }
    if (verifiedAt !== null) {
      issues.push({
        path: 'provenance.verifiedAt',
        message: 'UNVERIFIED provenance must have verifiedAt=null',
      });
    }
    if (classification === 'PRODUCTION') {
      issues.push({
        path: 'provenance.verificationStatus',
        message: 'A PRODUCTION package must be source-verified (VERIFIED)',
      });
    }
  }

  if (!isNonEmptyString(provenance['sourceNote'])) {
    issues.push({
      path: 'provenance.sourceNote',
      message: 'sourceNote must be a non-empty string',
    });
  }
  if (!isStringArray(provenance['conversionNotes'])) {
    issues.push({
      path: 'provenance.conversionNotes',
      message: 'conversionNotes must be a string array',
    });
  }
  if (!isStringArray(provenance['exclusions'])) {
    issues.push({ path: 'provenance.exclusions', message: 'exclusions must be a string array' });
  }
}

function validateUnit(
  unit: unknown,
  index: number,
  verified: boolean,
  requireVerifiedFacts: boolean,
  seen: Set<string>,
  issues: CanonicalFACSValidationIssue[],
): void {
  const path = `units[${index}]`;
  if (!isRecord(unit)) {
    issues.push({ path, message: 'unit must be an object' });
    return;
  }

  const code = unit['auNumber'];
  if (typeof code !== 'string' || !CANONICAL_FACS_CODE_PATTERN.test(code)) {
    issues.push({
      path: `${path}.auNumber`,
      message: 'auNumber must match AU<n> without leading zeros (e.g. AU1, AU12)',
    });
  } else if (seen.has(code)) {
    issues.push({ path: `${path}.auNumber`, message: `duplicate auNumber ${code}` });
  } else {
    seen.add(code);
  }

  if (!isNonEmptyString(unit['name'])) {
    issues.push({ path: `${path}.name`, message: 'name must be a non-empty string' });
  }
  if (requireVerifiedFacts && !isNonEmptyString(unit['description'])) {
    issues.push({
      path: `${path}.description`,
      message: 'A production Canonical FACS record requires a non-empty authored description',
    });
  }
  if (unit['laterality'] !== undefined && unit['laterality'] !== null) {
    issues.push({
      path: `${path}.laterality`,
      message:
        'Definition-level laterality is not established for Canonical FACS; laterality must be null',
    });
  }
  const region = unit['facialRegion'];
  if (
    region !== undefined &&
    region !== null &&
    !(FACSFACIAL_REGION_VALUES as readonly unknown[]).includes(region)
  ) {
    issues.push({
      path: `${path}.facialRegion`,
      message: `facialRegion must be one of ${FACSFACIAL_REGION_VALUES.join(', ')}`,
    });
  }
  for (const field of ['description', 'muscleGroup', 'notes']) {
    if (!isOptionalString(unit[field])) {
      issues.push({ path: `${path}.${field}`, message: `${field} must be a string or null` });
    }
  }
  const sortOrder = unit['sortOrder'];
  if (sortOrder !== undefined && !(Number.isInteger(sortOrder) && (sortOrder as number) >= 0)) {
    issues.push({ path: `${path}.sortOrder`, message: 'sortOrder must be a non-negative integer' });
  }
  const unitSource = unit['unitSource'];
  if (requireVerifiedFacts) {
    if (!isRecord(unitSource)) {
      issues.push({
        path: `${path}.unitSource`,
        message: 'A production Canonical FACS record requires a source reference',
      });
    } else {
      for (const field of ['sourceId', 'reference']) {
        if (!isNonEmptyString(unitSource[field])) {
          issues.push({
            path: `${path}.unitSource.${field}`,
            message: `${field} must identify the verified source`,
          });
        }
      }
    }
  }
  if (unitSource !== undefined && unitSource !== null) {
    if (!isRecord(unitSource)) {
      issues.push({ path: `${path}.unitSource`, message: 'unitSource must be an object or null' });
    } else if (!verified) {
      issues.push({
        path: `${path}.unitSource`,
        message: 'unitSource may only carry source-verified data (provenance must be VERIFIED)',
      });
    }
  }
}

/** Validate an input package before any database write. */
export function validateCanonicalFacsPackage(pkg: unknown): CanonicalFACSValidationResult {
  const issues: CanonicalFACSValidationIssue[] = [];
  if (!isRecord(pkg)) {
    return result([{ path: '', message: 'package must be an object' }]);
  }

  const classification = pkg['classification'];
  if (!(CANONICAL_FACS_PACKAGE_CLASSIFICATIONS as readonly unknown[]).includes(classification)) {
    issues.push({
      path: 'classification',
      message: `classification must be one of ${CANONICAL_FACS_PACKAGE_CLASSIFICATIONS.join(', ')}`,
    });
  }
  const datasetVersion = pkg['datasetVersion'];
  if (!isPositiveInteger(datasetVersion)) {
    issues.push({ path: 'datasetVersion', message: 'datasetVersion must be a positive integer' });
  }
  validateProvenance(pkg['provenance'], datasetVersion, classification, issues);

  const units = pkg['units'];
  if (!Array.isArray(units) || units.length === 0) {
    issues.push({ path: 'units', message: 'units must be a non-empty array' });
  } else {
    const provenance = pkg['provenance'];
    const verified = isRecord(provenance) && provenance['verificationStatus'] === 'VERIFIED';
    const requireVerifiedFacts = classification === 'PRODUCTION' && verified;
    const seen = new Set<string>();
    units.forEach((unit: unknown, index) => {
      validateUnit(unit, index, verified, requireVerifiedFacts, seen, issues);
    });
  }
  return result(issues);
}

/** Parse a row's source_metadata; null when absent or not canonical row metadata. */
export function parseCanonicalRowSourceMetadata(
  raw: string | null,
): CanonicalFACSRowSourceMetadata | null {
  if (raw === null) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (isRecord(parsed) && parsed['schema'] === CANONICAL_FACS_ROW_METADATA_SCHEMA) {
      return parsed as unknown as CanonicalFACSRowSourceMetadata;
    }
  } catch {
    // fall through: malformed metadata is reported by the caller
  }
  return null;
}

/** Read the installed canonical dataset version, or null when never installed. */
export function readInstalledCanonicalFacsVersion(db: Database.Database): number | null {
  const row = db
    .prepare('SELECT version FROM t_schema_version WHERE schema_name = ?')
    .get(CANONICAL_FACS_SCHEMA_NAME) as { version: number } | undefined;
  return row === undefined ? null : row.version;
}

interface CanonicalRow {
  readonly id: string;
  readonly au_number: string;
  readonly name: string;
  readonly description: string | null;
  readonly muscle_group: string | null;
  readonly facial_region: string | null;
  readonly notes: string | null;
  readonly sort_order: number;
  readonly laterality: string | null;
  readonly source_metadata: string | null;
  readonly deleted_at: string | null;
}

/** Validate database state against the package it should reflect. */
export function validateCanonicalFacsDatabase(
  db: Database.Database,
  pkg: CanonicalFACSDataPackage,
): CanonicalFACSValidationResult {
  const issues: CanonicalFACSValidationIssue[] = [];

  const installed = readInstalledCanonicalFacsVersion(db);
  if (installed !== pkg.datasetVersion) {
    issues.push({
      path: 't_schema_version',
      message: `installed canonical version ${String(installed)} does not match package ${pkg.datasetVersion}`,
    });
  }

  const rows = db
    .prepare(
      'SELECT id, au_number, name, description, muscle_group, facial_region, notes, sort_order, laterality, source_metadata, deleted_at FROM t_facs_unit WHERE is_built_in = 1',
    )
    .all() as CanonicalRow[];
  const active = rows.filter((row) => row.deleted_at === null);
  for (const row of rows.filter((r) => r.deleted_at !== null)) {
    issues.push({ path: `t_facs_unit[${row.au_number}]`, message: 'built-in row is soft-deleted' });
  }

  if (active.length !== pkg.units.length) {
    issues.push({
      path: 't_facs_unit',
      message: `database has ${active.length} built-in rows, package declares ${pkg.units.length}`,
    });
  }

  const counts = new Map<string, number>();
  for (const row of active) {
    counts.set(row.au_number, (counts.get(row.au_number) ?? 0) + 1);
  }
  for (const [code, count] of counts) {
    if (count > 1) {
      issues.push({ path: `t_facs_unit[${code}]`, message: `duplicate built-in rows (${count})` });
    }
  }

  const byCode = new Map(active.map((row) => [row.au_number, row]));
  for (const [index, unit] of pkg.units.entries()) {
    const row = byCode.get(unit.auNumber);
    if (row === undefined) {
      issues.push({ path: `t_facs_unit[${unit.auNumber}]`, message: 'missing built-in row' });
      continue;
    }
    if (row.name !== unit.name) {
      issues.push({
        path: `t_facs_unit[${unit.auNumber}].name`,
        message: 'name does not match package',
      });
    }
    const fields = {
      description: unit.description ?? null,
      muscle_group: unit.muscleGroup ?? null,
      facial_region: unit.facialRegion ?? null,
      notes: unit.notes ?? null,
      sort_order: unit.sortOrder ?? index,
    };
    for (const field of Object.keys(fields) as (keyof typeof fields)[]) {
      if (row[field] !== fields[field]) {
        issues.push({
          path: `t_facs_unit[${unit.auNumber}].${field}`,
          message: 'field does not match package',
        });
      }
    }
    const metadata = parseCanonicalRowSourceMetadata(row.source_metadata);
    if (
      metadata !== null &&
      (!equalJson(metadata.provenance, pkg.provenance) ||
        !equalJson(metadata.unitSource, unit.unitSource ?? null))
    ) {
      issues.push({
        path: `t_facs_unit[${unit.auNumber}].source_metadata`,
        message: 'source facts or bindings do not match package',
      });
    }
  }

  for (const row of active) {
    const path = `t_facs_unit[${row.au_number}]`;
    if (!CANONICAL_FACS_CODE_PATTERN.test(row.au_number)) {
      issues.push({ path, message: 'au_number does not match AU<n>' });
    }
    if (row.name.trim() === '') {
      issues.push({ path: `${path}.name`, message: 'name is empty' });
    }
    if (row.laterality !== null) {
      issues.push({ path: `${path}.laterality`, message: 'canonical laterality must be null' });
    }
    const metadata = parseCanonicalRowSourceMetadata(row.source_metadata);
    if (metadata === null) {
      issues.push({
        path: `${path}.source_metadata`,
        message: 'missing or invalid canonical provenance',
      });
    } else if (
      metadata.datasetVersion !== pkg.datasetVersion ||
      metadata.classification !== pkg.classification
    ) {
      issues.push({
        path: `${path}.source_metadata`,
        message: 'provenance version/classification does not match package',
      });
    }
  }

  return result(issues);
}

/** Compare JSON facts without treating object property ordering as data drift. */
function equalJson(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (Array.isArray(left) && Array.isArray(right)) {
    return (
      left.length === right.length && left.every((value, index) => equalJson(value, right[index]))
    );
  }
  if (!isRecord(left) || !isRecord(right)) return false;
  const keys = Object.keys(left);
  return (
    keys.length === Object.keys(right).length &&
    keys.every((key) => Object.hasOwn(right, key) && equalJson(left[key], right[key]))
  );
}
