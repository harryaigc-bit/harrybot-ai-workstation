/**
 * Project Guard Service
 *
 * Protects critical project operations with risk assessment and acknowledgement.
 * Ensures destructive operations require explicit user confirmation.
 *
 * Features:
 * - Risk levels for operations (safe/low/medium/high/critical)
 * - Risk acknowledgement tracking
 * - Operation blocking for unacknowledged high-risk operations
 * - Guard state management per project
 */

import { HairuiboError, DB_ERROR_CODES } from '@hairuibo/error-codes';
import type { ILogger } from '@hairuibo/logger';

/** Risk level for an operation */
export type RiskLevel = 'safe' | 'low' | 'medium' | 'high' | 'critical';

/** Operation category */
export type OperationCategory =
  | 'read'
  | 'write'
  | 'delete'
  | 'migrate'
  | 'backup'
  | 'restore'
  | 'schema-change'
  | 'data-transform';

/** Guard decision */
export type GuardDecision = 'allow' | 'block' | 'require-acknowledgement';

/** Risk assessment result */
export interface RiskAssessment {
  /** Operation being assessed */
  readonly operation: string;
  /** Risk level */
  readonly riskLevel: RiskLevel;
  /** Guard decision */
  readonly decision: GuardDecision;
  /** Human-readable reason */
  readonly reason: string;
  /** Whether acknowledgement is required */
  readonly requiresAcknowledgement: boolean;
  /** Mitigation suggestions */
  readonly mitigations: readonly string[];
}

/** Operation context for risk assessment */
export interface OperationContext {
  /** Project ID */
  readonly projectId: string;
  /** Operation category */
  readonly category: OperationCategory;
  /** Operation name */
  readonly operation: string;
  /** Whether the operation is reversible */
  readonly reversible: boolean;
  /** Number of items affected (0 = unknown) */
  readonly affectedItems: number;
  /** Additional context */
  readonly metadata?: Readonly<Record<string, unknown>>;
}

/** Acknowledgement record */
export interface AcknowledgementRecord {
  /** Project ID */
  readonly projectId: string;
  /** Operation that was acknowledged */
  readonly operation: string;
  /** Risk level that was acknowledged */
  readonly riskLevel: RiskLevel;
  /** Timestamp when acknowledged */
  readonly acknowledgedAt: string;
  /** User who acknowledged (if available) */
  readonly acknowledgedBy?: string;
}

/** Options for the guard service */
export interface ProjectGuardOptions {
  /** Minimum risk level requiring acknowledgement (default: 'high') */
  readonly acknowledgementThreshold?: RiskLevel;
  /** Risk levels that should be blocked entirely (default: ['critical']) */
  readonly blockedLevels?: readonly RiskLevel[];
  /** Logger instance */
  readonly logger?: ILogger;
}

/** Risk level priority for comparison */
const RISK_PRIORITY: Record<RiskLevel, number> = {
  safe: 0,
  low: 1,
  medium: 2,
  high: 3,
  critical: 4,
};

/** Default risk mapping for operation categories */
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

/**
 * Project Guard Service
 *
 * Protects critical project operations with risk assessment.
 */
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

  /**
   * Assess the risk of an operation.
   *
   * @param context - Operation context
   * @returns Risk assessment with decision
   */
  assessRisk(context: OperationContext): RiskAssessment {
    const { projectId, category, operation, reversible, affectedItems } = context;

    // Determine base risk from category
    let riskLevel: RiskLevel = CATEGORY_RISK[category];

    // Escalate risk based on context
    if (!reversible && riskLevel !== 'critical') {
      riskLevel = this.escalateRisk(riskLevel, 1);
    }

    if (affectedItems > 1000 && riskLevel !== 'critical') {
      riskLevel = this.escalateRisk(riskLevel, 1);
    }

    // Determine decision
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
      // Check if already acknowledged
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

  /**
   * Check if an operation is allowed to proceed.
   *
   * @param context - Operation context
   * @returns True if the operation is allowed
   * @throws HairuiboError if the operation is blocked
   */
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

  /**
   * Acknowledge a risky operation.
   *
   * @param projectId - Project ID
   * @param operation - Operation name
   * @param riskLevel - Risk level being acknowledged
   * @param acknowledgedBy - User who acknowledged (optional)
   */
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

  /**
   * Revoke acknowledgement for an operation.
   *
   * @param projectId - Project ID
   * @param operation - Operation name (optional, revokes all if not specified)
   */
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

  /**
   * Get all acknowledgements for a project.
   *
   * @param projectId - Project ID
   * @returns Array of acknowledgement records
   */
  getAcknowledgements(projectId: string): readonly AcknowledgementRecord[] {
    return this.acknowledgements.get(projectId) ?? [];
  }

  // ---- Private helpers ----

  /** Check if an operation has been acknowledged at or above the given risk level */
  private isAcknowledged(projectId: string, operation: string, riskLevel: RiskLevel): boolean {
    const records = this.acknowledgements.get(projectId);
    if (records === undefined) return false;

    return records.some(
      (r) => r.operation === operation && RISK_PRIORITY[r.riskLevel] >= RISK_PRIORITY[riskLevel],
    );
  }

  /** Escalate risk by N levels */
  private escalateRisk(current: RiskLevel, levels: number): RiskLevel {
    const priority = RISK_PRIORITY[current];
    const newPriority = Math.min(priority + levels, 4);
    const riskLevels: RiskLevel[] = ['safe', 'low', 'medium', 'high', 'critical'];
    return riskLevels[newPriority] ?? 'critical';
  }
}
