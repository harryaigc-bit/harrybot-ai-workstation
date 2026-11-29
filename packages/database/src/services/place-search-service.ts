/**
 * Place Search Service — M08-B10
 *
 * Project-scoped, world-map-scoped search for Place entities.
 * Provides text query (exact/prefix/substring/description), type filters,
 * relation filters, pagination, and deterministic ordering.
 *
 * BOUNDARY: Search ONLY. No route/waypoint, no transport/ETA,
 * no UI, no FTS/vector/AI search, no search index architecture.
 */

import type Database from 'better-sqlite3';
import type {
  PlaceType,
  PlaceSearchInput,
  PlaceSearchResultItem,
  PlaceSearchResult,
  PlaceSortField,
  PlaceSortDirection,
  PlaceMatchKind,
} from '@hairuibo/shared-types';
import { PLACE_TYPES } from '@hairuibo/shared-types';
import { HairuiboError, WORLD_MAP_ERROR_CODES } from '@hairuibo/error-codes';

/** Default limit for search results */
const DEFAULT_LIMIT = 50;

/** Maximum limit for search results */
/** Largest page a place search returns (also the World Map UI list / label budget). */
export const PLACE_SEARCH_MAX_LIMIT = 200;
const MAX_LIMIT = PLACE_SEARCH_MAX_LIMIT;

/** Valid sort fields mapped to SQL column names and sort semantics */
const SORT_FIELD_MAP: ReadonlyMap<PlaceSortField, { column: string; useLower: boolean }> = new Map([
  ['name', { column: 'name', useLower: true }],
  ['type', { column: 'type', useLower: true }],
  ['sortOrder', { column: 'sort_order', useLower: false }],
  ['createdAt', { column: 'created_at', useLower: false }],
]);

/** Escape LIKE special characters for SQLite */
function escapeLike(input: string): string {
  return input.replace(/[%_\\]/g, '\\$&');
}

/** Normalize text for case-insensitive comparison */
function normalizeText(input: string): string {
  return input.trim().toLowerCase();
}

/** Determine match kind based on query and place fields */
function determineMatchKind(
  query: string,
  name: string,
  description: string | null,
): PlaceMatchKind {
  const normalizedQuery = normalizeText(query);
  const normalizedName = normalizeText(name);

  if (normalizedName === normalizedQuery) return 'exact';
  if (normalizedName.startsWith(normalizedQuery)) return 'prefix';
  if (normalizedName.includes(normalizedQuery)) return 'substring';
  if (description && normalizeText(description).includes(normalizedQuery)) return 'description';
  // Should not reach here if the row matched the SQL query, but fallback
  return 'substring';
}

/**
 * Map a raw database row to a PlaceSearchResultItem.
 * Internal mapping — does not depend on PlaceRepository internals.
 */
function mapSearchRow(
  row: Record<string, unknown>,
  matchKind: PlaceMatchKind,
): PlaceSearchResultItem {
  return {
    placeId: row['id'] as string,
    projectId: row['project_id'] as string,
    worldMapId: row['world_map_id'] as string,
    name: row['name'] as string,
    type: (row['type'] ?? 'CUSTOM') as PlaceType,
    description: (row['description'] as string | null) ?? null,
    regionId: (row['region_id'] as string | null) ?? null,
    locationId: (row['location_id'] as string | null) ?? null,
    terrainId: (row['terrain_id'] as string | null) ?? null,
    terrainRegionId: (row['terrain_region_id'] as string | null) ?? null,
    sortOrder: (row['sort_order'] ?? 0) as number,
    createdAt: row['created_at'] as string,
    matchKind,
  };
}

/**
 * Place Search Service
 *
 * Searches t_place with text query, type/relation filters, pagination.
 * All queries are project-scoped and exclude soft-deleted records.
 */
export class PlaceSearchService {
  private readonly db: Database.Database;

  constructor(db: Database.Database) {
    this.db = db;
  }

  /**
   * Search places with text query, filters, pagination.
   *
   * Text search semantics:
   * - Empty query + filters → filter/list mode
   * - Empty query + no filters → project-scoped list (paginated)
   * - Non-empty query → LIKE-based name/description search
   *
   * All results exclude soft-deleted places.
   * All results are project-scoped (projectId mandatory).
   */
  searchPlaces(input: PlaceSearchInput): PlaceSearchResult {
    // ---- Validate input ----
    const { projectId, query, types, limit, offset, sortField, sortDirection } =
      this.validateInput(input);

    // ---- Build SQL ----
    const conditions: string[] = ['p.project_id = ?', 'p.deleted_at IS NULL'];
    const params: unknown[] = [projectId];

    // WorldMap filter
    if (input.worldMapId) {
      conditions.push('p.world_map_id = ?');
      params.push(input.worldMapId);
    }

    // Type filter (OR semantics for multiple types)
    if (types && types.length > 0) {
      const placeholders = types.map(() => '?').join(', ');
      conditions.push(`p.type IN (${placeholders})`);
      params.push(...types);
    }

    // Relation filters
    if (input.regionId) {
      conditions.push('p.region_id = ?');
      params.push(input.regionId);
    }
    if (input.locationId) {
      conditions.push('p.location_id = ?');
      params.push(input.locationId);
    }
    if (input.terrainId) {
      conditions.push('p.terrain_id = ?');
      params.push(input.terrainId);
    }
    if (input.terrainRegionId) {
      conditions.push('p.terrain_region_id = ?');
      params.push(input.terrainRegionId);
    }

    // Text query — single LIKE covers exact/prefix/substring on name + description
    const hasQuery = query !== undefined && query.trim().length > 0;
    if (hasQuery) {
      const escaped = escapeLike(query.trim());
      conditions.push("(p.name LIKE ? ESCAPE '\\' OR p.description LIKE ? ESCAPE '\\')");
      params.push(
        `%${escaped}%`, // name substring match (covers exact + prefix + substring)
        `%${escaped}%`, // description substring match
      );
    }

    const whereClause = conditions.join(' AND ');

    // ---- Sort ----
    const sortConfig = SORT_FIELD_MAP.get(sortField) ?? { column: 'name', useLower: true };
    const sqlDirection = sortDirection === 'desc' ? 'DESC' : 'ASC';
    // Text fields use LOWER() for case-insensitive sort; numeric/timestamp fields sort natively
    const sortExpr = sortConfig.useLower
      ? `LOWER(p.${sortConfig.column})`
      : `p.${sortConfig.column}`;
    // Deterministic tie-breaker: always add id as final sort
    const orderByClause = `ORDER BY ${sortExpr} ${sqlDirection}, p.id ASC`;

    // ---- Count ----
    const countSql = `SELECT COUNT(*) as total FROM t_place p WHERE ${whereClause}`;
    const countRow = this.db.prepare(countSql).get(...params) as { total: number };

    // ---- Data ----
    const dataSql = `SELECT p.* FROM t_place p WHERE ${whereClause} ${orderByClause} LIMIT ? OFFSET ?`;
    const rows = this.db.prepare(dataSql).all(...params, limit, offset) as Record<
      string,
      unknown
    >[];

    // ---- Map results ----
    const items: PlaceSearchResultItem[] = rows.map((row) => {
      const name = row['name'] as string;
      const description = (row['description'] as string | null) ?? null;
      return mapSearchRow(row, hasQuery ? determineMatchKind(query, name, description) : 'filter');
    });

    return {
      items,
      total: countRow.total,
      limit,
      offset,
    };
  }

  /**
   * Validate and normalize search input.
   * Returns validated/normalized values.
   */
  private validateInput(input: PlaceSearchInput): {
    projectId: string;
    query: string | undefined;
    types: readonly PlaceType[] | undefined;
    limit: number;
    offset: number;
    sortField: PlaceSortField;
    sortDirection: PlaceSortDirection;
  } {
    // ProjectId mandatory
    if (!input.projectId || input.projectId.trim().length === 0) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.SEARCH_SCOPE_MISMATCH,
        'projectId is required for place search',
        { input },
      );
    }

    // Validate types
    if (input.types && input.types.length > 0) {
      for (const t of input.types) {
        if (!(PLACE_TYPES as readonly string[]).includes(t)) {
          throw new HairuiboError(
            WORLD_MAP_ERROR_CODES.SEARCH_FILTER_INVALID,
            `Invalid place type filter: ${t}`,
            { type: t, validTypes: PLACE_TYPES },
          );
        }
      }
    }

    // Validate limit
    let limit = input.limit ?? DEFAULT_LIMIT;
    if (typeof limit !== 'number' || limit < 0 || !Number.isFinite(limit)) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.SEARCH_LIMIT_INVALID,
        `Invalid limit: ${limit}`,
        { limit },
      );
    }
    limit = Math.min(limit, MAX_LIMIT);
    if (limit === 0) limit = DEFAULT_LIMIT;

    // Validate offset
    let offset = input.offset ?? 0;
    if (typeof offset !== 'number' || offset < 0 || !Number.isFinite(offset)) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.SEARCH_LIMIT_INVALID,
        `Invalid offset: ${offset}`,
        { offset },
      );
    }
    offset = Math.floor(offset);

    // Validate sort field
    const sortField = input.sortField ?? 'name';
    if (!SORT_FIELD_MAP.has(sortField)) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.SEARCH_SORT_INVALID,
        `Invalid sort field: ${sortField}`,
        { sortField, validFields: [...SORT_FIELD_MAP.keys()] },
      );
    }

    // Validate sort direction
    const sortDirStr = input.sortDirection as string | undefined;
    if (sortDirStr !== undefined && sortDirStr !== 'asc' && sortDirStr !== 'desc') {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.SEARCH_SORT_INVALID,
        `Invalid sort direction: ${sortDirStr}`,
        { sortDirection: sortDirStr },
      );
    }
    const sortDirection = input.sortDirection ?? 'asc';

    // Normalize query
    const query =
      input.query !== undefined && input.query.trim().length > 0 ? input.query.trim() : undefined;

    // Validate query length
    if (query !== undefined && query.length > 500) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.SEARCH_QUERY_INVALID,
        `Search query too long: ${query.length} characters (max 500)`,
        { queryLength: query.length, maxLength: 500 },
      );
    }

    return {
      projectId: input.projectId,
      query,
      types: input.types,
      limit,
      offset,
      sortField,
      sortDirection,
    };
  }
}
