import assert from 'node:assert/strict';
import { test, before } from 'node:test';
import { randomUUID } from 'node:crypto';
import * as core from '@prompt-skills/h3-prompt-director';
import * as engine from '../dist/index.js';
import {
  context,
  DeterministicPlanningModel,
} from '../../../docs/m09/precheck/fixtures/h04-inputs.mjs';

let fixture;
before(async () => {
  if (typeof engine.compileWorkspaceVariant !== 'function') return;
  const c = context();
  c.platformId = 'hairuibo-workstation';
  c.project.id = randomUUID();
  c.chapter.id = randomUUID();
  const characterId = randomUUID();
  c.characters[0].characterId = characterId;
  class NeutralTransport extends DeterministicPlanningModel {
    async parsePlanningRequest(input) {
      const parsed = await super.parsePlanningRequest(input);
      parsed.characterContexts[0].characterId = characterId;
      parsed.observableEvidence[0].characterId = characterId;
      return parsed;
    }
    async generate(request) {
      const response = await super.generate(request);
      return {
        ...response,
        data: JSON.parse(JSON.stringify(response.data).replaceAll('<Subject 1>', characterId)),
      };
    }
  }
  const transport = new NeutralTransport();
  const planning = await core.generateDirectorPlan({
    context: c,
    skillId: 'director',
    tokenMode: 'balanced',
    apiAdapter: transport,
    creativeProfile: 'MOVIE',
  });
  const definition = core
    .defaultTargetModelDefinitions()
    .find((entry) => entry.id === new core.H3Adapter().modelId);
  const envelope = {
    schemaVersion: 'hairuibo-workstation-prompt-context/1',
    input: { kind: 'NATURAL_LANGUAGE', text: c.creationText },
    sourceFingerprint: core.createContextFingerprint(c),
    sourceIds: [c.project.id, c.chapter.id, characterId],
    sourceProvenance: [],
    gaps: [],
    coreContext: c,
    configuration: {
      creativeProfile: 'MOVIE',
      professionalLevel: 'director',
      tokenMode: 'balanced',
      generationMode: 't2v',
      targetModel: definition.id,
      modelVersion: definition.version,
      outputMode: definition.defaultOutputMode,
    },
  };
  fixture = { planning, context: envelope, transport };
});

function api() {
  assert.equal(typeof engine.compileWorkspaceVariant, 'function');
  return engine;
}
const createdAt = '2026-10-09T00:00:00.000Z';

test('whole-result identity survives compilation, and a cleared bound archive stays hidden after another identical plan', async () => {
  const director = {
    planning: fixture.planning,
    context: fixture.context,
    sourceFingerprint: fixture.context.sourceFingerprint,
    resultId: 'result-1',
  };
  const compile = (history, resultId) =>
    engine.compileWorkspaceModel({
      director: { ...director, resultId },
      selection: fixture.context.configuration,
      createdAt,
      ...(history ? { history } : {}),
    });
  const first = await compile(undefined, 'result-1');
  const second = await compile(first.history, 'result-2');
  assert.equal(first.history.origins[first.version.id].resultId, 'result-1');
  assert.equal(second.history.origins[second.version.id].resultId, 'result-2');
  const cleared = await engine.keepOnlyWorkspacePromptVersions(
    second.history,
    [second.version.id],
    new Set([first.version.id]),
  );
  assert.deepEqual(cleared.history.hiddenVersionIds, [first.version.id]);
  const third = await compile(cleared.history, 'result-3');
  assert.deepEqual(third.history.hiddenVersionIds, [first.version.id]);
  assert.equal(third.history.origins[third.version.id].resultId, 'result-3');
});

test('A05 key/2 treats modelVersion as a separate identity dimension', () => {
  const scope = { scopeType: 'project', sourceId: randomUUID() };
  const first = core.buildPromptVariantIdentity(
    scope,
    'seedance_2_0',
    't2v',
    'hairuibo_native',
    '2.0',
  );
  const second = core.buildPromptVariantIdentity(
    scope,
    'seedance_2_0',
    't2v',
    'hairuibo_native',
    '2.0-revision',
  );
  assert.notEqual(first.variantKey, second.variantKey);
  assert.equal(first.identity.modelVersion, '2.0');
  assert.equal(second.identity.modelVersion, '2.0-revision');
});

test('A05 root compilation appends V1/V2/V3 under key/2 without replacing the adopted version', async () => {
  const publicApi = api();
  const first = await publicApi.compileWorkspaceVariant({
    ...fixture,
    adapter: new core.H3Adapter(),
    createdAt,
  });
  const second = await publicApi.compileWorkspaceVariant({
    ...fixture,
    adapter: new core.H3Adapter(),
    createdAt,
    history: first.history,
  });
  const third = await publicApi.compileWorkspaceVariant({
    ...fixture,
    adapter: new core.H3Adapter(),
    createdAt,
    history: second.history,
  });
  assert.deepEqual(
    third.history.core.versions.map((entry) => entry.version),
    [1, 2, 3],
  );
  assert.equal(third.version.legacyVersion.schemaVersion, 'hairuibo-prompt-version/2');
  assert.equal(
    third.history.core.descriptors[0].identity.keyVersion,
    'hairuibo-prompt-variant-key/2',
  );
  assert.equal(third.history.core.descriptors[0].activeVersionId, first.version.id);
  assert.equal(first.history.core.versions.length, 1);
  const activated = await publicApi.activateWorkspacePromptVersion(third.history, third.version.id);
  assert.equal(activated.core.descriptors[0].activeVersionId, third.version.id);
  assert.equal(activated.core.versions.filter((entry) => entry.status === 'active').length, 1);
});

test('A05 manual edits append immutable history, preserve IR and survive regeneration', async () => {
  const publicApi = api();
  const first = await publicApi.compileWorkspaceVariant({
    ...fixture,
    adapter: new core.H3Adapter(),
    createdAt,
  });
  const snapshot = JSON.stringify(fixture.planning);
  const edited = await publicApi.editWorkspacePromptVersion(
    first.history,
    first.version.id,
    '人工明确修改的提示词',
    createdAt,
  );
  const latest = edited.core.versions.at(-1);
  assert.equal(latest.legacyVersion.creation.userEdited, true);
  assert.equal(latest.prompt, '人工明确修改的提示词');
  const generated = await publicApi.compileWorkspaceVariant({
    ...fixture,
    adapter: new core.H3Adapter(),
    createdAt,
    history: edited,
  });
  assert.equal(generated.history.core.versions[1].prompt, '人工明确修改的提示词');
  assert.equal(generated.version.version, 3);
  assert.equal(JSON.stringify(fixture.planning), snapshot);
});

test('A05 facts/profile stale remains viewable, blocks adoption and preserves edited content', async () => {
  const publicApi = api();
  const first = await publicApi.compileWorkspaceVariant({
    ...fixture,
    adapter: new core.H3Adapter(),
    createdAt,
  });
  const edited = await publicApi.editWorkspacePromptVersion(
    first.history,
    first.version.id,
    'protected user edit',
    createdAt,
  );
  for (const context of [
    { ...fixture.context, sourceFingerprint: 'changed-facts' },
    {
      ...fixture.context,
      configuration: { ...fixture.context.configuration, creativeProfile: 'SHORT_DRAMA' },
    },
  ]) {
    const stale = await publicApi.evaluateWorkspacePromptStaleness(edited, context);
    assert.equal(
      stale.core.versions.every((entry) => entry.stale),
      true,
    );
    assert.equal(stale.core.versions.at(-1).prompt, 'protected user edit');
    assert.equal(stale.needsRegeneration, true);
    await assert.rejects(publicApi.activateWorkspacePromptVersion(stale, first.version.id), {
      code: 'HAIRUIBO_PRM_E_0009',
    });
  }
});

test('A05 switches target using the same accepted neutral IR and exact independent modelVersion', async () => {
  const publicApi = api();
  const first = await publicApi.compileWorkspaceVariant({
    ...fixture,
    adapter: new core.H3Adapter(),
    createdAt,
  });
  const snapshot = JSON.stringify(fixture.planning);
  const calls = fixture.transport.requests.length;
  const definition = core
    .defaultTargetModelDefinitions()
    .find((entry) => entry.id === 'seedance_2_0');
  const context = {
    ...fixture.context,
    configuration: {
      ...fixture.context.configuration,
      targetModel: definition.id,
      modelVersion: definition.version,
      outputMode: definition.defaultOutputMode,
    },
  };
  const second = await publicApi.compileWorkspaceVariant({
    planning: fixture.planning,
    context,
    adapter: new core.SeedanceAdapter(definition.id),
    createdAt,
    history: first.history,
  });
  assert.equal(second.history.core.descriptors.length, 2);
  assert.equal(second.version.version, 1);
  assert.notEqual(second.version.legacyVersion.variantKey, first.version.legacyVersion.variantKey);
  assert.equal(second.version.legacyVersion.target.targetModelVersion, definition.version);
  assert.equal(JSON.stringify(fixture.planning), snapshot);
  assert.equal(fixture.transport.requests.length, calls);
  await assert.rejects(
    publicApi.compileWorkspaceVariant({
      planning: fixture.planning,
      context: {
        ...context,
        configuration: {
          ...context.configuration,
          modelVersion: 'capability-version-is-not-model-version',
        },
      },
      adapter: new core.SeedanceAdapter(definition.id),
      createdAt,
    }),
    { code: 'HAIRUIBO_PRM_E_0006' },
  );
});

test('A05 adopting a fresh regenerated Version clears regeneration while old stale history remains', async () => {
  const publicApi = api();
  const first = await publicApi.compileWorkspaceVariant({
    ...fixture,
    adapter: new core.H3Adapter(),
    createdAt,
  });
  const context = { ...fixture.context, sourceFingerprint: 'new-host-source-observation' };
  const stale = await publicApi.evaluateWorkspacePromptStaleness(first.history, context);
  const regenerated = await publicApi.compileWorkspaceVariant({
    planning: fixture.planning,
    context,
    adapter: new core.H3Adapter(),
    history: stale,
    createdAt,
  });
  assert.equal(regenerated.history.needsRegeneration, true);
  const adopted = await publicApi.activateWorkspacePromptVersion(
    regenerated.history,
    regenerated.version.id,
  );
  assert.equal(adopted.core.versions[0].stale, true);
  assert.equal(adopted.core.versions[1].stale, false);
  assert.equal(adopted.needsRegeneration, false);
});

test('A05 rejects another Project history before appending or marking it stale', async () => {
  const publicApi = api();
  const first = await publicApi.compileWorkspaceVariant({
    ...fixture,
    adapter: new core.H3Adapter(),
    createdAt,
  });
  const borrowed = structuredClone(first.history);
  borrowed.origins[first.version.id].projectId = randomUUID();
  await assert.rejects(
    publicApi.compileWorkspaceVariant({
      ...fixture,
      adapter: new core.H3Adapter(),
      history: borrowed,
      createdAt,
    }),
    { code: 'HAIRUIBO_PRM_E_0004' },
  );
  await assert.rejects(publicApi.evaluateWorkspacePromptStaleness(borrowed, fixture.context), {
    code: 'HAIRUIBO_PRM_E_0004',
  });
  assert.equal(first.history.core.versions.length, 1);
});

async function threeVersionsAndAnEdit(publicApi) {
  const compile = (history) =>
    publicApi.compileWorkspaceVariant({
      ...fixture,
      adapter: new core.H3Adapter(),
      createdAt,
      ...(history ? { history } : {}),
    });
  const first = await compile();
  const second = await compile(first.history);
  const third = await compile(second.history);
  const edited = await publicApi.editWorkspacePromptVersion(
    third.history,
    third.version.id,
    '人工明确修改的提示词',
    createdAt,
  );
  return { first, second, third, edited, compile };
}

test('清除: keeps only the given version, deletes the others and renumbers it 1; the next version is 2', async () => {
  const publicApi = api();
  const { second, third, edited, compile } = await threeVersionsAndAnEdit(publicApi);
  assert.deepEqual(
    edited.core.versions.map((entry) => entry.version),
    [1, 2, 3, 4],
  );
  const cleared = await publicApi.keepOnlyWorkspacePromptVersions(edited, [third.version.id]);
  assert.deepEqual(
    cleared.history.core.versions.map((entry) => [entry.id, entry.version]),
    [[third.version.id, 1]],
  );
  assert.equal(cleared.history.core.versions[0].legacyVersion.versionNumber, 1);
  assert.equal(cleared.history.core.versions[0].legacyVersion.creation.parentVersionId, null);
  assert.equal(cleared.removedIds.length, 3);
  assert.ok(!(second.version.id in cleared.history.origins));
  assert.equal(core.validatePromptVersionHistory(cleared.history.core).valid, true);
  assert.equal(cleared.history.core.descriptors[0].activeVersionId, third.version.id);
  // the next compilation continues from the renumbered version
  const next = await compile(cleared.history);
  assert.deepEqual(
    next.history.core.versions.map((entry) => entry.version),
    [1, 2],
  );
  // clearing again changes nothing
  const again = await publicApi.keepOnlyWorkspacePromptVersions(cleared.history, [
    third.version.id,
  ]);
  assert.equal(again.removedIds.length, 0);
  assert.deepEqual(again.history, cleared.history);
});

test('清除: a kept hand edit loses its deleted parent, stays hand-edited and stays a valid history', async () => {
  const publicApi = api();
  const { edited } = await threeVersionsAndAnEdit(publicApi);
  const manual = edited.core.versions.at(-1);
  assert.equal(manual.version, 4);
  assert.notEqual(manual.legacyVersion.creation.parentVersionId, null);
  const cleared = await publicApi.keepOnlyWorkspacePromptVersions(edited, [manual.id]);
  const kept = cleared.history.core.versions[0];
  assert.equal(cleared.history.core.versions.length, 1);
  assert.equal(kept.version, 1);
  assert.equal(kept.prompt, '人工明确修改的提示词');
  assert.equal(kept.legacyVersion.creation.userEdited, true);
  assert.equal(kept.legacyVersion.creation.parentVersionId, null);
  assert.equal(kept.status, 'edited');
  assert.equal(core.validatePromptVersionHistory(cleared.history.core).valid, true);
  // it can still be edited again (number 2, parent = the kept version)
  const again = await publicApi.editWorkspacePromptVersion(
    cleared.history,
    kept.id,
    '再改一次',
    createdAt,
  );
  assert.deepEqual(
    again.core.versions.map((entry) => entry.version),
    [1, 2],
  );
});

test('清除: the other platform is not deleted, a referenced version stays, and the report says which', async () => {
  const publicApi = api();
  const { first, second, third, edited } = await threeVersionsAndAnEdit(publicApi);
  const history = structuredClone(edited);
  // the first version was made on the other platform (variants are per shot and model, so both share one)
  history.origins[first.version.id].configuration.creativeProfile = 'SHORT_DRAMA';
  const fourth = history.core.versions.at(-1);
  const cleared = await publicApi.keepOnlyWorkspacePromptVersions(
    history,
    [third.version.id],
    new Set([second.version.id]),
  );
  const number = (id) => cleared.history.core.versions.find((entry) => entry.id === id)?.version;
  // the kept one is 1, then the others in their old order; only the unreferenced version of this platform is gone
  assert.equal(number(third.version.id), 1);
  assert.equal(number(first.version.id), 2);
  assert.equal(number(second.version.id), 3);
  assert.equal(number(fourth.id), undefined);
  assert.deepEqual(cleared.retainedReferencedIds, [second.version.id]);
  assert.deepEqual(cleared.removedIds, [fourth.id]);
  assert.equal(core.validatePromptVersionHistory(cleared.history.core).valid, true);
});

test('清除: refuses nothing to keep, an unknown version and versions of two platforms', async () => {
  const publicApi = api();
  const { first, third } = await threeVersionsAndAnEdit(publicApi);
  await assert.rejects(publicApi.keepOnlyWorkspacePromptVersions(third.history, []), {
    code: 'HAIRUIBO_PRM_E_0009',
  });
  await assert.rejects(publicApi.keepOnlyWorkspacePromptVersions(third.history, ['pver_unknown']), {
    code: 'HAIRUIBO_PRM_E_0009',
  });
  const mixed = structuredClone(third.history);
  mixed.origins[first.version.id].configuration.creativeProfile = 'SHORT_DRAMA';
  await assert.rejects(
    publicApi.keepOnlyWorkspacePromptVersions(mixed, [first.version.id, third.version.id]),
    { code: 'HAIRUIBO_PRM_E_0009' },
  );
});
