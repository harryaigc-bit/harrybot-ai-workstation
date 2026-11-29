import { expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { PORTFOLIO_CHANNELS } from '@hairuibo/ipc-contracts';
import { validatePortfolioRequest } from './portfolio-request-guard';
const base = {
  projectId: randomUUID(),
  sessionId: 'current-session',
  requestId: randomUUID(),
  revision: 0,
};
const segment = { workId: randomUUID(), actOrEpisodeId: randomUUID(), segmentId: randomUUID() };
const valid = {
  ...base,
  command: { action: 'create-division', workId: randomUUID(), title: '第一幕' },
};
it('accepts bounded business selections without caller-owned replacement facts', () => {
  expect(() => validatePortfolioRequest(PORTFOLIO_CHANNELS.MUTATE, valid)).not.toThrow();
  expect(() =>
    validatePortfolioRequest(PORTFOLIO_CHANNELS.SEGMENT_VIEW, { ...base, ...segment }),
  ).not.toThrow();
  expect(() =>
    validatePortfolioRequest(PORTFOLIO_CHANNELS.MUTATE, {
      ...base,
      command: { action: 'resize-segment', ...segment, durationSeconds: 90.5 },
    }),
  ).not.toThrow();
});
it.each([
  { ...valid, apiKey: 'never transport credentials' },
  { ...valid, revision: -1 },
  { ...valid, sessionId: [] },
  { ...valid, command: { ...valid.command, directorIR: {} } },
  { ...valid, command: { action: 'create-division', workId: 'invalid', title: '第一幕' } },
  // the 作品集 no longer creates works: the command is gone from the surface
  { ...valid, command: { action: 'create-work', kind: 'MOVIE', title: '新作品' } },
  { ...valid, command: { action: 'create-segment', ...segment, durationSeconds: 30 } },
  {
    ...valid,
    command: {
      action: 'add-node',
      ...segment,
      label: '超过十二个字符的中文节点标签',
      timeSeconds: 30,
    },
  },
  {
    ...valid,
    command: {
      action: 'create-package',
      ...segment,
      shotId: randomUUID(),
      generationSegmentId: randomUUID(),
    },
  },
  {
    ...valid,
    command: {
      action: 'attach-result',
      ...segment,
      shotId: randomUUID(),
      generationSegmentId: randomUUID(),
      packageBindingId: randomUUID(),
      input: { status: 'FAILED', failure: '失败', assetId: randomUUID() },
    },
  },
])(
  'rejects malformed, extra facts, missing capability and nested foreign-shaped request %#',
  (request) => {
    expect(() => validatePortfolioRequest(PORTFOLIO_CHANNELS.MUTATE, request)).toThrow();
  },
);
it('rejects unknown channels, raw media paths, coercible enums and malformed parent IDs', () => {
  expect(() =>
    validatePortfolioRequest(PORTFOLIO_CHANNELS.MEDIA, {
      ...base,
      assetId: randomUUID(),
      path: 'C:/private/file',
    }),
  ).toThrow();
  expect(() =>
    validatePortfolioRequest(PORTFOLIO_CHANNELS.SEGMENT_VIEW, {
      ...base,
      ...segment,
      workId: 'not-id',
    }),
  ).toThrow();
});

it('accepts canonical prompt version IDs in a bounded fill batch, and rejects paths or duplicates', () => {
  const request = {
    ...base,
    command: {
      action: 'fill-prompts',
      workId: segment.workId,
      actOrEpisodeId: segment.actOrEpisodeId,
      resultId: randomUUID(),
      versionIds: ['pver_first', 'pver_second'],
    },
  };
  expect(() => validatePortfolioRequest(PORTFOLIO_CHANNELS.MUTATE, request)).not.toThrow();
  for (const ids of [[], ['pver_first', 'pver_first'], ['../../private'], [{}]])
    expect(() =>
      validatePortfolioRequest(PORTFOLIO_CHANNELS.MUTATE, {
        ...request,
        command: { ...request.command, versionIds: ids },
      }),
    ).toThrow();
  for (const mode of ['auto', 'update-existing', 'append']) {
    expect(() =>
      validatePortfolioRequest(PORTFOLIO_CHANNELS.MUTATE, {
        ...request,
        command: { ...request.command, mode },
      }),
    ).not.toThrow();
  }
  expect(() =>
    validatePortfolioRequest(PORTFOLIO_CHANNELS.MUTATE, {
      ...request,
      command: { ...request.command, mode: 'overwrite' },
    }),
  ).not.toThrow();
  expect(() =>
    validatePortfolioRequest(PORTFOLIO_CHANNELS.MUTATE, {
      ...request,
      command: { ...request.command, mode: 'invalid-mode' },
    }),
  ).toThrow();
});

it('validates restore-scene-snapshot command', () => {
  expect(() =>
    validatePortfolioRequest(PORTFOLIO_CHANNELS.MUTATE, {
      ...base,
      command: {
        action: 'restore-scene-snapshot',
        workId: segment.workId,
        actOrEpisodeId: segment.actOrEpisodeId,
        snapshotId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      },
    }),
  ).not.toThrow();
  expect(() =>
    validatePortfolioRequest(PORTFOLIO_CHANNELS.MUTATE, {
      ...base,
      command: {
        action: 'restore-scene-snapshot',
        workId: segment.workId,
        actOrEpisodeId: segment.actOrEpisodeId,
      },
    }),
  ).toThrow();
});

it('accepts valid align-scene-duration and sync-scene-assets commands and rejects malformed payloads', () => {
  expect(() =>
    validatePortfolioRequest(PORTFOLIO_CHANNELS.MUTATE, {
      ...base,
      command: {
        action: 'align-scene-duration',
        workId: segment.workId,
        actOrEpisodeId: segment.actOrEpisodeId,
        targetDurationSeconds: 480,
        maxSegmentSeconds: 15,
        replaceEmptySegments: true,
      },
    }),
  ).not.toThrow();
  expect(() =>
    validatePortfolioRequest(PORTFOLIO_CHANNELS.MUTATE, {
      ...base,
      command: {
        action: 'sync-scene-assets',
        workId: segment.workId,
        actOrEpisodeId: segment.actOrEpisodeId,
      },
    }),
  ).not.toThrow();
  expect(() =>
    validatePortfolioRequest(PORTFOLIO_CHANNELS.MUTATE, {
      ...base,
      command: {
        action: 'sync-scene-assets',
        workId: segment.workId,
        actOrEpisodeId: segment.actOrEpisodeId,
        segmentId: segment.segmentId,
      },
    }),
  ).not.toThrow();
  expect(() =>
    validatePortfolioRequest(PORTFOLIO_CHANNELS.MUTATE, {
      ...base,
      command: {
        action: 'sync-scene-assets',
        workId: segment.workId,
        actOrEpisodeId: segment.actOrEpisodeId,
        segmentId: 'not-a-uuid',
      },
    }),
  ).toThrow();
  expect(() =>
    validatePortfolioRequest(PORTFOLIO_CHANNELS.MUTATE, {
      ...base,
      command: {
        action: 'align-scene-duration',
        workId: segment.workId,
        actOrEpisodeId: segment.actOrEpisodeId,
        targetDurationSeconds: 0,
      },
    }),
  ).toThrow();
  expect(() =>
    validatePortfolioRequest(PORTFOLIO_CHANNELS.MUTATE, {
      ...base,
      command: {
        action: 'sync-scene-assets',
        workId: segment.workId,
      },
    }),
  ).toThrow();
  expect(() =>
    validatePortfolioRequest(PORTFOLIO_CHANNELS.MUTATE, {
      ...base,
      command: {
        action: 'remove-segment',
        ...segment,
        confirmArchive: true,
      },
    }),
  ).not.toThrow();
  expect(() =>
    validatePortfolioRequest(PORTFOLIO_CHANNELS.MUTATE, {
      ...base,
      command: {
        action: 'clear-scene-segments',
        workId: segment.workId,
        actOrEpisodeId: segment.actOrEpisodeId,
        confirmArchive: true,
      },
    }),
  ).not.toThrow();
  expect(() =>
    validatePortfolioRequest(PORTFOLIO_CHANNELS.MUTATE, {
      ...base,
      command: {
        action: 'clear-scene-segments',
        workId: segment.workId,
      },
    }),
  ).toThrow();
  expect(() =>
    validatePortfolioRequest(PORTFOLIO_CHANNELS.MUTATE, {
      ...base,
      command: {
        action: 'align-scene-duration',
        workId: segment.workId,
        actOrEpisodeId: segment.actOrEpisodeId,
        targetDurationSeconds: 29,
        maxSegmentSeconds: 15,
        replaceEmptySegments: true,
        segmentDurations: [8, 12, 9],
      },
    }),
  ).not.toThrow();
  for (const badDurations of [[], [3, 10], [10, 35]]) {
    expect(() =>
      validatePortfolioRequest(PORTFOLIO_CHANNELS.MUTATE, {
        ...base,
        command: {
          action: 'align-scene-duration',
          workId: segment.workId,
          actOrEpisodeId: segment.actOrEpisodeId,
          targetDurationSeconds: 20,
          segmentDurations: badDurations,
        },
      }),
    ).toThrow();
  }
  expect(() =>
    validatePortfolioRequest(PORTFOLIO_CHANNELS.MUTATE, {
      ...base,
      command: {
        action: 'delete-scene-snapshot',
        workId: segment.workId,
        actOrEpisodeId: segment.actOrEpisodeId,
        snapshotId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      },
    }),
  ).not.toThrow();
  expect(() =>
    validatePortfolioRequest(PORTFOLIO_CHANNELS.MUTATE, {
      ...base,
      command: {
        action: 'archive-prompt',
        ...segment,
        bindingId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      },
    }),
  ).not.toThrow();
});
