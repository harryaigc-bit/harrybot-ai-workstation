import type Database from 'better-sqlite3';

/**
 * Prompt versions of a Project that the Portfolio refers to (a segment's prompt binding keeps the version by id).
 * 清除 must not delete these: the binding would point at nothing.
 */
export function readReferencedPromptVersionIds(
  db: Database.Database,
  projectId: string,
): ReadonlySet<string> {
  const row = db
    .prepare('SELECT production_json FROM t_portfolio_production WHERE project_id = ?')
    .get(projectId) as { production_json: string } | undefined;
  if (!row) return new Set();
  const state = JSON.parse(row.production_json) as { promptBindings?: unknown };
  const bindings = Array.isArray(state.promptBindings) ? state.promptBindings : [];
  const ids = new Set<string>();
  for (const binding of bindings as ({ promptVersionId?: unknown } | null)[])
    if (typeof binding?.promptVersionId === 'string') ids.add(binding.promptVersionId);
  return ids;
}
