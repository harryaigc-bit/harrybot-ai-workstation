import { randomUUID } from 'node:crypto';
import { HairuiboError, PORTFOLIO_ERROR_CODES } from '@hairuibo/error-codes';
import type {
  PortfolioProductionState,
  PortfolioSegment,
  SegmentPromptBinding,
} from '@hairuibo/portfolio-domain';
import type { PromptWorkspaceState, WorkspacePromptHistory } from '@hairuibo/prompt-domain';
import { conflict } from './production-mutations';

export type CanonicalPromptVersion = WorkspacePromptHistory['core']['versions'][number];
export interface PortfolioPromptBindOptions {
  adopt?: boolean;
  confirmReplace?: boolean;
}
export function activePortfolioSegment(
  state: PortfolioProductionState,
  id: string,
): PortfolioSegment {
  const result = state.segments.find((item) => item.id === id && item.state === 'ACTIVE');
  if (!result)
    throw new HairuiboError(
      PORTFOLIO_ERROR_CODES.PORTFOLIO_INVALID_PARENT,
      'Active portfolio segment is missing.',
    );
  return result;
}
export function canonicalPromptVersion(
  state: PromptWorkspaceState,
  id: string,
): CanonicalPromptVersion {
  const result = state.history.core.versions.find((item) => item.id === id);
  if (!result || state.history.origins[id]?.projectId !== state.projectId)
    throw new HairuiboError(
      PORTFOLIO_ERROR_CODES.PORTFOLIO_SOURCE_GAP,
      'Scoped canonical Prompt Version is unavailable.',
    );
  return result;
}
export function adoptPortfolioPrompt(
  state: PortfolioProductionState,
  segmentId: string,
  bindingId: string,
  confirmReplace: boolean,
): void {
  const segment = activePortfolioSegment(state, segmentId);
  if (!state.promptBindings.some((item) => item.id === bindingId && item.segmentId === segmentId))
    throw new HairuiboError(
      PORTFOLIO_ERROR_CODES.PORTFOLIO_INVALID_PARENT,
      'Prompt binding differs from its segment.',
    );
  if (
    segment.adoptedPromptBindingId &&
    segment.adoptedPromptBindingId !== bindingId &&
    !confirmReplace
  )
    conflict(
      'This segment already adopts another Prompt. Confirm replacement; history will be retained.',
    );
  segment.adoptedPromptBindingId = bindingId;
}
export function bindPortfolioPrompt(
  state: PortfolioProductionState,
  canonical: PromptWorkspaceState,
  segmentId: string,
  versionId: string,
  options: PortfolioPromptBindOptions = {},
): SegmentPromptBinding {
  const segment = activePortfolioSegment(state, segmentId);
  const version = canonicalPromptVersion(canonical, versionId);
  let binding = state.promptBindings.find(
    (item) =>
      item.segmentId === segmentId &&
      item.promptVersionId === versionId &&
      item.state !== 'ARCHIVED',
  );
  if (!binding) {
    const fingerprint = canonical.history.origins[versionId]?.sourceFingerprint;
    const stale =
      version.stale ||
      state.promptBindings.some(
        (item) =>
          item.segmentId === segmentId &&
          item.provenance.sourceFingerprint === fingerprint &&
          item.provenance.sourceRevision !== String(segment.sourceRevision),
      );
    binding = {
      id: randomUUID(),
      projectId: state.projectId,
      workId: segment.workId,
      actOrEpisodeId: segment.actOrEpisodeId,
      segmentId,
      promptVariantId: version.legacyVersion.variantId,
      promptVersionId: version.id,
      stale,
      needsRegeneration: stale,
      provenance: {
        sourceId: version.id,
        sourceRevision: String(segment.sourceRevision),
        sourceFingerprint: fingerprint,
        createdAt: version.createdAt,
        confirmed: true,
      },
    };
    state.promptBindings.push(binding);
  }
  if (options.adopt !== false)
    adoptPortfolioPrompt(state, segmentId, binding.id, options.confirmReplace ?? false);
  return binding;
}
