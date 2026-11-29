/**
 * Transport Mode Schema — M08-B03 Domain Contract
 *
 * Defines the stable schema contract for TransportMode.
 * TransportMode enumerates transport modes for future routing/navigation.
 *
 * BOUNDARY: Schema/Contract ONLY. No database, no repository, no service.
 * No Route Engine, no ETA, no speed profile, no routing algorithm.
 */

import type { TransportMode } from '@hairuibo/shared-types';

/** Built-in TransportMode values — canonical M08 transport semantics */
export const BUILTIN_TRANSPORT_MODES: readonly TransportMode[] = [
  'WALK',
  'HORSE',
  'CAR',
  'TRAIN',
  'FLIGHT',
  'SHIP',
  'CUSTOM',
];

/** Check if a value is a built-in transport mode */
export function isBuiltInTransportMode(value: string): value is TransportMode {
  return BUILTIN_TRANSPORT_MODES.includes(value as TransportMode);
}
