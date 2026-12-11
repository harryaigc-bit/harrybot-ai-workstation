import type Database from 'better-sqlite3';
import type { TelaEnqueueJobRequest, TelaJobView, TelaRecipeId } from '@hairuibo/ipc-contracts';

export interface TelaSubmission {
  readonly previousIds: readonly string[];
  readonly startedAt: number;
}

export interface TelaJobRecord {
  view: TelaJobView;
  readonly request: TelaEnqueueJobRequest;
  readonly recipe: TelaRecipeId;
  runtimeIdentity: string | null;
  submission: TelaSubmission | null;
}

export type TelaJobKey = { readonly projectId: string; readonly jobId: string };

function hydrateJobView(record: TelaJobRecord): TelaJobView {
  const { view, request } = record;
  return {
    ...view,
    ...(view.prompt === undefined && request.prompt ? { prompt: request.prompt } : {}),
    ...(view.aspectRatio === undefined && request.aspectRatio
      ? { aspectRatio: request.aspectRatio }
      : {}),
    ...(view.referenceAssets === undefined && request.referenceAssets?.length
      ? { referenceAssets: request.referenceAssets }
      : {}),
    ...(view.firstFrameAssetId === undefined && request.firstFrameAssetId
      ? { firstFrameAssetId: request.firstFrameAssetId }
      : {}),
    ...(view.firstFrameAssetVersionId === undefined && request.firstFrameAssetVersionId
      ? { firstFrameAssetVersionId: request.firstFrameAssetVersionId }
      : {}),
    ...(view.lastFrameAssetId === undefined && request.lastFrameAssetId
      ? { lastFrameAssetId: request.lastFrameAssetId }
      : {}),
    ...(view.lastFrameAssetVersionId === undefined && request.lastFrameAssetVersionId
      ? { lastFrameAssetVersionId: request.lastFrameAssetVersionId }
      : {}),
  };
}

function deserialize(row: { snapshot: string }): TelaJobRecord {
  const record = JSON.parse(row.snapshot) as TelaJobRecord;
  return { ...record, view: hydrateJobView(record) };
}

export class TelaJobStore {
  constructor(private readonly db: Database.Database) {}

  get(key: TelaJobKey): TelaJobRecord | undefined {
    const row = this.db
      .prepare<[string, string], { snapshot: string }>(
        'SELECT snapshot FROM t_tela_video_job WHERE project_id = ? AND id = ?',
      )
      .get(key.projectId, key.jobId);
    return row && deserialize(row);
  }

  list(projectId: string): TelaJobView[] {
    return this.db
      .prepare<[string], { snapshot: string }>(
        'SELECT snapshot FROM t_tela_video_job WHERE project_id = ? ORDER BY created_at DESC, id DESC',
      )
      .all(projectId)
      .map((row) => deserialize(row).view);
  }

  next(projectId: string): TelaJobRecord | undefined {
    const row = this.db
      .prepare<[string], { snapshot: string }>(
        `SELECT snapshot FROM t_tela_video_job
         WHERE project_id = ? AND status IN ('QUEUED', 'PREPARING', 'EXECUTING', 'COLLECTING')
         ORDER BY (status = 'QUEUED'), created_at, rowid LIMIT 1`,
      )
      .get(projectId);
    return row && deserialize(row);
  }

  save(record: TelaJobRecord): void {
    const { jobId, projectId, status, createdAt } = record.view;
    this.db
      .prepare(
        `INSERT INTO t_tela_video_job (id, project_id, status, created_at, snapshot)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (id) DO UPDATE SET status = excluded.status, snapshot = excluded.snapshot
         WHERE project_id = excluded.project_id`,
      )
      .run(jobId, projectId, status, createdAt, JSON.stringify(record));
  }

  delete(key: TelaJobKey): boolean {
    const result = this.db
      .prepare<[string, string]>(
        'DELETE FROM t_tela_video_job WHERE project_id = ? AND id = ?',
      )
      .run(key.projectId, key.jobId);
    return result.changes > 0;
  }
}
