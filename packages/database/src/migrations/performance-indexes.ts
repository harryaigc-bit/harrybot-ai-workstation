import type { Database } from 'better-sqlite3';

const PERFORMANCE_INDEX_SPECS: readonly [table: string, sql: string][] = [
  ['t_portfolio_character_snapshot', 'CREATE INDEX IF NOT EXISTS idx_perf_pcs_scope ON t_portfolio_character_snapshot(project_id, work_id, character_id)'],
  ['t_portfolio_director_revision', 'CREATE INDEX IF NOT EXISTS idx_perf_pdr_scope ON t_portfolio_director_revision(project_id, work_id, division_id)'],
  ['t_portfolio_generation_plan', 'CREATE INDEX IF NOT EXISTS idx_perf_pgp_scope ON t_portfolio_generation_plan(project_id, work_id, segment_id)'],
  ['t_portfolio_draft', 'CREATE INDEX IF NOT EXISTS idx_perf_pd_segment ON t_portfolio_draft(segment_id)'],
  ['t_workflow_template', 'CREATE INDEX IF NOT EXISTS idx_perf_wt_project ON t_workflow_template(project_id)'],
  ['t_workflow_template_revision', 'CREATE INDEX IF NOT EXISTS idx_perf_wtr_project ON t_workflow_template_revision(project_id)'],
  ['t_execution_task', 'CREATE INDEX IF NOT EXISTS idx_perf_et_seg ON t_execution_task(project_id, generation_segment_id)'],
  ['t_execution_result', 'CREATE INDEX IF NOT EXISTS idx_perf_er_asset ON t_execution_result(project_id, asset_id)'],
  ['t_dailies_take', 'CREATE INDEX IF NOT EXISTS idx_perf_dt_work_asset ON t_dailies_take(project_id, work_id, asset_id)'],
  ['t_assembly_clip', 'CREATE INDEX IF NOT EXISTS idx_perf_ac_div_seg ON t_assembly_clip(project_id, division_id, segment_id)'],
  ['t_story_act', 'CREATE INDEX IF NOT EXISTS idx_perf_act_proj ON t_story_act(project_id, deleted_at, sort_order)'],
  ['t_story_sequence', 'CREATE INDEX IF NOT EXISTS idx_perf_seq_proj ON t_story_sequence(project_id, deleted_at, sort_order)'],
  ['t_story_scene', 'CREATE INDEX IF NOT EXISTS idx_perf_scn_proj ON t_story_scene(project_id, deleted_at, sort_order)'],
  ['t_story_beat', 'CREATE INDEX IF NOT EXISTS idx_perf_beat_proj ON t_story_beat(project_id, deleted_at, sort_order)'],
  ['t_character_state', 'CREATE INDEX IF NOT EXISTS idx_perf_cs_proj_char ON t_character_state(project_id, character_id)'],
  ['t_wd_note', 'CREATE INDEX IF NOT EXISTS idx_perf_wdn_scene ON t_wd_note(project_id, scene_id)'],
];

export function ensurePerformanceIndexes(db: Database): void {
  const existingTables = new Set(
    (
      db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as Array<{ name: string }>
    ).map((r) => r.name),
  );
  const statements: string[] = [];
  for (const [table, sql] of PERFORMANCE_INDEX_SPECS) {
    if (existingTables.has(table)) statements.push(sql);
  }
  if (statements.length === 0) return;
  db.transaction(() => {
    for (const sql of statements) db.exec(sql);
  })();
}
