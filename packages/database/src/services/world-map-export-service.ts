/**
 * World Map Export Service — M08-B14, package 1.1.0 (CR-04 B14)
 *
 * Builds a World Map package from the formal Project data:
 *   terrain (+ sources, edit regions, operations, semantics, live Placement), the complete
 *   TerrainVersion history (exact pinned sources, SamplingRecipes, Placement snapshots), regions /
 *   areas / relations, features (Places), routes + waypoints, scale, unit, metadata, Asset
 *   REFERENCES, the CR-07 spatial scene, the Portfolio work association and the exact asset
 *   DEPENDENCIES (identified by SHA-256) of all of it.
 *
 * Rules:
 * - Always writes schema 1.1.0 (never a conditional 1.0.0: a transfer between projects must not lose
 *   asset identity). A 1.0.0 package is only ever READ.
 * - Read-only: exporting never writes anything.
 * - Project scoped: a map of another Project is rejected.
 * - Only ACTIVE rows travel (soft-deleted rows are not part of business truth).
 *   References to a row that is not exported are nulled (optional) or the row is
 *   dropped (required), so the package is always internally consistent.
 * - project_id, timestamps and deleted_at are never exported.
 * - Assets are described by exact dependency records (SHA-256, size, type, name). Bytes are included
 *   ONLY by `exportMapWithAssetBytes` and only when every byte read matches its recorded SHA-256 and
 *   size; a package without bytes is never described as self-contained.
 * - CR-08 L2: a packaged glTF/GLB that refers to files outside itself (external buffers or images) cannot
 *   be made self-contained by this format (companion files are not tracked), so exporting WITH bytes fails
 *   with an actionable error instead of claiming completeness. `data:` URIs are embedded content.
 * - An asset reference that cannot be pinned to an exact version fails the export explicitly instead
 *   of being exported as an unresolvable or approximate reference.
 * - The Project transport speed profile is NOT exported (Project preference data).
 * - Output is deterministic (rows ordered by id, objects parents-first; canonical hashing), so
 *   exporting unchanged data twice yields identical content hashes.
 */

import type Database from 'better-sqlite3';
import { HairuiboError, WORLD_MAP_ERROR_CODES } from '@hairuibo/error-codes';
import type { ILogger } from '@hairuibo/logger';
import {
  MAP_PACKAGE_FORMAT,
  MAP_PACKAGE_SCHEMA_VERSION,
  MAP_PACKAGE_SECTIONS,
  MAP_PACKAGE_SECTIONS_V1_1_ADDED,
  type MapPackageAddedCounts,
  type MapPackageContentV11,
  type MapPackageRow,
  type MapPackageSelfContainment,
  type MapPackageSectionV11,
  type MapPackageV11,
  type MapPackageWorldMap,
} from '@hairuibo/shared-types';
import {
  MAP_PACKAGE_SECTION_SPECS_V1_1,
  canonicalStringify,
  countPackageContent,
  findExternalGltfResources,
  type PackageSectionSpecV11,
} from '@hairuibo/world-map-core';
import { WorldMapRepository } from '../repositories/world-map-repository';
import { Sha256Service } from './sha256-service';
import {
  PACKAGE_ASSET_MAX_BYTES_PER_DEPENDENCY,
  type PackageAssetBytesReader,
} from './world-map-package-asset-port';

export interface WorldMapExportServiceOptions {
  readonly logger?: ILogger;
  /** Clock for manifest.exportedAt (injectable for tests). */
  readonly now?: () => Date;
}

type MutableRow = { id: string } & Record<string, string | number | null>;

const SHA256_HEX = /^[0-9a-f]{64}$/;

/** One exact asset version the map depends on (becomes an `assetDependencies` row). */
interface DependencyDraft {
  readonly assetId: string;
  readonly assetVersionId: string;
  readonly sha256: string;
  readonly sizeBytes: number;
  readonly mimeType: string;
  readonly assetType: string;
  readonly name: string;
  readonly versionNumber: number;
  readonly isCurrent: boolean;
  /** The version id is a real t_asset_version id (bytes can be read), not a synthesized one. */
  readonly readable: boolean;
}

interface AssetRow {
  readonly id: string;
  readonly type: string;
  readonly name: string;
  readonly mime_type: string;
  readonly size_bytes: number;
  readonly hash_sha256: string;
  readonly current_version_id: string | null;
}

interface VersionRow {
  readonly id: string;
  readonly asset_id: string;
  readonly version_number: number;
  readonly hash_sha256: string;
  readonly size_bytes: number;
  readonly mime_type: string;
}

function exportFailure(message: string, context: Record<string, unknown>): HairuiboError {
  return new HairuiboError(WORLD_MAP_ERROR_CODES.MAP_EXPORT_FAILED, message, context);
}

const keyOf = (assetId: string, versionId: string): string => `${assetId}#${versionId}`;

const MAX_LISTED_REFERENCES = 3;
const clipText = (text: string, max = 30): string =>
  text.length > max ? `${text.slice(0, max - 1)}…` : text;

/** CR-08 L2: the actionable (Chinese, like every export error) message for packaged glTF documents with external files. */
function externalResourcesMessage(
  models: readonly { readonly name: string; readonly references: readonly string[] }[],
): string {
  const first = models[0] as { name: string; references: readonly string[] };
  const files = first.references
    .slice(0, MAX_LISTED_REFERENCES)
    .map((r) => clipText(r))
    .join('、');
  const more = first.references.length > MAX_LISTED_REFERENCES ? '等' : '';
  const others = models.length > 1 ? `（另有 ${models.length - 1} 个模型同样如此）` : '';
  return `无法生成自包含地图包：模型“${clipText(first.name)}”引用了地图包无法携带的外部文件（${files}${more}）${others}。请改用单文件 .glb，或把缓冲区与图片以 data: URI 内嵌；也可取消“包含素材文件”后导出（该地图包不是自包含的）。`;
}

export class WorldMapExportService {
  private readonly db: Database.Database;
  private readonly worldMaps: WorldMapRepository;
  private readonly sha256: Sha256Service;
  private readonly logger?: ILogger;
  private readonly now: () => Date;

  constructor(db: Database.Database, options: WorldMapExportServiceOptions = {}) {
    this.db = db;
    this.worldMaps = new WorldMapRepository(db);
    this.sha256 = new Sha256Service(options.logger);
    this.logger = options.logger;
    this.now = options.now ?? ((): Date => new Date());
  }

  private selectSection(
    spec: PackageSectionSpecV11,
    worldMapId: string,
    projectId: string,
  ): MutableRow[] {
    if (spec.section === 'workLinks') {
      return this.db
        .prepare(
          `SELECT l.id AS id, l.world_map_id AS world_map_id, l.work_id AS work_id, s.title AS work_title
             FROM t_world_map_work_link l LEFT JOIN t_story s ON s.id = l.work_id AND s.project_id = l.project_id
            WHERE l.world_map_id = ? AND l.project_id = ? ORDER BY l.id ASC`,
        )
        .all(worldMapId, projectId) as MutableRow[];
    }
    const cols = ['id', ...spec.columns].join(', ');
    const alive = spec.softDelete ? ' AND deleted_at IS NULL' : '';
    let sql: string;
    let params: unknown[];
    switch (spec.scope) {
      case 'MAP':
        sql = `SELECT ${cols} FROM ${spec.table} WHERE world_map_id = ? AND project_id = ?${alive} ORDER BY id ASC`;
        params = [worldMapId, projectId];
        break;
      case 'TERRAIN':
        sql = `SELECT ${cols} FROM ${spec.table} WHERE project_id = ? AND terrain_id IN (SELECT id FROM t_terrain WHERE world_map_id = ? AND project_id = ? AND deleted_at IS NULL)${alive} ORDER BY id ASC`;
        params = [projectId, worldMapId, projectId];
        break;
      case 'ASSET_REFERENCE':
        sql = `SELECT ${cols} FROM ${spec.table} WHERE project_id = ? AND domain_type = 'WORLD_MAP' AND target_type = 'WORLD_MAP' AND target_id = ? ORDER BY id ASC`;
        params = [projectId, worldMapId];
        break;
    }
    return this.db.prepare(sql).all(...params) as MutableRow[];
  }

  // ---- asset dependencies ------------------------------------------------------------------------

  private assetRow(assetId: string, projectId: string): AssetRow | null {
    return (
      (this.db
        .prepare(
          `SELECT id, type, name, mime_type, size_bytes, hash_sha256, current_version_id FROM t_asset WHERE id = ? AND project_id = ?`,
        )
        .get(assetId, projectId) as AssetRow | undefined) ?? null
    );
  }

  private versionRows(assetId: string): VersionRow[] {
    return this.db
      .prepare(
        `SELECT id, asset_id, version_number, hash_sha256, size_bytes, mime_type FROM t_asset_version WHERE asset_id = ? ORDER BY version_number ASC`,
      )
      .all(assetId) as VersionRow[];
  }

  /**
   * Collect every exact asset version the exported rows depend on. A reference that cannot be pinned
   * to an exact, SHA-256 identified version fails the export (nothing approximate is ever written).
   */
  private collectDependencies(
    sections: Readonly<Record<string, readonly MutableRow[]>>,
    projectId: string,
  ): DependencyDraft[] {
    const drafts = new Map<string, DependencyDraft>();
    const add = (draft: DependencyDraft): void => {
      if (!SHA256_HEX.test(draft.sha256)) {
        throw exportFailure(
          `Asset ${draft.assetId} (version ${draft.assetVersionId}) has no valid SHA-256 identity and cannot be exported`,
          { assetId: draft.assetId, assetVersionId: draft.assetVersionId },
        );
      }
      const k = keyOf(draft.assetId, draft.assetVersionId);
      const existing = drafts.get(k);
      if (existing === undefined) drafts.set(k, draft);
      else if (existing.sha256 !== draft.sha256) {
        throw exportFailure(
          `Asset version ${draft.assetVersionId} is referenced with two different SHA-256 values`,
          { assetId: draft.assetId, assetVersionId: draft.assetVersionId },
        );
      }
    };

    /** A recorded exact version (id + hash known from the referencing row). */
    const exact = (
      assetId: string,
      versionId: string,
      sha256: string,
      sizeHint: number | null,
    ): DependencyDraft => {
      const asset = this.assetRow(assetId, projectId);
      const version = this.versionRows(assetId).find((v) => v.id === versionId) ?? null;
      if (version !== null && version.hash_sha256 !== sha256) {
        throw exportFailure(
          `Asset version ${versionId} of ${assetId} no longer has the SHA-256 the map recorded`,
          { assetId, assetVersionId: versionId },
        );
      }
      return {
        assetId,
        assetVersionId: versionId,
        sha256,
        sizeBytes: version?.size_bytes ?? sizeHint ?? asset?.size_bytes ?? 0,
        mimeType: version?.mime_type ?? asset?.mime_type ?? 'application/octet-stream',
        assetType: asset?.type ?? 'OTHER',
        name: asset?.name ?? assetId,
        versionNumber: version?.version_number ?? 1,
        isCurrent: asset !== null && asset.current_version_id === versionId,
        readable: version !== null && asset !== null,
      };
    };

    /** The version of `assetId` whose bytes have `sha256` (a recorded asset-only binding). */
    const byHash = (assetId: string, sha256: string): DependencyDraft => {
      const asset = this.assetRow(assetId, projectId);
      const version = this.versionRows(assetId).find((v) => v.hash_sha256 === sha256);
      if (asset === null) {
        throw exportFailure(`Asset ${assetId} referenced by the map does not exist`, { assetId });
      }
      if (version !== undefined) return exact(assetId, version.id, sha256, null);
      throw exportFailure(`Asset ${assetId} has no version with the SHA-256 recorded by the map`, {
        assetId,
      });
    };

    for (const r of sections['terrainSources'] ?? [])
      add(byHash(String(r['source_asset_id']), String(r['source_hash_sha256'])));
    for (const r of sections['terrainVersionSources'] ?? [])
      add(
        exact(
          String(r['source_asset_id']),
          String(r['asset_version_id']),
          String(r['source_hash_sha256']),
          typeof r['file_size_bytes'] === 'number' ? r['file_size_bytes'] : null,
        ),
      );
    for (const r of sections['terrainVersionRecipes'] ?? []) {
      const recipe = JSON.parse(String(r['recipe_json'])) as {
        source: { assetId: string; assetVersionId: string; sha256: string; sizeBytes: number };
      };
      add(
        exact(
          recipe.source.assetId,
          recipe.source.assetVersionId,
          recipe.source.sha256,
          recipe.source.sizeBytes,
        ),
      );
    }
    for (const r of sections['assetReferences'] ?? []) {
      const assetId = String(r['asset_id']);
      const asset = this.assetRow(assetId, projectId);
      if (asset === null) {
        throw exportFailure(`Asset ${assetId} referenced by the map does not exist`, { assetId });
      }
      const current = this.versionRows(assetId).find((v) => v.id === asset.current_version_id);
      if (current === undefined) {
        throw exportFailure(`Asset ${assetId} has no stored current version`, { assetId });
      }
      add(exact(assetId, current.id, current.hash_sha256, null));
    }
    for (const r of sections['spatialObjects'] ?? []) {
      if (r['asset_version_id'] === null) continue;
      const assetId = String(r['asset_id']);
      const versionId = String(r['asset_version_id']);
      const version = this.versionRows(assetId).find((v) => v.id === versionId);
      if (version === undefined) {
        throw exportFailure(
          `Model asset version ${versionId} of spatial object ${r.id} no longer exists`,
          { assetId, assetVersionId: versionId },
        );
      }
      add(exact(assetId, versionId, version.hash_sha256, version.size_bytes));
    }

    return [...drafts.values()].sort(
      (a, b) =>
        a.assetId.localeCompare(b.assetId) ||
        a.versionNumber - b.versionNumber ||
        a.assetVersionId.localeCompare(b.assetVersionId),
    );
  }

  // ---- assembly ---------------------------------------------------------------------------------------

  /** Parents before children, siblings by sort_order then id: deterministic and import-friendly. */
  private orderSpatialObjects(rows: MutableRow[]): MutableRow[] {
    const byParent = new Map<string | null, MutableRow[]>();
    for (const r of rows) {
      const parent = typeof r['parent_id'] === 'string' ? r['parent_id'] : null;
      const list = byParent.get(parent) ?? [];
      list.push(r);
      byParent.set(parent, list);
    }
    const out: MutableRow[] = [];
    const walk = (parent: string | null): void => {
      const list = (byParent.get(parent) ?? []).sort(
        (a, b) => Number(a['sort_order']) - Number(b['sort_order']) || a.id.localeCompare(b.id),
      );
      for (const r of list) {
        out.push(r);
        walk(r.id);
      }
    };
    walk(null);
    return out;
  }

  private loadMap(worldMapId: string, projectId: string): MapPackageWorldMap {
    const map = this.worldMaps.findById(worldMapId);
    if (map === null) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.WORLD_MAP_NOT_FOUND,
        `WorldMap not found: ${worldMapId}`,
        { worldMapId, projectId },
      );
    }
    if (map.projectId !== projectId) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.WORLD_MAP_PROJECT_MISMATCH,
        `WorldMap ${worldMapId} does not belong to project ${projectId}`,
        { worldMapId, projectId },
      );
    }
    return {
      id: map.id,
      name: map.name,
      coordSystem: map.coordSystem,
      status: map.status,
      extent: map.extent,
      scale: map.scale,
      description: map.description,
      metadata: map.metadata,
      sortOrder: map.sortOrder,
    };
  }

  /** Collect the rows of every 1.1.0 data section (consistent: no dangling required reference). */
  private selectAll(worldMapId: string, projectId: string): Record<string, MutableRow[]> {
    const ids = new Map<string, Set<string>>();
    const sections: Record<string, MutableRow[]> = {};
    for (const spec of MAP_PACKAGE_SECTION_SPECS_V1_1) {
      const rows: MutableRow[] = [];
      const selected = this.selectSection(spec, worldMapId, projectId);
      // a self reference (spatial object parent) resolves against the rows of THIS section
      const own = new Set(selected.map((r) => r.id));
      for (const row of selected) {
        let keep = true;
        for (const ref of spec.refs) {
          const value = row[ref.column] ?? null;
          if (value === null) continue;
          const resolves =
            ref.to === 'map'
              ? value === worldMapId
              : ref.to === spec.section
                ? own.has(String(value))
                : (ids.get(ref.to)?.has(String(value)) ?? false);
          if (!resolves) {
            if (ref.required) keep = false;
            else row[ref.column] = null;
          }
        }
        if (keep) rows.push(row);
      }
      sections[spec.section] =
        spec.section === 'spatialObjects' ? this.orderSpatialObjects(rows) : rows;
      ids.set(spec.section, new Set(rows.map((r) => r.id)));
    }
    return sections;
  }

  private assemble(
    worldMapId: string,
    projectId: string,
    sections: Record<string, MutableRow[]>,
    drafts: readonly DependencyDraft[],
    bytes: ReadonlyMap<string, Uint8Array>,
  ): MapPackageV11 {
    const map = this.loadMap(worldMapId, projectId);
    const dependencyRows: MapPackageRow[] = [];
    const byteRows: MapPackageRow[] = [];
    drafts.forEach((d, i) => {
      const id = `dep-${String(i + 1).padStart(4, '0')}`;
      const data = bytes.get(keyOf(d.assetId, d.assetVersionId));
      dependencyRows.push({
        id,
        asset_id: d.assetId,
        asset_version_id: d.assetVersionId,
        sha256: d.sha256,
        size_bytes: d.sizeBytes,
        mime_type: d.mimeType,
        asset_type: d.assetType,
        name: d.name,
        version_number: d.versionNumber,
        is_current: d.isCurrent ? 1 : 0,
        bytes_included: data === undefined ? 0 : 1,
      });
      if (data !== undefined)
        byteRows.push({ id, encoding: 'base64', data: Buffer.from(data).toString('base64') });
    });

    const content: MapPackageContentV11 = {
      map,
      unit: map.scale?.unit ?? null,
      regions: sections['regions'] ?? [],
      spatialAreas: sections['spatialAreas'] ?? [],
      spatialRelations: sections['spatialRelations'] ?? [],
      terrains: sections['terrains'] ?? [],
      terrainSources: sections['terrainSources'] ?? [],
      terrainEditRegions: sections['terrainEditRegions'] ?? [],
      terrainEditOperations: sections['terrainEditOperations'] ?? [],
      terrainRegionSemantics: sections['terrainRegionSemantics'] ?? [],
      places: sections['places'] ?? [],
      routes: sections['routes'] ?? [],
      waypoints: sections['waypoints'] ?? [],
      assetReferences: sections['assetReferences'] ?? [],
      terrainVersions: sections['terrainVersions'] ?? [],
      terrainVersionSources: sections['terrainVersionSources'] ?? [],
      terrainVersionRecipes: sections['terrainVersionRecipes'] ?? [],
      terrainVersionPlacements: sections['terrainVersionPlacements'] ?? [],
      spatialObjects: sections['spatialObjects'] ?? [],
      workLinks: sections['workLinks'] ?? [],
      assetDependencies: dependencyRows,
      assetBytes: byteRows,
    };

    const sectionHashes: Record<string, string> = {
      map: this.sha256.hashString(canonicalStringify(content.map)).hex,
      unit: this.sha256.hashString(canonicalStringify(content.unit)).hex,
    };
    const all: readonly MapPackageSectionV11[] = [
      ...MAP_PACKAGE_SECTIONS,
      ...MAP_PACKAGE_SECTIONS_V1_1_ADDED,
    ];
    for (const s of all) {
      sectionHashes[s] = this.sha256.hashString(
        canonicalStringify((content as unknown as Record<string, unknown>)[s]),
      ).hex;
    }
    const contentHash = this.sha256.hashString(canonicalStringify(content)).hex;

    const counts = countPackageContent(content);
    const addedCounts = Object.fromEntries(
      MAP_PACKAGE_SECTIONS_V1_1_ADDED.map((s) => [s, content[s].length]),
    ) as MapPackageAddedCounts;
    const selfContainment: MapPackageSelfContainment = {
      selfContained: dependencyRows.every((r) => r['bytes_included'] === 1),
      assetDependencyCount: dependencyRows.length,
      assetBytesIncludedCount: byteRows.length,
    };
    return {
      packageFormat: MAP_PACKAGE_FORMAT,
      manifest: {
        schemaVersion: MAP_PACKAGE_SCHEMA_VERSION,
        worldMapId: map.id,
        exportedAt: this.now().toISOString(),
        format: 'JSON',
        metadata: JSON.stringify({
          sourceMapName: map.name,
          unit: content.unit,
          counts,
          addedCounts,
          ...selfContainment,
        }),
      },
      integrity: { algorithm: 'SHA-256', contentHash, sectionHashes },
      content,
    };
  }

  private wrap<T>(worldMapId: string, projectId: string, fn: () => T): T {
    try {
      return fn();
    } catch (error) {
      if (error instanceof HairuiboError) throw error;
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.MAP_EXPORT_FAILED,
        `Failed to export WorldMap ${worldMapId}: ${error instanceof Error ? error.message : String(error)}`,
        { worldMapId, projectId },
      );
    }
  }

  /**
   * Export one WorldMap of a Project as a 1.1.0 package WITHOUT asset bytes (exact dependency records
   * only: the package is not self-contained unless the map has no asset dependencies).
   */
  exportMap(worldMapId: string, projectId: string): MapPackageV11 {
    return this.wrap(worldMapId, projectId, () => {
      this.loadMap(worldMapId, projectId);
      const sections = this.selectAll(worldMapId, projectId);
      const drafts = this.collectDependencies(sections, projectId);
      const pkg = this.assemble(worldMapId, projectId, sections, drafts, new Map());
      this.logger?.debug('worldMapExport.done', {
        worldMapId,
        dependencies: drafts.length,
        counts: countPackageContent(pkg.content),
      });
      return pkg;
    });
  }

  /**
   * Export with the bytes of every asset dependency embedded (base64). Every byte read is verified
   * against the recorded SHA-256 and size; any dependency whose exact bytes cannot be read and
   * verified fails the export (no partially embedded package, no silent omission).
   */
  async exportMapWithAssetBytes(
    worldMapId: string,
    projectId: string,
    reader: PackageAssetBytesReader,
    maxPackageBytes: number,
  ): Promise<MapPackageV11> {
    const prepared = this.wrap(worldMapId, projectId, () => {
      this.loadMap(worldMapId, projectId);
      const sections = this.selectAll(worldMapId, projectId);
      return { sections, drafts: this.collectDependencies(sections, projectId) };
    });
    const bytes = new Map<string, Uint8Array>();
    const external: { name: string; references: readonly string[] }[] = [];
    let total = 0;
    for (const d of prepared.drafts) {
      const unavailable = (reason: string): HairuiboError =>
        new HairuiboError(
          WORLD_MAP_ERROR_CODES.MAP_EXPORT_ASSET_BYTES_UNAVAILABLE,
          `Asset bytes of ${d.name} (${d.sha256}) cannot be included: ${reason}`,
          { assetId: d.assetId, assetVersionId: d.assetVersionId, sha256: d.sha256 },
        );
      if (!d.readable) throw unavailable('the exact asset version is not stored in this project');
      if (d.sizeBytes > PACKAGE_ASSET_MAX_BYTES_PER_DEPENDENCY)
        throw unavailable('it exceeds the per-asset limit');
      let data: Uint8Array;
      try {
        data = await reader.readVersionBytes({
          projectId,
          assetId: d.assetId,
          assetVersionId: d.assetVersionId,
        });
      } catch (error) {
        throw unavailable(error instanceof Error ? error.message : String(error));
      }
      if (data.byteLength !== d.sizeBytes) throw unavailable('the size differs from the record');
      if (this.sha256.hashBuffer(Buffer.from(data)).hex !== d.sha256)
        throw unavailable('the SHA-256 differs from the record');
      total += Math.ceil((data.byteLength * 4) / 3);
      if (total > maxPackageBytes) throw unavailable('the package would exceed the size limit');
      const issue = findExternalGltfResources(d.name, d.mimeType, data);
      if (issue !== null) external.push({ name: d.name, references: issue.references });
      bytes.set(keyOf(d.assetId, d.assetVersionId), data);
    }
    if (external.length > 0) {
      // CR-08 L2: never describe such a package as self-contained, and never silently drop the files
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.MAP_EXPORT_ASSET_BYTES_UNAVAILABLE,
        externalResourcesMessage(external),
        { models: external.map((m) => clipText(m.name, 60)), modelCount: external.length },
      );
    }
    return this.wrap(worldMapId, projectId, () =>
      this.assemble(worldMapId, projectId, prepared.sections, prepared.drafts, bytes),
    );
  }

  /** Export as JSON text (the file content). */
  exportMapToJson(worldMapId: string, projectId: string): string {
    return JSON.stringify(this.exportMap(worldMapId, projectId));
  }
}
