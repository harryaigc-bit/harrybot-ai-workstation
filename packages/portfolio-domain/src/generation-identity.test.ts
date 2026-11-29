import { expect, it } from 'vitest';
import { assertPortfolioProductionState } from './index';
import { productionFixture, sourceId, first } from './testing/production-fixture';
it('accepts bounded opaque IDs actually emitted by the public Core generation handoff', () => {
  const state = productionFixture();
  const segment = first(state.generationSegments);
  segment.coreGenerationSegmentId = 'generation-plan:["scene-1","segment-1-shot-1"]:segment:0';
  segment.provenance.sourceId = segment.coreGenerationSegmentId;
  expect(() => assertPortfolioProductionState(state, sourceId(1))).not.toThrow();
});
it.each(['bad\u0000id', 'x'.repeat(2049)])(
  'rejects unsafe or oversized opaque Core generation IDs',
  (id) => {
    const state = productionFixture();
    first(state.generationSegments).coreGenerationSegmentId = id;
    expect(() => assertPortfolioProductionState(state, sourceId(1))).toThrow();
  },
);
