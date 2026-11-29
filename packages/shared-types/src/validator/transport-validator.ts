/**
 * Transport Validator — M08-B12
 *
 * Pure validation for transport speed input. Speeds are meters per second:
 * finite and strictly positive. Zero, negative, NaN and Infinity are rejected
 * (a zero speed would make every ETA infinite).
 */

import { TRANSPORT_MODES } from '../index';
import type { WorldMapValidationError, WorldMapValidationResult } from './world-map-validator';

function err(field: string, message: string, value?: unknown): WorldMapValidationError {
  return { field, message, value };
}

/** True when `speed` is a finite number strictly greater than zero. */
export function isValidTransportSpeed(speed: unknown): speed is number {
  return typeof speed === 'number' && Number.isFinite(speed) && speed > 0;
}

/** Validate SetTransportSpeedInput. */
export function validateSetTransportSpeedInput(input: unknown): WorldMapValidationResult {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return { valid: false, errors: [err('input', 'Input must be an object', input)] };
  }
  const i = input as Record<string, unknown>;
  const errors: WorldMapValidationError[] = [];
  if (typeof i['projectId'] !== 'string' || i['projectId'].trim().length === 0) {
    errors.push(err('projectId', 'projectId must be a non-empty string', i['projectId']));
  }
  const mode = i['transportMode'];
  if (!(typeof mode === 'string' && (TRANSPORT_MODES as readonly string[]).includes(mode))) {
    errors.push(err('transportMode', 'transportMode must be a built-in TransportMode', mode));
  }
  if (!isValidTransportSpeed(i['speedMetersPerSecond'])) {
    errors.push(
      err(
        'speedMetersPerSecond',
        'speedMetersPerSecond must be a finite number > 0 (meters per second)',
        i['speedMetersPerSecond'],
      ),
    );
  }
  const label = i['label'];
  if (label !== undefined && label !== null && typeof label !== 'string') {
    errors.push(err('label', 'label must be a string or null', label));
  }
  return { valid: errors.length === 0, errors };
}
