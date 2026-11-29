import assert from 'node:assert/strict';
import { test } from 'node:test';
import { useWorkspaceFixture } from '../../prompt-workspace/tests/workspace-fixture.mjs';
import { seedPromptPortfolio } from './production-prompt-fixture.mjs';
const fixture = useWorkspaceFixture();
test('stored Prompt binding provenance cannot be rewritten to erase a source revision or fingerprint', async () => {
  const { production, saved, service, versions } = await seedPromptPortfolio(fixture);
  const bound = await service.bind(
    fixture.projectId,
    saved.revision,
    saved.state.segments[0].id,
    versions[1].id,
  );
  const changed = structuredClone(bound.state);
  changed.promptBindings[0].provenance.sourceFingerprint = 'rewritten';
  assert.throws(() => production.repository.save(fixture.projectId, changed, bound.revision), {
    code: 'HAIRUIBO_PTF_E_0004',
  });
  assert.deepEqual(production.repository.load(fixture.projectId), bound);
});
test('Portfolio CAS race while awaiting canonical edit preserves concurrent data and publishes no new Prompt Version', async () => {
  const { production, saved, service, versions, prompts, canonical } =
    await seedPromptPortfolio(fixture);
  const bound = await service.bind(
    fixture.projectId,
    saved.revision,
    saved.state.segments[0].id,
    versions[0].id,
  );
  const pending = service.edit(
    fixture.projectId,
    bound.revision,
    saved.state.segments[0].id,
    bound.state.promptBindings[0].id,
    '不能写入冲突版本。',
    '2026-10-10T01:03:00.000Z',
  );
  const concurrent = production.setTimelineSettings(
    fixture.projectId,
    bound.revision,
    bound.state.timelines[0].id,
    { displayScale: 0.6 },
  );
  await assert.rejects(() => pending, { code: 'HAIRUIBO_PTF_E_0005' });
  assert.deepEqual(production.repository.load(fixture.projectId), concurrent);
  assert.deepEqual(await prompts.load(fixture.projectId), canonical);
});

test('recompiling the unchanged accepted Director cannot erase stale caused by segment fact changes', async () => {
  const { production, saved, service, versions, canonical } = await seedPromptPortfolio(fixture);
  let next = await service.bind(
    fixture.projectId,
    saved.revision,
    saved.state.segments[1].id,
    versions[0].id,
  );
  next = production.editNode(fixture.projectId, next.revision, next.state.nodes[2].id, {
    timeSeconds: 890,
  });
  const compiled = await service.compile(
    fixture.projectId,
    next.revision,
    saved.state.segments[1].id,
    canonical.state.configuration,
    '2026-10-10T01:04:00.000Z',
    { adopt: false },
  );
  const added = compiled.state.promptBindings.at(-1);
  assert.equal(added.stale, true);
  assert.equal(added.needsRegeneration, true);
  assert.equal(compiled.state.segments[1].durationSeconds, 290);
});
