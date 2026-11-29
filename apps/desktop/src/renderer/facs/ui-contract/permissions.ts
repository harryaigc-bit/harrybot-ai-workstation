/**
 * Expression permissions as the UI must present them.
 *
 * Built-in expressions are read-only everywhere (the Main-side guard from the built-in HOTFIX
 * still enforces it; this is only what the UI offers). A built-in can be COPIED into a user
 * expression, never edited, updated or deleted. User expressions are editable; delete follows
 * the real delete capability. Copying one user expression into another has no AUTHORING-A flow,
 * so `copyable` is false for user expressions until that exists (recorded as ADAPTER_NEEDED).
 *
 * "Create user copy" starts from a Knowledge-pack seed (`knowledge-seed`). A built-in ROW in the
 * user store (`expression-row`) is viewable but AUTHORING-A has no copy flow for it, so it is not
 * offered as copyable.
 */

import type { FACSAuthoringCapabilities } from './capabilities';

export interface ExpressionPermissions {
  readonly readonly: boolean;
  readonly editable: boolean;
  readonly copyable: boolean;
  readonly deletable: boolean;
}

/** Where an expression record comes from. Decides which flows exist for it. */
export type ExpressionSource = 'knowledge-seed' | 'expression-row';

export function resolveExpressionPermissions(
  expression: { readonly isBuiltIn: boolean; readonly source: ExpressionSource },
  capabilities: Pick<FACSAuthoringCapabilities, 'supportsBuiltInCopy' | 'supportsUserDelete'>,
): ExpressionPermissions {
  if (expression.isBuiltIn) {
    return {
      readonly: true,
      editable: false,
      copyable: capabilities.supportsBuiltInCopy && expression.source === 'knowledge-seed',
      deletable: false,
    };
  }
  return {
    readonly: false,
    editable: true,
    copyable: false,
    deletable: capabilities.supportsUserDelete,
  };
}
