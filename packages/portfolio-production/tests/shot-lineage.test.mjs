import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileWorkspaceModel } from '@hairuibo/prompt-engine';
import { PortfolioGenerationService } from '@hairuibo/portfolio-production';
import { useWorkspaceFixture } from '../../prompt-workspace/tests/workspace-fixture.mjs';
import { seedGenerationPortfolio } from './production-generation-fixture.mjs';
const fixture = useWorkspaceFixture();
test('a reused Core Shot ID cannot compile or generate a different immutable Director revision', async () => {
  const f = await seedGenerationPortfolio(fixture);
  const shot = f.saved.state.shots[0];
  const oldDirector = structuredClone(f.canonical.state.director);
  const changed = structuredClone(oldDirector);
  changed.planning.directorIR.scenes[0].shots[0].purpose += ' 来源B';
  let canonical = await f.prompts.save(
    fixture.projectId,
    { ...f.canonical.state, director: changed },
    f.canonical.revision,
  );
  const compiled = await f.service.compile(
    fixture.projectId,
    f.saved.revision,
    f.segmentId,
    canonical.state.configuration,
    '2026-10-10T00:00:00.000Z',
    { adopt: false },
    undefined,
    shot.coreShotId,
    shot.shotId,
  );
  canonical = await f.prompts.load(fixture.projectId);
  const versionA = canonical.state.history.core.versions.at(-1);
  assert.deepEqual(versionA.sourceDirectorIR, oldDirector.planning.directorIR);
  const resultB = await compileWorkspaceModel({
    director: changed,
    history: canonical.state.history,
    selection: canonical.state.configuration,
    createdAt: '2026-10-10T00:01:00.000Z',
    shotId: shot.coreShotId,
  });
  canonical = await f.prompts.save(
    fixture.projectId,
    { ...canonical.state, history: resultB.history },
    canonical.revision,
  );
  const bound = await f.service.bind(
    fixture.projectId,
    compiled.revision,
    f.segmentId,
    resultB.version.id,
    { adopt: false },
  );
  const binding = bound.state.promptBindings.find(
    (item) => item.promptVersionId === resultB.version.id,
  );
  const generations = new PortfolioGenerationService(fixture.db);
  const target = structuredClone(f.target);
  target.profile.capabilityVersion =
    resultB.version.legacyVersion.capability.capabilityProfileVersion;
  await assert.rejects(
    generations.create(
      fixture.projectId,
      bound.revision,
      f.segmentId,
      shot.shotId,
      binding.id,
      target,
    ),
    /Director source/,
  );
  assert.deepEqual(f.production.repository.load(fixture.projectId), bound);
  assert.deepEqual(
    (await f.prompts.load(fixture.projectId)).state.history.core.versions[0],
    f.versions[0],
  );
});
