/**
 * M08-A18 Domain Tests — Project Location Schema & Validator
 *
 * 22 test cases covering:
 * 1.  Location.id stable identity (never changes on rename)
 * 2.  Location.projectId required (project scope)
 * 3.  Location.name non-empty validation
 * 4.  LocationType extensible (accepts custom values beyond built-in)
 * 5.  IndoorOutdoorType extensible
 * 6.  LocationDimensions finite validation (reject NaN, Infinity)
 * 7.  LocationDimensions non-negative validation
 * 8.  LocationScaleMetadata finite validation
 * 9.  LocationScaleMetadata non-negative validation
 * 10. LocationVisualTrait structured (not single string)
 * 11. LocationBaseEnvironment stable only (no transient fields)
 * 12. CoverAssetRef references M04 Asset (no file path/base64)
 * 13. archivedAt soft delete contract
 * 14. LocationDeleteGuardResult structure
 * 15. LocationDeleteGuardReference structure
 * 16. LocationContext structure
 * 17. CreateLocationInput validation
 * 18. UpdateLocationInput partial validation
 * 19. LocationArchiveStatus values
 * 20. LocationOperationType values
 * 21. Schema validator rejects NaN in dimensions
 * 22. Schema validator rejects Infinity in dimensions
 */

import { describe, it, expect } from 'vitest';

import type {
  Location,
  LocationDimensions,
  LocationScaleMetadata,
  LocationVisualTrait,
  LocationBaseEnvironment,
  CoverAssetRef,
  LocationContext,
  LocationDeleteGuardResult,
  LocationDeleteGuardReference,
  CreateLocationInput,
} from '@hairuibo/shared-types';

import {
  BUILTIN_LOCATION_TYPES,
  BUILTIN_INDOOR_OUTDOOR_TYPES,
  LOCATION_ARCHIVE_STATUSES,
  LOCATION_OPERATION_TYPES,
  isBuiltInLocationType,
  isBuiltInIndoorOutdoorType,
  createLocationFromInput,
  isFiniteNonNegative,
  validateDimensions,
  validateScaleMetadata,
  validateVisualTrait,
  validateBaseEnvironment,
  validateCoverAssetRef,
  validateCreateInput,
  validateUpdateInput,
  validateLocation,
} from '../index';

// ---- Helpers ----

function makeValidLocation(overrides?: Partial<Location>): Location {
  return {
    id: 'loc-001',
    projectId: 'proj-001',
    name: 'Grand Hall',
    type: 'INTERIOR',
    indoorOutdoor: 'INDOOR',
    description: 'A grand hall with high ceilings',
    architectureSummary: 'Gothic cathedral style',
    dimensions: { width: 30, height: 12, depth: 50 },
    scaleMetadata: { approximateArea: 1500, capacity: 200, floors: 1 },
    visualTraits: [
      { category: 'lighting', value: 'warm golden sunlight', priority: 0 },
      { category: 'texture', value: 'rough stone walls' },
    ],
    baseEnvironment: {
      architecturalStyle: 'Gothic',
      permanentFixtures: ['stone pillars', 'stained glass windows'],
      structuralMaterials: ['stone', 'wood'],
      defaultAmbientLevel: 'dim',
      permanentAtmosphere: ['dusty', 'echoing'],
    },
    coverAssetRef: { assetId: 'asset-123', assetVersionId: 'ver-1' },
    archiveStatus: 'ACTIVE',
    archivedAt: null,
    sortOrder: 0,
    spatialAreaId: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

// ---- Test 1: Location.id stable identity ----

describe('A18-01: Location.id stable identity', () => {
  it('Location.id never changes on rename', () => {
    const original = makeValidLocation({ name: 'Grand Hall' });
    const renamed: Location = {
      ...original,
      name: 'Main Hall',
      updatedAt: '2026-01-02T00:00:00.000Z',
    };
    expect(renamed.id).toBe(original.id);
    expect(renamed.name).toBe('Main Hall');
    expect(original.name).toBe('Grand Hall');
  });

  it('createLocationFromInput preserves generated id across name changes', () => {
    const input: CreateLocationInput = { projectId: 'proj-001', name: 'Old Name' };
    const loc1 = createLocationFromInput(input, 'loc-stable', '2026-01-01T00:00:00.000Z');
    const loc2: Location = { ...loc1, name: 'New Name' };
    expect(loc1.id).toBe('loc-stable');
    expect(loc2.id).toBe('loc-stable');
    expect(loc2.name).toBe('New Name');
  });
});

// ---- Test 2: Location.projectId required ----

describe('A18-02: Location.projectId required', () => {
  it('validateLocation rejects empty projectId', () => {
    const result = validateLocation(makeValidLocation({ projectId: '' }));
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.field === 'projectId')).toBe(true);
  });

  it('validateLocation rejects whitespace-only projectId', () => {
    const result = validateLocation(makeValidLocation({ projectId: '   ' }));
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.field === 'projectId')).toBe(true);
  });

  it('validateLocation accepts valid projectId', () => {
    const result = validateLocation(makeValidLocation({ projectId: 'proj-001' }));
    expect(result.valid).toBe(true);
  });
});

// ---- Test 3: Location.name non-empty validation ----

describe('A18-03: Location.name non-empty', () => {
  it('validateLocation rejects empty name', () => {
    const result = validateLocation(makeValidLocation({ name: '' }));
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.field === 'name')).toBe(true);
  });

  it('validateCreateInput rejects empty name', () => {
    const result = validateCreateInput({ projectId: 'proj-001', name: '' });
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.field === 'name')).toBe(true);
  });

  it('validateUpdateInput rejects empty name when provided', () => {
    const result = validateUpdateInput({ name: '' });
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.field === 'name')).toBe(true);
  });
});

// ---- Test 4: LocationType extensible ----

describe('A18-04: LocationType extensible', () => {
  it('built-in types are recognized', () => {
    expect(BUILTIN_LOCATION_TYPES).toEqual(['INTERIOR', 'EXTERIOR', 'MIXED', 'UNDEFINED']);
    expect(isBuiltInLocationType('INTERIOR')).toBe(true);
    expect(isBuiltInLocationType('EXTERIOR')).toBe(true);
  });

  it('custom types are valid even if not built-in', () => {
    expect(isBuiltInLocationType('SPACE_STATION')).toBe(false);
    // Custom type is still a valid LocationType (string) — extensible contract
    const loc = makeValidLocation({ type: 'SPACE_STATION' });
    const result = validateLocation(loc);
    expect(result.valid).toBe(true);
  });
});

// ---- Test 5: IndoorOutdoorType extensible ----

describe('A18-05: IndoorOutdoorType extensible', () => {
  it('built-in types are recognized', () => {
    expect(BUILTIN_INDOOR_OUTDOOR_TYPES).toEqual(['INDOOR', 'OUTDOOR', 'BOTH', 'UNDEFINED']);
    expect(isBuiltInIndoorOutdoorType('INDOOR')).toBe(true);
  });

  it('custom types are valid even if not built-in', () => {
    expect(isBuiltInIndoorOutdoorType('UNDERWATER')).toBe(false);
    const loc = makeValidLocation({ indoorOutdoor: 'UNDERWATER' });
    const result = validateLocation(loc);
    expect(result.valid).toBe(true);
  });
});

// ---- Test 6: LocationDimensions finite validation ----

describe('A18-06: LocationDimensions finite validation', () => {
  it('rejects NaN in dimensions', () => {
    const dims: LocationDimensions = { width: NaN, height: 10, depth: 20 };
    const errors = validateDimensions(dims);
    expect(errors.length).toBeGreaterThan(0);
    expect(errors.some((e) => e.field === 'dimensions.width')).toBe(true);
  });

  it('rejects Infinity in dimensions', () => {
    const dims: LocationDimensions = { width: 10, height: Infinity, depth: 20 };
    const errors = validateDimensions(dims);
    expect(errors.length).toBeGreaterThan(0);
    expect(errors.some((e) => e.field === 'dimensions.height')).toBe(true);
  });

  it('rejects -Infinity in dimensions', () => {
    const dims: LocationDimensions = { width: 10, height: 10, depth: -Infinity };
    const errors = validateDimensions(dims);
    expect(errors.length).toBeGreaterThan(0);
    expect(errors.some((e) => e.field === 'dimensions.depth')).toBe(true);
  });

  it('accepts valid finite dimensions', () => {
    const dims: LocationDimensions = { width: 10, height: 5, depth: 20 };
    const errors = validateDimensions(dims);
    expect(errors.length).toBe(0);
  });
});

// ---- Test 7: LocationDimensions non-negative validation ----

describe('A18-07: LocationDimensions non-negative validation', () => {
  it('rejects negative width', () => {
    const dims: LocationDimensions = { width: -1, height: 10, depth: 20 };
    const errors = validateDimensions(dims);
    expect(
      errors.some((e) => e.field === 'dimensions.width' && e.message.includes('non-negative')),
    ).toBe(true);
  });

  it('accepts zero dimensions', () => {
    const dims: LocationDimensions = { width: 0, height: 0, depth: 0 };
    const errors = validateDimensions(dims);
    expect(errors.length).toBe(0);
  });
});

// ---- Test 8: LocationScaleMetadata finite validation ----

describe('A18-08: LocationScaleMetadata finite validation', () => {
  it('rejects NaN in approximateArea', () => {
    const meta: LocationScaleMetadata = { approximateArea: NaN };
    const errors = validateScaleMetadata(meta);
    expect(errors.some((e) => e.field === 'scaleMetadata.approximateArea')).toBe(true);
  });

  it('rejects Infinity in capacity', () => {
    const meta: LocationScaleMetadata = { capacity: Infinity };
    const errors = validateScaleMetadata(meta);
    expect(errors.some((e) => e.field === 'scaleMetadata.capacity')).toBe(true);
  });

  it('accepts valid finite scale metadata', () => {
    const meta: LocationScaleMetadata = { approximateArea: 1500, capacity: 200, floors: 3 };
    const errors = validateScaleMetadata(meta);
    expect(errors.length).toBe(0);
  });

  it('accepts empty scale metadata (all optional)', () => {
    const meta: LocationScaleMetadata = {};
    const errors = validateScaleMetadata(meta);
    expect(errors.length).toBe(0);
  });
});

// ---- Test 9: LocationScaleMetadata non-negative validation ----

describe('A18-09: LocationScaleMetadata non-negative validation', () => {
  it('rejects negative approximateArea', () => {
    const meta: LocationScaleMetadata = { approximateArea: -100 };
    const errors = validateScaleMetadata(meta);
    expect(
      errors.some(
        (e) => e.field === 'scaleMetadata.approximateArea' && e.message.includes('non-negative'),
      ),
    ).toBe(true);
  });

  it('rejects negative floors', () => {
    const meta: LocationScaleMetadata = { floors: -1 };
    const errors = validateScaleMetadata(meta);
    expect(errors.some((e) => e.field === 'scaleMetadata.floors')).toBe(true);
  });
});

// ---- Test 10: LocationVisualTrait structured ----

describe('A18-10: LocationVisualTrait structured (not single string)', () => {
  it('rejects visual trait with empty category', () => {
    const trait: LocationVisualTrait = { category: '', value: 'warm light' };
    const errors = validateVisualTrait(trait, 0);
    expect(errors.some((e) => e.field === 'visualTraits[0].category')).toBe(true);
  });

  it('rejects visual trait with empty value', () => {
    const trait: LocationVisualTrait = { category: 'lighting', value: '' };
    const errors = validateVisualTrait(trait, 0);
    expect(errors.some((e) => e.field === 'visualTraits[0].value')).toBe(true);
  });

  it('accepts structured visual trait with category and value', () => {
    const trait: LocationVisualTrait = { category: 'lighting', value: 'warm golden sunlight' };
    const errors = validateVisualTrait(trait, 0);
    expect(errors.length).toBe(0);
  });

  it('accepts visual trait with optional priority', () => {
    const trait: LocationVisualTrait = {
      category: 'color_palette',
      value: 'earth tones',
      priority: 1,
    };
    const errors = validateVisualTrait(trait, 0);
    expect(errors.length).toBe(0);
  });

  it('rejects visual trait with NaN priority', () => {
    const trait: LocationVisualTrait = { category: 'lighting', value: 'warm', priority: NaN };
    const errors = validateVisualTrait(trait, 0);
    expect(errors.some((e) => e.field === 'visualTraits[0].priority')).toBe(true);
  });
});

// ---- Test 11: LocationBaseEnvironment stable only ----

describe('A18-11: LocationBaseEnvironment stable baseline only', () => {
  it('rejects weather in customProperties', () => {
    const env: LocationBaseEnvironment = {
      customProperties: { weather: 'rainy' },
    };
    const errors = validateBaseEnvironment(env);
    expect(errors.some((e) => e.message.includes('weather'))).toBe(true);
  });

  it('rejects timeOfDay in customProperties', () => {
    const env: LocationBaseEnvironment = {
      customProperties: { timeOfDay: 'sunset' },
    };
    const errors = validateBaseEnvironment(env);
    expect(errors.some((e) => e.message.includes('timeOfDay'))).toBe(true);
  });

  it('rejects season in customProperties', () => {
    const env: LocationBaseEnvironment = {
      customProperties: { season: 'winter' },
    };
    const errors = validateBaseEnvironment(env);
    expect(errors.some((e) => e.message.includes('season'))).toBe(true);
  });

  it('accepts stable baseline properties', () => {
    const env: LocationBaseEnvironment = {
      architecturalStyle: 'Art Deco',
      permanentFixtures: ['marble columns'],
      structuralMaterials: ['concrete', 'steel'],
      defaultAmbientLevel: 'well-lit',
      permanentAtmosphere: ['clean'],
      customProperties: { acousticRating: 'A' },
    };
    const errors = validateBaseEnvironment(env);
    expect(errors.length).toBe(0);
  });
});

// ---- Test 12: CoverAssetRef references M04 Asset ----

describe('A18-12: CoverAssetRef references M04 Asset Engine', () => {
  it('accepts valid M04 Asset reference', () => {
    const ref: CoverAssetRef = { assetId: 'asset-uuid-123', assetVersionId: 'ver-1' };
    const errors = validateCoverAssetRef(ref);
    expect(errors.length).toBe(0);
  });

  it('accepts null assetId (no cover)', () => {
    const ref: CoverAssetRef = { assetId: null };
    const errors = validateCoverAssetRef(ref);
    expect(errors.length).toBe(0);
  });

  it('rejects file path in assetId', () => {
    const ref: CoverAssetRef = { assetId: '/images/cover.png' };
    const errors = validateCoverAssetRef(ref);
    expect(errors.some((e) => e.message.includes('file path'))).toBe(true);
  });

  it('rejects Windows file path in assetId', () => {
    const ref: CoverAssetRef = { assetId: 'C:\\images\\cover.png' };
    const errors = validateCoverAssetRef(ref);
    expect(errors.some((e) => e.message.includes('file path'))).toBe(true);
  });

  it('rejects base64 data in assetId', () => {
    const ref: CoverAssetRef = { assetId: 'data:image/png;base64,abc123' };
    const errors = validateCoverAssetRef(ref);
    expect(errors.some((e) => e.message.includes('base64'))).toBe(true);
  });

  it('rejects base64: prefix in assetId', () => {
    const ref: CoverAssetRef = { assetId: 'base64:abc123' };
    const errors = validateCoverAssetRef(ref);
    expect(errors.some((e) => e.message.includes('base64'))).toBe(true);
  });
});

// ---- Test 13: archivedAt soft delete contract ----

describe('A18-13: archivedAt soft delete contract', () => {
  it('ACTIVE location must have archivedAt=null', () => {
    const result = validateLocation(
      makeValidLocation({ archiveStatus: 'ACTIVE', archivedAt: '2026-01-01T00:00:00.000Z' }),
    );
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.field === 'archivedAt')).toBe(true);
  });

  it('ARCHIVED location must have archivedAt set', () => {
    const result = validateLocation(
      makeValidLocation({ archiveStatus: 'ARCHIVED', archivedAt: null }),
    );
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.field === 'archivedAt')).toBe(true);
  });

  it('ARCHIVED location with archivedAt timestamp is valid', () => {
    const result = validateLocation(
      makeValidLocation({ archiveStatus: 'ARCHIVED', archivedAt: '2026-06-01T00:00:00.000Z' }),
    );
    expect(result.valid).toBe(true);
  });
});

// ---- Test 14: LocationDeleteGuardResult structure ----

describe('A18-14: LocationDeleteGuardResult structure', () => {
  it('canDelete=true with empty references', () => {
    const result: LocationDeleteGuardResult = { canDelete: true, references: [] };
    expect(result.canDelete).toBe(true);
    expect(result.references.length).toBe(0);
  });

  it('canDelete=false with blocking references', () => {
    const ref: LocationDeleteGuardReference = {
      sourceType: 'Scene',
      sourceId: 'scene-001',
      description: 'Scene "Opening" is bound to this location',
    };
    const result: LocationDeleteGuardResult = { canDelete: false, references: [ref] };
    expect(result.canDelete).toBe(false);
    expect(result.references.length).toBe(1);
    expect(result.references[0]?.sourceType).toBe('Scene');
  });
});

// ---- Test 15: LocationDeleteGuardReference structure ----

describe('A18-15: LocationDeleteGuardReference structure', () => {
  it('contains sourceType, sourceId, description', () => {
    const ref: LocationDeleteGuardReference = {
      sourceType: 'Scene',
      sourceId: 'scene-001',
      description: 'Bound scene',
    };
    expect(ref.sourceType).toBe('Scene');
    expect(ref.sourceId).toBe('scene-001');
    expect(ref.description).toBe('Bound scene');
  });
});

// ---- Test 16: LocationContext structure ----

describe('A18-16: LocationContext structure', () => {
  it('contains locationId, projectId, boundSceneCount, hasActiveAssetReferences', () => {
    const ctx: LocationContext = {
      locationId: 'loc-001',
      projectId: 'proj-001',
      boundSceneCount: 3,
      hasActiveAssetReferences: true,
    };
    expect(ctx.locationId).toBe('loc-001');
    expect(ctx.projectId).toBe('proj-001');
    expect(ctx.boundSceneCount).toBe(3);
    expect(ctx.hasActiveAssetReferences).toBe(true);
  });
});

// ---- Test 17: CreateLocationInput validation ----

describe('A18-17: CreateLocationInput validation', () => {
  it('rejects missing projectId', () => {
    const result = validateCreateInput({ projectId: '', name: 'Test' });
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.field === 'projectId')).toBe(true);
  });

  it('rejects missing name', () => {
    const result = validateCreateInput({ projectId: 'proj-001', name: '' });
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.field === 'name')).toBe(true);
  });

  it('accepts minimal valid input', () => {
    const result = validateCreateInput({ projectId: 'proj-001', name: 'Grand Hall' });
    expect(result.valid).toBe(true);
  });

  it('accepts full valid input with all fields', () => {
    const result = validateCreateInput({
      projectId: 'proj-001',
      name: 'Grand Hall',
      type: 'INTERIOR',
      indoorOutdoor: 'INDOOR',
      description: 'A grand hall',
      dimensions: { width: 30, height: 12, depth: 50 },
      visualTraits: [{ category: 'lighting', value: 'warm' }],
      coverAssetRef: { assetId: 'asset-123' },
    });
    expect(result.valid).toBe(true);
  });
});

// ---- Test 18: UpdateLocationInput partial validation ----

describe('A18-18: UpdateLocationInput partial validation', () => {
  it('accepts empty update (no fields)', () => {
    const result = validateUpdateInput({});
    expect(result.valid).toBe(true);
  });

  it('rejects empty name when provided', () => {
    const result = validateUpdateInput({ name: '' });
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.field === 'name')).toBe(true);
  });

  it('accepts valid partial update', () => {
    const result = validateUpdateInput({ name: 'New Name', type: 'EXTERIOR' });
    expect(result.valid).toBe(true);
  });

  it('rejects invalid archiveStatus', () => {
    const result = validateUpdateInput({ archiveStatus: 'INVALID' as never });
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.field === 'archiveStatus')).toBe(true);
  });
});

// ---- Test 19: LocationArchiveStatus values ----

describe('A18-19: LocationArchiveStatus values', () => {
  it('has exactly ACTIVE and ARCHIVED', () => {
    expect(LOCATION_ARCHIVE_STATUSES).toEqual(['ACTIVE', 'ARCHIVED']);
  });
});

// ---- Test 20: LocationOperationType values ----

describe('A18-20: LocationOperationType values', () => {
  it('has all expected operation types', () => {
    expect(LOCATION_OPERATION_TYPES).toContain('CREATE_LOCATION');
    expect(LOCATION_OPERATION_TYPES).toContain('UPDATE_LOCATION');
    expect(LOCATION_OPERATION_TYPES).toContain('DELETE_LOCATION');
    expect(LOCATION_OPERATION_TYPES).toContain('ARCHIVE_LOCATION');
    expect(LOCATION_OPERATION_TYPES).toContain('RESTORE_LOCATION');
    expect(LOCATION_OPERATION_TYPES).toContain('REORDER_LOCATION');
  });
});

// ---- Test 21: Schema validator rejects NaN in dimensions ----

describe('A18-21: Validator rejects NaN in dimensions', () => {
  it('validateLocation rejects NaN in dimensions.width', () => {
    const loc = makeValidLocation({
      dimensions: { width: NaN, height: 10, depth: 20 },
    });
    const result = validateLocation(loc);
    expect(result.valid).toBe(false);
    expect(
      result.errors.some((e) => e.field === 'dimensions.width' && e.message.includes('finite')),
    ).toBe(true);
  });

  it('validateCreateInput rejects NaN in dimensions', () => {
    const result = validateCreateInput({
      projectId: 'proj-001',
      name: 'Test',
      dimensions: { width: 10, height: NaN, depth: 20 },
    });
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.field === 'dimensions.height')).toBe(true);
  });

  it('isFiniteNonNegative returns false for NaN', () => {
    expect(isFiniteNonNegative(NaN)).toBe(false);
  });
});

// ---- Test 22: Schema validator rejects Infinity in dimensions ----

describe('A18-22: Validator rejects Infinity in dimensions', () => {
  it('validateLocation rejects Infinity in dimensions.depth', () => {
    const loc = makeValidLocation({
      dimensions: { width: 10, height: 10, depth: Infinity },
    });
    const result = validateLocation(loc);
    expect(result.valid).toBe(false);
    expect(
      result.errors.some((e) => e.field === 'dimensions.depth' && e.message.includes('finite')),
    ).toBe(true);
  });

  it('validateCreateInput rejects -Infinity in dimensions', () => {
    const result = validateCreateInput({
      projectId: 'proj-001',
      name: 'Test',
      dimensions: { width: -Infinity, height: 10, depth: 20 },
    });
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.field === 'dimensions.width')).toBe(true);
  });

  it('isFiniteNonNegative returns false for Infinity', () => {
    expect(isFiniteNonNegative(Infinity)).toBe(false);
    expect(isFiniteNonNegative(-Infinity)).toBe(false);
  });

  it('isFiniteNonNegative returns true for valid numbers', () => {
    expect(isFiniteNonNegative(0)).toBe(true);
    expect(isFiniteNonNegative(42.5)).toBe(true);
    expect(isFiniteNonNegative(1000)).toBe(true);
  });
});
