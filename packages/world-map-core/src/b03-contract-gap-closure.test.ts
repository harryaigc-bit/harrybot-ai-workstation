/**
 * M08-B03: World Map Contract Gap Closure — Dedicated Tests
 *
 * Tests for all 11 canonical B01 contracts deferred from B01 implementation:
 * - TerrainId, MapFeatureId, PlaceId, RouteId, WaypointId (ID contracts)
 * - MapUnit (unit system)
 * - MapScale (scale/calibration)
 * - TransportMode (transport enumeration)
 * - Passability (traversal semantics)
 * - MapImportSource (import source description)
 * - MapExportManifest (export manifest)
 *
 * Also covers:
 * - Public entry point imports
 * - Stable ID contract non-conflict
 * - Validator rejection of invalid values
 * - No 3D contract accidentally activated
 * - B01/B02 contract regression
 */

import { describe, it, expect } from 'vitest';

// ---- B03: Type imports from public entry point ----
import type {
  TerrainId,
  MapFeatureId,
  PlaceId,
  RouteId,
  WaypointId,
  MapUnit,
  MapScale,
  TransportMode,
  Passability,
  MapImportSourceType,
  MapExportFormat,
} from './index';

// ---- B03: Constant imports from public entry point ----
import {
  MAP_UNITS,
  TRANSPORT_MODES,
  PASSABILITIES,
  MAP_IMPORT_SOURCE_TYPES,
  MAP_EXPORT_FORMATS,
} from './index';

// ---- B03: Schema imports from public entry point ----
import {
  BUILTIN_MAP_UNITS,
  isBuiltInMapUnit,
  BUILTIN_METERS_PER_UNIT,
  BUILTIN_MAP_SCALES,
  isBuiltInMapScale,
  createMapScaleFromUnit,
  createCustomMapScale,
  BUILTIN_TRANSPORT_MODES,
  isBuiltInTransportMode,
  BUILTIN_PASSABILITIES,
  isBuiltInPassability,
  BUILTIN_MAP_IMPORT_SOURCE_TYPES,
  isBuiltInMapImportSourceType,
  BUILTIN_MAP_EXPORT_FORMATS,
  isBuiltInMapExportFormat,
} from './index';

// ---- B03: Validator imports from public entry point ----
import {
  isValidMapUnit,
  validateMapScale,
  isValidTransportMode,
  isValidPassability,
  isValidMapImportSourceType,
  validateMapImportSource,
  isValidMapExportFormat,
  validateMapExportManifest,
} from './index';

// ---- B01 regression imports ----
import {
  WORLD_MAP_COORD_SYSTEMS,
  WORLD_MAP_STATUSES,
  REGION_TYPES,
  SPATIAL_AREA_TYPES,
  SPATIAL_RELATION_DIRECTIONS,
  BUILTIN_WORLD_MAP_COORD_SYSTEMS,
  BUILTIN_WORLD_MAP_STATUSES,
  BUILTIN_REGION_TYPES,
  BUILTIN_SPATIAL_AREA_TYPES,
  BUILTIN_SPATIAL_RELATION_DIRECTIONS,
  isBuiltInCoordSystem,
  isBuiltInWorldMapStatus,
  isBuiltInRegionType,
  isBuiltInSpatialAreaType,
  isBuiltInSpatialRelationDirection,
  validateExtent,
  validateWorldMapCreateInput,
} from './index';

// ---- B02 regression imports ----
import type { LocationSpatialContext } from './index';

// ============================================================================
// 1. Public Entry Point Imports — all 11 contracts importable
// ============================================================================

describe('B03: Public entry point imports', () => {
  it('should export all 5 ID type aliases from shared-types', () => {
    // Type-level check: these compile without error
    const terrainId: TerrainId = 'terrain-001';
    const mapFeatureId: MapFeatureId = 'feature-001';
    const placeId: PlaceId = 'place-001';
    const routeId: RouteId = 'route-001';
    const waypointId: WaypointId = 'waypoint-001';
    expect(terrainId).toBe('terrain-001');
    expect(mapFeatureId).toBe('feature-001');
    expect(placeId).toBe('place-001');
    expect(routeId).toBe('route-001');
    expect(waypointId).toBe('waypoint-001');
  });

  it('should export MapUnit type and constants', () => {
    const unit: MapUnit = 'METER';
    expect(unit).toBe('METER');
    expect(MAP_UNITS).toContain('METER');
  });

  it('should export MapScale type', () => {
    const scale: MapScale = { metersPerUnit: 1.0, unit: 'METER', label: null };
    expect(scale.metersPerUnit).toBe(1.0);
  });

  it('should export TransportMode type and constants', () => {
    const mode: TransportMode = 'WALK';
    expect(mode).toBe('WALK');
    expect(TRANSPORT_MODES).toContain('WALK');
  });

  it('should export Passability type and constants', () => {
    const pass: Passability = 'PASSABLE';
    expect(pass).toBe('PASSABLE');
    expect(PASSABILITIES).toContain('PASSABLE');
  });

  it('should export MapImportSource type and constants', () => {
    const sourceType: MapImportSourceType = 'FILE_2D';
    expect(sourceType).toBe('FILE_2D');
    expect(MAP_IMPORT_SOURCE_TYPES).toContain('FILE_2D');
  });

  it('should export MapExportManifest type and constants', () => {
    const format: MapExportFormat = 'JSON';
    expect(format).toBe('JSON');
    expect(MAP_EXPORT_FORMATS).toContain('JSON');
  });
});

// ============================================================================
// 2. Stable ID Contracts — non-conflict
// ============================================================================

describe('B03: Stable ID contracts', () => {
  it('ID types are string aliases — assignable to string', () => {
    const terrainId: TerrainId = 't-001';
    const mapFeatureId: MapFeatureId = 'f-001';
    const placeId: PlaceId = 'p-001';
    const routeId: RouteId = 'r-001';
    const waypointId: WaypointId = 'w-001';

    // All are strings
    const ids: string[] = [terrainId, mapFeatureId, placeId, routeId, waypointId];
    expect(ids).toHaveLength(5);
    expect(ids.every((id) => typeof id === 'string')).toBe(true);
  });

  it('ID types can hold UUID-format strings', () => {
    const uuid = '550e8400-e29b-41d4-a716-446655440000';
    const terrainId: TerrainId = uuid;
    const mapFeatureId: MapFeatureId = uuid;
    const placeId: PlaceId = uuid;
    const routeId: RouteId = uuid;
    const waypointId: WaypointId = uuid;
    expect(terrainId).toBe(uuid);
    expect(mapFeatureId).toBe(uuid);
    expect(placeId).toBe(uuid);
    expect(routeId).toBe(uuid);
    expect(waypointId).toBe(uuid);
  });

  it('different ID types with same value are not confused at type level', () => {
    // This test verifies the type aliases exist as distinct type names
    // even though they share the same runtime representation (string)
    const terrainId: TerrainId = 'id-1';
    const mapFeatureId: MapFeatureId = 'id-1';
    // At runtime they are equal strings; at type level they are different names
    expect(terrainId).toBe(mapFeatureId);
  });
});

// ============================================================================
// 3. MapUnit built-ins
// ============================================================================

describe('B03: MapUnit', () => {
  it('BUILTIN_MAP_UNITS contains all 6 units', () => {
    expect(BUILTIN_MAP_UNITS).toEqual(['METER', 'KILOMETER', 'FOOT', 'YARD', 'MILE', 'CUSTOM']);
  });

  it('MAP_UNITS constant matches BUILTIN_MAP_UNITS', () => {
    expect(MAP_UNITS).toEqual(BUILTIN_MAP_UNITS);
  });

  it('isBuiltInMapUnit returns true for built-in units', () => {
    for (const unit of BUILTIN_MAP_UNITS) {
      expect(isBuiltInMapUnit(unit)).toBe(true);
    }
  });

  it('isBuiltInMapUnit returns false for unknown units', () => {
    expect(isBuiltInMapUnit('UNKNOWN')).toBe(false);
    expect(isBuiltInMapUnit('')).toBe(false);
    expect(isBuiltInMapUnit('meter')).toBe(false); // case-sensitive
  });

  it('isValidMapUnit (validator) matches isBuiltInMapUnit (schema)', () => {
    for (const unit of BUILTIN_MAP_UNITS) {
      expect(isValidMapUnit(unit)).toBe(isBuiltInMapUnit(unit));
    }
    expect(isValidMapUnit('UNKNOWN')).toBe(false);
  });

  it('METER is the first/canonical unit', () => {
    expect(BUILTIN_MAP_UNITS[0]).toBe('METER');
  });

  it('CUSTOM is reserved for project-specific units', () => {
    expect(BUILTIN_MAP_UNITS).toContain('CUSTOM');
  });

  it('no GIS units (lat/lon/degrees) in built-ins', () => {
    const gisUnits = ['LATITUDE', 'LONGITUDE', 'DEGREES', 'RADIANS'];
    for (const gis of gisUnits) {
      expect(isBuiltInMapUnit(gis)).toBe(false);
    }
  });
});

// ============================================================================
// 4. MapScale
// ============================================================================

describe('B03: MapScale', () => {
  it('BUILTIN_MAP_SCALES contains 5 presets', () => {
    expect(BUILTIN_MAP_SCALES).toHaveLength(5);
  });

  it('each built-in MapScale has positive metersPerUnit', () => {
    for (const scale of BUILTIN_MAP_SCALES) {
      expect(scale.metersPerUnit).toBeGreaterThan(0);
      expect(isFinite(scale.metersPerUnit)).toBe(true);
    }
  });

  it('METER scale has metersPerUnit = 1.0', () => {
    const meterScale = BUILTIN_MAP_SCALES.find((s) => s.unit === 'METER');
    expect(meterScale).toBeDefined();
    if (meterScale) {
      expect(meterScale.metersPerUnit).toBe(1.0);
    }
  });

  it('createMapScaleFromUnit returns correct metersPerUnit', () => {
    expect(createMapScaleFromUnit('METER').metersPerUnit).toBe(1.0);
    expect(createMapScaleFromUnit('KILOMETER').metersPerUnit).toBe(1000.0);
    expect(createMapScaleFromUnit('FOOT').metersPerUnit).toBeCloseTo(0.3048, 4);
    expect(createMapScaleFromUnit('YARD').metersPerUnit).toBeCloseTo(0.9144, 4);
    expect(createMapScaleFromUnit('MILE').metersPerUnit).toBeCloseTo(1609.344, 3);
  });

  it('createMapScaleFromUnit with CUSTOM rejects implicit conversion', () => {
    expect(() => createMapScaleFromUnit('CUSTOM')).toThrow(
      /CUSTOM has no built-in conversion factor/,
    );
  });

  it('createMapScaleFromUnit accepts optional label', () => {
    const scale = createMapScaleFromUnit('METER', '1:1 scale');
    expect(scale.label).toBe('1:1 scale');
    expect(createMapScaleFromUnit('METER').label).toBeNull();
  });

  it('createCustomMapScale creates CUSTOM unit scale', () => {
    const scale = createCustomMapScale(2.5, 'Custom 2.5x');
    expect(scale.unit).toBe('CUSTOM');
    expect(scale.metersPerUnit).toBe(2.5);
    expect(scale.label).toBe('Custom 2.5x');
  });

  it('isBuiltInMapScale recognizes built-in presets', () => {
    for (const scale of BUILTIN_MAP_SCALES) {
      expect(isBuiltInMapScale(scale)).toBe(true);
    }
  });

  it('isBuiltInMapScale returns false for custom scales', () => {
    expect(isBuiltInMapScale({ metersPerUnit: 2.5, unit: 'CUSTOM', label: null })).toBe(false);
  });
});

// ============================================================================
// 5. MapScale Validation — metersPerUnit constraints
// ============================================================================

describe('B03: MapScale validation', () => {
  it('valid MapScale passes validation', () => {
    const result = validateMapScale({ metersPerUnit: 1.0, unit: 'METER', label: null });
    expect(result.valid).toBe(true);
    expect(result.errors).toHaveLength(0);
  });

  it('MapScale with zero metersPerUnit is rejected', () => {
    const result = validateMapScale({ metersPerUnit: 0, unit: 'METER', label: null });
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.field === 'metersPerUnit')).toBe(true);
  });

  it('MapScale with negative metersPerUnit is rejected', () => {
    const result = validateMapScale({ metersPerUnit: -1.0, unit: 'METER', label: null });
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.field === 'metersPerUnit')).toBe(true);
  });

  it('MapScale with NaN metersPerUnit is rejected', () => {
    const result = validateMapScale({ metersPerUnit: NaN, unit: 'METER', label: null });
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.field === 'metersPerUnit')).toBe(true);
  });

  it('MapScale with Infinity metersPerUnit is rejected', () => {
    const result = validateMapScale({ metersPerUnit: Infinity, unit: 'METER', label: null });
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.field === 'metersPerUnit')).toBe(true);

    const resultNeg = validateMapScale({ metersPerUnit: -Infinity, unit: 'METER', label: null });
    expect(resultNeg.valid).toBe(false);
    expect(resultNeg.errors.some((e) => e.field === 'metersPerUnit')).toBe(true);
  });

  it('MapScale with invalid unit is rejected', () => {
    const result = validateMapScale({ metersPerUnit: 1.0, unit: 'INVALID', label: null });
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.field === 'unit')).toBe(true);
  });

  it('MapScale with non-object is rejected', () => {
    expect(validateMapScale(null).valid).toBe(false);
    expect(validateMapScale('string').valid).toBe(false);
    expect(validateMapScale(42).valid).toBe(false);
    expect(validateMapScale(undefined).valid).toBe(false);
  });

  it('MapScale with missing metersPerUnit is rejected', () => {
    const result = validateMapScale({ unit: 'METER', label: null });
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.field === 'metersPerUnit')).toBe(true);
  });

  it('MapScale with very small positive metersPerUnit passes', () => {
    const result = validateMapScale({ metersPerUnit: 0.001, unit: 'METER', label: null });
    expect(result.valid).toBe(true);
  });

  it('MapScale with very large metersPerUnit passes', () => {
    const result = validateMapScale({ metersPerUnit: 1e9, unit: 'METER', label: null });
    expect(result.valid).toBe(true);
  });
});

// ============================================================================
// 6. TransportMode built-ins
// ============================================================================

describe('B03: TransportMode', () => {
  it('BUILTIN_TRANSPORT_MODES contains all 7 modes', () => {
    expect(BUILTIN_TRANSPORT_MODES).toEqual([
      'WALK',
      'HORSE',
      'CAR',
      'TRAIN',
      'FLIGHT',
      'SHIP',
      'CUSTOM',
    ]);
  });

  it('TRANSPORT_MODES constant matches BUILTIN_TRANSPORT_MODES', () => {
    expect(TRANSPORT_MODES).toEqual(BUILTIN_TRANSPORT_MODES);
  });

  it('isBuiltInTransportMode returns true for built-in modes', () => {
    for (const mode of BUILTIN_TRANSPORT_MODES) {
      expect(isBuiltInTransportMode(mode)).toBe(true);
    }
  });

  it('isBuiltInTransportMode returns false for unknown modes', () => {
    expect(isBuiltInTransportMode('UNKNOWN')).toBe(false);
    expect(isBuiltInTransportMode('')).toBe(false);
    expect(isBuiltInTransportMode('walk')).toBe(false); // case-sensitive
  });

  it('isValidTransportMode (validator) matches isBuiltInTransportMode (schema)', () => {
    for (const mode of BUILTIN_TRANSPORT_MODES) {
      expect(isValidTransportMode(mode)).toBe(isBuiltInTransportMode(mode));
    }
    expect(isValidTransportMode('UNKNOWN')).toBe(false);
  });

  it('WALK is the first/default mode', () => {
    expect(BUILTIN_TRANSPORT_MODES[0]).toBe('WALK');
  });

  it('CUSTOM is reserved for project-specific modes', () => {
    expect(BUILTIN_TRANSPORT_MODES).toContain('CUSTOM');
  });
});

// ============================================================================
// 7. Passability built-ins
// ============================================================================

describe('B03: Passability', () => {
  it('BUILTIN_PASSABILITIES contains all 5 values', () => {
    expect(BUILTIN_PASSABILITIES).toEqual([
      'PASSABLE',
      'IMPASSABLE',
      'RESTRICTED',
      'SEASONAL',
      'CUSTOM',
    ]);
  });

  it('PASSABILITIES constant matches BUILTIN_PASSABILITIES', () => {
    expect(PASSABILITIES).toEqual(BUILTIN_PASSABILITIES);
  });

  it('isBuiltInPassability returns true for built-in values', () => {
    for (const p of BUILTIN_PASSABILITIES) {
      expect(isBuiltInPassability(p)).toBe(true);
    }
  });

  it('isBuiltInPassability returns false for unknown values', () => {
    expect(isBuiltInPassability('UNKNOWN')).toBe(false);
    expect(isBuiltInPassability('')).toBe(false);
  });

  it('isValidPassability (validator) matches isBuiltInPassability (schema)', () => {
    for (const p of BUILTIN_PASSABILITIES) {
      expect(isValidPassability(p)).toBe(isBuiltInPassability(p));
    }
    expect(isValidPassability('UNKNOWN')).toBe(false);
  });

  it('PASSABLE is the first/default value', () => {
    expect(BUILTIN_PASSABILITIES[0]).toBe('PASSABLE');
  });

  it('CUSTOM is reserved for project-specific passability', () => {
    expect(BUILTIN_PASSABILITIES).toContain('CUSTOM');
  });
});

// ============================================================================
// 8. MapImportSource
// ============================================================================

describe('B03: MapImportSource', () => {
  it('BUILTIN_MAP_IMPORT_SOURCE_TYPES contains all 4 types', () => {
    expect(BUILTIN_MAP_IMPORT_SOURCE_TYPES).toEqual(['FILE_2D', 'MANUAL', 'API', 'CUSTOM']);
  });

  it('MAP_IMPORT_SOURCE_TYPES constant matches BUILTIN', () => {
    expect(MAP_IMPORT_SOURCE_TYPES).toEqual(BUILTIN_MAP_IMPORT_SOURCE_TYPES);
  });

  it('isBuiltInMapImportSourceType returns true for built-in types', () => {
    for (const t of BUILTIN_MAP_IMPORT_SOURCE_TYPES) {
      expect(isBuiltInMapImportSourceType(t)).toBe(true);
    }
  });

  it('isBuiltInMapImportSourceType returns false for unknown types', () => {
    expect(isBuiltInMapImportSourceType('UNKNOWN')).toBe(false);
    expect(isBuiltInMapImportSourceType('FILE_3D')).toBe(false); // 3D not supported
  });

  it('isValidMapImportSourceType (validator) matches schema', () => {
    for (const t of BUILTIN_MAP_IMPORT_SOURCE_TYPES) {
      expect(isValidMapImportSourceType(t)).toBe(isBuiltInMapImportSourceType(t));
    }
  });

  it('validateMapImportSource accepts valid source', () => {
    const result = validateMapImportSource({
      sourceType: 'FILE_2D',
      format: 'svg',
      label: 'Floor plan import',
    });
    expect(result.valid).toBe(true);
  });

  it('validateMapImportSource accepts MANUAL with null format', () => {
    const result = validateMapImportSource({
      sourceType: 'MANUAL',
      format: null,
      label: 'Manual entry',
    });
    expect(result.valid).toBe(true);
  });

  it('validateMapImportSource rejects invalid sourceType', () => {
    const result = validateMapImportSource({
      sourceType: 'FILE_3D',
      format: 'gltf',
      label: '3D import',
    });
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.field === 'sourceType')).toBe(true);
  });

  it('validateMapImportSource rejects non-object', () => {
    expect(validateMapImportSource(null).valid).toBe(false);
    expect(validateMapImportSource('string').valid).toBe(false);
  });

  it('validateMapImportSource rejects missing sourceType', () => {
    const result = validateMapImportSource({
      format: 'svg',
      label: null,
    });
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.field === 'sourceType')).toBe(true);
  });

  it('no 3D source types in built-ins', () => {
    expect(BUILTIN_MAP_IMPORT_SOURCE_TYPES).not.toContain('FILE_3D');
    expect(BUILTIN_MAP_IMPORT_SOURCE_TYPES).not.toContain('GLB');
    expect(BUILTIN_MAP_IMPORT_SOURCE_TYPES).not.toContain('GLTF');
  });
});

// ============================================================================
// 9. MapExportManifest
// ============================================================================

describe('B03: MapExportManifest', () => {
  it('BUILTIN_MAP_EXPORT_FORMATS contains JSON and CUSTOM', () => {
    expect(BUILTIN_MAP_EXPORT_FORMATS).toEqual(['JSON', 'CUSTOM']);
  });

  it('MAP_EXPORT_FORMATS constant matches BUILTIN', () => {
    expect(MAP_EXPORT_FORMATS).toEqual(BUILTIN_MAP_EXPORT_FORMATS);
  });

  it('isBuiltInMapExportFormat returns true for built-in formats', () => {
    expect(isBuiltInMapExportFormat('JSON')).toBe(true);
    expect(isBuiltInMapExportFormat('CUSTOM')).toBe(true);
  });

  it('isBuiltInMapExportFormat returns false for unknown formats', () => {
    expect(isBuiltInMapExportFormat('UNKNOWN')).toBe(false);
    expect(isBuiltInMapExportFormat('XML')).toBe(false);
  });

  it('isValidMapExportFormat (validator) matches schema', () => {
    expect(isValidMapExportFormat('JSON')).toBe(isBuiltInMapExportFormat('JSON'));
    expect(isValidMapExportFormat('CUSTOM')).toBe(isBuiltInMapExportFormat('CUSTOM'));
    expect(isValidMapExportFormat('UNKNOWN')).toBe(false);
  });

  it('validateMapExportManifest accepts valid manifest', () => {
    const result = validateMapExportManifest({
      schemaVersion: '1.0.0',
      worldMapId: 'wm-001',
      exportedAt: '2026-09-29T00:00:00Z',
      format: 'JSON',
      metadata: null,
    });
    expect(result.valid).toBe(true);
  });

  it('validateMapExportManifest rejects missing schemaVersion', () => {
    const result = validateMapExportManifest({
      worldMapId: 'wm-001',
      exportedAt: '2026-09-29T00:00:00Z',
      format: 'JSON',
      metadata: null,
    });
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.field === 'schemaVersion')).toBe(true);
  });

  it('validateMapExportManifest rejects empty schemaVersion', () => {
    const result = validateMapExportManifest({
      schemaVersion: '',
      worldMapId: 'wm-001',
      exportedAt: '2026-09-29T00:00:00Z',
      format: 'JSON',
      metadata: null,
    });
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.field === 'schemaVersion')).toBe(true);
  });

  it('validateMapExportManifest rejects missing worldMapId', () => {
    const result = validateMapExportManifest({
      schemaVersion: '1.0.0',
      exportedAt: '2026-09-29T00:00:00Z',
      format: 'JSON',
      metadata: null,
    });
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.field === 'worldMapId')).toBe(true);
  });

  it('validateMapExportManifest rejects invalid format', () => {
    const result = validateMapExportManifest({
      schemaVersion: '1.0.0',
      worldMapId: 'wm-001',
      exportedAt: '2026-09-29T00:00:00Z',
      format: 'XML',
      metadata: null,
    });
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.field === 'format')).toBe(true);
  });

  it('validateMapExportManifest rejects non-object', () => {
    expect(validateMapExportManifest(null).valid).toBe(false);
    expect(validateMapExportManifest('string').valid).toBe(false);
  });
});

// ============================================================================
// 10. No 3D contract accidentally activated
// ============================================================================

describe('B03: 3D boundary verification', () => {
  it('MapUnit has no 3D-specific units', () => {
    expect(BUILTIN_MAP_UNITS).not.toContain('METER_3D');
    expect(BUILTIN_MAP_UNITS).not.toContain('VOXEL');
    expect(BUILTIN_MAP_UNITS).not.toContain('CUBIC_METER');
  });

  it('TransportMode has no 3D-specific modes', () => {
    expect(BUILTIN_TRANSPORT_MODES).not.toContain('TELEPORT');
    expect(BUILTIN_TRANSPORT_MODES).not.toContain('FLY_3D');
  });

  it('MapImportSource has no 3D source types', () => {
    expect(BUILTIN_MAP_IMPORT_SOURCE_TYPES).not.toContain('FILE_3D');
    expect(BUILTIN_MAP_IMPORT_SOURCE_TYPES).not.toContain('GLB');
    expect(BUILTIN_MAP_IMPORT_SOURCE_TYPES).not.toContain('GLTF');
    expect(BUILTIN_MAP_IMPORT_SOURCE_TYPES).not.toContain('OBJ');
    expect(BUILTIN_MAP_IMPORT_SOURCE_TYPES).not.toContain('FBX');
    expect(BUILTIN_MAP_IMPORT_SOURCE_TYPES).not.toContain('STL');
  });

  it('MapExportFormat has no 3D export formats', () => {
    expect(BUILTIN_MAP_EXPORT_FORMATS).not.toContain('GLB');
    expect(BUILTIN_MAP_EXPORT_FORMATS).not.toContain('GLTF_3D');
  });

  it('WORLD_MAP_COORD_SYSTEMS still only has LOGICAL_2D', () => {
    expect(WORLD_MAP_COORD_SYSTEMS).toEqual(['LOGICAL_2D']);
    expect(BUILTIN_WORLD_MAP_COORD_SYSTEMS).toEqual(['LOGICAL_2D']);
  });
});

// ============================================================================
// 11. B01/B02 contract regression
// ============================================================================

describe('B03: B01/B02 regression — existing contracts unchanged', () => {
  it('B01 WorldMap constants still work', () => {
    expect(WORLD_MAP_STATUSES).toEqual(['DRAFT', 'ACTIVE', 'ARCHIVED']);
    expect(BUILTIN_WORLD_MAP_STATUSES).toEqual(['DRAFT', 'ACTIVE', 'ARCHIVED']);
    expect(isBuiltInCoordSystem('LOGICAL_2D')).toBe(true);
    expect(isBuiltInWorldMapStatus('DRAFT')).toBe(true);
  });

  it('B01 Region constants still work', () => {
    expect(REGION_TYPES).toContain('DISTRICT');
    expect(BUILTIN_REGION_TYPES).toContain('ZONE');
    expect(isBuiltInRegionType('CAMPUS')).toBe(true);
  });

  it('B01 SpatialArea constants still work', () => {
    expect(SPATIAL_AREA_TYPES).toContain('BUILDING');
    expect(BUILTIN_SPATIAL_AREA_TYPES).toContain('ROOM');
    expect(isBuiltInSpatialAreaType('LANDMARK')).toBe(true);
  });

  it('B01 SpatialRelation constants still work', () => {
    expect(SPATIAL_RELATION_DIRECTIONS).toContain('NORTH');
    expect(BUILTIN_SPATIAL_RELATION_DIRECTIONS).toContain('ADJACENT');
    expect(isBuiltInSpatialRelationDirection('CONNECTS')).toBe(true);
  });

  it('B01 validators still work', () => {
    expect(validateExtent({ minX: 0, minY: 0, maxX: 100, maxY: 100 }).valid).toBe(true);
    expect(validateExtent({ minX: 100, minY: 0, maxX: 0, maxY: 100 }).valid).toBe(false);
  });

  it('B01 WorldMap create validation still works', () => {
    const result = validateWorldMapCreateInput({
      projectId: 'proj-1',
      name: 'Test Map',
    });
    expect(result.valid).toBe(true);
  });

  it('B02 LocationSpatialContext type is still importable', () => {
    // Type-level check: LocationSpatialContext type can be imported
    // This verifies B02 contract hasn't been broken by B03 additions
    const ctx: LocationSpatialContext | null = null;
    expect(ctx).toBeNull();
  });
});

// ============================================================================
// 12. BUILTIN_METERS_PER_UNIT conversion factors
// ============================================================================

describe('B03: BUILTIN_METERS_PER_UNIT', () => {
  it('contains all 6 MapUnit keys', () => {
    const keys = Object.keys(BUILTIN_METERS_PER_UNIT);
    expect(keys).toEqual(
      expect.arrayContaining(['METER', 'KILOMETER', 'FOOT', 'YARD', 'MILE', 'CUSTOM']),
    );
  });

  it('METER = 1.0', () => {
    expect(BUILTIN_METERS_PER_UNIT.METER).toBe(1.0);
  });

  it('KILOMETER = 1000.0', () => {
    expect(BUILTIN_METERS_PER_UNIT.KILOMETER).toBe(1000.0);
  });

  it('FOOT = 0.3048', () => {
    expect(BUILTIN_METERS_PER_UNIT.FOOT).toBeCloseTo(0.3048, 4);
  });

  it('YARD = 0.9144', () => {
    expect(BUILTIN_METERS_PER_UNIT.YARD).toBeCloseTo(0.9144, 4);
  });

  it('MILE = 1609.344', () => {
    expect(BUILTIN_METERS_PER_UNIT.MILE).toBeCloseTo(1609.344, 3);
  });

  it('CUSTOM = 1.0 (default)', () => {
    expect(BUILTIN_METERS_PER_UNIT.CUSTOM).toBe(1.0);
  });

  it('all values are positive finite numbers', () => {
    for (const [, value] of Object.entries(BUILTIN_METERS_PER_UNIT)) {
      expect(isFinite(value)).toBe(true);
      expect(value).toBeGreaterThan(0);
    }
  });
});
