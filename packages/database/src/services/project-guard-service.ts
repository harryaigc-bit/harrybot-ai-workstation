import { HairuiboError, DB_ERROR_CODES } from '@hairuibo/error-codes';
import type { ILogger } from '@hairuibo/logger';
export type RiskLevel = 'safe' | 'low' | 'medium' | 'high' | 'critical';
export type OperationCategory =
  | 'read'
  | 'write'
  | 'delete'
  | 'migrate'
  | 'backup'
  | 'restore'
  | 'schema-change'
  | 'data-transform';
export type GuardDecision = 'allow' | 'block' | 'require-acknowledgement';
export interface RiskAssessment {
  readonly operation: string;
  readonly riskLevel: RiskLevel;
  readonly decision: GuardDecision;
  readonly reason: string;
  readonly requiresAcknowledgement: boolean;
  readonly mitigations: readonly string[];
}
export interface OperationContext {
  readonly projectId: string;
  readonly category: OperationCategory;
  readonly operation: string;
  readonly reversible: boolean;
  readonly affectedItems: number;
  readonly metadata?: Readonly<Record<string, unknown>>;
}
export interface AcknowledgementRecord {
  readonly projectId: string;
  readonly operation: string;
  readonly riskLevel: RiskLevel;
  readonly acknowledgedAt: string;
  readonly acknowledgedBy?: string;
}
export interface ProjectGuardOptions {
  readonly acknowledgementThreshold?: RiskLevel;
  readonly blockedLevels?: readonly RiskLevel[];
  readonly logger?: ILogger;
}
const RISK_PRIORITY: Record<RiskLevel, number> = {
  safe: 0,
  low: 1,
  medium: 2,
  high: 3,
  critical: 4,
};
const CATEGORY_RISK: Record<OperationCategory, RiskLevel> = {
  'read': 'safe',
  'write': 'low',
  'delete': 'high',
  'migrate': 'high',
  'backup': 'low',
  'restore': 'medium',
  'schema-change': 'critical',
  'data-transform': 'high',
};
export class ProjectGuardService {
  private readonly logger?: ILogger;
  private readonly acknowledgementThreshold: RiskLevel;
  private readonly blockedLevels: Set<RiskLevel>;
  private readonly acknowledgements: Map<string, AcknowledgementRecord[]>;
  constructor(options: ProjectGuardOptions = {}) {
    const {
      acknowledgementThreshold = 'high',
      blockedLevels = ['critical'] as readonly RiskLevel[],
      logger,
    } = options;
    this.logger = logger;
    this.acknowledgementThreshold = acknowledgementThreshold;
    this.blockedLevels = new Set(blockedLevels);
    this.acknowledgements = new Map();
  }
  assessRisk(context: OperationContext): RiskAssessment {
    const { projectId, category, operation, reversible, affectedItems } = context;
    let riskLevel: RiskLevel = CATEGORY_RISK[category];
    if (!reversible && riskLevel !== 'critical') {
      riskLevel = this.escalateRisk(riskLevel, 1);
    }
    if (affectedItems > 1000 && riskLevel !== 'critical') {
      riskLevel = this.escalateRisk(riskLevel, 1);
    }
    let decision: GuardDecision;
    let reason: string;
    const requiresAcknowledgement =
      RISK_PRIORITY[riskLevel] >= RISK_PRIORITY[this.acknowledgementThreshold];
    const mitigations: string[] = [];
    if (this.blockedLevels.has(riskLevel)) {
      decision = 'block';
      reason = `Operation "${operation}" is blocked due to ${riskLevel} risk level`;
      mitigations.push('Request administrator approval');
      mitigations.push('Use a safer alternative operation');
    } else if (requiresAcknowledgement) {
      const isAcknowledged = this.isAcknowledged(projectId, operation, riskLevel);
      if (isAcknowledged) {
        decision = 'allow';
        reason = `Operation "${operation}" already acknowledged`;
      } else {
        decision = 'require-acknowledgement';
        reason = `Operation "${operation}" requires risk acknowledgement (${riskLevel} risk)`;
        mitigations.push('Create a backup before proceeding');
        mitigations.push('Test on a non-production project first');
        if (!reversible) {
          mitigations.push('This operation is irreversible - ensure you have a backup');
        }
      }
    } else {
      decision = 'allow';
      reason = `Operation "${operation}" is safe to proceed (${riskLevel} risk)`;
    }
    const assessment: RiskAssessment = {
      operation,
      riskLevel,
      decision,
      reason,
      requiresAcknowledgement,
      mitigations,
    };
    this.logger?.debug('Risk assessment', { projectId, operation, riskLevel, decision });
    return assessment;
  }
  check(context: OperationContext): boolean {
    const assessment = this.assessRisk(context);
    if (assessment.decision === 'block') {
      throw new HairuiboError(DB_ERROR_CODES.PROJECT_GUARD_BLOCKED, assessment.reason, {
        operation: context.operation,
        riskLevel: assessment.riskLevel,
        mitigations: assessment.mitigations,
      });
    }
    if (assessment.decision === 'require-acknowledgement') {
      throw new HairuiboError(
        DB_ERROR_CODES.PROJECT_GUARD_RISK_ACKNOWLEDGEMENT_REQUIRED,
        assessment.reason,
        {
          operation: context.operation,
          riskLevel: assessment.riskLevel,
          mitigations: assessment.mitigations,
        },
      );
    }
    return true;
  }
  acknowledge(
    projectId: string,
    operation: string,
    riskLevel: RiskLevel,
    acknowledgedBy?: string,
  ): void {
    const record: AcknowledgementRecord = {
      projectId,
      operation,
      riskLevel,
      acknowledgedAt: new Date().toISOString(),
      acknowledgedBy,
    };
    const existing = this.acknowledgements.get(projectId);
    if (existing !== undefined) {
      existing.push(record);
    } else {
      this.acknowledgements.set(projectId, [record]);
    }
    this.logger?.info('Risk acknowledged', { projectId, operation, riskLevel, acknowledgedBy });
  }
  revokeAcknowledgement(projectId: string, operation?: string): void {
    if (operation === undefined) {
      this.acknowledgements.delete(projectId);
    } else {
      const records = this.acknowledgements.get(projectId);
      if (records !== undefined) {
        const filtered = records.filter((r) => r.operation !== operation);
        if (filtered.length > 0) {
          this.acknowledgements.set(projectId, filtered);
        } else {
          this.acknowledgements.delete(projectId);
        }
      }
    }
  }
  getAcknowledgements(projectId: string): readonly AcknowledgementRecord[] {
    return this.acknowledgements.get(projectId) ?? [];
  }
  private isAcknowledged(projectId: string, operation: string, riskLevel: RiskLevel): boolean {
    const records = this.acknowledgements.get(projectId);
    if (records === undefined) return false;
    return records.some(
      (r) => r.operation === operation && RISK_PRIORITY[r.riskLevel] >= RISK_PRIORITY[riskLevel],
    );
  }
  private escalateRisk(current: RiskLevel, levels: number): RiskLevel {
    const priority = RISK_PRIORITY[current];
    const newPriority = Math.min(priority + levels, 4);
    const riskLevels: RiskLevel[] = ['safe', 'low', 'medium', 'high', 'critical'];
    return riskLevels[newPriority] ?? 'critical';
  }
}
