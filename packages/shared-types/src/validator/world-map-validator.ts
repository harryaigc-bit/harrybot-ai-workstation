import type {
  WorldMapCoordSystem,
  WorldMapStatus,
  RegionType,
  SpatialAreaType,
  SpatialRelationDirection,
  MapUnit,
  TransportMode,
  Passability,
  MapImportSourceType,
  MapExportFormat,
  TerrainEditRegionType,
  TerrainSemanticType,
  WaterType,
  VegetationCategory,
  InfrastructureType,
  TerrainEditOperationType,
} from '../index';
import {
  WORLD_MAP_COORD_SYSTEMS,
  WORLD_MAP_STATUSES,
  REGION_TYPES,
  SPATIAL_AREA_TYPES,
  SPATIAL_RELATION_DIRECTIONS,
  MAP_UNITS,
  TRANSPORT_MODES,
  PASSABILITIES,
  MAP_IMPORT_SOURCE_TYPES,
  MAP_EXPORT_FORMATS,
  TERRAIN_EDIT_REGION_TYPES,
  TERRAIN_SEMANTIC_TYPES,
  WATER_TYPES,
  VEGETATION_CATEGORIES,
  INFRASTRUCTURE_TYPES,
  TERRAIN_EDIT_OPERATION_TYPES,
} from '../index';
export interface WorldMapValidationError {
  readonly field: string;
  readonly message: string;
  readonly value?: unknown;
}
export interface WorldMapValidationResult {
  readonly valid: boolean;
  readonly errors: readonly WorldMapValidationError[];
}
function valid(): WorldMapValidationResult {
  return { valid: true, errors: [] };
}
function invalid(errors: WorldMapValidationError[]): WorldMapValidationResult {
  return { valid: false, errors };
}
function error(field: string, message: string, value?: unknown): WorldMapValidationError {
  return { field, message, value };
}
export function validateExtent(extent: unknown): WorldMapValidationResult {
  if (extent === null || extent === undefined) return valid();
  if (typeof extent !== 'object' || Array.isArray(extent)) {
    return invalid([error('extent', 'Extent must be an object', extent)]);
  }
  const e = extent as Record<string, unknown>;
  const errors: WorldMapValidationError[] = [];
  if (typeof e['minX'] !== 'number' || !isFinite(e['minX'])) {
    errors.push(error('extent.minX', 'minX must be a finite number', e['minX']));
  }
  if (typeof e['minY'] !== 'number' || !isFinite(e['minY'])) {
    errors.push(error('extent.minY', 'minY must be a finite number', e['minY']));
  }
  if (typeof e['maxX'] !== 'number' || !isFinite(e['maxX'])) {
    errors.push(error('extent.maxX', 'maxX must be a finite number', e['maxX']));
  }
  if (typeof e['maxY'] !== 'number' || !isFinite(e['maxY'])) {
    errors.push(error('extent.maxY', 'maxY must be a finite number', e['maxY']));
  }
  if (
    errors.length === 0 &&
    typeof e['minX'] === 'number' &&
    typeof e['maxX'] === 'number' &&
    e['minX'] > e['maxX']
  ) {
    errors.push(error('extent.minX', 'minX must be <= maxX', e['minX']));
  }
  if (
    errors.length === 0 &&
    typeof e['minY'] === 'number' &&
    typeof e['maxY'] === 'number' &&
    e['minY'] > e['maxY']
  ) {
    errors.push(error('extent.minY', 'minY must be <= maxY', e['minY']));
  }
  return errors.length > 0 ? invalid(errors) : valid();
}
export function validateCalibrationInput(input: unknown): WorldMapValidationResult {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return invalid([error('input', 'CalibrationInput must be an object', input)]);
  }
  const i = input as Record<string, unknown>;
  const errors: WorldMapValidationError[] = [];
  if (typeof i['pointA'] !== 'object' || i['pointA'] === null || Array.isArray(i['pointA'])) {
    errors.push(error('pointA', 'pointA is required and must be an object', i['pointA']));
  } else {
    const pa = i['pointA'] as Record<string, unknown>;
    if (typeof pa['x'] !== 'number' || !isFinite(pa['x'])) {
      errors.push(error('pointA.x', 'pointA.x must be a finite number', pa['x']));
    }
    if (typeof pa['y'] !== 'number' || !isFinite(pa['y'])) {
      errors.push(error('pointA.y', 'pointA.y must be a finite number', pa['y']));
    }
  }
  if (typeof i['pointB'] !== 'object' || i['pointB'] === null || Array.isArray(i['pointB'])) {
    errors.push(error('pointB', 'pointB is required and must be an object', i['pointB']));
  } else {
    const pb = i['pointB'] as Record<string, unknown>;
    if (typeof pb['x'] !== 'number' || !isFinite(pb['x'])) {
      errors.push(error('pointB.x', 'pointB.x must be a finite number', pb['x']));
    }
    if (typeof pb['y'] !== 'number' || !isFinite(pb['y'])) {
      errors.push(error('pointB.y', 'pointB.y must be a finite number', pb['y']));
    }
  }
  if (typeof i['actualDistance'] !== 'number' || !isFinite(i['actualDistance'])) {
    errors.push(
      error('actualDistance', 'actualDistance must be a finite number', i['actualDistance']),
    );
  } else if (i['actualDistance'] <= 0) {
    errors.push(
      error('actualDistance', 'actualDistance must be positive (> 0)', i['actualDistance']),
    );
  }
  if (typeof i['unit'] !== 'string') {
    errors.push(error('unit', 'unit is required and must be a string', i['unit']));
  } else if (!isValidMapUnit(i['unit'])) {
    errors.push(error('unit', `Invalid MapUnit: ${i['unit']}`, i['unit']));
  }
  if (i['label'] !== undefined && i['label'] !== null && typeof i['label'] !== 'string') {
    errors.push(error('label', 'label must be a string or null', i['label']));
  }
  if (
    errors.length === 0 &&
    typeof i['pointA'] === 'object' &&
    i['pointA'] !== null &&
    typeof i['pointB'] === 'object' &&
    i['pointB'] !== null
  ) {
    const pa = i['pointA'] as Record<string, unknown>;
    const pb = i['pointB'] as Record<string, unknown>;
    const dx = (pb['x'] as number) - (pa['x'] as number);
    const dy = (pb['y'] as number) - (pa['y'] as number);
    const dist2d = Math.sqrt(dx * dx + dy * dy);
    if (dist2d === 0) {
      errors.push(
        error(
          'pointB',
          'pointA and pointB must be distinct (2D distance must be > 0)',
          i['pointB'],
        ),
      );
    }
  }
  return errors.length > 0 ? invalid(errors) : valid();
}
export function isValidCoordSystem(value: string): value is WorldMapCoordSystem {
  return (WORLD_MAP_COORD_SYSTEMS as readonly string[]).includes(value);
}
export function isValidWorldMapStatus(value: string): value is WorldMapStatus {
  return (WORLD_MAP_STATUSES as readonly string[]).includes(value);
}
export function isValidRegionType(value: string): value is RegionType {
  return (REGION_TYPES as readonly string[]).includes(value);
}
export function isValidSpatialAreaType(value: string): value is SpatialAreaType {
  return (SPATIAL_AREA_TYPES as readonly string[]).includes(value);
}
export function isValidSpatialRelationDirection(value: string): value is SpatialRelationDirection {
  return (SPATIAL_RELATION_DIRECTIONS as readonly string[]).includes(value);
}
export function validateSpatialPositionForArea(pos: unknown): WorldMapValidationResult {
  if (pos === null || pos === undefined) return valid();
  if (typeof pos !== 'object' || Array.isArray(pos)) {
    return invalid([error('position', 'Position must be an object', pos)]);
  }
  const p = pos as Record<string, unknown>;
  const errors: WorldMapValidationError[] = [];
  if (typeof p['x'] !== 'number' || !isFinite(p['x'])) {
    errors.push(error('position.x', 'x must be a finite number', p['x']));
  }
  if (typeof p['y'] !== 'number' || !isFinite(p['y'])) {
    errors.push(error('position.y', 'y must be a finite number', p['y']));
  }
  return errors.length > 0 ? invalid(errors) : valid();
}
export function validateWorldMapCreateInput(input: unknown): WorldMapValidationResult {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return invalid([error('input', 'Input must be an object')]);
  }
  const i = input as Record<string, unknown>;
  const errors: WorldMapValidationError[] = [];
  if (typeof i['projectId'] !== 'string' || i['projectId'].trim() === '') {
    errors.push(
      error('projectId', 'projectId is required and must be a non-empty string', i['projectId']),
    );
  }
  if (typeof i['name'] !== 'string' || i['name'].trim() === '') {
    errors.push(error('name', 'name is required and must be a non-empty string', i['name']));
  }
  if (i['coordSystem'] !== undefined && typeof i['coordSystem'] === 'string') {
    if (!isValidCoordSystem(i['coordSystem'])) {
      errors.push(
        error('coordSystem', `Invalid coordinate system: ${i['coordSystem']}`, i['coordSystem']),
      );
    }
  }
  if (i['status'] !== undefined && typeof i['status'] === 'string') {
    if (!isValidWorldMapStatus(i['status'])) {
      errors.push(error('status', `Invalid status: ${i['status']}`, i['status']));
    }
  }
  if (i['extent'] !== undefined) {
    const extentResult = validateExtent(i['extent']);
    for (const e of extentResult.errors) {
      errors.push(e);
    }
  }
  if (i['scale'] !== undefined && i['scale'] !== null) {
    const scaleResult = validateMapScale(i['scale']);
    for (const e of scaleResult.errors) {
      errors.push(e);
    }
  }
  if (i['sortOrder'] !== undefined) {
    if (typeof i['sortOrder'] !== 'number' || !isFinite(i['sortOrder']) || i['sortOrder'] < 0) {
      errors.push(error('sortOrder', 'sortOrder must be a non-negative number', i['sortOrder']));
    }
  }
  return errors.length > 0 ? invalid(errors) : valid();
}
export function validateWorldMapUpdateInput(input: unknown): WorldMapValidationResult {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return invalid([error('input', 'Input must be an object')]);
  }
  const i = input as Record<string, unknown>;
  const errors: WorldMapValidationError[] = [];
  if (i['coordSystem'] !== undefined && typeof i['coordSystem'] === 'string') {
    if (!isValidCoordSystem(i['coordSystem'])) {
      errors.push(
        error('coordSystem', `Invalid coordinate system: ${i['coordSystem']}`, i['coordSystem']),
      );
    }
  }
  if (i['status'] !== undefined && typeof i['status'] === 'string') {
    if (!isValidWorldMapStatus(i['status'])) {
      errors.push(error('status', `Invalid status: ${i['status']}`, i['status']));
    }
  }
  if (i['extent'] !== undefined) {
    const extentResult = validateExtent(i['extent']);
    for (const e of extentResult.errors) {
      errors.push(e);
    }
  }
  if (i['scale'] !== undefined && i['scale'] !== null) {
    const scaleResult = validateMapScale(i['scale']);
    for (const e of scaleResult.errors) {
      errors.push(e);
    }
  }
  if (i['sortOrder'] !== undefined) {
    if (typeof i['sortOrder'] !== 'number' || !isFinite(i['sortOrder']) || i['sortOrder'] < 0) {
      errors.push(error('sortOrder', 'sortOrder must be a non-negative number', i['sortOrder']));
    }
  }
  return errors.length > 0 ? invalid(errors) : valid();
}
export function validateRegionCreateInput(input: unknown): WorldMapValidationResult {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return invalid([error('input', 'Input must be an object')]);
  }
  const i = input as Record<string, unknown>;
  const errors: WorldMapValidationError[] = [];
  if (typeof i['projectId'] !== 'string' || i['projectId'].trim() === '') {
    errors.push(
      error('projectId', 'projectId is required and must be a non-empty string', i['projectId']),
    );
  }
  if (typeof i['worldMapId'] !== 'string' || i['worldMapId'].trim() === '') {
    errors.push(
      error('worldMapId', 'worldMapId is required and must be a non-empty string', i['worldMapId']),
    );
  }
  if (typeof i['name'] !== 'string' || i['name'].trim() === '') {
    errors.push(error('name', 'name is required and must be a non-empty string', i['name']));
  }
  if (i['type'] !== undefined && typeof i['type'] === 'string') {
    if (!isValidRegionType(i['type'])) {
      errors.push(error('type', `Invalid region type: ${i['type']}`, i['type']));
    }
  }
  if (i['extent'] !== undefined) {
    const extentResult = validateExtent(i['extent']);
    for (const e of extentResult.errors) {
      errors.push(e);
    }
  }
  if (i['sortOrder'] !== undefined) {
    if (typeof i['sortOrder'] !== 'number' || !isFinite(i['sortOrder']) || i['sortOrder'] < 0) {
      errors.push(error('sortOrder', 'sortOrder must be a non-negative number', i['sortOrder']));
    }
  }
  return errors.length > 0 ? invalid(errors) : valid();
}
export function validateRegionUpdateInput(input: unknown): WorldMapValidationResult {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return invalid([error('input', 'Input must be an object')]);
  }
  const i = input as Record<string, unknown>;
  const errors: WorldMapValidationError[] = [];
  if (i['type'] !== undefined && typeof i['type'] === 'string') {
    if (!isValidRegionType(i['type'])) {
      errors.push(error('type', `Invalid region type: ${i['type']}`, i['type']));
    }
  }
  if (i['extent'] !== undefined) {
    const extentResult = validateExtent(i['extent']);
    for (const e of extentResult.errors) {
      errors.push(e);
    }
  }
  if (i['sortOrder'] !== undefined) {
    if (typeof i['sortOrder'] !== 'number' || !isFinite(i['sortOrder']) || i['sortOrder'] < 0) {
      errors.push(error('sortOrder', 'sortOrder must be a non-negative number', i['sortOrder']));
    }
  }
  return errors.length > 0 ? invalid(errors) : valid();
}
export function validateSpatialAreaCreateInput(input: unknown): WorldMapValidationResult {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return invalid([error('input', 'Input must be an object')]);
  }
  const i = input as Record<string, unknown>;
  const errors: WorldMapValidationError[] = [];
  if (typeof i['projectId'] !== 'string' || i['projectId'].trim() === '') {
    errors.push(
      error('projectId', 'projectId is required and must be a non-empty string', i['projectId']),
    );
  }
  if (typeof i['regionId'] !== 'string' || i['regionId'].trim() === '') {
    errors.push(
      error('regionId', 'regionId is required and must be a non-empty string', i['regionId']),
    );
  }
  if (typeof i['worldMapId'] !== 'string' || i['worldMapId'].trim() === '') {
    errors.push(
      error('worldMapId', 'worldMapId is required and must be a non-empty string', i['worldMapId']),
    );
  }
  if (typeof i['name'] !== 'string' || i['name'].trim() === '') {
    errors.push(error('name', 'name is required and must be a non-empty string', i['name']));
  }
  if (i['type'] !== undefined && typeof i['type'] === 'string') {
    if (!isValidSpatialAreaType(i['type'])) {
      errors.push(error('type', `Invalid spatial area type: ${i['type']}`, i['type']));
    }
  }
  if (i['position'] !== undefined) {
    const posResult = validateSpatialPositionForArea(i['position']);
    for (const e of posResult.errors) {
      errors.push(e);
    }
  }
  if (i['extent'] !== undefined) {
    const extentResult = validateExtent(i['extent']);
    for (const e of extentResult.errors) {
      errors.push(e);
    }
  }
  if (i['sortOrder'] !== undefined) {
    if (typeof i['sortOrder'] !== 'number' || !isFinite(i['sortOrder']) || i['sortOrder'] < 0) {
      errors.push(error('sortOrder', 'sortOrder must be a non-negative number', i['sortOrder']));
    }
  }
  return errors.length > 0 ? invalid(errors) : valid();
}
export function validateSpatialAreaUpdateInput(input: unknown): WorldMapValidationResult {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return invalid([error('input', 'Input must be an object')]);
  }
  const i = input as Record<string, unknown>;
  const errors: WorldMapValidationError[] = [];
  if (i['type'] !== undefined && typeof i['type'] === 'string') {
    if (!isValidSpatialAreaType(i['type'])) {
      errors.push(error('type', `Invalid spatial area type: ${i['type']}`, i['type']));
    }
  }
  if (i['position'] !== undefined) {
    const posResult = validateSpatialPositionForArea(i['position']);
    for (const e of posResult.errors) {
      errors.push(e);
    }
  }
  if (i['extent'] !== undefined) {
    const extentResult = validateExtent(i['extent']);
    for (const e of extentResult.errors) {
      errors.push(e);
    }
  }
  if (i['sortOrder'] !== undefined) {
    if (typeof i['sortOrder'] !== 'number' || !isFinite(i['sortOrder']) || i['sortOrder'] < 0) {
      errors.push(error('sortOrder', 'sortOrder must be a non-negative number', i['sortOrder']));
    }
  }
  return errors.length > 0 ? invalid(errors) : valid();
}
export function validateSpatialRelationCreateInput(input: unknown): WorldMapValidationResult {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return invalid([error('input', 'Input must be an object')]);
  }
  const i = input as Record<string, unknown>;
  const errors: WorldMapValidationError[] = [];
  if (typeof i['projectId'] !== 'string' || i['projectId'].trim() === '') {
    errors.push(
      error('projectId', 'projectId is required and must be a non-empty string', i['projectId']),
    );
  }
  if (typeof i['worldMapId'] !== 'string' || i['worldMapId'].trim() === '') {
    errors.push(
      error('worldMapId', 'worldMapId is required and must be a non-empty string', i['worldMapId']),
    );
  }
  if (typeof i['sourceAreaId'] !== 'string' || i['sourceAreaId'].trim() === '') {
    errors.push(
      error(
        'sourceAreaId',
        'sourceAreaId is required and must be a non-empty string',
        i['sourceAreaId'],
      ),
    );
  }
  if (typeof i['targetAreaId'] !== 'string' || i['targetAreaId'].trim() === '') {
    errors.push(
      error(
        'targetAreaId',
        'targetAreaId is required and must be a non-empty string',
        i['targetAreaId'],
      ),
    );
  }
  if (
    typeof i['sourceAreaId'] === 'string' &&
    typeof i['targetAreaId'] === 'string' &&
    i['sourceAreaId'] === i['targetAreaId']
  ) {
    errors.push(
      error('sourceAreaId', 'sourceAreaId and targetAreaId must be different', i['sourceAreaId']),
    );
  }
  if (typeof i['direction'] !== 'string') {
    errors.push(error('direction', 'direction is required and must be a string', i['direction']));
  } else if (!isValidSpatialRelationDirection(i['direction'])) {
    errors.push(error('direction', `Invalid direction: ${i['direction']}`, i['direction']));
  }
  if (i['distance'] !== undefined && i['distance'] !== null) {
    if (typeof i['distance'] !== 'number' || !isFinite(i['distance']) || i['distance'] < 0) {
      errors.push(error('distance', 'distance must be a non-negative number', i['distance']));
    }
  }
  if (i['sortOrder'] !== undefined) {
    if (typeof i['sortOrder'] !== 'number' || !isFinite(i['sortOrder']) || i['sortOrder'] < 0) {
      errors.push(error('sortOrder', 'sortOrder must be a non-negative number', i['sortOrder']));
    }
  }
  return errors.length > 0 ? invalid(errors) : valid();
}
export function validateSpatialRelationUpdateInput(input: unknown): WorldMapValidationResult {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return invalid([error('input', 'Input must be an object')]);
  }
  const i = input as Record<string, unknown>;
  const errors: WorldMapValidationError[] = [];
  if (i['direction'] !== undefined && typeof i['direction'] === 'string') {
    if (!isValidSpatialRelationDirection(i['direction'])) {
      errors.push(error('direction', `Invalid direction: ${i['direction']}`, i['direction']));
    }
  }
  if (i['distance'] !== undefined && i['distance'] !== null) {
    if (typeof i['distance'] !== 'number' || !isFinite(i['distance']) || i['distance'] < 0) {
      errors.push(error('distance', 'distance must be a non-negative number', i['distance']));
    }
  }
  if (i['sortOrder'] !== undefined) {
    if (typeof i['sortOrder'] !== 'number' || !isFinite(i['sortOrder']) || i['sortOrder'] < 0) {
      errors.push(error('sortOrder', 'sortOrder must be a non-negative number', i['sortOrder']));
    }
  }
  return errors.length > 0 ? invalid(errors) : valid();
}
export function isValidMapUnit(value: string): value is MapUnit {
  return (MAP_UNITS as readonly string[]).includes(value);
}
export function validateMapScale(scale: unknown): WorldMapValidationResult {
  if (typeof scale !== 'object' || scale === null || Array.isArray(scale)) {
    return invalid([error('scale', 'MapScale must be an object', scale)]);
  }
  const s = scale as Record<string, unknown>;
  const errors: WorldMapValidationError[] = [];
  if (typeof s['metersPerUnit'] !== 'number' || !isFinite(s['metersPerUnit'])) {
    errors.push(
      error('metersPerUnit', 'metersPerUnit must be a finite number', s['metersPerUnit']),
    );
  } else if (s['metersPerUnit'] <= 0) {
    errors.push(
      error('metersPerUnit', 'metersPerUnit must be a positive number (> 0)', s['metersPerUnit']),
    );
  }
  if (typeof s['unit'] !== 'string') {
    errors.push(error('unit', 'unit is required and must be a string', s['unit']));
  } else if (!isValidMapUnit(s['unit'])) {
    errors.push(error('unit', `Invalid MapUnit: ${s['unit']}`, s['unit']));
  }
  if (s['label'] !== undefined && s['label'] !== null && typeof s['label'] !== 'string') {
    errors.push(error('label', 'label must be a string or null', s['label']));
  }
  return errors.length > 0 ? invalid(errors) : valid();
}
export function isValidTransportMode(value: string): value is TransportMode {
  return (TRANSPORT_MODES as readonly string[]).includes(value);
}
export function isValidPassability(value: string): value is Passability {
  return (PASSABILITIES as readonly string[]).includes(value);
}
export function isValidMapImportSourceType(value: string): value is MapImportSourceType {
  return (MAP_IMPORT_SOURCE_TYPES as readonly string[]).includes(value);
}
export function validateMapImportSource(source: unknown): WorldMapValidationResult {
  if (typeof source !== 'object' || source === null || Array.isArray(source)) {
    return invalid([error('source', 'MapImportSource must be an object', source)]);
  }
  const s = source as Record<string, unknown>;
  const errors: WorldMapValidationError[] = [];
  if (typeof s['sourceType'] !== 'string') {
    errors.push(
      error('sourceType', 'sourceType is required and must be a string', s['sourceType']),
    );
  } else if (!isValidMapImportSourceType(s['sourceType'])) {
    errors.push(
      error('sourceType', `Invalid MapImportSourceType: ${s['sourceType']}`, s['sourceType']),
    );
  }
  if (s['format'] !== undefined && s['format'] !== null && typeof s['format'] !== 'string') {
    errors.push(error('format', 'format must be a string or null', s['format']));
  }
  if (s['label'] !== undefined && s['label'] !== null && typeof s['label'] !== 'string') {
    errors.push(error('label', 'label must be a string or null', s['label']));
  }
  return errors.length > 0 ? invalid(errors) : valid();
}
export function isValidMapExportFormat(value: string): value is MapExportFormat {
  return (MAP_EXPORT_FORMATS as readonly string[]).includes(value);
}
export function validateMapExportManifest(manifest: unknown): WorldMapValidationResult {
  if (typeof manifest !== 'object' || manifest === null || Array.isArray(manifest)) {
    return invalid([error('manifest', 'MapExportManifest must be an object', manifest)]);
  }
  const m = manifest as Record<string, unknown>;
  const errors: WorldMapValidationError[] = [];
  if (typeof m['schemaVersion'] !== 'string' || m['schemaVersion'].trim() === '') {
    errors.push(
      error(
        'schemaVersion',
        'schemaVersion is required and must be a non-empty string',
        m['schemaVersion'],
      ),
    );
  }
  if (typeof m['worldMapId'] !== 'string' || m['worldMapId'].trim() === '') {
    errors.push(
      error('worldMapId', 'worldMapId is required and must be a non-empty string', m['worldMapId']),
    );
  }
  if (typeof m['exportedAt'] !== 'string' || m['exportedAt'].trim() === '') {
    errors.push(
      error('exportedAt', 'exportedAt is required and must be a non-empty string', m['exportedAt']),
    );
  }
  if (typeof m['format'] !== 'string') {
    errors.push(error('format', 'format is required and must be a string', m['format']));
  } else if (!isValidMapExportFormat(m['format'])) {
    errors.push(error('format', `Invalid MapExportFormat: ${m['format']}`, m['format']));
  }
  if (m['metadata'] !== undefined && m['metadata'] !== null && typeof m['metadata'] !== 'string') {
    errors.push(error('metadata', 'metadata must be a string or null', m['metadata']));
  }
  return errors.length > 0 ? invalid(errors) : valid();
}
export function isValidTerrainEditRegionType(value: string): value is TerrainEditRegionType {
  return (TERRAIN_EDIT_REGION_TYPES as readonly string[]).includes(value);
}
export function isValidTerrainSemanticType(value: string): value is TerrainSemanticType {
  return (TERRAIN_SEMANTIC_TYPES as readonly string[]).includes(value);
}
export function isValidWaterType(value: string): value is WaterType {
  return (WATER_TYPES as readonly string[]).includes(value);
}
export function isValidVegetationCategory(value: string): value is VegetationCategory {
  return (VEGETATION_CATEGORIES as readonly string[]).includes(value);
}
export function isValidInfrastructureType(value: string): value is InfrastructureType {
  return (INFRASTRUCTURE_TYPES as readonly string[]).includes(value);
}
export function isValidTerrainEditOperationType(value: string): value is TerrainEditOperationType {
  return (TERRAIN_EDIT_OPERATION_TYPES as readonly string[]).includes(value);
}
export function validateElevationMapping(mapping: unknown): WorldMapValidationResult {
  if (typeof mapping !== 'object' || mapping === null || Array.isArray(mapping)) {
    return invalid([error('elevationMapping', 'ElevationMapping must be an object', mapping)]);
  }
  const m = mapping as Record<string, unknown>;
  const errors: WorldMapValidationError[] = [];
  if (typeof m['minElevationMeters'] !== 'number' || !isFinite(m['minElevationMeters'])) {
    errors.push(
      error(
        'minElevationMeters',
        'minElevationMeters must be a finite number',
        m['minElevationMeters'],
      ),
    );
  }
  if (typeof m['maxElevationMeters'] !== 'number' || !isFinite(m['maxElevationMeters'])) {
    errors.push(
      error(
        'maxElevationMeters',
        'maxElevationMeters must be a finite number',
        m['maxElevationMeters'],
      ),
    );
  } else if (
    typeof m['minElevationMeters'] === 'number' &&
    isFinite(m['minElevationMeters']) &&
    m['maxElevationMeters'] <= m['minElevationMeters']
  ) {
    errors.push(
      error(
        'maxElevationMeters',
        'maxElevationMeters must be greater than minElevationMeters',
        m['maxElevationMeters'],
      ),
    );
  }
  if (typeof m['heightmapMinValue'] !== 'number' || !isFinite(m['heightmapMinValue'])) {
    errors.push(
      error(
        'heightmapMinValue',
        'heightmapMinValue must be a finite number',
        m['heightmapMinValue'],
      ),
    );
  }
  if (typeof m['heightmapMaxValue'] !== 'number' || !isFinite(m['heightmapMaxValue'])) {
    errors.push(
      error(
        'heightmapMaxValue',
        'heightmapMaxValue must be a finite number',
        m['heightmapMaxValue'],
      ),
    );
  } else if (
    typeof m['heightmapMinValue'] === 'number' &&
    isFinite(m['heightmapMinValue']) &&
    m['heightmapMaxValue'] <= m['heightmapMinValue']
  ) {
    errors.push(
      error(
        'heightmapMaxValue',
        'heightmapMaxValue must be greater than heightmapMinValue',
        m['heightmapMaxValue'],
      ),
    );
  }
  return errors.length > 0 ? invalid(errors) : valid();
}
export function validateTerrainEditRegionExtent(extent: unknown): WorldMapValidationResult {
  if (typeof extent !== 'object' || extent === null || Array.isArray(extent)) {
    return invalid([error('extent', 'TerrainEditRegionExtent must be an object', extent)]);
  }
  const e = extent as Record<string, unknown>;
  const errors: WorldMapValidationError[] = [];
  for (const field of ['minX', 'minY', 'maxX', 'maxY'] as const) {
    if (typeof e[field] !== 'number' || !isFinite(e[field])) {
      errors.push(error(field, `${field} must be a finite number`, e[field]));
    }
  }
  if (
    errors.length === 0 &&
    typeof e['minX'] === 'number' &&
    typeof e['maxX'] === 'number' &&
    e['minX'] > e['maxX']
  ) {
    errors.push(error('minX', 'minX must be <= maxX', e['minX']));
  }
  if (
    errors.length === 0 &&
    typeof e['minY'] === 'number' &&
    typeof e['maxY'] === 'number' &&
    e['minY'] > e['maxY']
  ) {
    errors.push(error('minY', 'minY must be <= maxY', e['minY']));
  }
  return errors.length > 0 ? invalid(errors) : valid();
}
export function validateCreateTerrainEditRegionInput(input: unknown): WorldMapValidationResult {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return invalid([error('input', 'Input must be an object', input)]);
  }
  const i = input as Record<string, unknown>;
  const errors: WorldMapValidationError[] = [];
  if (typeof i['projectId'] !== 'string' || i['projectId'].trim() === '') {
    errors.push(
      error('projectId', 'projectId is required and must be a non-empty string', i['projectId']),
    );
  }
  if (typeof i['terrainId'] !== 'string' || i['terrainId'].trim() === '') {
    errors.push(
      error('terrainId', 'terrainId is required and must be a non-empty string', i['terrainId']),
    );
  }
  if (typeof i['name'] !== 'string' || i['name'].trim() === '') {
    errors.push(error('name', 'name is required and must be a non-empty string', i['name']));
  }
  if (
    i['type'] !== undefined &&
    typeof i['type'] === 'string' &&
    !isValidTerrainEditRegionType(i['type'])
  ) {
    errors.push(error('type', `Invalid TerrainEditRegionType: ${i['type']}`, i['type']));
  }
  if (i['extent'] !== undefined && i['extent'] !== null) {
    const extentResult = validateTerrainEditRegionExtent(i['extent']);
    if (!extentResult.valid) {
      errors.push(...extentResult.errors.map((e) => ({ ...e, field: `extent.${e.field}` })));
    }
  }
  if (i['sortOrder'] !== undefined) {
    if (typeof i['sortOrder'] !== 'number' || !isFinite(i['sortOrder']) || i['sortOrder'] < 0) {
      errors.push(error('sortOrder', 'sortOrder must be a non-negative number', i['sortOrder']));
    }
  }
  return errors.length > 0 ? invalid(errors) : valid();
}
export function validateCreateTerrainEditOperationInput(input: unknown): WorldMapValidationResult {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return invalid([error('input', 'Input must be an object', input)]);
  }
  const i = input as Record<string, unknown>;
  const errors: WorldMapValidationError[] = [];
  if (typeof i['projectId'] !== 'string' || i['projectId'].trim() === '') {
    errors.push(
      error('projectId', 'projectId is required and must be a non-empty string', i['projectId']),
    );
  }
  if (typeof i['terrainId'] !== 'string' || i['terrainId'].trim() === '') {
    errors.push(
      error('terrainId', 'terrainId is required and must be a non-empty string', i['terrainId']),
    );
  }
  if (
    typeof i['operationType'] !== 'string' ||
    !isValidTerrainEditOperationType(i['operationType'])
  ) {
    errors.push(
      error(
        'operationType',
        `Invalid TerrainEditOperationType: ${i['operationType']}`,
        i['operationType'],
      ),
    );
  }
  if (typeof i['parametersJson'] !== 'string') {
    errors.push(
      error(
        'parametersJson',
        'parametersJson is required and must be a string',
        i['parametersJson'],
      ),
    );
  } else {
    try {
      JSON.parse(i['parametersJson']);
    } catch {
      errors.push(
        error('parametersJson', 'parametersJson must be valid JSON', i['parametersJson']),
      );
    }
  }
  if (i['sortOrder'] !== undefined) {
    if (typeof i['sortOrder'] !== 'number' || !isFinite(i['sortOrder']) || i['sortOrder'] < 0) {
      errors.push(error('sortOrder', 'sortOrder must be a non-negative number', i['sortOrder']));
    }
  }
  return errors.length > 0 ? invalid(errors) : valid();
}
export function validateCreateTerrainRegionSemanticsInput(
  input: unknown,
): WorldMapValidationResult {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return invalid([error('input', 'Input must be an object', input)]);
  }
  const i = input as Record<string, unknown>;
  const errors: WorldMapValidationError[] = [];
  if (typeof i['projectId'] !== 'string' || i['projectId'].trim() === '') {
    errors.push(
      error('projectId', 'projectId is required and must be a non-empty string', i['projectId']),
    );
  }
  if (typeof i['terrainId'] !== 'string' || i['terrainId'].trim() === '') {
    errors.push(
      error('terrainId', 'terrainId is required and must be a non-empty string', i['terrainId']),
    );
  }
  if (typeof i['regionId'] !== 'string' || i['regionId'].trim() === '') {
    errors.push(
      error('regionId', 'regionId is required and must be a non-empty string', i['regionId']),
    );
  }
  if (
    i['waterType'] !== undefined &&
    i['waterType'] !== null &&
    typeof i['waterType'] === 'string' &&
    !isValidWaterType(i['waterType'])
  ) {
    errors.push(error('waterType', `Invalid WaterType: ${i['waterType']}`, i['waterType']));
  }
  if (
    i['vegetationCategory'] !== undefined &&
    i['vegetationCategory'] !== null &&
    typeof i['vegetationCategory'] === 'string' &&
    !isValidVegetationCategory(i['vegetationCategory'])
  ) {
    errors.push(
      error(
        'vegetationCategory',
        `Invalid VegetationCategory: ${i['vegetationCategory']}`,
        i['vegetationCategory'],
      ),
    );
  }
  if (
    i['infrastructureType'] !== undefined &&
    i['infrastructureType'] !== null &&
    typeof i['infrastructureType'] === 'string' &&
    !isValidInfrastructureType(i['infrastructureType'])
  ) {
    errors.push(
      error(
        'infrastructureType',
        `Invalid InfrastructureType: ${i['infrastructureType']}`,
        i['infrastructureType'],
      ),
    );
  }
  if (
    i['passability'] !== undefined &&
    i['passability'] !== null &&
    typeof i['passability'] === 'string' &&
    !isValidPassability(i['passability'])
  ) {
    errors.push(error('passability', `Invalid Passability: ${i['passability']}`, i['passability']));
  }
  if (
    i['semanticType'] !== undefined &&
    i['semanticType'] !== null &&
    typeof i['semanticType'] === 'string' &&
    !isValidTerrainSemanticType(i['semanticType'])
  ) {
    errors.push(
      error('semanticType', `Invalid TerrainSemanticType: ${i['semanticType']}`, i['semanticType']),
    );
  }
  if (i['vegetationDensity'] !== undefined && i['vegetationDensity'] !== null) {
    if (
      typeof i['vegetationDensity'] !== 'number' ||
      !isFinite(i['vegetationDensity']) ||
      i['vegetationDensity'] < 0 ||
      i['vegetationDensity'] > 1
    ) {
      errors.push(
        error(
          'vegetationDensity',
          'vegetationDensity must be a number between 0 and 1',
          i['vegetationDensity'],
        ),
      );
    }
  }
  if (i['waterSurfaceElevationMeters'] !== undefined && i['waterSurfaceElevationMeters'] !== null) {
    if (
      typeof i['waterSurfaceElevationMeters'] !== 'number' ||
      !isFinite(i['waterSurfaceElevationMeters'])
    ) {
      errors.push(
        error(
          'waterSurfaceElevationMeters',
          'waterSurfaceElevationMeters must be a finite number',
          i['waterSurfaceElevationMeters'],
        ),
      );
    }
  }
  return errors.length > 0 ? invalid(errors) : valid();
}
