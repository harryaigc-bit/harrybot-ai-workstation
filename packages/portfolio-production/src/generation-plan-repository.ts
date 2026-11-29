import type Database from 'better-sqlite3';
import type { WorkspaceExecutionPackageInput } from '@hairuibo/prompt-engine';
import type { PortfolioShotScope, GenerationSegmentBinding } from '@hairuibo/portfolio-domain';
import { HairuiboError, PORTFOLIO_ERROR_CODES } from '@hairuibo/error-codes';
export interface PortfolioGenerationTarget {
  profile: WorkspaceExecutionPackageInput['profile'];
  source: WorkspaceExecutionPackageInput['capabilitySource'];
}
export interface PortfolioGenerationPlan extends PortfolioShotScope {
  schemaVersion: 'hairuibo-portfolio-generation-plan/1';
  id: string;
  originProjectId: string;
  promptBindingId: string;
  promptVersionId: string;
  coreShotId: string;
  generationMode: GenerationSegmentBinding['generationMode'];
  sourceSegmentRevision: number;
  fingerprint: string;
  createdAt: string;
  target: PortfolioGenerationTarget;
  handoff: WorkspaceExecutionPackageInput['handoff'];
}
function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function invalid(): never {
  throw new HairuiboError(
    PORTFOLIO_ERROR_CODES.PORTFOLIO_PERSISTENCE_INVALID,
    'Invalid stored generation plan.',
  );
}
export class PortfolioGenerationPlanRepository {
  constructor(private readonly db: Database.Database) {}
  history(projectId: string, shotId: string): PortfolioGenerationPlan[] {
    return this.db
      .prepare(
        'SELECT * FROM t_portfolio_generation_plan WHERE project_id=? AND shot_id=? ORDER BY rowid',
      )
      .all(projectId, shotId)
      .map((raw) => {
        if (!record(raw) || typeof raw['plan_json'] !== 'string') invalid();
        let value: unknown;
        try {
          value = JSON.parse(raw['plan_json']);
        } catch {
          invalid();
        }
        if (
          !record(value) ||
          value['schemaVersion'] !== 'hairuibo-portfolio-generation-plan/1' ||
          value['projectId'] !== projectId ||
          value['shotId'] !== shotId ||
          value['id'] !== raw['id'] ||
          value['workId'] !== raw['work_id'] ||
          value['actOrEpisodeId'] !== raw['division_id'] ||
          value['segmentId'] !== raw['segment_id'] ||
          value['fingerprint'] !== raw['fingerprint'] ||
          !record(value['target']) ||
          !record(value['handoff'])
        )
          invalid();
        return globalThis.structuredClone(value) as unknown as PortfolioGenerationPlan;
      });
  }
  get(projectId: string, shotId: string, id: string): PortfolioGenerationPlan | null {
    return this.history(projectId, shotId).find((item) => item.id === id) ?? null;
  }
  append(value: PortfolioGenerationPlan): void {
    this.db
      .prepare(
        'INSERT INTO t_portfolio_generation_plan (id,project_id,work_id,division_id,segment_id,shot_id,fingerprint,plan_json) VALUES (?,?,?,?,?,?,?,?)',
      )
      .run(
        value.id,
        value.projectId,
        value.workId,
        value.actOrEpisodeId,
        value.segmentId,
        value.shotId,
        value.fingerprint,
        JSON.stringify(value),
      );
  }
}
