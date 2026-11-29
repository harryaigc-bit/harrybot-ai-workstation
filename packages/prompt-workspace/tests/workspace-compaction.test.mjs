import assert from 'node:assert/strict';
import { it } from 'node:test';
import { keepOnlyWorkspacePromptVersions, loadDirectorCore } from '@hairuibo/prompt-engine';
import { PromptWorkspaceRepository } from '../src/index.ts';
import { useWorkspaceFixture } from './workspace-fixture.mjs';
import { populatedState } from './populated-state.mjs';

const fixture = useWorkspaceFixture();

/** A saved workspace with two versions (a generation and an adopted hand edit of it), no execution package. */
async function savedWithTwoVersions() {
  const state = await populatedState(fixture.draft());
  state.executionPackages = [];
  const repository = new PromptWorkspaceRepository(fixture.db);
  const saved = await repository.save(fixture.projectId, state, 0);
  assert.equal(saved.state.history.core.versions.length, 2);
  return { repository, saved };
}

it('清除: the persisted history stays immutable for a normal save, and the Main process compaction is the one way to delete', async () => {
  const { repository, saved } = await savedWithTwoVersions();
  const [first, edit] = saved.state.history.core.versions;
  const cleared = await keepOnlyWorkspacePromptVersions(saved.state.history, [edit.id]);
  assert.deepEqual(cleared.removedIds, [first.id]);
  const next = { ...structuredClone(saved.state), history: cleared.history };
  // a normal save (what the page's autosave sends) refuses to delete or renumber versions
  await assert.rejects(repository.save(fixture.projectId, next, saved.revision), {
    code: 'HAIRUIBO_PRM_E_0010',
  });
  assert.equal((await repository.load(fixture.projectId)).state.history.core.versions.length, 2);
  // the compaction is accepted, atomically, and is what is read back
  const compacted = await repository.save(fixture.projectId, next, saved.revision, undefined, {
    compactHistory: true,
  });
  assert.equal(compacted.revision, saved.revision + 1);
  const restored = (await repository.load(fixture.projectId)).state;
  assert.equal(restored.history.core.versions.length, 1);
  assert.equal(restored.history.core.versions[0].id, edit.id);
  assert.equal(restored.history.core.versions[0].version, 1);
  assert.equal(restored.history.core.versions[0].legacyVersion.versionNumber, 1);
  assert.equal(restored.history.core.versions[0].legacyVersion.creation.userEdited, true);
  assert.equal(restored.history.core.versions[0].prompt, edit.prompt);
  assert.deepEqual(Object.keys(restored.history.origins), [edit.id]);
  // after it, normal saves work again, and still cannot delete anything
  await repository.save(fixture.projectId, restored, compacted.revision);
});

it('清除: a compaction cannot change what a kept version says', async () => {
  const { repository, saved } = await savedWithTwoVersions();
  const edit = saved.state.history.core.versions[1];
  const cleared = await keepOnlyWorkspacePromptVersions(saved.state.history, [edit.id]);
  const tampered = structuredClone(cleared.history);
  tampered.core.versions[0].prompt = '被改写的提示词';
  tampered.core.versions[0].legacyVersion.content.finalPrompt = '被改写的提示词';
  await assert.rejects(
    repository.save(
      fixture.projectId,
      { ...structuredClone(saved.state), history: tampered },
      saved.revision,
      undefined,
      { compactHistory: true },
    ),
    (error) => /^HAIRUIBO_PRM_E_/.test(error.code),
  );
  assert.equal((await repository.load(fixture.projectId)).state.history.core.versions.length, 2);
});

it('清除: a version an execution package refers to is kept, and deleting it anyway is refused', async () => {
  const state = await populatedState(fixture.draft());
  const repository = new PromptWorkspaceRepository(fixture.db);
  const saved = await repository.save(fixture.projectId, state, 0);
  const [first, edit] = saved.state.history.core.versions;
  assert.equal(saved.state.executionPackages[0].promptVersion.id, first.id);
  // asked to keep only the edit, the engine keeps the referenced generation too (the caller passes the references)
  const kept = await keepOnlyWorkspacePromptVersions(
    saved.state.history,
    [edit.id],
    new Set(saved.state.executionPackages.map((item) => item.promptVersion.id)),
  );
  assert.deepEqual(kept.removedIds, []);
  assert.deepEqual(kept.retainedReferencedIds, [first.id]);
  assert.equal(kept.history.core.versions.find((item) => item.id === edit.id).version, 1);
  assert.equal(kept.history.core.versions.find((item) => item.id === first.id).version, 2);
  const ok = await repository.save(
    fixture.projectId,
    { ...structuredClone(saved.state), history: kept.history },
    saved.revision,
    undefined,
    { compactHistory: true },
  );
  assert.equal(ok.state.history.core.versions.length, 2);
  assert.deepEqual(ok.state.history.hiddenVersionIds, [first.id]);
  assert.deepEqual((await repository.load(fixture.projectId)).state.history.hiddenVersionIds, [
    first.id,
  ]);
  // without the references the generation would be deleted under its package: the persistence layer refuses
  const unsafe = await keepOnlyWorkspacePromptVersions(ok.state.history, [edit.id]);
  assert.deepEqual(unsafe.removedIds, [first.id]);
  await assert.rejects(
    repository.save(
      fixture.projectId,
      { ...structuredClone(ok.state), history: unsafe.history },
      ok.revision,
      undefined,
      { compactHistory: true },
    ),
    (error) => /^HAIRUIBO_PRM_E_/.test(error.code),
  );
  assert.equal((await repository.load(fixture.projectId)).state.history.core.versions.length, 2);
  assert.ok(await loadDirectorCore());
});
