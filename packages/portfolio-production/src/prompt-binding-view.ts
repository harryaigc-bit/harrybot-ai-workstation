import type { PortfolioPromptView } from '@hairuibo/portfolio-domain';
export type { PortfolioPromptBindingView, PortfolioPromptView } from '@hairuibo/portfolio-domain';
import type { PortfolioProductionState } from '@hairuibo/portfolio-domain';
import type { PromptWorkspaceState } from '@hairuibo/prompt-domain';

export function portfolioPromptView(
  state: PortfolioProductionState,
  canonical: PromptWorkspaceState | null,
  segmentId: string,
): PortfolioPromptView {
  const segment = state.segments.find((item) => item.id === segmentId);
  return {
    segmentId,
    bindings: state.promptBindings
      .filter((item) => item.segmentId === segmentId && item.state !== 'ARCHIVED')
      .map((binding) => {
        const version =
          canonical?.history.core.versions.find((item) => item.id === binding.promptVersionId) ??
          null;
        const descriptor = canonical?.history.core.descriptors.find(
          (item) => item.variantId === binding.promptVariantId,
        );
        const stale =
          binding.stale ||
          version?.stale === true ||
          binding.provenance.sourceRevision !== String(segment?.sourceRevision);
        return {
          binding: globalThis.structuredClone(binding),
          version: version ? globalThis.structuredClone(version) : null,
          configuration: canonical?.history.origins[binding.promptVersionId]?.configuration ?? null,
          active: descriptor?.activeVersionId === binding.promptVersionId,
          adopted: segment?.adoptedPromptBindingId === binding.id,
          stale,
          needsRegeneration: binding.needsRegeneration || stale,
          sourceGap: !version,
        };
      }),
  };
}
