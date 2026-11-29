/** AUTHORED TEST FIXTURES for the M13 execution domain (not production data). */
import type { CreateExecutionTaskInput } from '../execution-task';

export const FIXTURE_AT = '2026-10-11T00:00:00.000Z';

export function fixtureTaskInput(
  overrides: Partial<CreateExecutionTaskInput> = {},
): CreateExecutionTaskInput {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    source: {
      projectId: '22222222-2222-4222-8222-222222222222',
      workKind: 'MOVIE',
      workId: '33333333-3333-4333-8333-333333333333',
      divisionId: '44444444-4444-4444-8444-444444444444',
      segmentId: '55555555-5555-4555-8555-555555555555',
      segmentOrder: 0,
      sceneId: 'scene:core-1',
      shotId: '66666666-6666-4666-8666-666666666666',
      coreShotId: 'shot:core-1',
      generationSegmentId: '77777777-7777-4777-8777-777777777777',
      coreGenerationSegmentId: 'segment:core-1',
      generationPackageId: '88888888-8888-4888-8888-888888888888',
      packageBindingId: '99999999-9999-4999-8999-999999999999',
      workflowPackageId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      workflowRecordId: 'abababab-abab-4bab-8bab-abababababab',
      workflowUnitOrder: 0,
      promptBindingId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      promptVersionId: 'prompt-version:core-1',
    },
    model: {
      targetModel: 'minimax_h3',
      modelVersion: 'h3',
      generationMode: 't2v',
      capabilityVersion: 'capability-1',
    },
    provider: { providerId: 'comfyui', providerName: 'ComfyUI', runtimeKind: 'COMFYUI' },
    endpoint: 'http://127.0.0.1:8188',
    createdAt: FIXTURE_AT,
    ...overrides,
  };
}
