/**
 * Expression Built-in Write Guard (IMPLEMENT-C-HOTFIX)
 *
 * System built-in Expressions (is_built_in=1) are READ-ONLY at the
 * persistence service layer. Every ordinary write path (ExpressionService
 * and DatabaseEntryService expression methods) must go through these checks.
 *
 * - update / sub-table writes on a built-in → EXPRESSION_BUILTIN_READ_ONLY
 * - archive / delete of a built-in → DELETE_GUARD_BUILTIN_PROTECTED
 * - ordinary input may not set isBuiltIn to a non-zero value
 */

import { HairuiboError, DATABASE_ENTRY_ERROR_CODES } from '@hairuibo/error-codes';
import type { Expression } from '@hairuibo/shared-types';

/** Throws if the Expression is system built-in (content is immutable). */
export function assertExpressionMutable(expression: Expression): void {
  if (expression.isBuiltIn) {
    throw new HairuiboError(
      DATABASE_ENTRY_ERROR_CODES.EXPRESSION_BUILTIN_READ_ONLY,
      `Built-in Expression "${expression.name}" (${expression.id}) is read-only.`,
      { expressionId: expression.id },
    );
  }
}

/** Throws if the Expression is system built-in (cannot be archived or deleted). */
export function assertExpressionDeletable(expression: Expression): void {
  if (expression.isBuiltIn) {
    throw new HairuiboError(
      DATABASE_ENTRY_ERROR_CODES.DELETE_GUARD_BUILTIN_PROTECTED,
      `Built-in Expression "${expression.name}" (${expression.id}) cannot be deleted.`,
      { expressionId: expression.id },
    );
  }
}

/** Throws if ordinary write input tries to grant built-in status. */
export function assertNoBuiltInEscalation(isBuiltIn: number | undefined): void {
  if (isBuiltIn !== undefined && isBuiltIn !== 0) {
    throw new HairuiboError(
      DATABASE_ENTRY_ERROR_CODES.EXPRESSION_BUILTIN_READ_ONLY,
      'Ordinary Expression writes cannot set isBuiltIn; built-in rows come only from system seed paths.',
    );
  }
}
