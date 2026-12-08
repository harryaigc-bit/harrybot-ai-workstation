import { HairuiboError, DATABASE_ENTRY_ERROR_CODES } from '@hairuibo/error-codes';
import type { Expression } from '@hairuibo/shared-types';
export function assertExpressionMutable(expression: Expression): void {
  if (expression.isBuiltIn) {
    throw new HairuiboError(
      DATABASE_ENTRY_ERROR_CODES.EXPRESSION_BUILTIN_READ_ONLY,
      `Built-in Expression "${expression.name}" (${expression.id}) is read-only.`,
      { expressionId: expression.id },
    );
  }
}
export function assertExpressionDeletable(expression: Expression): void {
  if (expression.isBuiltIn) {
    throw new HairuiboError(
      DATABASE_ENTRY_ERROR_CODES.DELETE_GUARD_BUILTIN_PROTECTED,
      `Built-in Expression "${expression.name}" (${expression.id}) cannot be deleted.`,
      { expressionId: expression.id },
    );
  }
}
export function assertNoBuiltInEscalation(isBuiltIn: number | undefined): void {
  if (isBuiltIn !== undefined && isBuiltIn !== 0) {
    throw new HairuiboError(
      DATABASE_ENTRY_ERROR_CODES.EXPRESSION_BUILTIN_READ_ONLY,
      'Ordinary Expression writes cannot set isBuiltIn; built-in rows come only from system seed paths.',
    );
  }
}
