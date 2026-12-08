import type { FACSAuthoringCapabilities } from './capabilities';
export interface ExpressionPermissions {
  readonly readonly: boolean;
  readonly editable: boolean;
  readonly copyable: boolean;
  readonly deletable: boolean;
}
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
