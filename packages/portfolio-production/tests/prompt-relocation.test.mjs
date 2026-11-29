import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  productionFixture,
  sourceId,
} from '../../portfolio-domain/src/testing/production-fixture.ts';
import { assertPortfolioHistory } from '../src/production-history.ts';
test('only an explicitly authorized automatic prompt family can change segment scope', () => {
  const previous = productionFixture(),
    shot = previous.shots[0],
    link = previous.shotPromptBindings.find((x) => x.shotId === shot.shotId),
    binding = previous.promptBindings.find((x) => x.id === link.promptBindingId);
  shot.manualConfirmed = false;
  shot.linkedAssetIds = [];
  delete shot.directorRevisionId;
  shot.provenance.sourceRevision = 'result';
  const next = structuredClone(previous),
    target = sourceId(99);
  next.shots[0].segmentId = target;
  next.shotPromptBindings.find((x) => x.id === link.id).segmentId = target;
  next.promptBindings.find((x) => x.id === binding.id).segmentId = target;
  const permit = { resultId: 'result', versionIds: [binding.promptVersionId] };
  assert.throws(() => assertPortfolioHistory(previous, next));
  assert.doesNotThrow(() => assertPortfolioHistory(previous, next, permit));
  assert.throws(() => assertPortfolioHistory(previous, next, { ...permit, resultId: 'other' }));
  assert.throws(() => assertPortfolioHistory(previous, next, { ...permit, versionIds: ['other'] }));
  const foreign = structuredClone(next);
  foreign.shots[0].workId = sourceId(98);
  assert.throws(() => assertPortfolioHistory(previous, foreign, permit));
  const authored = structuredClone(previous);
  authored.shots[0].manualConfirmed = true;
  assert.throws(() => assertPortfolioHistory(authored, next, permit));
});
