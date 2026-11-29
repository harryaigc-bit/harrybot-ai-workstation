/**
 * World Map Import Service — M08-B14, packages 1.0.0 (legacy) and 1.1.0 (CR-04 B14)
 *
 * Pipeline (nothing touches the formal tables until the final commit):
 *
 *   stage():   JSON/object → size guard → parse + schema check (by the package's OWN version) →
 *              integrity (SHA-256 of canonical content, per section; embedded asset bytes and the
 *              recipe / placement hashes for 1.1.0) → dependency + conflict plan
 *   decision:  IMPORT | RENAME | OVERWRITE (+ second confirmation) | CANCEL, plus an explicit work
 *              link resolution when the plan says one is required
 *   commit():  re-check conflicts and dependencies → (asset bytes become files) → ONE transaction:
 *              (overwrite: remove the old map content) → register assets → insert with new ids →
 *              verify counts → verify PRAGMA foreign_key_check = 0 → commit. Any failure rolls back
 *              and the prepared asset files are removed.
 *
 * Guarantees:
 * - Import-as-copy: every imported entity gets a NEW id; relations are remapped consistently.
 *   Package ids never survive (except the overwritten map keeps ITS id).
 * - A package is interpreted ONLY by its own version. 1.0.0 is imported as the legacy layout (asset
 *   and location links are resolved by id in the target project and dropped with a warning, exactly
 *   as before); 1.1.0 carries exact dependencies and is never silently weakened.
 * - 1.1.0 asset dependencies are resolved by exact SHA-256 (never by name or project-local id): an
 *   existing identical asset version, or verified package bytes imported through the asset
 *   pipeline. A dependency that is neither blocks the import (nothing is replaced by something
 *   similar, nothing becomes an empty reference).
 * - Project safety: the package carries no project ids. Locations are linked only if they exist
 *   (active) in the TARGET project; otherwise the link is dropped and reported as a warning.
 * - Global DB: this service only receives the Project database; the Global DB is never touched.
 * - Derived data is recomputed, not trusted: route distance comes from the waypoints; recipe ids are
 *   recomputed after the source ids are remapped (parameters ids must not change).
 * - Work association: explicit resolution whenever the package's work does not exist in the target
 *   project or an OVERWRITE would change the target map's existing link. Never inferred.
 * - Cancel (and any failed stage) changes nothing.
 * - Overwrite needs a SECOND, explicit confirmation: requestOverwriteConfirmation() issues a
 *   single-use token that the OVERWRITE decision must present. The replaced map is returned as a
 *   1.1.0 package (replacedBackup) so the replacement can be re-imported.
 * - Staged packages live in memory only (bounded) and are discarded on commit/cancel.
 */

import type Database from 'better-sqlite3';
import { HairuiboError, WORLD_MAP_ERROR_CODES } from '@hairuibo/error-codes';
import type { ILogger } from '@hairuibo/logger';
import {
  MAP_IMPORT_ACTIONS,
  MAP_PACKAGE_SECTIONS,
  MAP_PACKAGE_SECTIONS_V1_1_ADDED,
  isMapPackageV11,
  type MapImportAction,
  type MapImportBlocker,
  type MapImportCommitInput,
  type MapImportConflict,
  type MapImportDependencyStatus,
  type MapImportPlan,
  type MapImportResult,
  type MapImportWarning,
  type MapImportWorkLinkPlan,
  type MapImportWorkLinkResolution,
  type MapImportWorkLinkResult,
  type MapImportWorkRef,
  type MapOverwriteConfirmation,
  type MapPackage,
  type MapPackageAddedCounts,
  type MapPackageCounts,
  type MapPackageRow,
  type MapPackageSection,
  type MapPackageSectionV11,
  type MapPackageV11,
  type SamplingRecipe,
} from '@hairuibo/shared-types';
import {
  MAP_3D_SOURCE_MAX_BYTES,
  MAP_PACKAGE_SECTION_SPECS,
  MAP_PACKAGE_SECTION_SPECS_V1_1,
  canonicalStringify,
  countPackageContent,
  describeExternalResources,
  emptyPackageCounts,
  findExternalGltfResources,
  parseMapPackage,
  routeDistanceMeters,
  type PackageSectionSpecV11,
} from '@hairuibo/world-map-core';
import { generateUuid } from '../repositories/uuid';
import { nowIso } from '../repositories/timestamp';
import { WorldMapWorkLinkRepository } from '../repositories/world-map-work-link-repository';
import { Sha256Service } from './sha256-service';
import { WorldMapExportService } from './world-map-export-service';
import {
  canonicalSamplingRecipeJson,
  computePlacementSnapshotHash,
  computeSamplingParametersId,
  computeSamplingRecipeId,
  remapSamplingRecipeSource,
  snapshotValuesToPlacement,
  validateSamplingRecipe,
} from './terrain-historical-records';
import type {
  PackageAssetImporter,
  PackageAssetPort,
  PreparedPackageAsset,
  RegisteredPackageAsset,
} from './world-map-package-asset-port';

/**
 * Upper bound on a package's JSON size. Reuses the formal M08 large-source guard
 * (MAP_3D_SOURCE_MAX_BYTES): a package embeds normalized terrain derived from such sources.
 */
export const MAP_PACKAGE_MAX_BYTES = MAP_3D_SOURCE_MAX_BYTES;

/** Staged packages kept in memory at once (oldest evicted). */
export const MAP_IMPORT_MAX_STAGED = 8;

/** Works offered as link candidates in a plan. */
export const MAP_IMPORT_MAX_WORK_CANDIDATES = 50;

/** What a 1.0.0 package does not carry (shown to the user, never claimed). */
export const LEGACY_NOT_CARRIED = [
  'spatialObjects',
  'terrainVersions',
  'terrainVersionSources',
  'terrainVersionRecipes',
  'terrainVersionPlacements',
  'terrains.placement_json',
  'workLinks',
  'assetDependencies',
] as const;

export interface WorldMapImportServiceOptions {
  readonly logger?: ILogger;
  readonly maxPackageBytes?: number;
  readonly maxStaged?: number;
  /** Id generator (injectable for tests). */
  readonly newId?: () => string;
  /** The asset seam (bytes import for dependencies that travel in the package). */
  readonly assetPort?: PackageAssetPort;
}

interface Staged {
  readonly stagingId: string;
  readonly projectId: string;
  readonly pkg: MapPackage;
  /** 1.1.0: verified embedded bytes by dependency id (decoded once at staging). */
  readonly bytes: ReadonlyMap<string, Uint8Array>;
  /** CR-08 L2: why the package is not self-contained / where its completeness claim is contradicted. */
  readonly completenessIssues: readonly string[];
  overwriteToken: { readonly token: string; readonly targetWorldMapId: string } | null;
}

interface ExistingMap {
  readonly id: string;
  readonly name: string;
}

type Row = Record<string, string | number | null>;

/** A dependency record with its resolution in the target project (computed from live data). */
interface DependencyMatch {
  readonly row: MapPackageRow;
  readonly status: MapImportDependencyStatus;
}

/** Where a package asset version ended up in the target project. */
interface ResolvedAsset {
  readonly assetId: string;
  readonly assetVersionId: string;
}

function sameName(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

const emptyAddedCounts = (): { -readonly [S in keyof MapPackageAddedCounts]: number } => {
  const counts = {} as { -readonly [S in keyof MapPackageAddedCounts]: number };
  for (const s of MAP_PACKAGE_SECTIONS_V1_1_ADDED) counts[s] = 0;
  return counts;
};

const addedCountsOf = (pkg: MapPackage): MapPackageAddedCounts => {
  const counts = emptyAddedCounts();
  if (isMapPackageV11(pkg))
    for (const s of MAP_PACKAGE_SECTIONS_V1_1_ADDED) counts[s] = pkg.content[s].length;
  return counts;
};

function invalidBytes(message: string, context: Record<string, unknown>): HairuiboError {
  return new HairuiboError(WORLD_MAP_ERROR_CODES.MAP_IMPORT_ASSET_BYTES_INVALID, message, context);
}

export class WorldMapImportService {
  private readonly db: Database.Database;
  private readonly exporter: WorldMapExportService;
  private readonly sha256: Sha256Service;
  private readonly workLinks: WorldMapWorkLinkRepository;
  private readonly logger?: ILogger;
  private readonly maxPackageBytes: number;
  private readonly maxStaged: number;
  private readonly newId: () => string;
  private readonly assetPort: PackageAssetPort;
  private readonly staged = new Map<string, Staged>();
  /**
   * Row INSERT statements prepared once per table during a commit (B17: preparing the same
   * SQL for each of ~20k rows was the dominant cost). Cleared when the commit ends.
   */
  private readonly insertStatements = new Map<string, Database.Statement>();

  constructor(db: Database.Database, options: WorldMapImportServiceOptions = {}) {
    this.db = db;
    this.exporter = new WorldMapExportService(db, { logger: options.logger });
    this.sha256 = new Sha256Service(options.logger);
    this.workLinks = new WorldMapWorkLinkRepository(db);
    this.logger = options.logger;
    this.maxPackageBytes = options.maxPackageBytes ?? MAP_PACKAGE_MAX_BYTES;
    this.maxStaged = options.maxStaged ?? MAP_IMPORT_MAX_STAGED;
    this.newId = options.newId ?? generateUuid;
    this.assetPort = options.assetPort ?? {};
  }

  // ==========================================================================
  // Stage: parse → schema → integrity → plan
  // ==========================================================================

  /** Stage a package (JSON text or an already parsed object). Writes nothing. */
  stage(projectId: string, input: string | unknown): MapImportPlan {
    this.requireProject(projectId);

    const { pkg, bytes } = this.parseAndVerify(input);
    const completenessIssues = this.completenessIssuesOf(pkg, bytes);

    const stagingId = this.newId();
    const entry: Staged = {
      stagingId,
      projectId,
      pkg,
      bytes,
      completenessIssues,
      overwriteToken: null,
    };
    while (this.staged.size >= this.maxStaged) {
      const oldest = this.staged.keys().next().value;
      if (oldest === undefined) break;
      this.staged.delete(oldest);
    }
    this.staged.set(stagingId, entry);
    this.logger?.debug('worldMapImport.staged', { stagingId, projectId });
    return this.buildPlan(entry);
  }

  /**
   * CR-08 L3: validate a package exactly as staging would (size guard, schema by its own version,
   * integrity, embedded bytes) WITHOUT staging or writing anything. Used before a saved backup is
   * written to a file, so only a package that can be imported again is ever saved.
   */
  validatePackage(
    projectId: string,
    input: string | unknown,
  ): { readonly contentHash: string; readonly schemaVersion: string; readonly mapName: string } {
    this.requireProject(projectId);
    const { pkg } = this.parseAndVerify(input);
    return {
      contentHash: pkg.integrity.contentHash,
      schemaVersion: pkg.manifest.schemaVersion,
      mapName: pkg.content.map.name,
    };
  }

  private parseAndVerify(input: string | unknown): {
    readonly pkg: MapPackage;
    readonly bytes: Map<string, Uint8Array>;
  } {
    let raw: unknown = input;
    if (typeof input === 'string') {
      if (Buffer.byteLength(input, 'utf8') > this.maxPackageBytes) {
        throw new HairuiboError(
          WORLD_MAP_ERROR_CODES.MAP_IMPORT_TOO_LARGE,
          `Package exceeds the ${this.maxPackageBytes} byte limit`,
          { limit: this.maxPackageBytes },
        );
      }
      try {
        raw = JSON.parse(input) as unknown;
      } catch {
        throw new HairuiboError(
          WORLD_MAP_ERROR_CODES.MAP_IMPORT_INVALID,
          'The package is not valid JSON',
          {},
        );
      }
    }

    const parsed = parseMapPackage(raw);
    if (!parsed.ok) {
      throw new HairuiboError(
        parsed.kind === 'SCHEMA_UNSUPPORTED'
          ? WORLD_MAP_ERROR_CODES.MAP_IMPORT_SCHEMA_UNSUPPORTED
          : WORLD_MAP_ERROR_CODES.MAP_IMPORT_INVALID,
        `Package rejected: ${parsed.issues
          .slice(0, 5)
          .map((i) => `${i.path}: ${i.message}`)
          .join('; ')}${parsed.issues.length > 5 ? ` (+${parsed.issues.length - 5} more)` : ''}`,
        { issues: parsed.issues.slice(0, 50), issueCount: parsed.issues.length },
      );
    }
    const pkg = parsed.package;
    this.verifyIntegrity(pkg);
    const bytes = isMapPackageV11(pkg) ? this.verifyV11Content(pkg) : new Map<string, Uint8Array>();
    return { pkg, bytes };
  }

  /**
   * CR-08 L2: the completeness of a 1.1.0 package is derived from its CONTENT, never from its claim.
   * Lists every packaged glTF/GLB document that refers to files outside itself (those files are not
   * tracked, so the package is not self-contained), and says so explicitly when the package declared
   * itself self-contained although its contents contradict it. A 1.0.0 package makes no claim.
   */
  private completenessIssuesOf(pkg: MapPackage, bytes: ReadonlyMap<string, Uint8Array>): string[] {
    if (!isMapPackageV11(pkg)) return [];
    const issues: string[] = [];
    for (const dep of pkg.content.assetDependencies) {
      const data = bytes.get(dep.id);
      if (data === undefined) continue;
      const found = findExternalGltfResources(String(dep['name']), String(dep['mime_type']), data);
      if (found !== null) issues.push(describeExternalResources(String(dep['name']), found));
    }
    const missing = pkg.content.assetDependencies.filter((d) => !bytes.has(d.id)).length;
    if (this.declaresSelfContained(pkg) && (issues.length > 0 || missing > 0)) {
      issues.unshift(
        issues.length > 0
          ? 'The package declares itself self-contained, but its contents contradict this'
          : `The package declares itself self-contained, but ${missing} asset(s) are not included`,
      );
    }
    return issues;
  }

  private declaresSelfContained(pkg: MapPackage): boolean {
    try {
      const meta = JSON.parse(pkg.manifest.metadata ?? 'null') as unknown;
      return (
        typeof meta === 'object' &&
        meta !== null &&
        (meta as { selfContained?: unknown }).selfContained === true
      );
    } catch {
      return false;
    }
  }

  private verifyIntegrity(pkg: MapPackage): void {
    const failed: string[] = [];
    const actual = this.sha256.hashString(canonicalStringify(pkg.content)).hex;
    const content = pkg.content as unknown as Record<string, unknown>;
    const expectedSections = pkg.integrity.sectionHashes;
    const check = (name: string, value: unknown): void => {
      const hash = this.sha256.hashString(canonicalStringify(value)).hex;
      if (expectedSections[name] !== hash) failed.push(name);
    };
    check('map', content['map']);
    check('unit', content['unit']);
    const sections: readonly string[] = isMapPackageV11(pkg)
      ? [...MAP_PACKAGE_SECTIONS, ...MAP_PACKAGE_SECTIONS_V1_1_ADDED]
      : MAP_PACKAGE_SECTIONS;
    for (const s of sections) check(s, content[s]);
    if (actual !== pkg.integrity.contentHash || failed.length > 0) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.MAP_IMPORT_INTEGRITY_FAILED,
        failed.length > 0
          ? `Package integrity check failed in: ${failed.join(', ')}`
          : 'Package integrity check failed: content hash mismatch',
        { sections: failed },
      );
    }
  }

  /**
   * 1.1.0 content checks that need hashing: every embedded byte string must decode to exactly the
   * declared size and SHA-256 (corrupted or substituted bytes are rejected, never imported), and the
   * recipe ids and Placement snapshot hashes must match their content.
   */
  private verifyV11Content(pkg: MapPackageV11): Map<string, Uint8Array> {
    const bytes = new Map<string, Uint8Array>();
    const deps = new Map(pkg.content.assetDependencies.map((d) => [d.id, d]));
    for (const row of pkg.content.assetBytes) {
      const dep = deps.get(row.id);
      if (dep === undefined) continue; // the parser already rejected this
      const data = Buffer.from(String(row['data']), 'base64');
      if (data.byteLength !== dep['size_bytes']) {
        throw invalidBytes(`Embedded bytes of ${String(dep['name'])} have the wrong size`, {
          dependencyId: row.id,
        });
      }
      if (this.sha256.hashBuffer(data).hex !== dep['sha256']) {
        throw invalidBytes(
          `Embedded bytes of ${String(dep['name'])} do not match their SHA-256 (corrupted or substituted)`,
          { dependencyId: row.id, sha256: dep['sha256'] },
        );
      }
      bytes.set(row.id, data);
    }
    pkg.content.terrainVersionRecipes.forEach((r, i) => {
      const result = validateSamplingRecipe(JSON.parse(String(r['recipe_json'])) as unknown);
      if (!result.valid) {
        throw new HairuiboError(
          WORLD_MAP_ERROR_CODES.MAP_IMPORT_INVALID,
          `Package rejected: terrainVersionRecipes[${i}].recipe_json: sampling recipe is invalid`,
          { section: 'terrainVersionRecipes' },
        );
      }
      if (
        computeSamplingRecipeId(result.recipe) !== r['recipe_id'] ||
        computeSamplingParametersId(result.recipe) !== r['parameters_id']
      ) {
        throw new HairuiboError(
          WORLD_MAP_ERROR_CODES.MAP_IMPORT_INTEGRITY_FAILED,
          `Package integrity check failed: recipe identifiers of terrainVersionRecipes[${i}] do not match its content`,
          { sections: ['terrainVersionRecipes'] },
        );
      }
    });
    pkg.content.terrainVersionPlacements.forEach((p, i) => {
      const values = {
        contractVersion: String(p['contract_version']),
        east: Number(p['origin_east']),
        north: Number(p['origin_north']),
        elevation: Number(p['origin_elevation']),
        rotationDegrees: Number(p['rotation_degrees']),
        scale: Number(p['scale']),
      };
      if (
        !snapshotValuesToPlacement(values).ok ||
        computePlacementSnapshotHash(values) !== p['snapshot_hash']
      ) {
        throw new HairuiboError(
          WORLD_MAP_ERROR_CODES.MAP_IMPORT_INTEGRITY_FAILED,
          `Package integrity check failed: placement snapshot terrainVersionPlacements[${i}] does not match its hash`,
          { sections: ['terrainVersionPlacements'] },
        );
      }
    });
    return bytes;
  }

  // ==========================================================================
  // Conflict plan
  // ==========================================================================

  private requireProject(projectId: string): void {
    if (this.db.prepare('SELECT 1 FROM t_project WHERE id = ?').get(projectId) === undefined) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.MAP_IMPORT_FAILED,
        `Project not found: ${projectId}`,
        { projectId },
      );
    }
  }

  private activeMaps(projectId: string): ExistingMap[] {
    return this.db
      .prepare('SELECT id, name FROM t_world_map WHERE project_id = ? AND deleted_at IS NULL')
      .all(projectId) as ExistingMap[];
  }

  private conflictsFor(pkg: MapPackage, projectId: string): MapImportConflict[] {
    const conflicts: MapImportConflict[] = [];
    for (const m of this.activeMaps(projectId)) {
      if (m.id === pkg.content.map.id) {
        conflicts.push({ kind: 'ID', existingWorldMapId: m.id, existingName: m.name });
      }
      if (sameName(m.name, pkg.content.map.name)) {
        conflicts.push({ kind: 'NAME', existingWorldMapId: m.id, existingName: m.name });
      }
    }
    return conflicts;
  }

  private assetAvailable(assetId: string, projectId: string): boolean {
    return (
      this.db
        .prepare(
          `SELECT 1 FROM t_asset WHERE id = ? AND project_id = ? AND lifecycle_state = 'ACTIVE'`,
        )
        .get(assetId, projectId) !== undefined
    );
  }

  private locationAvailable(locationId: string, projectId: string): boolean {
    return (
      this.db
        .prepare(`SELECT 1 FROM t_location WHERE id = ? AND project_id = ? AND deleted_at IS NULL`)
        .get(locationId, projectId) !== undefined
    );
  }

  private workRef(workId: string, projectId: string): MapImportWorkRef | null {
    const row = this.db
      .prepare(
        `SELECT id, title FROM t_story WHERE id = ? AND project_id = ? AND deleted_at IS NULL`,
      )
      .get(workId, projectId) as { id: string; title: string } | undefined;
    return row === undefined ? null : { workId: row.id, title: row.title };
  }

  private warningsFor(pkg: MapPackage, projectId: string): MapImportWarning[] {
    const warnings: MapImportWarning[] = [];
    const v11 = isMapPackageV11(pkg);
    for (const spec of v11 ? MAP_PACKAGE_SECTION_SPECS_V1_1 : MAP_PACKAGE_SECTION_SPECS) {
      const rows =
        (pkg.content as unknown as Record<string, readonly MapPackageRow[]>)[spec.section] ?? [];
      for (const row of rows) {
        for (const e of spec.externalRefs) {
          const value = row[e.column];
          if (typeof value !== 'string') continue;
          // 1.1.0 resolves assets by exact SHA-256 (blockers, never warnings) and works explicitly.
          if (e.kind === 'ASSET' && !v11 && !this.assetAvailable(value, projectId)) {
            warnings.push({
              code: 'ASSET_NOT_AVAILABLE',
              section: spec.section as MapPackageSection,
              rowId: row.id,
              detail: `Asset ${value} is not an active asset of this project; the reference is dropped`,
            });
          }
          if (e.kind === 'LOCATION' && !this.locationAvailable(value, projectId)) {
            warnings.push({
              code: 'LOCATION_NOT_AVAILABLE',
              section: spec.section as MapPackageSection,
              rowId: row.id,
              detail: `Location ${value} does not exist in this project; the link is dropped`,
            });
          }
        }
      }
    }
    return warnings;
  }

  /** The ACTIVE asset version of the target project with exactly these bytes (SHA-256 and size). */
  private findExactAsset(
    projectId: string,
    sha256: string,
    sizeBytes: number,
    preferredAssetId: string,
  ): ResolvedAsset | null {
    const row = this.db
      .prepare(
        `SELECT v.id AS version_id, a.id AS asset_id
           FROM t_asset_version v JOIN t_asset a ON a.id = v.asset_id
          WHERE a.project_id = ? AND a.lifecycle_state = 'ACTIVE' AND a.deleted_at IS NULL
            AND v.hash_sha256 = ? AND v.size_bytes = ?
          ORDER BY (a.id = ?) DESC, a.created_at ASC, a.id ASC, v.version_number DESC
          LIMIT 1`,
      )
      .get(projectId, sha256, sizeBytes, preferredAssetId) as
      { version_id: string; asset_id: string } | undefined;
    return row === undefined ? null : { assetId: row.asset_id, assetVersionId: row.version_id };
  }

  /** How every dependency of a 1.1.0 package is satisfied right now. */
  private dependencyMatches(entry: Staged): DependencyMatch[] {
    const pkg = entry.pkg;
    if (!isMapPackageV11(pkg)) return [];
    return pkg.content.assetDependencies.map((row) => {
      const exact = this.findExactAsset(
        entry.projectId,
        String(row['sha256']),
        Number(row['size_bytes']),
        String(row['asset_id']),
      );
      const hasBytes = entry.bytes.has(row.id);
      const canImport = hasBytes && this.assetPort.importer !== undefined;
      const status: MapImportDependencyStatus = {
        dependencyId: row.id,
        sha256: String(row['sha256']),
        sizeBytes: Number(row['size_bytes']),
        name: String(row['name']),
        assetType: String(row['asset_type']),
        status:
          exact !== null
            ? 'EXACT_MATCH_IN_PROJECT'
            : canImport
              ? 'BYTES_IN_PACKAGE'
              : 'UNAVAILABLE',
        matchedAssetId: exact?.assetId ?? null,
        matchedAssetVersionId: exact?.assetVersionId ?? null,
      };
      return { row, status };
    });
  }

  private workLinkPlan(
    entry: Staged,
    target: { worldMapId: string } | null,
  ): MapImportWorkLinkPlan | null {
    const pkg = entry.pkg;
    if (!isMapPackageV11(pkg)) return null;
    const link = pkg.content.workLinks[0];
    const packageWork: MapImportWorkRef | null =
      link === undefined
        ? null
        : { workId: String(link['work_id']), title: (link['work_title'] as string | null) ?? null };
    const packageWorkExists =
      packageWork !== null && this.workRef(packageWork.workId, entry.projectId) !== null;
    const existingRow =
      target === null ? null : this.workLinks.findByWorldMap(target.worldMapId, entry.projectId);
    const existingLink =
      existingRow === null
        ? null
        : (this.workRef(existingRow.workId, entry.projectId) ?? {
            workId: existingRow.workId,
            title: null,
          });
    const unresolvable = packageWork !== null && !packageWorkExists;
    const changesExisting =
      existingLink !== null &&
      !(packageWork !== null && packageWorkExists && packageWork.workId === existingLink.workId);
    const requiredFor: MapImportAction[] = [];
    if (unresolvable) requiredFor.push('IMPORT', 'RENAME');
    if (unresolvable || changesExisting) requiredFor.push('OVERWRITE');
    const candidates = this.db
      .prepare(
        `SELECT id, title FROM t_story WHERE project_id = ? AND deleted_at IS NULL ORDER BY title ASC, id ASC LIMIT ?`,
      )
      .all(entry.projectId, MAP_IMPORT_MAX_WORK_CANDIDATES) as { id: string; title: string }[];
    return {
      packageWork,
      packageWorkExistsInProject: packageWorkExists,
      existingLink,
      resolutionRequiredFor: requiredFor,
      candidates: candidates.map((c) => ({ workId: c.id, title: c.title })),
    };
  }

  private actionsFor(conflicts: readonly MapImportConflict[]): {
    actions: MapImportAction[];
    target: { worldMapId: string; name: string } | null;
  } {
    const distinct = new Map<string, string>();
    for (const c of conflicts) distinct.set(c.existingWorldMapId, c.existingName);
    if (distinct.size === 0) return { actions: ['IMPORT', 'CANCEL'], target: null };
    if (distinct.size === 1) {
      const [worldMapId, name] = [...distinct.entries()][0] as [string, string];
      return { actions: ['RENAME', 'OVERWRITE', 'CANCEL'], target: { worldMapId, name } };
    }
    return { actions: ['RENAME', 'CANCEL'], target: null };
  }

  private buildPlan(entry: Staged): MapImportPlan {
    const { pkg, projectId } = entry;
    const conflicts = this.conflictsFor(pkg, projectId);
    const { actions, target } = this.actionsFor(conflicts);
    const matches = this.dependencyMatches(entry);
    const blockers: MapImportBlocker[] = matches
      .filter((m) => m.status.status === 'UNAVAILABLE')
      .map((m) => ({
        code: 'ASSET_DEPENDENCY_UNAVAILABLE' as const,
        detail: `${m.status.name} (SHA-256 ${m.status.sha256}) is not in this project and the package does not carry its bytes`,
        dependencyId: m.status.dependencyId,
        sha256: m.status.sha256,
      }));
    const v11 = isMapPackageV11(pkg);
    return {
      stagingId: entry.stagingId,
      projectId,
      source: {
        worldMapId: pkg.content.map.id,
        mapName: pkg.content.map.name,
        exportedAt: pkg.manifest.exportedAt,
        schemaVersion: pkg.manifest.schemaVersion,
      },
      contentHash: pkg.integrity.contentHash,
      counts: countPackageContent(pkg.content),
      conflicts,
      availableActions: blockers.length > 0 ? ['CANCEL'] : actions,
      overwriteTarget: blockers.length > 0 ? null : target,
      warnings: this.warningsFor(pkg, projectId),
      addedCounts: addedCountsOf(pkg),
      notCarriedByVersion: v11 ? [] : [...LEGACY_NOT_CARRIED],
      dependencies: matches.map((m) => m.status),
      selfContained: v11
        ? matches.every((m) => entry.bytes.has(m.row.id)) && entry.completenessIssues.length === 0
        : null,
      blockers,
      ...(entry.completenessIssues.length > 0
        ? { completenessIssues: [...entry.completenessIssues] }
        : {}),
      workLink: this.workLinkPlan(entry, target),
    };
  }

  private requireStaged(projectId: string, stagingId: string): Staged {
    const entry = this.staged.get(stagingId);
    if (entry === undefined) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.MAP_IMPORT_STAGING_NOT_FOUND,
        `No staged import ${stagingId} (it may have been committed, cancelled or evicted)`,
        { stagingId },
      );
    }
    if (entry.projectId !== projectId) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.WORLD_MAP_CROSS_PROJECT_REFERENCE,
        `Staged import ${stagingId} belongs to another project`,
        { stagingId, projectId },
      );
    }
    return entry;
  }

  /** Current plan of a staged import (conflicts are recomputed against the live data). */
  getPlan(projectId: string, stagingId: string): MapImportPlan {
    return this.buildPlan(this.requireStaged(projectId, stagingId));
  }

  /** Number of packages currently staged (diagnostics / tests). */
  get stagedCount(): number {
    return this.staged.size;
  }

  /** Drop a staged import without importing. Returns false if it was not staged. */
  cancel(projectId: string, stagingId: string): boolean {
    this.requireStaged(projectId, stagingId);
    return this.staged.delete(stagingId);
  }

  /** Drop every staged import. */
  discardAll(): void {
    this.staged.clear();
  }

  // ==========================================================================
  // Overwrite: explicit second confirmation
  // ==========================================================================

  /**
   * Step 1 of an overwrite: the caller says "I want to overwrite" and receives what
   * would be replaced plus a single-use token. The OVERWRITE decision must carry it.
   */
  requestOverwriteConfirmation(projectId: string, stagingId: string): MapOverwriteConfirmation {
    const entry = this.requireStaged(projectId, stagingId);
    const plan = this.buildPlan(entry);
    if (!plan.availableActions.includes('OVERWRITE') || plan.overwriteTarget === null) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.MAP_IMPORT_DECISION_INVALID,
        'Overwrite is not available for this import (no single conflicting map)',
        { stagingId, availableActions: plan.availableActions },
      );
    }
    const target = plan.overwriteTarget;
    const existing = this.exporter.exportMap(target.worldMapId, projectId);
    const token = this.newId();
    entry.overwriteToken = { token, targetWorldMapId: target.worldMapId };
    return {
      stagingId,
      confirmToken: token,
      targetWorldMapId: target.worldMapId,
      targetName: target.name,
      willReplace: countPackageContent(existing.content),
      willReplaceAdded: addedCountsOf(existing),
    };
  }

  // ==========================================================================
  // Commit
  // ==========================================================================

  /**
   * Apply a decision to a staged import (synchronous). Throws when the package's dependencies need
   * asset bytes to be imported: use `commitAsync` (the application always does).
   */
  commit(input: MapImportCommitInput): MapImportResult {
    return this.commitCore(input, null);
  }

  /** Apply a decision; asset bytes that travel in the package are imported first (files), then the
   * database part joins the single import transaction. A failure removes the prepared files. */
  async commitAsync(input: MapImportCommitInput): Promise<MapImportResult> {
    const entry = this.requireStaged(input.projectId, input.stagingId);
    const action = (input.decision as { action?: unknown }).action;
    const importer = this.assetPort.importer;
    if (action === 'CANCEL' || !isMapPackageV11(entry.pkg) || importer === undefined) {
      return this.commitCore(input, null);
    }
    const needed = this.dependencyMatches(entry).filter(
      (m) => m.status.status === 'BYTES_IN_PACKAGE',
    );
    if (needed.length === 0) return this.commitCore(input, null);
    // Validate the decision BEFORE any file is written (a bad decision must leave nothing behind).
    this.checkDecision(input, entry);
    const prepared = new Map<string, PreparedPackageAsset>(); // sha256 -> prepared file
    try {
      for (const m of needed) {
        const sha256 = m.status.sha256;
        if (prepared.has(sha256)) continue;
        const bytes = entry.bytes.get(m.row.id);
        if (bytes === undefined) {
          throw new HairuiboError(
            WORLD_MAP_ERROR_CODES.MAP_IMPORT_DEPENDENCY_UNSATISFIED,
            `The bytes of ${m.status.name} are not available`,
            { dependencyId: m.status.dependencyId },
          );
        }
        prepared.set(
          sha256,
          await importer.prepare(input.projectId, {
            sha256,
            sizeBytes: m.status.sizeBytes,
            name: m.status.name,
            mimeType: String(m.row['mime_type']),
            assetType: m.status.assetType,
            bytes,
          }),
        );
      }
      return this.commitCore(input, { importer, prepared });
    } catch (error) {
      for (const p of prepared.values()) await importer.discard(p).catch(() => undefined);
      throw error;
    }
  }

  /** Decision shape, availability and work link resolution (no side effects). */
  private checkDecision(
    input: MapImportCommitInput,
    entry: Staged,
  ): {
    action: MapImportAction;
    plan: MapImportPlan;
    workLink: MapImportWorkLinkResolution | undefined;
  } {
    const decision = input.decision as {
      action?: unknown;
      newName?: unknown;
      confirmToken?: unknown;
      workLink?: unknown;
    };
    const action = decision.action;
    if (typeof action !== 'string' || !(MAP_IMPORT_ACTIONS as readonly string[]).includes(action)) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.MAP_IMPORT_DECISION_INVALID,
        `Unknown import decision: ${String(action)}`,
        { action },
      );
    }
    const plan = this.buildPlan(entry);
    if (plan.blockers.length > 0 && action !== 'CANCEL') {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.MAP_IMPORT_DEPENDENCY_UNSATISFIED,
        `The import is blocked: ${plan.blockers.length} required asset dependenc${plan.blockers.length === 1 ? 'y' : 'ies'} cannot be satisfied (exact SHA-256 not in this project and no bytes in the package)`,
        { blockers: plan.blockers.slice(0, 20) },
      );
    }
    if (!plan.availableActions.includes(action as MapImportAction)) {
      throw new HairuiboError(
        action === 'IMPORT'
          ? WORLD_MAP_ERROR_CODES.MAP_IMPORT_CONFLICT_UNRESOLVED
          : WORLD_MAP_ERROR_CODES.MAP_IMPORT_DECISION_INVALID,
        action === 'IMPORT'
          ? 'A map with the same name or id already exists: choose RENAME, OVERWRITE or CANCEL'
          : `Decision ${action} is not available for this import`,
        { action, availableActions: plan.availableActions, conflicts: plan.conflicts },
      );
    }
    const workLink = this.checkWorkLinkResolution(
      plan.workLink,
      action as MapImportAction,
      decision.workLink,
    );
    return { action: action as MapImportAction, plan, workLink };
  }

  private checkWorkLinkResolution(
    plan: MapImportWorkLinkPlan | null,
    action: MapImportAction,
    raw: unknown,
  ): MapImportWorkLinkResolution | undefined {
    const bad = (message: string): HairuiboError =>
      new HairuiboError(WORLD_MAP_ERROR_CODES.MAP_IMPORT_DECISION_INVALID, message, {
        workLink: raw,
      });
    if (raw === undefined) {
      if (plan !== null && plan.resolutionRequiredFor.includes(action)) {
        throw new HairuiboError(
          WORLD_MAP_ERROR_CODES.MAP_IMPORT_WORK_LINK_UNRESOLVED,
          plan.packageWork !== null && !plan.packageWorkExistsInProject
            ? 'The map belongs to a work that does not exist in this project: choose LINK to an existing work or NONE'
            : 'The target map already has a work link that this import would change: choose KEEP_EXISTING, PACKAGE, LINK or NONE',
          { action, packageWork: plan.packageWork, existingLink: plan.existingLink },
        );
      }
      return undefined;
    }
    if (plan === null)
      throw bad('This package carries no work association: workLink is not applicable');
    if (typeof raw !== 'object' || raw === null) throw bad('workLink must be an object');
    const r = raw as { mode?: unknown; workId?: unknown };
    switch (r.mode) {
      case 'PACKAGE':
        if (plan.packageWork === null || !plan.packageWorkExistsInProject)
          throw bad('PACKAGE needs a package work that exists in this project');
        return { mode: 'PACKAGE' };
      case 'LINK':
        if (typeof r.workId !== 'string' || r.workId.length === 0) throw bad('LINK needs a workId');
        return { mode: 'LINK', workId: r.workId };
      case 'NONE':
        return { mode: 'NONE' };
      case 'KEEP_EXISTING':
        if (action !== 'OVERWRITE' || plan.existingLink === null)
          throw bad('KEEP_EXISTING needs an OVERWRITE of a map that already has a work link');
        return { mode: 'KEEP_EXISTING' };
      default:
        throw bad(`Unknown workLink mode: ${String(r.mode)}`);
    }
  }

  private commitCore(
    input: MapImportCommitInput,
    materialize: {
      readonly importer: PackageAssetImporter;
      readonly prepared: ReadonlyMap<string, PreparedPackageAsset>;
    } | null,
  ): MapImportResult {
    const entry = this.requireStaged(input.projectId, input.stagingId);
    const decision = input.decision as {
      action?: unknown;
      newName?: unknown;
      confirmToken?: unknown;
    };
    if (decision.action === 'CANCEL') {
      this.staged.delete(entry.stagingId);
      this.logger?.debug('worldMapImport.cancelled', { stagingId: entry.stagingId });
      return {
        status: 'CANCELLED',
        worldMapId: null,
        mapName: null,
        counts: null,
        warnings: [],
        replacedBackup: null,
        addedCounts: null,
        workLink: { outcome: 'NOT_APPLICABLE', workId: null },
        dependencies: { exactMatches: 0, importedFromPackage: 0 },
      };
    }

    // Conflicts and dependencies are re-evaluated NOW: the project may have changed since staging.
    const { action, plan, workLink } = this.checkDecision(input, entry);
    const dependencies = this.dependencyMatches(entry);
    if (dependencies.some((d) => d.status.status === 'BYTES_IN_PACKAGE') && materialize === null) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.MAP_IMPORT_DEPENDENCY_UNSATISFIED,
        'The package carries asset bytes that must be imported: use the asynchronous commit',
        {},
      );
    }

    let targetMapId: string | null = null;
    let mapName = entry.pkg.content.map.name;
    let backup: MapPackage | null = null;

    if (action === 'OVERWRITE') {
      const issued = entry.overwriteToken;
      entry.overwriteToken = null; // single use, whatever happens next
      if (
        issued === null ||
        typeof decision.confirmToken !== 'string' ||
        decision.confirmToken !== issued.token ||
        plan.overwriteTarget === null ||
        issued.targetWorldMapId !== plan.overwriteTarget.worldMapId
      ) {
        throw new HairuiboError(
          WORLD_MAP_ERROR_CODES.MAP_IMPORT_OVERWRITE_NOT_CONFIRMED,
          'Overwrite requires the confirmation token issued by requestOverwriteConfirmation',
          { stagingId: entry.stagingId },
        );
      }
      targetMapId = plan.overwriteTarget.worldMapId;
      backup = this.exporter.exportMap(targetMapId, input.projectId);
    } else if (action === 'RENAME') {
      mapName = this.resolveRename(entry, decision.newName);
    }

    const counts = emptyPackageCounts();
    const addedCounts = emptyAddedCounts();
    const outcome: { work: MapImportWorkLinkResult; imported: number; exact: number } = {
      work: { outcome: 'NOT_APPLICABLE', workId: null },
      imported: 0,
      exact: 0,
    };
    let newMapId = '';
    try {
      this.db.transaction(() => {
        const resolved = this.resolveDependencies(
          dependencies,
          materialize,
          input.projectId,
          outcome,
        );
        newMapId = this.apply(
          entry,
          input.projectId,
          targetMapId,
          mapName,
          counts,
          addedCounts,
          resolved,
          workLink,
          plan.workLink,
          outcome,
        );
        this.verifyBeforeCommit(entry.pkg, counts, addedCounts);
      })();
      this.insertStatements.clear();
    } catch (error) {
      this.insertStatements.clear();
      this.logger?.warn('worldMapImport.failed', {
        stagingId: entry.stagingId,
        error: error instanceof Error ? error.message : String(error),
      });
      if (error instanceof HairuiboError) throw error;
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.MAP_IMPORT_FAILED,
        `Import failed and was rolled back: ${error instanceof Error ? error.message : String(error)}`,
        { stagingId: entry.stagingId },
      );
    }

    this.staged.delete(entry.stagingId);
    this.logger?.debug('worldMapImport.committed', { stagingId: entry.stagingId, action });
    return {
      status: action === 'OVERWRITE' ? 'OVERWRITTEN' : action === 'RENAME' ? 'RENAMED' : 'IMPORTED',
      worldMapId: newMapId,
      mapName,
      counts,
      // The plan's warnings are exactly the references apply() dropped.
      warnings: plan.warnings,
      replacedBackup: backup,
      addedCounts,
      workLink: outcome.work,
      dependencies: { exactMatches: outcome.exact, importedFromPackage: outcome.imported },
    };
  }

  private resolveRename(entry: Staged, requested: unknown): string {
    const taken = this.activeMaps(entry.projectId).map((m) => m.name);
    const isTaken = (candidate: string): boolean => taken.some((n) => sameName(n, candidate));
    if (requested !== undefined) {
      if (typeof requested !== 'string' || requested.trim().length === 0) {
        throw new HairuiboError(
          WORLD_MAP_ERROR_CODES.MAP_IMPORT_DECISION_INVALID,
          'newName must be a non-empty string',
          { newName: requested },
        );
      }
      const name = requested.trim();
      if (isTaken(name)) {
        throw new HairuiboError(
          WORLD_MAP_ERROR_CODES.MAP_IMPORT_DECISION_INVALID,
          `A map named "${name}" already exists`,
          { newName: name },
        );
      }
      return name;
    }
    const base = entry.pkg.content.map.name.trim();
    if (!isTaken(base)) return base; // id-only conflict: the copy can keep its name
    let candidate = `${base} (imported)`;
    for (let n = 2; isTaken(candidate); n++) candidate = `${base} (imported ${n})`;
    return candidate;
  }

  // ---- Dependencies (inside the transaction) --------------------------------------------------

  /**
   * Final mapping package (asset id, version id) → target asset version. Exact matches are used
   * as found; dependencies that travel as bytes are registered now (the asset rows join this
   * transaction; two dependencies with the same bytes share one imported asset).
   */
  private resolveDependencies(
    matches: readonly DependencyMatch[],
    materialize: {
      readonly importer: PackageAssetImporter;
      readonly prepared: ReadonlyMap<string, PreparedPackageAsset>;
    } | null,
    projectId: string,
    outcome: { imported: number; exact: number },
  ): Map<string, ResolvedAsset> {
    const resolved = new Map<string, ResolvedAsset>();
    const registered = new Map<string, RegisteredPackageAsset>();
    for (const m of matches) {
      const key = `${String(m.row['asset_id'])}#${String(m.row['asset_version_id'])}`;
      if (m.status.status === 'EXACT_MATCH_IN_PROJECT') {
        resolved.set(key, {
          assetId: m.status.matchedAssetId as string,
          assetVersionId: m.status.matchedAssetVersionId as string,
        });
        outcome.exact += 1;
      } else if (m.status.status === 'BYTES_IN_PACKAGE' && materialize !== null) {
        let done = registered.get(m.status.sha256);
        if (done === undefined) {
          const prepared = materialize.prepared.get(m.status.sha256) as PreparedPackageAsset;
          done = materialize.importer.register(this.db, projectId, prepared);
          registered.set(m.status.sha256, done);
          outcome.imported += 1;
        }
        resolved.set(key, done);
      } else {
        throw new HairuiboError(
          WORLD_MAP_ERROR_CODES.MAP_IMPORT_DEPENDENCY_UNSATISFIED,
          `Asset dependency ${m.status.name} (${m.status.sha256}) cannot be satisfied`,
          { dependencyId: m.status.dependencyId },
        );
      }
    }
    return resolved;
  }

  // ---- Transactional apply -----------------------------------------------------

  private removeMapContent(mapId: string, projectId: string, v11: boolean): void {
    const run = (sql: string, ...params: unknown[]): void => {
      this.db.prepare(sql).run(...params);
    };
    const terrains = `(SELECT id FROM t_terrain WHERE world_map_id = ? AND project_id = ?)`;
    run(`DELETE FROM t_waypoint WHERE world_map_id = ? AND project_id = ?`, mapId, projectId);
    run(`DELETE FROM t_route WHERE world_map_id = ? AND project_id = ?`, mapId, projectId);
    run(`DELETE FROM t_place WHERE world_map_id = ? AND project_id = ?`, mapId, projectId);
    run(`DELETE FROM t_terrain_region_semantics WHERE terrain_id IN ${terrains}`, mapId, projectId);
    run(`DELETE FROM t_terrain_edit_operation WHERE terrain_id IN ${terrains}`, mapId, projectId);
    run(`DELETE FROM t_terrain_edit_region WHERE terrain_id IN ${terrains}`, mapId, projectId);
    run(`DELETE FROM t_terrain_source WHERE terrain_id IN ${terrains}`, mapId, projectId);
    // the TerrainVersion history belongs to the terrain being replaced (cascade: sources, recipes,
    // Placement snapshots); the replaced history is part of the returned backup package
    run(`DELETE FROM t_terrain WHERE world_map_id = ? AND project_id = ?`, mapId, projectId);
    run(
      `DELETE FROM t_spatial_relation WHERE world_map_id = ? AND project_id = ?`,
      mapId,
      projectId,
    );
    run(`DELETE FROM t_spatial_area WHERE world_map_id = ? AND project_id = ?`, mapId, projectId);
    run(`DELETE FROM t_region WHERE world_map_id = ? AND project_id = ?`, mapId, projectId);
    run(
      `DELETE FROM t_asset_reference WHERE project_id = ? AND domain_type = 'WORLD_MAP' AND target_type = 'WORLD_MAP' AND target_id = ?`,
      projectId,
      mapId,
    );
    if (v11) {
      // A 1.1.0 package defines the spatial scene: it replaces the target's scene entirely.
      // (A legacy 1.0.0 package carries no spatial data: the existing scene is left untouched.)
      run(
        `DELETE FROM t_world_map_spatial_object WHERE world_map_id = ? AND project_id = ?`,
        mapId,
        projectId,
      );
      run(
        `DELETE FROM t_world_map_spatial_scene WHERE world_map_id = ? AND project_id = ?`,
        mapId,
        projectId,
      );
    }
  }

  private insertRow(
    spec: PackageSectionSpecV11,
    projectId: string,
    id: string,
    values: Row,
    now: string,
  ): void {
    const createdOnly = spec.timestamps === 'CREATED_ONLY';
    const params = [
      id,
      projectId,
      ...spec.columns.map((c) => values[c] ?? null),
      now,
      ...(createdOnly ? [] : [now]),
    ];
    let statement = this.insertStatements.get(spec.table);
    if (statement === undefined) {
      const columns = [
        'id',
        'project_id',
        ...spec.columns,
        'created_at',
        ...(createdOnly ? [] : ['updated_at']),
      ];
      statement = this.db.prepare(
        `INSERT INTO ${spec.table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`,
      );
      this.insertStatements.set(spec.table, statement);
    }
    statement.run(...params);
  }

  /** Spatial rows with parents before children (the package order is not a rule). */
  private parentsFirst(rows: readonly MapPackageRow[]): MapPackageRow[] {
    const byId = new Map(rows.map((r) => [r.id, r]));
    const out: MapPackageRow[] = [];
    const seen = new Set<string>();
    const visit = (r: MapPackageRow): void => {
      if (seen.has(r.id)) return;
      seen.add(r.id);
      const parent = typeof r['parent_id'] === 'string' ? byId.get(r['parent_id']) : undefined;
      if (parent !== undefined) visit(parent);
      out.push(r);
    };
    for (const r of rows) visit(r);
    return out;
  }

  /** Runs INSIDE the transaction. Returns the id of the map that now holds the content. */
  private apply(
    entry: Staged,
    projectId: string,
    overwriteTargetId: string | null,
    mapName: string,
    counts: { -readonly [S in MapPackageSection]: number },
    addedCounts: { -readonly [S in keyof MapPackageAddedCounts]: number },
    resolved: ReadonlyMap<string, ResolvedAsset>,
    workLink: MapImportWorkLinkResolution | undefined,
    workPlan: MapImportWorkLinkPlan | null,
    outcome: { work: MapImportWorkLinkResult },
  ): string {
    const { pkg } = entry;
    const v11 = isMapPackageV11(pkg);
    const now = nowIso();
    const map = pkg.content.map;
    const mapId = overwriteTargetId ?? this.newId();

    if (overwriteTargetId !== null) {
      this.removeMapContent(overwriteTargetId, projectId, v11);
      this.db
        .prepare(
          `UPDATE t_world_map SET name = ?, coord_system = ?, status = ?, extent_json = ?, scale_json = ?, description = ?, metadata = ?, sort_order = ?, updated_at = ? WHERE id = ? AND project_id = ?`,
        )
        .run(
          mapName,
          map.coordSystem,
          map.status,
          map.extent === null ? null : JSON.stringify(map.extent),
          map.scale === null ? null : JSON.stringify(map.scale),
          map.description,
          map.metadata,
          map.sortOrder,
          now,
          overwriteTargetId,
          projectId,
        );
    } else {
      this.db
        .prepare(
          `INSERT INTO t_world_map (id, project_id, name, coord_system, status, extent_json, scale_json, description, metadata, sort_order, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          mapId,
          projectId,
          mapName,
          map.coordSystem,
          map.status,
          map.extent === null ? null : JSON.stringify(map.extent),
          map.scale === null ? null : JSON.stringify(map.scale),
          map.description,
          map.metadata,
          map.sortOrder,
          now,
          now,
        );
    }

    // Old id → new id per section ('map' handled separately)
    const remap = new Map<string, Map<string, string>>();
    const content = pkg.content as unknown as Record<string, readonly MapPackageRow[]>;
    const specs = v11 ? MAP_PACKAGE_SECTION_SPECS_V1_1 : MAP_PACKAGE_SECTION_SPECS;
    for (const spec of specs) remap.set(spec.section, new Map());

    // 1.1.0 dependency lookups (package-local ids → the target asset version)
    const depRows = isMapPackageV11(pkg) ? pkg.content.assetDependencies : [];
    const byPair = (assetId: unknown, versionId: unknown): ResolvedAsset => {
      const hit = resolved.get(`${String(assetId)}#${String(versionId)}`);
      if (hit === undefined) {
        throw new HairuiboError(
          WORLD_MAP_ERROR_CODES.MAP_IMPORT_INVALID,
          `Unresolved asset dependency ${String(assetId)}@${String(versionId)}`,
          {},
        );
      }
      return hit;
    };
    const bySha = (assetId: unknown, sha256: unknown): ResolvedAsset => {
      const dep = depRows.find((d) => d['asset_id'] === assetId && d['sha256'] === sha256);
      if (dep === undefined)
        throw new HairuiboError(
          WORLD_MAP_ERROR_CODES.MAP_IMPORT_INVALID,
          `Unresolved asset dependency ${String(assetId)} (${String(sha256)})`,
          {},
        );
      return byPair(dep['asset_id'], dep['asset_version_id']);
    };
    const currentOf = (assetId: unknown): ResolvedAsset => {
      const dep = depRows.find((d) => d['asset_id'] === assetId && d['is_current'] === 1);
      if (dep === undefined)
        throw new HairuiboError(
          WORLD_MAP_ERROR_CODES.MAP_IMPORT_INVALID,
          `Unresolved asset dependency ${String(assetId)}`,
          {},
        );
      return byPair(dep['asset_id'], dep['asset_version_id']);
    };

    // Route waypoints grouped for contiguous renumbering and distance recomputation
    const waypointOrder = new Map<string, MapPackageRow[]>();
    for (const w of pkg.content.waypoints) {
      const key = String(w['route_id']);
      const list = waypointOrder.get(key) ?? [];
      list.push(w);
      waypointOrder.set(key, list);
    }
    for (const list of waypointOrder.values()) {
      list.sort(
        (a, b) => Number(a['sequence']) - Number(b['sequence']) || a.id.localeCompare(b.id),
      );
    }

    for (const spec of specs) {
      if (spec.section === 'workLinks') continue; // resolved explicitly below
      const rows = content[spec.section] ?? [];
      const ordered = spec.section === 'spatialObjects' ? this.parentsFirst(rows) : rows;
      for (const source of ordered) {
        const values: Row = { ...source };
        delete (values as Record<string, unknown>)['id'];

        // External references
        let drop = false;
        if (v11) {
          // exact, SHA-256 resolved (blocked earlier when impossible): never dropped, never approximate
          if (spec.section === 'terrainSources') {
            values['source_asset_id'] = bySha(
              values['source_asset_id'],
              values['source_hash_sha256'],
            ).assetId;
          } else if (spec.section === 'assetReferences') {
            values['asset_id'] = currentOf(values['asset_id']).assetId;
          } else if (spec.section === 'terrainVersionSources') {
            const r = byPair(values['source_asset_id'], values['asset_version_id']);
            values['source_asset_id'] = r.assetId;
            values['asset_version_id'] = r.assetVersionId;
          } else if (spec.section === 'spatialObjects' && values['asset_version_id'] !== null) {
            const r = byPair(values['asset_id'], values['asset_version_id']);
            values['asset_id'] = r.assetId;
            values['asset_version_id'] = r.assetVersionId;
            const rep = JSON.parse(String(values['representation_json'])) as Record<
              string,
              unknown
            >;
            values['representation_json'] = JSON.stringify({
              ...rep,
              assetId: r.assetId,
              assetVersionId: r.assetVersionId,
            });
          }
          for (const e of spec.externalRefs) {
            if (e.kind !== 'LOCATION') continue;
            const v = values[e.column];
            if (typeof v === 'string' && !this.locationAvailable(v, projectId)) {
              values[e.column] = null;
              if (spec.section === 'places') values['location_provenance'] = null;
            }
          }
        } else {
          // Legacy 1.0.0: resolve against the TARGET project by id or drop (reported as warnings)
          for (const e of spec.externalRefs) {
            const v = values[e.column];
            if (typeof v !== 'string') continue;
            const ok =
              e.kind === 'ASSET'
                ? this.assetAvailable(v, projectId)
                : this.locationAvailable(v, projectId);
            if (!ok) {
              if (e.required) {
                drop = true;
              } else {
                values[e.column] = null;
                if (spec.section === 'places') values['location_provenance'] = null;
              }
            }
          }
        }
        if (drop) continue;
        if (spec.section === 'places' && typeof values['location_id'] === 'string') {
          values['location_provenance'] = 'IMPORTED';
        }

        // Internal references: remap to the new ids
        for (const r of spec.refs) {
          const v = values[r.column];
          if (v === null || v === undefined) continue;
          if (r.to === 'map') {
            values[r.column] = mapId;
          } else {
            const mapped = remap.get(r.to)?.get(String(v));
            if (mapped === undefined) {
              if (r.required) {
                throw new HairuiboError(
                  WORLD_MAP_ERROR_CODES.MAP_IMPORT_INVALID,
                  `Unresolved ${r.to} reference in ${spec.section}`,
                  { section: spec.section, column: r.column },
                );
              }
              values[r.column] = null;
            } else {
              values[r.column] = mapped;
            }
          }
        }

        // Derived / normalised values
        if (spec.section === 'routes') {
          const points = (waypointOrder.get(source.id) ?? []).map(
            (w) => JSON.parse(String(w['position_json'])) as { x: number; y: number },
          );
          values['distance_meters'] = routeDistanceMeters(points);
        }
        if (spec.section === 'waypoints') {
          const siblings = waypointOrder.get(String(source['route_id'])) ?? [];
          values['sequence'] = siblings.findIndex((w) => w.id === source.id);
        }
        if (spec.section === 'terrainVersionRecipes') {
          // The recipe embeds the project-local source ids: rewrite them and RECOMPUTE recipe_id
          // (parameters_id is project-independent and must not change).
          const parsed = validateSamplingRecipe(
            JSON.parse(String(values['recipe_json'])) as unknown,
          );
          if (!parsed.valid) {
            throw new HairuiboError(
              WORLD_MAP_ERROR_CODES.MAP_IMPORT_INVALID,
              'Sampling recipe is invalid',
              { section: spec.section },
            );
          }
          const recipe: SamplingRecipe = parsed.recipe;
          const target = byPair(recipe.source.assetId, recipe.source.assetVersionId);
          const remapped = remapSamplingRecipeSource(recipe, target.assetId, target.assetVersionId);
          if (remapped.parametersId !== values['parameters_id']) {
            throw new HairuiboError(
              WORLD_MAP_ERROR_CODES.MAP_IMPORT_INTEGRITY_FAILED,
              'Sampling parameters changed while remapping a recipe',
              { section: spec.section },
            );
          }
          values['recipe_json'] = canonicalSamplingRecipeJson(remapped.recipe);
          values['recipe_id'] = remapped.recipeId;
          values['parameters_id'] = remapped.parametersId;
        }

        const newRowId = this.newId();
        this.insertRow(spec, projectId, newRowId, values, now);
        remap.get(spec.section)?.set(source.id, newRowId);
        if ((MAP_PACKAGE_SECTIONS as readonly string[]).includes(spec.section))
          counts[spec.section as MapPackageSection] += 1;
        else addedCounts[spec.section as keyof MapPackageAddedCounts] += 1;
      }
    }

    if (v11) {
      const objectCount = content['spatialObjects']?.length ?? 0;
      if (objectCount > 0) {
        this.db
          .prepare(
            `INSERT INTO t_world_map_spatial_scene (id, project_id, world_map_id, revision, schema_version, updated_at) VALUES (?, ?, ?, 1, 1, ?)`,
          )
          .run(this.newId(), projectId, mapId, now);
      }
      this.applyWorkLink(projectId, mapId, overwriteTargetId, workLink, workPlan, outcome);
      addedCounts['workLinks'] =
        outcome.work.outcome === 'LINKED_FROM_PACKAGE' ||
        outcome.work.outcome === 'LINKED_TO_CHOSEN_WORK'
          ? 1
          : 0;
      // asset dependencies and bytes are package-level records, not table rows
      addedCounts['assetDependencies'] = depRows.length;
      addedCounts['assetBytes'] = pkg.content.assetBytes.length;
    }

    return mapId;
  }

  /** Apply the (already validated) explicit or unambiguous work link resolution. */
  private applyWorkLink(
    projectId: string,
    mapId: string,
    overwriteTargetId: string | null,
    resolution: MapImportWorkLinkResolution | undefined,
    plan: MapImportWorkLinkPlan | null,
    outcome: { work: MapImportWorkLinkResult },
  ): void {
    const packageWork = plan?.packageWork ?? null;
    // Unambiguous default: the package's work exists here and nothing existing is changed.
    const mode =
      resolution ??
      (packageWork !== null && plan?.packageWorkExistsInProject === true
        ? ({ mode: 'PACKAGE' } as const)
        : overwriteTargetId !== null && plan?.existingLink !== null
          ? ({ mode: 'KEEP_EXISTING' } as const)
          : ({ mode: 'NONE' } as const));
    switch (mode.mode) {
      case 'KEEP_EXISTING':
        outcome.work = { outcome: 'KEPT_EXISTING', workId: plan?.existingLink?.workId ?? null };
        return;
      case 'NONE':
        if (overwriteTargetId !== null) this.workLinks.deleteByWorldMap(mapId, projectId);
        outcome.work = { outcome: 'NO_LINK', workId: null };
        return;
      case 'PACKAGE':
      case 'LINK': {
        const workId =
          mode.mode === 'PACKAGE' ? (packageWork as MapImportWorkRef).workId : mode.workId;
        if (this.workRef(workId, projectId) === null) {
          throw new HairuiboError(
            WORLD_MAP_ERROR_CODES.MAP_IMPORT_DECISION_INVALID,
            `Work ${workId} does not exist in this project`,
            { workId },
          );
        }
        if (overwriteTargetId !== null) this.workLinks.deleteByWorldMap(mapId, projectId);
        this.workLinks.create(projectId, mapId, workId);
        outcome.work = {
          outcome: mode.mode === 'PACKAGE' ? 'LINKED_FROM_PACKAGE' : 'LINKED_TO_CHOSEN_WORK',
          workId,
        };
        return;
      }
    }
  }

  /** Inside the transaction, before commit: counts and referential integrity. */
  private verifyBeforeCommit(
    pkg: MapPackage,
    counts: MapPackageCounts,
    addedCounts: MapPackageAddedCounts,
  ): void {
    const v11 = isMapPackageV11(pkg);
    const expected = countPackageContent(pkg.content);
    for (const spec of MAP_PACKAGE_SECTION_SPECS) {
      // Legacy only: external-reference drops (assets) legitimately reduce counts; they were
      // reported as warnings. A 1.1.0 import never drops a row.
      const droppable = !v11 && spec.externalRefs.some((e) => e.required);
      const ok = droppable
        ? counts[spec.section] <= expected[spec.section]
        : counts[spec.section] === expected[spec.section];
      if (!ok) {
        throw new HairuiboError(
          WORLD_MAP_ERROR_CODES.MAP_IMPORT_FAILED,
          `Verification failed: ${spec.section} expected ${expected[spec.section]} rows, wrote ${counts[spec.section]}`,
          { section: spec.section },
        );
      }
    }
    if (v11) {
      const added = addedCountsOf(pkg);
      for (const s of MAP_PACKAGE_SECTIONS_V1_1_ADDED as readonly MapPackageSectionV11[]) {
        const key = s as keyof MapPackageAddedCounts;
        // workLinks is written by the explicit resolution (0 or 1 row), never by the generic loop
        if (key === 'workLinks') continue;
        if (addedCounts[key] !== added[key]) {
          throw new HairuiboError(
            WORLD_MAP_ERROR_CODES.MAP_IMPORT_FAILED,
            `Verification failed: ${key} expected ${added[key]} rows, wrote ${addedCounts[key]}`,
            { section: key },
          );
        }
      }
    }
    const violations = this.db.prepare('PRAGMA foreign_key_check').all();
    if (violations.length > 0) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.MAP_IMPORT_FAILED,
        `Verification failed: ${violations.length} foreign key violation(s)`,
        { violations: violations.slice(0, 5) },
      );
    }
  }
}
