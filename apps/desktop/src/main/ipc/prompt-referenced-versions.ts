import type Database from 'better-sqlite3';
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
