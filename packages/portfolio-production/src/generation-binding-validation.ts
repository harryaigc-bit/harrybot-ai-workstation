import type Database from 'better-sqlite3';
import type { PortfolioProductionState } from '@hairuibo/portfolio-domain';
import { HairuiboError, PORTFOLIO_ERROR_CODES } from '@hairuibo/error-codes';
import { PortfolioGenerationPlanRepository } from './generation-plan-repository';
export function assertGenerationBindings(
  db: Database.Database,
  state: PortfolioProductionState,
): void {
  const plans = new PortfolioGenerationPlanRepository(db);
  const identities = new Map<string, Set<string>>();
  for (const item of state.generationSegments) {
    if (!item.generationPlanId) continue;
    const plan = plans.get(state.projectId, item.shotId, item.generationPlanId);
    const source = plan?.handoff.plan.segments.find(
      (segment) => segment.id === item.coreGenerationSegmentId,
    );
    const binding = state.promptBindings.find((binding) => binding.id === item.promptBindingId);
    const shot = state.shots.find((shot) => shot.shotId === item.shotId);
    const seen = identities.get(item.generationPlanId) ?? new Set<string>();
    if (
      !plan ||
      !source ||
      seen.has(source.id) ||
      plan.workId !== item.workId ||
      plan.actOrEpisodeId !== item.actOrEpisodeId ||
      plan.segmentId !== item.segmentId ||
      plan.promptBindingId !== item.promptBindingId ||
      plan.promptVersionId !== binding?.promptVersionId ||
      (shot?.coreShotId && shot.coreShotId !== plan.coreShotId) ||
      source.index !== item.order ||
      source.duration !== item.durationSeconds ||
      plan.fingerprint !== item.provenance.sourceRevision ||
      plan.target.profile.targetModelId !== item.targetModel ||
      plan.target.profile.modelVersion !== item.modelVersion ||
      plan.target.profile.capabilityVersion !== item.capabilityVersion ||
      plan.target.profile.maxSingleClipDurationSeconds !== item.capabilityLimitSeconds ||
      plan.target.source !== item.capabilitySource ||
      plan.generationMode !== item.generationMode
    )
      throw new HairuiboError(
        PORTFOLIO_ERROR_CODES.PORTFOLIO_INVALID_PARENT,
        'Generation binding differs from its immutable scoped Core handoff.',
      );
    seen.add(source.id);
    identities.set(item.generationPlanId, seen);
  }
  for (const item of state.generationSegments) {
    if (!item.generationPlanId) continue;
    const plan = plans.get(state.projectId, item.shotId, item.generationPlanId);
    if (identities.get(item.generationPlanId)?.size !== plan?.handoff.plan.segments.length)
      throw new HairuiboError(
        PORTFOLIO_ERROR_CODES.PORTFOLIO_INVALID_PARENT,
        'Generation plan bindings must retain the complete Core handoff.',
      );
  }
}
