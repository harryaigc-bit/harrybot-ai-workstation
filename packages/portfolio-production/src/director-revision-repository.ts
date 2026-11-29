import type Database from 'better-sqlite3';
import type { WorkspaceDirectorResult } from '@hairuibo/prompt-domain';
import { HairuiboError, PORTFOLIO_ERROR_CODES } from '@hairuibo/error-codes';
import type { SegmentShotBinding } from '@hairuibo/portfolio-domain';
import { loadDirectorCore } from '@hairuibo/prompt-engine';
import { conflict } from './production-mutations';

/** Resolve the saved immutable source; do not replan or retarget a business Shot. */
export async function portfolioShotDirector(
  db: Database.Database,
  shot: SegmentShotBinding,
  current: WorkspaceDirectorResult | null,
): Promise<WorkspaceDirectorResult> {
  const artifact = shot.directorRevisionId
    ? new PortfolioDirectorRevisionRepository(db).get(
        shot.projectId,
        shot.segmentId,
        shot.directorRevisionId,
      )
    : null;
  const director = artifact?.director ?? current;
  const core = await loadDirectorCore();
  if (
    !shot.coreShotId ||
    !director ||
    (shot.directorRevisionId && !artifact) ||
    core.directorIRHash(director) !== shot.provenance.sourceRevision ||
    !director.planning.directorIR.scenes.some((scene) =>
      scene.shots.some((source) => source.id === shot.coreShotId),
    )
  )
    conflict('Immutable Shot Director source is unavailable or differs from its provenance.');
  return director;
}

export interface PortfolioDirectorRevision {
  schemaVersion: 'hairuibo-portfolio-director-revision/1';
  id: string;
  projectId: string;
  originProjectId: string;
  workId: string;
  actOrEpisodeId: string;
  segmentId: string;
  revision: number;
  sourceSegmentRevision: number;
  fingerprint: string;
  directorIRVersion: string;
  createdAt: string;
  director: WorkspaceDirectorResult;
}
function invalid(): never {
  throw new HairuiboError(
    PORTFOLIO_ERROR_CODES.PORTFOLIO_PERSISTENCE_INVALID,
    'Invalid accepted Director revision.',
  );
}
function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
export class PortfolioDirectorRevisionRepository {
  constructor(private readonly db: Database.Database) {}
  history(projectId: string, segmentId: string): PortfolioDirectorRevision[] {
    return this.db
      .prepare(
        'SELECT * FROM t_portfolio_director_revision WHERE project_id=? AND segment_id=? ORDER BY revision',
      )
      .all(projectId, segmentId)
      .map((raw) => {
        const row = raw as Record<string, unknown>;
        if (typeof row['revision_json'] !== 'string') invalid();
        let value: unknown;
        try {
          value = JSON.parse(row['revision_json']);
        } catch {
          invalid();
        }
        if (
          !record(value) ||
          value['schemaVersion'] !== 'hairuibo-portfolio-director-revision/1' ||
          value['projectId'] !== projectId ||
          value['segmentId'] !== segmentId ||
          value['id'] !== row['id'] ||
          value['workId'] !== row['work_id'] ||
          value['actOrEpisodeId'] !== row['division_id'] ||
          value['revision'] !== row['revision'] ||
          value['fingerprint'] !== row['fingerprint'] ||
          typeof value['sourceSegmentRevision'] !== 'number' ||
          !Number.isSafeInteger(value['sourceSegmentRevision']) ||
          value['sourceSegmentRevision'] < 1 ||
          !record(value['director']) ||
          !record(value['director']['planning']) ||
          !record(value['director']['planning']['directorIR']) ||
          !record(value['director']['context']) ||
          !record(value['director']['context']['coreContext']) ||
          !record(value['director']['context']['coreContext']['project']) ||
          value['director']['context']['coreContext']['project']['id'] !== value['originProjectId']
        )
          invalid();
        return globalThis.structuredClone(value) as unknown as PortfolioDirectorRevision;
      });
  }
  get(projectId: string, segmentId: string, id: string): PortfolioDirectorRevision | null {
    return this.history(projectId, segmentId).find((item) => item.id === id) ?? null;
  }
  append(value: PortfolioDirectorRevision): void {
    this.db
      .prepare(
        'INSERT INTO t_portfolio_director_revision (id,project_id,work_id,division_id,segment_id,revision,fingerprint,revision_json) VALUES (?,?,?,?,?,?,?,?)',
      )
      .run(
        value.id,
        value.projectId,
        value.workId,
        value.actOrEpisodeId,
        value.segmentId,
        value.revision,
        value.fingerprint,
        JSON.stringify(value),
      );
  }
}
