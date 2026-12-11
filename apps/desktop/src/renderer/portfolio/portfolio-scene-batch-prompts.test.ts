import { expect, it, vi } from 'vitest';
import { generateScenePromptsInBatches } from './portfolio-scene-batch-prompts';
import { regeneratePortfolioSegmentInPlace } from './portfolio-segment-regenerate';
import type { PortfolioStore } from './portfolio-store';

vi.mock('./portfolio-segment-regenerate', () => ({
  regeneratePortfolioSegmentInPlace: vi.fn(),
}));

function fixture() {
  const segments = ['beat-a', 'beat-b'].map((id, order) => ({
    id,
    order,
    actOrEpisodeId: 'scene',
    state: 'ACTIVE',
    productionMode: 'COVERAGE',
  }));
  const shots = segments.flatMap(({ id }) =>
    [1, 2, 3].map((order) => ({
      segmentId: id,
      shotId: id + '-' + order,
      state: 'ACTIVE',
      label: '机位 ' + order,
      order,
    })),
  );
  const mutate = vi.fn(async (_command: unknown) => true);
  const store = {
    mutate,
    refreshStructure: vi.fn(),
    getState: () => ({ production: { state: { segments, shots } } }),
  };
  return {
    mutate,
    run: () =>
      generateScenePromptsInBatches({
        projectId: 'project',
        sessionId: 'session',
        workId: 'work',
        divisionId: 'scene',
        divisionKind: 'SCENE',
        divisionTitle: '测试场次',
        workKind: 'MOVIE',
        store: store as unknown as PortfolioStore,
      }),
  };
}

it('writes each beat once after compiling its three camera angles', async () => {
  const { mutate, run } = fixture();
  vi.mocked(regeneratePortfolioSegmentInPlace).mockImplementation(async ({ portfolioShotId }) => ({
    kind: 'bind',
    hadAdopted: false,
    versionIds: [portfolioShotId + '-prompt'],
  }));
  await expect(run()).resolves.toMatchObject({ completed: 6, cancelled: false });
  expect(
    mutate.mock.calls.map(([command]) => (command as { bindings: unknown[] }).bindings.length),
  ).toEqual([3, 3]);
});

it('preserves successfully compiled camera angles before reporting a later compilation error', async () => {
  const { mutate, run } = fixture();
  vi.mocked(regeneratePortfolioSegmentInPlace)
    .mockResolvedValueOnce({ kind: 'bind', hadAdopted: false, versionIds: ['saved-prompt'] })
    .mockRejectedValueOnce(new Error('机位编译失败'));
  await expect(run()).rejects.toThrow('机位编译失败');
  expect(mutate).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      bindings: [{ segmentId: 'beat-a', shotId: 'beat-a-1', promptVersionId: 'saved-prompt' }],
    }),
  );
});
