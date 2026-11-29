/**
 * Route Validator — M08-B11
 *
 * Pure input validation for Route / Waypoint contracts. Follows the
 * world-map-validator pattern: pure functions, no external deps, no DB.
 *
 * Coordinate contract: SpatialPosition is meters, LOGICAL_2D; x/y required and
 * finite, z optional and finite. Extent containment is a service concern
 * (needs the WorldMap) — this module only validates shape and finiteness.
 */

import { ROUTE_TYPES } from '../route';
import { TRANSPORT_MODES } from '../index';
import type { WorldMapValidationError, WorldMapValidationResult } from './world-map-validator';

/** Minimum number of waypoints a route needs (a path has two ends). */
export const ROUTE_MIN_WAYPOINTS = 2;

/** Upper bound on waypoints per route (resource guard; AUTO output is far below). */
export const ROUTE_MAX_WAYPOINTS = 5000;

function err(field: string, message: string, value?: unknown): WorldMapValidationError {
  return { field, message, value };
}

function result(errors: WorldMapValidationError[]): WorldMapValidationResult {
  return { valid: errors.length === 0, errors };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/** True when `value` is a valid route type. */
export function isValidRouteType(value: unknown): boolean {
  return typeof value === 'string' && (ROUTE_TYPES as readonly string[]).includes(value);
}

/** Validate a SpatialPosition used as a route point (x/y required, z optional). */
export function validateRoutePosition(
  position: unknown,
  field = 'position',
): WorldMapValidationResult {
  if (!isRecord(position)) {
    return result([err(field, 'Position must be an object with x and y', position)]);
  }
  const errors: WorldMapValidationError[] = [];
  if (!isFiniteNumber(position['x'])) {
    errors.push(err(`${field}.x`, 'x must be a finite number', position['x']));
  }
  if (!isFiniteNumber(position['y'])) {
    errors.push(err(`${field}.y`, 'y must be a finite number', position['y']));
  }
  if (position['z'] !== undefined && !isFiniteNumber(position['z'])) {
    errors.push(err(`${field}.z`, 'z must be a finite number when provided', position['z']));
  }
  return result(errors);
}

/** Validate a single WaypointInput. */
export function validateWaypointInput(
  input: unknown,
  field = 'waypoint',
): WorldMapValidationResult {
  if (!isRecord(input)) {
    return result([err(field, 'Waypoint must be an object', input)]);
  }
  const errors: WorldMapValidationError[] = [
    ...validateRoutePosition(input['position'], `${field}.position`).errors,
  ];
  const name = input['name'];
  if (name !== undefined && name !== null && typeof name !== 'string') {
    errors.push(err(`${field}.name`, 'name must be a string or null', name));
  }
  const placeId = input['placeId'];
  if (placeId !== undefined && placeId !== null && !isNonEmptyString(placeId)) {
    errors.push(err(`${field}.placeId`, 'placeId must be a non-empty string or null', placeId));
  }
  const metadata = input['metadata'];
  if (metadata !== undefined && metadata !== null && typeof metadata !== 'string') {
    errors.push(err(`${field}.metadata`, 'metadata must be a string or null', metadata));
  }
  return result(errors);
}

/** Validate an UpdateWaypointInput (all fields optional, at least one required). */
export function validateUpdateWaypointInput(input: unknown): WorldMapValidationResult {
  if (!isRecord(input)) {
    return result([err('input', 'Update input must be an object', input)]);
  }
  const errors: WorldMapValidationError[] = [];
  const keys = ['position', 'name', 'placeId', 'metadata'] as const;
  if (keys.every((k) => input[k] === undefined)) {
    errors.push(err('input', 'At least one field must be provided'));
  }
  if (input['position'] !== undefined) {
    errors.push(...validateRoutePosition(input['position'], 'position').errors);
  }
  const name = input['name'];
  if (name !== undefined && name !== null && typeof name !== 'string') {
    errors.push(err('name', 'name must be a string or null', name));
  }
  const placeId = input['placeId'];
  if (placeId !== undefined && placeId !== null && !isNonEmptyString(placeId)) {
    errors.push(err('placeId', 'placeId must be a non-empty string or null', placeId));
  }
  return result(errors);
}

function validateCommonRouteFields(
  input: Record<string, unknown>,
  errors: WorldMapValidationError[],
): void {
  if (!isNonEmptyString(input['projectId'])) {
    errors.push(err('projectId', 'projectId must be a non-empty string', input['projectId']));
  }
  if (!isNonEmptyString(input['worldMapId'])) {
    errors.push(err('worldMapId', 'worldMapId must be a non-empty string', input['worldMapId']));
  }
  if (!isNonEmptyString(input['name'])) {
    errors.push(err('name', 'name must be a non-empty string', input['name']));
  }
  const mode = input['transportMode'];
  if (
    mode !== undefined &&
    !(typeof mode === 'string' && (TRANSPORT_MODES as readonly string[]).includes(mode))
  ) {
    errors.push(err('transportMode', 'transportMode must be a built-in TransportMode', mode));
  }
  const sortOrder = input['sortOrder'];
  if (sortOrder !== undefined && !(Number.isInteger(sortOrder) && (sortOrder as number) >= 0)) {
    errors.push(err('sortOrder', 'sortOrder must be a non-negative integer', sortOrder));
  }
}

/** Validate CreateHandDrawnRouteInput. Waypoint order is preserved as given. */
export function validateCreateHandDrawnRouteInput(input: unknown): WorldMapValidationResult {
  if (!isRecord(input)) {
    return result([err('input', 'Input must be an object', input)]);
  }
  const errors: WorldMapValidationError[] = [];
  validateCommonRouteFields(input, errors);

  const waypoints = input['waypoints'];
  if (!Array.isArray(waypoints)) {
    errors.push(err('waypoints', 'waypoints must be an array', waypoints));
  } else {
    if (waypoints.length < ROUTE_MIN_WAYPOINTS) {
      errors.push(
        err(
          'waypoints',
          `A route needs at least ${ROUTE_MIN_WAYPOINTS} waypoints`,
          waypoints.length,
        ),
      );
    }
    if (waypoints.length > ROUTE_MAX_WAYPOINTS) {
      errors.push(
        err(
          'waypoints',
          `A route allows at most ${ROUTE_MAX_WAYPOINTS} waypoints`,
          waypoints.length,
        ),
      );
    } else {
      waypoints.forEach((wp, i) => {
        errors.push(...validateWaypointInput(wp, `waypoints[${i}]`).errors);
      });
    }
  }
  return result(errors);
}

/** Validate PlanAutoRouteInput. Each endpoint is a position or a Place id (not both missing). */
export function validatePlanAutoRouteInput(input: unknown): WorldMapValidationResult {
  if (!isRecord(input)) {
    return result([err('input', 'Input must be an object', input)]);
  }
  const errors: WorldMapValidationError[] = [];
  validateCommonRouteFields(input, errors);

  for (const [pos, place] of [
    ['from', 'fromPlaceId'],
    ['to', 'toPlaceId'],
  ] as const) {
    const hasPos = input[pos] !== undefined;
    const hasPlace = input[place] !== undefined;
    if (!hasPos && !hasPlace) {
      errors.push(err(pos, `Provide either ${pos} or ${place}`));
    } else if (hasPos && hasPlace) {
      errors.push(err(pos, `Provide only one of ${pos} and ${place}`));
    } else if (hasPos) {
      errors.push(...validateRoutePosition(input[pos], pos).errors);
    } else if (!isNonEmptyString(input[place])) {
      errors.push(err(place, `${place} must be a non-empty string`, input[place]));
    }
  }

  const cell = input['cellSizeMeters'];
  if (cell !== undefined && !(isFiniteNumber(cell) && cell > 0)) {
    errors.push(err('cellSizeMeters', 'cellSizeMeters must be a finite number > 0', cell));
  }
  return result(errors);
}

/** Validate UpdateRouteInput (all fields optional, at least one required). */
export function validateUpdateRouteInput(input: unknown): WorldMapValidationResult {
  if (!isRecord(input)) {
    return result([err('input', 'Update input must be an object', input)]);
  }
  const errors: WorldMapValidationError[] = [];
  const keys = ['name', 'transportMode', 'description', 'metadata', 'sortOrder'] as const;
  if (keys.every((k) => input[k] === undefined)) {
    errors.push(err('input', 'At least one field must be provided'));
  }
  if (input['name'] !== undefined && !isNonEmptyString(input['name'])) {
    errors.push(err('name', 'name must be a non-empty string', input['name']));
  }
  const mode = input['transportMode'];
  if (
    mode !== undefined &&
    !(typeof mode === 'string' && (TRANSPORT_MODES as readonly string[]).includes(mode))
  ) {
    errors.push(err('transportMode', 'transportMode must be a built-in TransportMode', mode));
  }
  const sortOrder = input['sortOrder'];
  if (sortOrder !== undefined && !(Number.isInteger(sortOrder) && (sortOrder as number) >= 0)) {
    errors.push(err('sortOrder', 'sortOrder must be a non-negative integer', sortOrder));
  }
  return result(errors);
}
