import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as api from '../src/index.ts';
import { useWorkflowFixture, prepareWorkflowSource } from './native-fixture.mjs';
import { PortfolioGenerationService } from '@hairuibo/portfolio-production';

const fixture = useWorkflowFixture();
test('public source resolver exists', () =>
  assert.equal(typeof api.WorkflowSourceResolver, 'function'));
test('reads actual native owners and exact adopted immutable package, skips unfinished full-scope intervals', async () => {
  const prepared = await prepareWorkflowSource(fixture);
  const before = await prepared.prompts.load(fixture.projectId);
  const resolver = new api.WorkflowSourceResolver(fixture.db, fixture.root, () => {});
  const catalog = resolver.list(fixture.projectId);
  assert.equal(catalog.works[0].title, '提示词作品');
  assert.equal(catalog.works[0].divisions[0].segments.length, 2);
  const source = await resolver.resolve(prepared.selection);
  assert.equal(source.snapshot.segments[0].durationSeconds, 600);
  assert.equal(source.snapshot.skipped.length, 1);
  const unit = source.snapshot.segments[0].units[0];
  assert.equal(unit.executionPackageId, prepared.saved.state.packageBindings[0].executionPackageId);
  assert.equal(unit.promptVersionId, unit.package.promptVersion.id);
  assert.equal(
    unit.prompt,
    before.state.history.core.versions.find((item) => item.id === unit.promptVersionId)
      .legacyVersion.content.finalPrompt,
  );
  assert.equal(Object.isFrozen(source.snapshot.segments[0].units[0].package), true);
  await source.revalidate();
  assert.deepEqual(await prepared.prompts.load(fixture.projectId), before);
  assert.deepEqual(prepared.production.repository.load(fixture.projectId), prepared.saved);
});
test('multiple otherwise ready generation plans never silently select latest or duplicate historical units', async () => {
  const prepared = await prepareWorkflowSource(fixture);
  await new PortfolioGenerationService(fixture.db).create(
    fixture.projectId,
    prepared.saved.revision,
    prepared.shot.segmentId,
    prepared.shot.shotId,
    prepared.saved.state.promptBindings[0].id,
    {
      ...prepared.target,
      profile: { ...prepared.target.profile, maxSingleClipDurationSeconds: 10 },
    },
  );
  await assert.rejects(
    new api.WorkflowSourceResolver(fixture.db, fixture.root, () => {}).resolve(prepared.selection),
    (error) => error.code === 'SOURCE_BLOCKED' && error.message.includes('多个生成计划'),
  );
});
test('selected unfinished business interval blocks; cross-project and cross-parent sources reject', async () => {
  const prepared = await prepareWorkflowSource(fixture);
  const resolver = new api.WorkflowSourceResolver(fixture.db, fixture.root, () => {});
  for (const selection of [
    { ...prepared.selection, mode: 'SEGMENT', segmentId: prepared.saved.state.segments[1].id },
    { ...prepared.selection, projectId: fixture.otherId },
    { ...prepared.selection, workId: fixture.otherId },
  ])
    await assert.rejects(resolver.resolve(selection));
});
test('actual Drama Episode created through public owners resolves without retargeting existing history', async () => {
  const prepared = await prepareWorkflowSource(fixture, { kind: 'SHORT_DRAMA' });
  const source = await new api.WorkflowSourceResolver(fixture.db, fixture.root, () => {}).resolve(
    prepared.selection,
  );
  assert.equal(source.snapshot.workKind, 'SHORT_DRAMA');
  assert.equal(source.snapshot.segments[0].workId, prepared.selection.workId);
});
test('600-second business interval expands to multiple actual Core generation units without changing business duration', async () => {
  const prepared = await prepareWorkflowSource(fixture, { multiUnit: true });
  const source = await new api.WorkflowSourceResolver(fixture.db, fixture.root, () => {}).resolve({
    ...prepared.selection,
    mode: 'SEGMENT',
    segmentId: prepared.shot.segmentId,
  });
  assert.equal(source.snapshot.segments[0].durationSeconds, 600);
  assert.ok(source.snapshot.segments[0].units.length > 1);
  assert.ok(source.snapshot.segments[0].units.every((unit) => unit.package.duration <= 2));
});
test('stale completed content blocks full-scope export instead of becoming an unfinished skip', async () => {
  const prepared = await prepareWorkflowSource(fixture);
  prepared.production.mutate(fixture.projectId, prepared.saved.revision, (state) => {
    state.generationSegments[0].status = 'STALE';
  });
  await assert.rejects(
    new api.WorkflowSourceResolver(fixture.db, fixture.root, () => {}).resolve(prepared.selection),
    { code: 'SOURCE_BLOCKED' },
  );
});
test('a project/source revision change during async reads invalidates the whole snapshot', async () => {
  const prepared = await prepareWorkflowSource(fixture);
  let changed = false;
  const resolver = new api.WorkflowSourceResolver(fixture.db, fixture.root, () => {
    if (!changed) {
      changed = true;
      prepared.production.mutate(fixture.projectId, prepared.saved.revision, (state) => {
        state.shots[0].notes = '并发变更';
      });
    }
  });
  await assert.rejects(resolver.resolve(prepared.selection));
});
