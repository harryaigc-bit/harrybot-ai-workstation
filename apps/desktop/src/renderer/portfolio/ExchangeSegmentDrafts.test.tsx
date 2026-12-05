/** @vitest-environment jsdom */
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { EXCHANGE_SEGMENT_NOTE_PREFIX } from '../../shared/gemini-exchange';
import { ExchangeSegmentDrafts } from './ExchangeSegmentDrafts';
import { portfolioUiFixture } from './portfolio-test-fixture';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function setup(empty: boolean): ReturnType<typeof portfolioUiFixture> {
  const fixture = portfolioUiFixture();
  const state = fixture.state.production!.state;
  const sceneId = fixture.state.navigation!.actOrEpisodeId!;
  const divisionIndex = state.divisions.findIndex((item) => item.id === sceneId);
  state.divisions[divisionIndex] = { ...state.divisions[divisionIndex]!, kind: 'SCENE' };
  if (empty) state.segments.splice(0);
  const note = (segmentIndex: number, durationSec: number) => ({
    id: 'note-' + segmentIndex,
    origin: 'IMPORTED',
    anchorId: sceneId,
    title: EXCHANGE_SEGMENT_NOTE_PREFIX + segmentIndex,
    body: JSON.stringify({
      sceneRef: sceneId, segmentIndex, durationSec,
      generationMode: 't2v', targetVideoModel: 'veo_3_1',
      referenceBindings: { sceneAndPropsFirst: [], charactersAndLooksSecond: [] },
      finalCompiledPromptZh: '渡口夜景',
    }),
  });
  vi.stubGlobal('hairuiboAPI', {
    listWritingNotes: vi.fn(async () => ({ records: [note(2, 8), note(1, 7)] })),
  });
  render(<ExchangeSegmentDrafts {...fixture} />);
  return fixture;
}

it('applies the reviewed durations only after confirmation, without rebinding anything or retrying a conflict', async () => {
  const fixture = setup(true);
  const review = await screen.findByRole('button', { name: '审阅并确认分段', hidden: true });
  expect(fixture.mutate).not.toHaveBeenCalled();

  fireEvent.click(review);
  expect(screen.getByRole('dialog', { name: '确认创建分段' }).textContent).toContain('7、8 秒');
  expect(fixture.mutate).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '创建分段' }));
  await waitFor(() => expect(fixture.mutate).toHaveBeenCalledWith({
    action: 'align-scene-duration',
    workId: fixture.state.navigation!.workId,
    actOrEpisodeId: fixture.state.navigation!.actOrEpisodeId,
    targetDurationSeconds: 15,
    maxSegmentSeconds: 8,
    replaceEmptySegments: false,
    segmentDurations: [7, 8],
  }, { retryOnRevision: false }));
});

it('keeps proposals as reference material when the scene already has segments', async () => {
  const fixture = setup(false);
  await screen.findByText('Gemini 分段草稿（2 段）');
  expect(screen.queryByRole('button', { name: '审阅并确认分段', hidden: true })).toBeNull();
  expect(fixture.mutate).not.toHaveBeenCalled();
});

it('shows the scene proposals for an episode when Electron returns paginated story records', async () => {
  const fixture = portfolioUiFixture();
  const state = fixture.state.production!.state;
  const actId = fixture.state.navigation!.actOrEpisodeId!;
  const divisionIndex = state.divisions.findIndex((item) => item.id === actId);
  state.divisions[divisionIndex] = { ...state.divisions[divisionIndex]!, kind: 'EPISODE' };
  const sequenceId = 'sequence-a';
  const sceneId = 'scene-a';
  vi.stubGlobal('hairuiboAPI', {
    listSequences: vi.fn(async () => ({ records: [{ id: sequenceId, actId }], total: 1 })),
    listScenes: vi.fn(async () => ({ records: [{ id: sceneId, sequenceId, title: '雨夜渡口' }], total: 1 })),
    listWritingNotes: vi.fn(async () => ({ records: [{
      id: 'episode-draft',
      origin: 'IMPORTED',
      anchorId: sceneId,
      title: EXCHANGE_SEGMENT_NOTE_PREFIX + '1',
      body: JSON.stringify({
        sceneRef: sceneId, segmentIndex: 1, durationSec: 7,
        generationMode: 't2v', targetVideoModel: 'veo_3_1',
        referenceBindings: { sceneAndPropsFirst: [], charactersAndLooksSecond: [] },
        finalCompiledPromptZh: '前景是雨中的油灯。',
      }),
    }] })),
  });
  render(<ExchangeSegmentDrafts {...fixture} />);
  await screen.findByText('Gemini 分段草稿（1 段）');
  expect(screen.getByText('雨夜渡口')).toBeTruthy();
  expect(fixture.mutate).not.toHaveBeenCalled();
});
