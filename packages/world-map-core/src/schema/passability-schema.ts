/**
 * Passability Schema — M08-B03 Domain Contract
 *
 * Defines the stable schema contract for Passability.
 * Passability provides traversal semantics for future route/terrain consumption.
 *
 * BOUNDARY: Schema/Contract ONLY. No database, no repository, no service.
 * No Terrain Engine, no pathfinding, no 3D collision.
 */

import type { Passability } from '@hairuibo/shared-types';

/** Built-in Passability values — minimal extensible traversal semantics */
export const BUILTIN_PASSABILITIES: readonly Passability[] = [
  'PASSABLE',
  'IMPASSABLE',
  'RESTRICTED',
  'SEASONAL',
  'CUSTOM',
];

/** Check if a value is a built-in passability */
export function isBuiltInPassability(value: string): value is Passability {
  return BUILTIN_PASSABILITIES.includes(value as Passability);
}
