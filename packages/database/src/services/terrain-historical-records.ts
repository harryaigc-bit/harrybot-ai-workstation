/**
 * Terrain historical records — Pre-M14 CR-02a (pure: no database, no IO)
 *
 * SamplingRecipe v1 and the Placement snapshot: validation, canonical identity, remapping and the
 * small amount of mathematics that makes the recipe contract testable WITHOUT a geometry engine.
 *
 * Rules enforced here:
 * - A recipe is validated strictly (exact keys, closed enumerations, finite positive spacing,
 *   approved dimensions 2..257, grid = source raster, mapping range = bit-depth range). A missing
 *   required field is an error; nothing is defaulted.
 * - recipeId = SHA-256(canonicalJson(the complete stored recipe)). The recipe contains the
 *   project-local assetId / assetVersionId, so after cross-project remapping the recipe is rewritten
 *   and recipeId RECOMPUTED. parametersId = the same hash without those two ids; it survives remapping,
 *   it is not a key and never replaces recipeId.
 * - Numbers are normalised (-0 → 0) before hashing so equal values hash equally.
 */

import { createHash } from 'node:crypto';
import {
  SAMPLING_RECIPE_DECODER_ID,
  SAMPLING_RECIPE_DECODER_VERSION,
  SAMPLING_RECIPE_MAX_DIMENSION,
  SAMPLING_RECIPE_MIN_DIMENSION,
  SAMPLING_RECIPE_SCHEMA_VERSION,
  SAMPLING_ROW_AXES,
  SAMPLING_SAMPLE_SEMANTICS,
  TERRAIN_PLACEMENT_SNAPSHOT_SCHEMA_VERSION,
  validateElevationMapping,
  type ElevationMapping,
  type SamplingRecipe,
  type SamplingRecipeAuthoring,
  type TerrainPlacement,
} from '@hairuibo/shared-types';
import { canonicalStringify, validateTerrainPlacement } from '@hairuibo/world-map-core';

export interface RecipeIssue {
  readonly field: string;
  readonly message: string;
}

const SHA256_HEX = /^[0-9a-f]{64}$/;
const ID = /^[A-Za-z0-9_-]{1,64}$/;
const MAX_ABS = 1e9;
const MAX_SPACING = 1e6;

const sha256 = (text: string): string => createHash('sha256').update(text, 'utf8').digest('hex');
const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const integer = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v);

/** Expected raw sample range of a PNG bit depth (matches the B07 heightmap range). */
export function heightmapRawRange(bitDepth: 8 | 16): { min: 0; max: number } {
  return { min: 0, max: bitDepth === 16 ? 65535 : 255 };
}

function exactKeys(
  value: Record<string, unknown>,
  allowed: readonly string[],
  at: string,
  issues: RecipeIssue[],
): void {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) issues.push({ field: `${at}.${key}`, message: 'unknown field' });
  }
  for (const key of allowed) {
    if (!(key in value)) issues.push({ field: `${at}.${key}`, message: 'required field missing' });
  }
}

function section(
  root: Record<string, unknown>,
  key: string,
  allowed: readonly string[],
  issues: RecipeIssue[],
): Record<string, unknown> | null {
  const value = root[key];
  if (!isRecord(value)) {
    issues.push({ field: key, message: 'must be an object' });
    return null;
  }
  exactKeys(value, allowed, key, issues);
  return value;
}

/**
 * Strict structural and semantic validation of a stored / supplied recipe. Returns an immutable
 * deep copy with -0 normalised; never mutates or defaults the input.
 */
export function validateSamplingRecipe(
  value: unknown,
):
  | { readonly valid: true; readonly recipe: SamplingRecipe }
  | { readonly valid: false; readonly errors: readonly RecipeIssue[] } {
  const issues: RecipeIssue[] = [];
  if (!isRecord(value))
    return { valid: false, errors: [{ field: 'recipe', message: 'must be an object' }] };
  exactKeys(
    value,
    ['recipeSchemaVersion', 'source', 'decoder', 'grid', 'elevation', 'noData'],
    'recipe',
    issues,
  );
  if (value['recipeSchemaVersion'] !== SAMPLING_RECIPE_SCHEMA_VERSION) {
    issues.push({
      field: 'recipeSchemaVersion',
      message: `unsupported recipe schema version (supported: ${SAMPLING_RECIPE_SCHEMA_VERSION})`,
    });
  }

  const source = section(
    value,
    'source',
    ['assetId', 'assetVersionId', 'sha256', 'sizeBytes', 'format', 'bitDepth', 'width', 'height'],
    issues,
  );
  const decoder = section(value, 'decoder', ['id', 'version', 'interlace', 'endianness'], issues);
  const grid = section(
    value,
    'grid',
    [
      'sampleSemantics',
      'columns',
      'rows',
      'spacingX',
      'spacingZ',
      'horizontalUnit',
      'origin',
      'columnAxis',
      'rowAxis',
    ],
    issues,
  );
  const elevation = section(
    value,
    'elevation',
    ['mapping', 'outputFrame', 'verticalDatum', 'placementElevationApplied'],
    issues,
  );
  const noData = section(value, 'noData', ['policy'], issues);

  if (source) {
    if (typeof source['assetId'] !== 'string' || !ID.test(source['assetId'])) {
      issues.push({ field: 'source.assetId', message: 'must be an asset id' });
    }
    if (typeof source['assetVersionId'] !== 'string' || !ID.test(source['assetVersionId'])) {
      issues.push({ field: 'source.assetVersionId', message: 'must be an exact asset version id' });
    }
    if (typeof source['sha256'] !== 'string' || !SHA256_HEX.test(source['sha256'])) {
      issues.push({ field: 'source.sha256', message: 'must be lower-case hex SHA-256' });
    }
    if (!integer(source['sizeBytes']) || source['sizeBytes'] < 1) {
      issues.push({ field: 'source.sizeBytes', message: 'must be a positive integer' });
    }
    if (source['format'] !== 'PNG') {
      issues.push({ field: 'source.format', message: 'only PNG is supported' });
    }
    if (source['bitDepth'] !== 8 && source['bitDepth'] !== 16) {
      issues.push({ field: 'source.bitDepth', message: 'must be 8 or 16' });
    }
    for (const key of ['width', 'height'] as const) {
      const v = source[key];
      if (!integer(v) || v < SAMPLING_RECIPE_MIN_DIMENSION || v > SAMPLING_RECIPE_MAX_DIMENSION) {
        issues.push({
          field: `source.${key}`,
          message: `must be an integer within ${SAMPLING_RECIPE_MIN_DIMENSION}..${SAMPLING_RECIPE_MAX_DIMENSION}`,
        });
      }
    }
  }

  if (decoder) {
    if (decoder['id'] !== SAMPLING_RECIPE_DECODER_ID) {
      issues.push({ field: 'decoder.id', message: `must be ${SAMPLING_RECIPE_DECODER_ID}` });
    }
    if (decoder['version'] !== SAMPLING_RECIPE_DECODER_VERSION) {
      issues.push({
        field: 'decoder.version',
        message: `unsupported decoder contract version (supported: ${SAMPLING_RECIPE_DECODER_VERSION})`,
      });
    }
    if (decoder['interlace'] !== 'NONE') {
      issues.push({ field: 'decoder.interlace', message: 'Adam7 / interlaced PNG is unsupported' });
    }
    if (decoder['endianness'] !== 'BIG') {
      issues.push({ field: 'decoder.endianness', message: 'PNG 16-bit samples are big-endian' });
    }
  }

  if (grid) {
    if (!(SAMPLING_SAMPLE_SEMANTICS as readonly unknown[]).includes(grid['sampleSemantics'])) {
      issues.push({ field: 'grid.sampleSemantics', message: 'must be PIXEL_CENTER or PIXEL_EDGE' });
    }
    for (const key of ['columns', 'rows'] as const) {
      const v = grid[key];
      if (!integer(v) || v < SAMPLING_RECIPE_MIN_DIMENSION || v > SAMPLING_RECIPE_MAX_DIMENSION) {
        issues.push({
          field: `grid.${key}`,
          message: `must be an integer within ${SAMPLING_RECIPE_MIN_DIMENSION}..${SAMPLING_RECIPE_MAX_DIMENSION}`,
        });
      }
    }
    if (source && grid['columns'] !== source['width']) {
      issues.push({ field: 'grid.columns', message: 'must equal source.width (no resampling)' });
    }
    if (source && grid['rows'] !== source['height']) {
      issues.push({ field: 'grid.rows', message: 'must equal source.height (no resampling)' });
    }
    for (const key of ['spacingX', 'spacingZ'] as const) {
      const v = grid[key];
      if (!finite(v) || v <= 0 || v > MAX_SPACING) {
        issues.push({
          field: `grid.${key}`,
          message: `must be a finite positive number <= ${MAX_SPACING}`,
        });
      }
    }
    if (grid['horizontalUnit'] !== 'METER') {
      issues.push({ field: 'grid.horizontalUnit', message: 'must be METER' });
    }
    if (grid['columnAxis'] !== '+X') {
      issues.push({ field: 'grid.columnAxis', message: 'must be +X' });
    }
    if (!(SAMPLING_ROW_AXES as readonly unknown[]).includes(grid['rowAxis'])) {
      issues.push({ field: 'grid.rowAxis', message: 'must be +Z or -Z' });
    }
    const origin = grid['origin'];
    if (!isRecord(origin)) {
      issues.push({ field: 'grid.origin', message: 'must be an object {x, z}' });
    } else {
      exactKeys(origin, ['x', 'z'], 'grid.origin', issues);
      for (const key of ['x', 'z'] as const) {
        const v = origin[key];
        if (!finite(v) || Math.abs(v) > MAX_ABS) {
          issues.push({
            field: `grid.origin.${key}`,
            message: `must be finite within ±${MAX_ABS}`,
          });
        }
      }
    }
  }

  if (elevation) {
    const mapping = elevation['mapping'];
    if (!isRecord(mapping)) {
      issues.push({ field: 'elevation.mapping', message: 'must be an ElevationMapping object' });
    } else {
      exactKeys(
        mapping,
        ['minElevationMeters', 'maxElevationMeters', 'heightmapMinValue', 'heightmapMaxValue'],
        'elevation.mapping',
        issues,
      );
      const result = validateElevationMapping(mapping);
      if (!result.valid) {
        for (const e of result.errors) {
          issues.push({ field: `elevation.mapping.${e.field}`, message: e.message });
        }
      }
      const depth = source?.['bitDepth'];
      if (depth === 8 || depth === 16) {
        const range = heightmapRawRange(depth);
        if (
          mapping['heightmapMinValue'] !== range.min ||
          mapping['heightmapMaxValue'] !== range.max
        ) {
          issues.push({
            field: 'elevation.mapping',
            message: `raw range must be ${range.min}..${range.max} for ${depth}-bit samples`,
          });
        }
      }
    }
    if (elevation['outputFrame'] !== 'TERRAIN_LOCAL_Y') {
      issues.push({ field: 'elevation.outputFrame', message: 'must be TERRAIN_LOCAL_Y' });
    }
    if (elevation['verticalDatum'] !== 'TERRAIN_LOCAL_ZERO') {
      issues.push({ field: 'elevation.verticalDatum', message: 'must be TERRAIN_LOCAL_ZERO' });
    }
    if (elevation['placementElevationApplied'] !== false) {
      issues.push({
        field: 'elevation.placementElevationApplied',
        message: 'must be false: Placement elevation is applied once, by Placement',
      });
    }
  }

  if (noData && noData['policy'] !== 'NONE') {
    issues.push({ field: 'noData.policy', message: 'must be NONE' });
  }

  if (issues.length > 0) return { valid: false, errors: issues };
  return {
    valid: true,
    recipe: normaliseNumbers(JSON.parse(JSON.stringify(value))) as SamplingRecipe,
  };
}

/** Replace -0 with 0 recursively (JSON.stringify would write "0" for -0 anyway; keep values equal). */
function normaliseNumbers<T>(value: T): T {
  if (typeof value === 'number') return (Object.is(value, -0) ? 0 : value) as T;
  if (Array.isArray(value))
    return (value as unknown[]).map((v) => normaliseNumbers(v)) as unknown as T;
  if (isRecord(value)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = normaliseNumbers(v);
    return out as T;
  }
  return value;
}

/** Canonical JSON of a (validated) recipe: sorted keys, no whitespace. */
export function canonicalSamplingRecipeJson(recipe: SamplingRecipe): string {
  return canonicalStringify(normaliseNumbers(recipe));
}

/** recipeId = SHA-256 of the canonical JSON of the complete stored recipe. */
export function computeSamplingRecipeId(recipe: SamplingRecipe): string {
  return sha256(canonicalSamplingRecipeJson(recipe));
}

/**
 * parametersId = SHA-256 of the canonical recipe WITHOUT the project-local source ids. Survives
 * cross-project remapping; answers "same sampling parameters on the same bytes". Not a key.
 */
export function computeSamplingParametersId(recipe: SamplingRecipe): string {
  const { assetId, assetVersionId, ...stable } = recipe.source;
  void assetId;
  void assetVersionId;
  return sha256(canonicalStringify(normaliseNumbers({ ...recipe, source: stable })));
}

/** The pinned source a new recipe has to match (taken from the TerrainVersion being created). */
export interface PinnedHeightmapSource {
  readonly assetId: string;
  readonly assetVersionId: string;
  readonly sha256: string;
  readonly sizeBytes: number;
  readonly bitDepth: 8 | 16;
  readonly width: number;
  readonly height: number;
  readonly rasterFormat: string;
  readonly interlaced: boolean;
}

export class SamplingRecipeError extends Error {
  constructor(
    readonly kind: 'INVALID' | 'SOURCE_MISMATCH',
    message: string,
    readonly issues: readonly RecipeIssue[] = [],
  ) {
    super(message);
  }
}

/**
 * Build the complete recipe from caller-supplied parameters and the PINNED source. The source
 * identity is never taken from the caller: an optional `expectedSource` can only confirm it.
 */
export function buildSamplingRecipe(
  authoring: SamplingRecipeAuthoring,
  pin: PinnedHeightmapSource,
): { readonly recipe: SamplingRecipe; readonly recipeId: string; readonly parametersId: string } {
  if (pin.rasterFormat !== 'PNG') {
    throw new SamplingRecipeError(
      'INVALID',
      'only PNG heightmap sources can carry a sampling recipe',
    );
  }
  if (pin.interlaced) {
    throw new SamplingRecipeError(
      'INVALID',
      'Adam7 / interlaced PNG is unsupported by this recipe',
    );
  }
  const expected = authoring.expectedSource;
  if (
    expected !== undefined &&
    (expected.assetId !== pin.assetId ||
      expected.assetVersionId !== pin.assetVersionId ||
      expected.sha256.toLowerCase() !== pin.sha256.toLowerCase() ||
      expected.sizeBytes !== pin.sizeBytes)
  ) {
    throw new SamplingRecipeError(
      'SOURCE_MISMATCH',
      'the recipe names a source that is not the pinned source of this terrain version',
    );
  }
  const candidate = {
    recipeSchemaVersion: SAMPLING_RECIPE_SCHEMA_VERSION,
    source: {
      assetId: pin.assetId,
      assetVersionId: pin.assetVersionId,
      sha256: pin.sha256.toLowerCase(),
      sizeBytes: pin.sizeBytes,
      format: 'PNG',
      bitDepth: pin.bitDepth,
      width: pin.width,
      height: pin.height,
    },
    decoder: {
      id: SAMPLING_RECIPE_DECODER_ID,
      version: SAMPLING_RECIPE_DECODER_VERSION,
      interlace: 'NONE',
      endianness: 'BIG',
    },
    grid: {
      sampleSemantics: authoring.sampleSemantics,
      columns: pin.width,
      rows: pin.height,
      spacingX: authoring.spacingX,
      spacingZ: authoring.spacingZ,
      horizontalUnit: 'METER',
      origin: { x: authoring.origin.x, z: authoring.origin.z },
      columnAxis: '+X',
      rowAxis: authoring.rowAxis,
    },
    elevation: {
      mapping: authoring.elevationMapping,
      outputFrame: 'TERRAIN_LOCAL_Y',
      verticalDatum: 'TERRAIN_LOCAL_ZERO',
      placementElevationApplied: false,
    },
    noData: { policy: 'NONE' },
  };
  const result = validateSamplingRecipe(candidate);
  if (!result.valid) {
    throw new SamplingRecipeError('INVALID', 'sampling recipe is invalid', result.errors);
  }
  assertRecipeMatchesPin(result.recipe, pin);
  return {
    recipe: result.recipe,
    recipeId: computeSamplingRecipeId(result.recipe),
    parametersId: computeSamplingParametersId(result.recipe),
  };
}

/** Defence in depth: the stored source must equal the exact pin, field by field. */
export function assertRecipeMatchesPin(recipe: SamplingRecipe, pin: PinnedHeightmapSource): void {
  const s = recipe.source;
  const same =
    s.assetId === pin.assetId &&
    s.assetVersionId === pin.assetVersionId &&
    s.sha256 === pin.sha256.toLowerCase() &&
    s.sizeBytes === pin.sizeBytes &&
    s.bitDepth === pin.bitDepth &&
    s.width === pin.width &&
    s.height === pin.height;
  if (!same) {
    throw new SamplingRecipeError(
      'SOURCE_MISMATCH',
      'the recipe source does not equal the pinned source of this terrain version',
    );
  }
}

/**
 * Rewrite the project-local source ids of a recipe (clone / cross-project import) and RECOMPUTE
 * recipeId. parametersId is unchanged by construction.
 */
export function remapSamplingRecipeSource(
  recipe: SamplingRecipe,
  assetId: string,
  assetVersionId: string,
): { readonly recipe: SamplingRecipe; readonly recipeId: string; readonly parametersId: string } {
  const remapped = { ...recipe, source: { ...recipe.source, assetId, assetVersionId } };
  const result = validateSamplingRecipe(remapped);
  if (!result.valid) {
    throw new SamplingRecipeError('INVALID', 'remapped sampling recipe is invalid', result.errors);
  }
  return {
    recipe: result.recipe,
    recipeId: computeSamplingRecipeId(result.recipe),
    parametersId: computeSamplingParametersId(result.recipe),
  };
}

// ---- Recipe mathematics (contract, not a geometry engine) -------------------------------

/**
 * Terrain-local position of source vertex (column, row). grid.origin is source vertex (0, 0):
 * '+Z' rows add spacingZ per row, '-Z' rows subtract it. PIXEL_CENTER / PIXEL_EDGE describe how the
 * raster footprint relates to the lattice; the vertex positions are identical.
 */
export function samplingRecipeVertex(
  recipe: SamplingRecipe,
  column: number,
  row: number,
): { readonly x: number; readonly z: number } {
  const { origin, spacingX, spacingZ, rowAxis } = recipe.grid;
  return {
    x: origin.x + column * spacingX,
    z: rowAxis === '+Z' ? origin.z + row * spacingZ : origin.z - row * spacingZ,
  };
}

/**
 * How a builder lays the recipe out in a positive-spacing, increasing-Z height grid:
 * '-Z' sources are row-reversed and the grid origin moves to the minimum-Z corner
 * (builderOriginZ = origin.z − (rows − 1)·spacingZ). The stored recipe never changes.
 */
export function samplingRecipeBuilderLayout(recipe: SamplingRecipe): {
  readonly originX: number;
  readonly originZ: number;
  readonly spacingX: number;
  readonly spacingZ: number;
  readonly rowsReversed: boolean;
  /** Builder grid row that holds source row `sourceRow`. */
  readonly builderRowOf: (sourceRow: number) => number;
} {
  const { origin, spacingX, spacingZ, rows, rowAxis } = recipe.grid;
  const reversed = rowAxis === '-Z';
  return {
    originX: origin.x,
    originZ: reversed ? origin.z - (rows - 1) * spacingZ : origin.z,
    spacingX,
    spacingZ,
    rowsReversed: reversed,
    builderRowOf: (sourceRow) => (reversed ? rows - 1 - sourceRow : sourceRow),
  };
}

/** The existing linear ElevationMapping: raw sample → terrain-local meters. */
export function applyElevationMapping(mapping: ElevationMapping, sample: number): number {
  const span = mapping.heightmapMaxValue - mapping.heightmapMinValue;
  return (
    mapping.minElevationMeters +
    ((sample - mapping.heightmapMinValue) / span) *
      (mapping.maxElevationMeters - mapping.minElevationMeters)
  );
}

// ---- Placement snapshot ---------------------------------------------------------------

export interface PlacementSnapshotValues {
  readonly contractVersion: string;
  readonly east: number;
  readonly north: number;
  readonly elevation: number;
  readonly rotationDegrees: number;
  readonly scale: number;
}

export function placementToSnapshotValues(placement: TerrainPlacement): PlacementSnapshotValues {
  return {
    contractVersion: placement.contractVersion,
    east: placement.origin.x,
    north: placement.origin.y,
    elevation: placement.origin.elevation,
    rotationDegrees: placement.rotationDegrees,
    scale: placement.scale,
  };
}

/** SHA-256 over the canonical snapshot values (schema version included). */
export function computePlacementSnapshotHash(values: PlacementSnapshotValues): string {
  return sha256(
    canonicalStringify(
      normaliseNumbers({
        snapshotSchemaVersion: TERRAIN_PLACEMENT_SNAPSHOT_SCHEMA_VERSION,
        contractVersion: values.contractVersion,
        origin: { x: values.east, y: values.north, elevation: values.elevation },
        rotationDegrees: values.rotationDegrees,
        scale: values.scale,
      }),
    ),
  );
}

/** Rebuild a TerrainPlacement from stored columns and validate it with the existing validator. */
export function snapshotValuesToPlacement(
  values: PlacementSnapshotValues,
): { readonly ok: true; readonly placement: TerrainPlacement } | { readonly ok: false } {
  const candidate = {
    contractVersion: values.contractVersion,
    origin: { x: values.east, y: values.north, elevation: values.elevation },
    rotationDegrees: values.rotationDegrees,
    scale: values.scale,
  };
  if (!validateTerrainPlacement(candidate).valid) return { ok: false };
  return { ok: true, placement: normaliseNumbers(candidate) as TerrainPlacement };
}
