// @vitest-environment jsdom
import { StrictMode } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { FeedbackProvider } from '../shell/FeedbackProvider';
import { confirmLeaveProject } from '../shell/leave-guards';
import { CreativeBrief } from './CreativeBrief';
import { PromptProvider, usePrompt, type PromptValue } from './PromptProvider';
import { PromptU3 } from './PromptU3';
import { requestPromptTargetHandoff } from './prompt-handoff';
import { createFakePromptApi } from './testing/fake-prompt-api';
import { writeStoredScriptTasks } from './script-task-queue';

vi.mock('../api-settings/ApiSettingsProvider', () => ({ useApiSettings: () => ({}) }));
vi.mock('./OutputPanel', () => ({ OutputPanel: () => null }));
vi.mock('./ReferenceMaterials', () => ({ ReferenceMaterials: () => null }));
vi.mock('./ControlBar', () => ({ ControlBar: () => null }));
vi.mock('./ScriptWorkspacePanels', () => ({ ScriptWorkspacePanels: () => null }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
});

function mount(page = false) {
  const fake = createFakePromptApi({ planning: true });
  const setDirty = vi.fn(async () => true);
  const api = {
    ...fake.api,
    worldMapV2: { setDirty },
    portfolio: {
      LOAD: vi.fn(async () => ({
        production: {
          state: {
            works: [{ id: 'drama', kind: 'SHORT_DRAMA' }],
            divisions: [],
            segments: [],
            shots: [],
          },
        },
        sources: { divisions: [] },
      })),
    },
    listScriptDocuments: vi.fn(async () => ({ records: [] })),
  };
  vi.stubGlobal('hairuiboAPI', api);
  let prompt!: PromptValue;
  function Probe(): React.ReactElement | null {
    prompt = usePrompt();
    return page ? null : <CreativeBrief />;
  }
  const slot = {
    project: { ...fake.project, name: null, type: null },
    readOnly: false,
    active: true,
    subRoute: null,
    navigate: vi.fn(),
  };
  render(
    <StrictMode>
      <FeedbackProvider>
        <PromptProvider {...slot}>
          <Probe />
          {page && <PromptU3 {...slot} />}
        </PromptProvider>
      </FeedbackProvider>
    </StrictMode>,
  );
  return { fake, api, setDirty, current: () => prompt };
}

it('saves the last input on immediate window close and allows a failed save to be retried', async () => {
  const { fake, setDirty } = mount();
  const area = await screen.findByRole('textbox', { name: '创作需求' });
  fireEvent.change(area, { target: { value: '最后一句' } });
  expect(setDirty).toHaveBeenCalledWith({ dirty: true });
  fake.promptWorkspace.SAVE.mockRejectedValueOnce(new Error('failed'));
  vi.spyOn(window, 'confirm').mockReturnValue(false);
  await act(async () => {
    expect(await confirmLeaveProject('WINDOW_CLOSE')).toBe(false);
    expect(await confirmLeaveProject('WINDOW_CLOSE')).toBe(true);
  });
  expect(fake.state.input).toMatchObject({ text: '最后一句' });
  expect(setDirty).toHaveBeenLastCalledWith({ dirty: false });
});

it('completes a portfolio handoff across platforms and keeps the chosen episode', async () => {
  requestPromptTargetHandoff({
    projectId: 'p-1',
    workId: 'drama',
    divisionId: 'ep-2',
    divisionKind: 'EPISODE',
  });
  const { current } = mount(true);
  await waitFor(() =>
    expect(current().state.draft?.input).toMatchObject({
      kind: 'SCRIPT',
      portfolioUnit: { id: 'ep-2', kind: 'EPISODE' },
    }),
  );
  expect(current().platform).toBe('SHORT_DRAMA');
});

it('keeps a segment range on rerun and distinguishes an unconfirmed import', async () => {
  const range = {
    portfolioSegmentIds: ['s2', 's3'],
    portfolioSegmentStartOrder: 2,
    portfolioSegmentEndOrder: 3,
    portfolioSegmentSeconds: 20,
  };
  writeStoredScriptTasks('p-1', 'film', 'MOVIE', [
    {
      id: 'one',
      storyId: 'film',
      scriptId: 'script',
      scriptTitle: '剧本',
      sceneTitle: '场一',
      sceneHeadingBlockId: 'heading',
      policy: 'reuse',
      direction: '',
      estimatedSeconds: 20,
      ...range,
      status: 'done',
      importedToPortfolio: false,
      createdAt: new Date().toISOString(),
    },
  ]);
  const { current } = mount(true);
  await waitFor(() => expect(current().state.draft).not.toBeNull());
  act(() => {
    current().change({
      ...current().state.draft!,
      selection: { characters: [], assets: [], storyId: 'film', scriptId: 'script' },
      input: { kind: 'SCRIPT', sceneHeadingBlockId: 'heading' },
    });
  });
  fireEvent.click(await screen.findByRole('tab', { name: /已生成/ }));
  expect(screen.getByText('未确认入库')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: '重新加入队列' }));
  expect(current().taskQueue.state.tasks.find((t) => t.status === 'pending')).toMatchObject(range);
});

it('does not submit a task removed while waiting for the portfolio', async () => {
  const { current, fake, api } = mount();
  await screen.findByRole('textbox', { name: '创作需求' });
  await act(async () => current().store.chooseStory('film'));
  act(() => {
    current().taskQueue.enqueue([
      {
        storyId: 'film',
        scriptId: 'script',
        scriptTitle: '剧本',
        sceneTitle: '场一',
        sceneHeadingBlockId: 'heading',
        policy: 'reuse',
        direction: '',
        estimatedSeconds: 10,
        portfolioSegmentId: 'seg-1',
      },
    ]);
  });
  const id = current().taskQueue.state.tasks[0]!.id;
  await act(async () => {
    const run = current().taskQueue.start();
    expect(api.portfolio.LOAD).toHaveBeenCalledOnce();
    current().taskQueue.remove(id);
    await run;
  });
  expect(fake.promptWorkspace.GENERATE).not.toHaveBeenCalled();
});

it('keeps smart segmentation for a whole scene following a single-segment job', async () => {
  const { current, fake } = mount();
  await screen.findByRole('textbox', { name: '创作需求' });
  await act(async () => current().store.chooseStory('film'));
  const scene = {
    storyId: 'film',
    scriptId: 'script',
    scriptTitle: '剧本',
    sceneTitle: '场一',
    sceneHeadingBlockId: 'heading',
    policy: 'reuse' as const,
    direction: '',
    estimatedSeconds: 10,
  };
  act(() => {
    current().store.setControls({ smartSegmentation: true });
    current().taskQueue.enqueue([
      { ...scene, portfolioSegmentId: 'seg-1' },
      { ...scene, sceneHeadingBlockId: 'heading-2', sceneTitle: '场二' },
    ]);
  });
  await act(async () => current().taskQueue.start());
  expect(fake.promptWorkspace.GENERATE).toHaveBeenCalledTimes(2);
  expect(fake.promptWorkspace.GENERATE.mock.calls[1]?.[0].draft['controls']).toMatchObject({
    smartSegmentation: true,
  });
});
