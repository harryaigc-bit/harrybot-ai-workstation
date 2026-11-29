/**
 * Route schema constants — M08-B11.
 *
 * Built-in route types and the guard used by the service layer. Contracts live
 * in @hairuibo/shared-types; this module follows the BUILTIN list / isBuiltIn
 * convention (constant list plus type guard) of the other schema modules.
 */

import { ROUTE_TYPES, type RouteType } from '@hairuibo/shared-types';

export const BUILTIN_ROUTE_TYPES: readonly RouteType[] = ROUTE_TYPES;

export function isBuiltInRouteType(value: string): value is RouteType {
  return (BUILTIN_ROUTE_TYPES as readonly string[]).includes(value);
}
