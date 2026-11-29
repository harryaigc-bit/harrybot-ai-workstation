import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HairuiboError, PORTFOLIO_ERROR_CODES } from '@hairuibo/error-codes';
import { PromptWorkspaceRepository } from '@hairuibo/prompt-workspace';
import { loadDirectorCore } from '@hairuibo/prompt-engine';
import { useWorkspaceFixture } from '../../prompt-workspace/tests/workspace-fixture.mjs';
import { seedPromptPortfolio } from './production-prompt-fixture.mjs';
const api = await import('@hairuibo/portfolio-production');
const fixture = useWorkspaceFixture();
test('two segments bind exact public Variant/Version IDs and retain independent historical adoption after reload', async () => {
  const { saved, prompts, canonical, service, versions } = await seedPromptPortfolio(fixture);
  let next = await service.bind(
    fixture.projectId,
    saved.revision,
    saved.state.segments[0].id,
    versions[0].id,
  );
  next = await service.bind(
    fixture.projectId,
    next.revision,
    saved.state.segments[1].id,
    versions[1].id,
  );
  const first = await service.view(fixture.projectId, saved.state.segments[0].id);
  const second = await new api.PortfolioPromptBindingService(fixture.db).view(
    fixture.projectId,
    saved.state.segments[1].id,
  );
  assert.equal(first.bindings[0].version.id, versions[0].id);
  assert.equal(second.bindings[0].version.id, versions[1].id);
  assert.equal(first.bindings[0].binding.promptVariantId, versions[0].legacyVersion.variantId);
  assert.equal(first.bindings[0].adopted, true);
  assert.equal(second.bindings[0].adopted, true);
  assert.deepEqual(await prompts.load(fixture.projectId), canonical);
  assert.ok(!JSON.stringify(next.state).includes(versions[0].prompt));
});
test('binding conflicts are explicit and adding another Version never silently steals adoption', async () => {
  const { saved, service, versions } = await seedPromptPortfolio(fixture);
  const segment = saved.state.segments[0].id;
  const first = await service.bind(fixture.projectId, saved.revision, segment, versions[0].id);
  await assert.rejects(
    () => service.bind(fixture.projectId, first.revision, segment, versions[1].id),
    { code: 'HAIRUIBO_PTF_E_0004' },
  );
  let next = await service.bind(fixture.projectId, first.revision, segment, versions[1].id, {
    adopt: false,
  });
  assert.equal(
    next.state.segments[0].adoptedPromptBindingId,
    first.state.segments[0].adoptedPromptBindingId,
  );
  const alternate = next.state.promptBindings[1];
  next = await service.adopt(fixture.projectId, next.revision, segment, alternate.id, true);
  assert.equal(next.state.segments[0].adoptedPromptBindingId, alternate.id);
  assert.equal(next.state.promptBindings.length, 2);
});
test('manual edit appends canonical userEdited Version atomically, retains old package and other segment choice', async () => {
  const { saved, prompts, canonical, service, versions } = await seedPromptPortfolio(fixture);
  let next = await service.bind(
    fixture.projectId,
    saved.revision,
    saved.state.segments[0].id,
    versions[0].id,
  );
  next = await service.bind(
    fixture.projectId,
    next.revision,
    saved.state.segments[1].id,
    versions[1].id,
  );
  const other = next.state.segments[1].adoptedPromptBindingId;
  const edited = await service.edit(
    fixture.projectId,
    next.revision,
    saved.state.segments[0].id,
    next.state.promptBindings[0].id,
    '人工编辑：人物收起手机，保持停顿。',
    '2026-10-10T01:00:00.000Z',
  );
  const source = await prompts.load(fixture.projectId);
  const version = source.state.history.core.versions.at(-1);
  assert.equal(version.legacyVersion.creation.userEdited, true);
  assert.equal(version.prompt, '人工编辑：人物收起手机，保持停顿。');
  assert.deepEqual(source.state.history.core.versions.slice(0, versions.length), versions);
  assert.deepEqual(source.state.executionPackages, canonical.state.executionPackages);
  assert.equal(edited.state.segments[1].adoptedPromptBindingId, other);
  assert.equal(edited.state.promptBindings.length, 3);
  assert.equal(edited.state.promptBindings[2].promptVersionId, version.id);
});
test('segment fact changes mark its binding stale and preserve old manual Prompt text and peer segment facts', async () => {
  const { production, saved, prompts, canonical, service, versions } =
    await seedPromptPortfolio(fixture);
  let next = await service.bind(
    fixture.projectId,
    saved.revision,
    saved.state.segments[1].id,
    versions[1].id,
  );
  next = production.editNode(fixture.projectId, next.revision, next.state.nodes[2].id, {
    timeSeconds: 890,
  });
  const view = await service.view(fixture.projectId, saved.state.segments[1].id);
  assert.equal(view.bindings[0].stale, true);
  assert.equal(view.bindings[0].needsRegeneration, true);
  assert.equal(view.bindings[0].version.legacyVersion.creation.userEdited, true);
  assert.deepEqual(await prompts.load(fixture.projectId), canonical);
  assert.equal(next.state.segments[0].durationSeconds, 600);
});
test('H3 and non-H3 Variants compile from the same accepted Director facts with parallel segment bindings', async () => {
  const { saved, prompts, canonical, service, versions } = await seedPromptPortfolio(fixture);
  let next = await service.bind(
    fixture.projectId,
    saved.revision,
    saved.state.segments[0].id,
    versions[0].id,
  );
  const core = await loadDirectorCore();
  const definition = core
    .defaultTargetModelDefinitions()
    .find((item) => item.id === 'seedance_2_0');
  assert.ok(definition);
  const selection = {
    targetModel: definition.id,
    modelVersion: definition.version,
    outputMode: definition.defaultOutputMode,
    generationMode: 't2v',
  };
  next = await service.compile(
    fixture.projectId,
    next.revision,
    saved.state.segments[0].id,
    selection,
    '2026-10-10T01:01:00.000Z',
    { adopt: false },
  );
  const view = await service.view(fixture.projectId, saved.state.segments[0].id);
  assert.deepEqual(
    new Set(view.bindings.map((item) => item.version.modelId)),
    new Set(['minimax_h3', 'seedance_2_0']),
  );
  const source = await prompts.load(fixture.projectId);
  assert.deepEqual(source.state.director, canonical.state.director);
  assert.deepEqual(source.state.context, canonical.state.context);
  assert.equal(next.state.segments[0].durationSeconds, 600);
  assert.equal(view.bindings[0].adopted, true);
});
test('canonical publication rolls back both owners after Portfolio commit when a session guard rejects', async () => {
  const { production, saved, prompts, canonical, service, versions } =
    await seedPromptPortfolio(fixture);
  const bound = await service.bind(
    fixture.projectId,
    saved.revision,
    saved.state.segments[0].id,
    versions[0].id,
  );
  let checks = 0;
  const guarded = new api.PortfolioPromptBindingService(fixture.db, () => {
    checks += 1;
    if (checks === 2)
      throw new HairuiboError(PORTFOLIO_ERROR_CODES.PORTFOLIO_STALE_SESSION, 'Session replaced.');
  });
  await assert.rejects(
    () =>
      guarded.edit(
        fixture.projectId,
        bound.revision,
        saved.state.segments[0].id,
        bound.state.promptBindings[0].id,
        '不得部分提交。',
        '2026-10-10T01:02:00.000Z',
      ),
    { code: 'HAIRUIBO_PTF_E_0008' },
  );
  assert.deepEqual(production.repository.load(fixture.projectId), bound);
  assert.deepEqual(await prompts.load(fixture.projectId), canonical);
});
test('invalid canonical Version, foreign segment and stale revision cannot create bindings', async () => {
  const { saved, service, versions } = await seedPromptPortfolio(fixture);
  await assert.rejects(() =>
    service.bind(fixture.projectId, saved.revision, saved.state.segments[0].id, 'pver_absent'),
  );
  await assert.rejects(() =>
    service.bind(fixture.otherId, 0, saved.state.segments[0].id, versions[0].id),
  );
  await assert.rejects(
    () =>
      service.bind(
        fixture.projectId,
        saved.revision - 1,
        saved.state.segments[0].id,
        versions[0].id,
      ),
    { code: 'HAIRUIBO_PTF_E_0005' },
  );
});
