import type {
  PortfolioProductionState,
  GenerationSegmentBinding,
  ExecutionPackageBinding,
} from '@hairuibo/portfolio-domain';
import type { PromptWorkspaceState } from '@hairuibo/prompt-domain';
import { scopedPortfolioShot } from './shot-mutations';
import { conflict } from './production-mutations';
export type PortfolioExecutionPackage = PromptWorkspaceState['executionPackages'][number];
export function executionGeneration(
  state: PortfolioProductionState,
  segmentId: string,
  shotId: string,
  generationId: string,
  ready = false,
): GenerationSegmentBinding {
  scopedPortfolioShot(state, segmentId, shotId);
  const generation = state.generationSegments.find(
    (item) =>
      item.generationSegmentId === generationId &&
      item.segmentId === segmentId &&
      item.shotId === shotId,
  );
  if (!generation || !generation.generationPlanId || (ready && generation.status !== 'READY'))
    conflict('Current sourced GenerationSegment is unavailable in this scope.');
  const prompt = state.promptBindings.find((item) => item.id === generation.promptBindingId);
  if (!prompt || (ready && (prompt.stale || prompt.needsRegeneration)))
    conflict('Generation Prompt source is unavailable or stale.');
  return generation;
}
export function canonicalExecutionPackage(
  canonical: PromptWorkspaceState,
  binding: ExecutionPackageBinding,
  generation: GenerationSegmentBinding,
): PortfolioExecutionPackage {
  const pkg = canonical.executionPackages.find((item) => item.id === binding.executionPackageId);
  if (
    !pkg ||
    (pkg.projectId !== canonical.projectId && pkg.projectId !== canonical.originProjectId) ||
    pkg.segmentId !== generation.coreGenerationSegmentId ||
    pkg.promptVersion.id !== binding.promptVersionId ||
    pkg.targetModel !== generation.targetModel ||
    pkg.modelVersion !== generation.modelVersion ||
    pkg.generationMode !== generation.generationMode ||
    pkg.duration !== generation.durationSeconds ||
    pkg.capabilityProfile.capabilityVersion !== generation.capabilityVersion ||
    pkg.capabilitySource !== generation.capabilitySource
  )
    conflict('Execution package differs from its canonical generation source.');
  return pkg;
}
