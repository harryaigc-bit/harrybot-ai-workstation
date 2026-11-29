import assert from 'node:assert/strict';
import { test } from 'node:test';
import { useWorkspaceFixture } from './workspace-fixture.mjs';
import { createCreativeProfileSources } from '../../prompt-engine/tests/support/creative-profile-sources.mjs';
import { DeterministicPlanningModel } from '../../../docs/m09/precheck/fixtures/h04-inputs.mjs';
import {
  readPromptFacts,
  buildPromptContext,
  resolvePromptAssets,
  attachPromptAssets,
  readPromptMedia,
  generateWorkspaceDirector,
  compileWorkspaceModel,
  loadDirectorCore,
  createWorkspaceExecutionHandoff,
  evaluateWorkspacePromptStaleness,
  buildWorkspaceExecutionPackage,
  activateWorkspacePromptVersion,
} from '@hairuibo/prompt-engine';
import { PromptWorkspaceRepository } from '../src/index.ts';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const fixture = useWorkspaceFixture();
test('A13 fixed native Script/Character/relationship/Scene/asset facts reach Core profile strategies and valid Variants without changing authored facts', async () => {
  const core = await loadDirectorCore();
  const sources = createCreativeProfileSources(fixture.db, fixture.projectId, fixture.root);
  const before = sources.snapshot();
  const facts = await readPromptFacts(fixture.projectId, sources.selection, sources.readers);
  const base = {
    professionalLevel: 'director',
    tokenMode: 'balanced',
    generationMode: 'i2v',
    targetModel: 'minimax_h3',
    modelVersion: 'h3',
    outputMode: 'hairuibo_native_h3',
  };
  const values = [];
  let history;
  const repository = new PromptWorkspaceRepository(fixture.db);
  const definition = core.createDefaultTargetPlatform().models.get('minimax_h3');
  const capability = core.createDefaultTargetPlatform().capabilities.get('minimax_h3');
  const confirmedCapability = {
    ...capability,
    capabilityVersion: 'a13-test-declared-h3/1',
    maxSingleClipDurationSeconds: 15,
    supportedGenerationModes: ['i2v'],
    referenceImage: { supported: true, maxCount: 1 },
    modelSpecific: { ...capability.modelSpecific, generationModesVerified: true },
  };
  for (const profile of ['MOVIE', 'SHORT_DRAMA', undefined]) {
    let context = await buildPromptContext(
      facts,
      { kind: 'SCRIPT', direction: '保留原剧本事实。' },
      { ...base, ...(profile ? { creativeProfile: profile } : {}) },
      { targetDuration: 61, required: ['将手机收入口袋'], forbidden: ['哭泣'] },
    );
    context = await attachPromptAssets(
      context,
      await resolvePromptAssets(facts, sources.assetSelections),
      sources.placements,
      () => readPromptMedia(fixture.projectId, sources.asset, fixture.root),
    );
    class SameResponseTransport extends DeterministicPlanningModel {
      async parsePlanningRequest(c) {
        const result = await super.parsePlanningRequest(c);
        result.characterContexts[0].characterId = sources.characterId;
        result.observableEvidence[0].characterId = sources.characterId;
        return result;
      }
      async generate(request) {
        const result = await super.generate(request);
        return {
          ...result,
          data: JSON.parse(
            JSON.stringify(result.data).replaceAll('<Subject 1>', sources.characterId),
          ),
        };
      }
    }
    const director = await generateWorkspaceDirector(context, new SameResponseTransport());
    assert.equal(director.planning.validation.valid, true);
    assert.ok(
      director.generationPlanning?.length,
      'Public generation path lost Core drama/director/pacing/shot sidecars before compilation',
    );
    if (history) history = await evaluateWorkspacePromptStaleness(history, context);
    const compiled = await compileWorkspaceModel({
      director,
      selection: base,
      createdAt: '2026-10-09T00:00:00.000Z',
      ...(history ? { history } : {}),
      adapterOptions: {
        targetCapabilityOverride: { profile: confirmedCapability, source: 'test_override' },
      },
    });
    assert.equal(core.validatePromptVersionHistory(compiled.history.core).valid, true);
    const handoff = await createWorkspaceExecutionHandoff(
      compiled.version,
      15,
      compiled.history.origins[compiled.version.id]?.generationPlanning,
    );
    assert.equal(core.validateGenerationPlanningHandoff(handoff).valid, true);
    compiled.history = await activateWorkspacePromptVersion(compiled.history, compiled.version.id);
    const pkg = await buildWorkspaceExecutionPackage({
      history: compiled.history,
      projectId: fixture.projectId,
      versionId: compiled.version.id,
      handoff,
      segmentId: handoff.plan.segments[0].id,
      profile: confirmedCapability,
      definition,
      capabilitySource: 'test_override',
      generatedAt: '2026-10-09T00:00:00.000Z',
      assetContext: context.assetContext,
    });
    assert.equal(core.validateGenerationExecutionPackage(pkg).valid, true);
    history = compiled.history;
    const state = {
      ...fixture.draft(),
      configuration: context.configuration,
      selection: sources.selection,
      input: context.input,
      controls: { targetDuration: 61, required: ['将手机收入口袋'], forbidden: ['哭泣'] },
      context,
      director,
      history,
      assetSelections: sources.assetSelections,
      materialPlacements: sources.placements,
      executionPackages: [...values.map((value) => value.pkg), pkg],
    };
    const saved = await repository.save(fixture.projectId, state, values.length);
    assert.equal(saved.revision, values.length + 1);
    assert.deepEqual(
      (await repository.load(fixture.projectId)).state.director.generationPlanning,
      director.generationPlanning,
    );
    values.push({ context, director, compiled, handoff, pkg });
  }
  const [movie, short, legacy] = values;
  assert.equal(movie.context.sourceFingerprint, short.context.sourceFingerprint);
  assert.equal(short.context.sourceFingerprint, legacy.context.sourceFingerprint);
  assert.deepEqual(movie.context.script.parsed, short.context.script.parsed);
  assert.equal(movie.context.script.directorSource.scenes[0].id, sources.selection.sceneId);
  assert.equal(movie.context.script.directorSource.characters[0].id, sources.characterId);
  assert.ok(
    movie.context.script.directorSource.scenes[0].actions.some((action) =>
      action.description.includes('将手机收入口袋'),
    ),
  );
  assert.equal(
    movie.context.script.directorSource.characters[0].relationships,
    facts.characters[0].value.effective.baseRelationshipNotes,
  );
  assert.deepEqual(movie.context.coreContext.characters, short.context.coreContext.characters);
  assert.equal(movie.context.coreContext.creationText, short.context.coreContext.creationText);
  assert.deepEqual(movie.context.assetContext, short.context.assetContext);
  const a = movie.director.generationPlanning[0],
    b = short.director.generationPlanning[0];
  assert.notDeepEqual(a.sourceScene.strategyPlan, b.sourceScene.strategyPlan);
  assert.notDeepEqual(a.directorDecision, b.directorDecision);
  assert.notEqual(
    a.directorDecision.decisions.performanceDirection.strategyIntent,
    b.directorDecision.decisions.performanceDirection.strategyIntent,
  );
  assert.notEqual(
    a.directorDecision.decisions.cameraStrategy.strategyIntent,
    b.directorDecision.decisions.cameraStrategy.strategyIntent,
  );
  assert.notEqual(a.pacingPlan.pacingIntent, b.pacingPlan.pacingIntent);
  assert.notEqual(a.shotPlan.intent, b.shotPlan.intent);
  assert.notEqual(
    movie.handoff.plan.segments[0].segmentBoundaryIntent,
    short.handoff.plan.segments[0].segmentBoundaryIntent,
  );
  assert.notEqual(
    movie.handoff.plan.segments[0].pacingIntent,
    short.handoff.plan.segments[0].pacingIntent,
  );
  assert.equal(movie.handoff.plan.sourceShot.duration, 61);
  assert.ok(movie.handoff.plan.segments.every((segment) => segment.duration <= 15));
  assert.equal(legacy.director.planning.creativeStrategy, undefined);
  assert.equal(legacy.director.generationPlanning[0].pacingPlan, undefined);
  assert.equal(Object.hasOwn(legacy.handoff.plan, 'creativePlan'), false);
  await assert.rejects(
    compileWorkspaceModel({
      director: { ...movie.director, generationPlanning: short.director.generationPlanning },
      selection: base,
      createdAt: '2026-10-09T00:00:00.000Z',
    }),
    { code: 'HAIRUIBO_PRM_E_0009' },
  );
  const changedSource = structuredClone(movie.context.script.directorSource);
  changedSource.scenes[0].actions = [{ description: '林岚打碎手机，立刻离开。' }];
  changedSource.characters[0].relationships = '林梅与林岚没有关系。';
  const options = { creativeStrategy: movie.director.planning.creativeStrategy };
  const changedStrategy = core.createGenerationPlanningContext(
    core.mapDirectorPlanningToScene(
      core.mapDramaToDirectorScene(
        changedSource.scenes[0],
        core.understandDrama(changedSource),
        options,
      ),
      options,
    ),
  );
  await assert.rejects(
    compileWorkspaceModel({
      director: { ...movie.director, generationPlanning: [changedStrategy] },
      selection: base,
      createdAt: '2026-10-09T00:00:00.000Z',
    }),
    { code: 'HAIRUIBO_PRM_E_0009' },
  );
  assert.deepEqual(
    legacy.compiled.history.core.versions.map((version) => version.version),
    [1, 2, 3],
  );
  const tampered = structuredClone(movie.director.generationPlanning[0]);
  tampered.pacingPlan.pacingIntent = 'invented host policy';
  await assert.rejects(createWorkspaceExecutionHandoff(movie.compiled.version, 15, tampered), {
    code: 'HAIRUIBO_PRM_E_0009',
  });
  assert.deepEqual(sources.snapshot(), before);
  assert.deepEqual(fixture.db.prepare('PRAGMA foreign_key_check').all(), []);
  assert.deepEqual(fixture.db.prepare('PRAGMA integrity_check').get(), { integrity_check: 'ok' });
  // the proof is an artifact of this run: a clean checkout has no .tmp/m09/artifacts yet
  mkdirSync(resolve('../../.tmp/m09/artifacts'), { recursive: true });
  writeFileSync(
    resolve('../../.tmp/m09/artifacts/a13-e2e-proof.json'),
    JSON.stringify(
      {
        sourceFingerprint: movie.context.sourceFingerprint,
        profiles: values.map((value) => value.context.configuration.creativeProfile ?? 'legacy'),
        versions: legacy.compiled.history.core.versions.map((version) => ({
          id: version.id,
          number: version.version,
        })),
        sceneId: sources.selection.sceneId,
        characterId: sources.characterId,
        assetId: sources.asset.assetId,
        sourceShotDuration: movie.handoff.plan.sourceShot.duration,
        executionDurations: movie.handoff.plan.segments.map((segment) => segment.duration),
        moviePacing: a.pacingPlan.pacingIntent,
        shortDramaPacing: b.pacingPlan.pacingIntent,
        rootOnly: true,
        foreignKeyCheck: 0,
        integrityCheck: 'ok',
      },
      null,
      2,
    ),
  );
});
