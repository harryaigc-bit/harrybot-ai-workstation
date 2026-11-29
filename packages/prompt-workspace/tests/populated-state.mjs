// Deterministic workstation test transport; Core root performs all planning and compilation.
import {
  loadDirectorCore,
  compileWorkspaceModel,
  editWorkspacePromptVersion,
  activateWorkspacePromptVersion,
  createWorkspaceExecutionHandoff,
  buildWorkspaceExecutionPackage,
} from '@hairuibo/prompt-engine';
import { createPublicNeutralFixture } from '../../prompt-engine/tests/support/neutral-planning.mjs';

export async function populatedState(draft) {
  const core = await loadDirectorCore();
  const { director } = await createPublicNeutralFixture('t2v', draft.projectId);
  const platform = core.createDefaultTargetPlatform();
  const capability = platform.capabilities.get('minimax_h3');
  const profile = {
    ...capability,
    capabilityVersion: 'test-confirmed-h3/1',
    maxSingleClipDurationSeconds: 15,
    supportedGenerationModes: ['t2v'],
    modelSpecific: { ...capability.modelSpecific, generationModesVerified: true },
  };
  const createdAt = '2026-10-09T00:00:00.000Z';
  const first = await compileWorkspaceModel({
    director,
    selection: director.context.configuration,
    createdAt,
    adapterOptions: { targetCapabilityOverride: { profile, source: 'test_override' } },
  });
  const handoff = await createWorkspaceExecutionHandoff(first.version, 15);
  const pkg = await buildWorkspaceExecutionPackage({
    history: first.history,
    projectId: draft.projectId,
    versionId: first.version.id,
    handoff,
    segmentId: handoff.plan.segments[0].id,
    profile,
    definition: platform.models.get('minimax_h3'),
    capabilitySource: 'test_override',
    generatedAt: createdAt,
  });
  const edited = await editWorkspacePromptVersion(
    first.history,
    first.version.id,
    '人工编辑：停顿后收起手机，镜头保持克制。',
    createdAt,
  );
  const history = await activateWorkspacePromptVersion(edited, edited.core.versions.at(-1).id);
  return JSON.parse(
    JSON.stringify({
      ...draft,
      configuration: director.context.configuration,
      input: director.context.input,
      context: director.context,
      director,
      history,
      executionPackages: [pkg],
    }),
  );
}
