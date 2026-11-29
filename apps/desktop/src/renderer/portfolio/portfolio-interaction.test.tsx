/** @vitest-environment jsdom */
import { afterEach, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { Simulate } from 'react-dom/test-utils';
import { PortfolioProductionView } from './portfolio-production-view';
import { compactActTitle, compactSceneTitle } from './portfolio-unit-title';
import { PortfolioTimeline } from './portfolio-timeline';
import { PortfolioNodeEditor } from './portfolio-node-editor';
import { PortfolioCharacterPanel } from './portfolio-character-panel';
import { PortfolioCharacterEditor } from './portfolio-character-editor';
import { portfolioUiFixture } from './portfolio-test-fixture';
vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
const roots: ReturnType<typeof createRoot>[] = [];
function container(): HTMLDivElement {
  const element = document.createElement('div');
  document.body.append(element);
  return element;
}
async function render(element: React.ReactElement): Promise<HTMLDivElement> {
  const target = container(),
    root = createRoot(target);
  roots.push(root);
  await act(async () => {
    root.render(element);
  });
  return target;
}
function required<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error('Missing rendered test control.');
  return value;
}
afterEach(async () => {
  await act(async () => {
    for (const root of roots.splice(0)) root.unmount();
  });
  document.body.replaceChildren();
});
it('editing a nonadjacent node first selects its own active boundary segment for drafts', async () => {
  const f = portfolioUiFixture(),
    business = required(f.state.production).state;
  const previous = required(business.nodes[1]);
  const later = {
    ...previous,
    id: crypto.randomUUID(),
    order: 2,
    timeSeconds: 900,
    label: '后续节点',
  };
  business.nodes.push(later);
  const part = {
    ...required(business.segments[0]),
    id: crypto.randomUUID(),
    order: 1,
    startNodeId: previous.id,
    endNodeId: later.id,
    durationSeconds: 300,
  };
  business.segments.push(part);
  const dom = await render(<PortfolioTimeline state={f.state} store={f.store} />);
  const node = required(dom.querySelector<HTMLButtonElement>('[aria-label="节点 后续节点"]'));
  await act(async () => Simulate.contextMenu(node, { clientX: 100, clientY: 100 }));
  await act(async () =>
    required(
      [...dom.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find(
        (item) => item.textContent === '编辑节点',
      ),
    ).click(),
  );
  expect(f.store.navigate).toHaveBeenCalledWith({
    selectedNodeId: later.id,
    selectedSegmentId: part.id,
  });
});
it('midpoint plus selects that stable business segment and opens management', async () => {
  const f = portfolioUiFixture(),
    dom = await render(<PortfolioTimeline state={f.state} store={f.store} />);
  await act(async () => required(dom.querySelector<HTMLButtonElement>('.pf-segment-plus')).click());
  expect(f.selectSegment).toHaveBeenCalledWith(f.state.navigation?.selectedSegmentId, true);
});
it('the timeline start stays fixed when dragged and its time is read-only in the editor', async () => {
  const f = portfolioUiFixture(),
    dom = await render(<PortfolioTimeline state={f.state} store={f.store} />);
  const node = required(dom.querySelector<HTMLButtonElement>('.pf-node'));
  node.setPointerCapture = vi.fn();
  await act(async () => Simulate.pointerDown(node, { button: 0, clientX: 100 }));
  await act(async () => Simulate.pointerMove(node, { clientX: 2000 }));
  await act(async () => Simulate.pointerUp(node, {}));
  expect(f.mutate).not.toHaveBeenCalled();
  await act(async () => Simulate.doubleClick(node));
  expect(required(dom.querySelector<HTMLInputElement>('[aria-label="节点时间"]')).readOnly).toBe(
    true,
  );
});
it('right pointer never drags, right-click offers edit and protects the minimum two nodes', async () => {
  const f = portfolioUiFixture(),
    dom = await render(<PortfolioTimeline state={f.state} store={f.store} />);
  const node = required(dom.querySelector<HTMLButtonElement>('.pf-node'));
  await act(async () => Simulate.pointerDown(node, { button: 2, clientX: 100 }));
  expect(f.mutate).not.toHaveBeenCalled();
  await act(async () => Simulate.contextMenu(node, { clientX: 100, clientY: 100 }));
  const buttons = [...dom.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')];
  expect(buttons.map((item) => item.textContent)).toContain('编辑节点');
  expect(required(buttons.find((item) => item.textContent === '删除节点')).disabled).toBe(true);
});
it('node input truncates by Unicode characters, preserves a separate draft and sends the bounded edit', async () => {
  const f = portfolioUiFixture(),
    node = required(f.state.production?.state.nodes[0]);
  const dom = await render(
    <PortfolioNodeEditor
      state={f.state}
      store={f.store}
      node={node}
      time={node.timeSeconds}
      onClose={() => {}}
    />,
  );
  const input = required(dom.querySelector<HTMLInputElement>('[aria-label="节点名称"]'));
  await act(async () => {
    input.value = '甲乙丙丁戊己庚辛壬癸😀😃😄';
    Simulate.change(input);
  });
  expect(Array.from(input.value)).toHaveLength(12);
  await act(async () => Simulate.blur(input));
  expect(f.saveDraft).toHaveBeenCalledWith(
    expect.objectContaining({ nodeId: node.id, label: '甲乙丙丁戊己庚辛壬癸😀😃' }),
    undefined,
  );
  await act(async () => Simulate.submit(required(dom.querySelector('form'))));
  expect(f.mutate).toHaveBeenCalledWith(
    expect.objectContaining({
      action: 'edit-node',
      nodeId: node.id,
      patch: { label: '甲乙丙丁戊己庚辛壬癸😀😃', timeSeconds: 0 },
      consumeDraft: { segmentId: f.state.navigation?.selectedSegmentId, revision: 1 },
    }),
  );
});
it('character source update does not auto-sync and explicit sync calls the formal work operation', async () => {
  const f = portfolioUiFixture(),
    binding = required(f.state.production?.state.characterBindings[0]);
  required(f.state.segmentView).characters = [
    { binding, snapshot: null, sourceGap: false, updateAvailable: true },
  ];
  const dom = await render(<PortfolioCharacterPanel state={f.state} store={f.store} />);
  expect(f.mutate).not.toHaveBeenCalled();
  const button = required(
    [...dom.querySelectorAll('button')].find((item) => item.textContent === '一键同步'),
  );
  await act(async () => button.click());
  expect(f.mutate).toHaveBeenCalledWith({
    action: 'sync-character',
    workId: binding.workId,
    characterId: binding.characterId,
  });
});
it('choosing no Character state explicitly clears the existing segment state association', async () => {
  const f = portfolioUiFixture(),
    binding = required(f.state.production?.state.characterBindings[0]);
  binding.stateId = '00000013-1000-4000-8000-000000000000';
  required(f.state.sources).characters = [
    {
      id: binding.characterId,
      label: '库角色',
      states: [{ id: binding.stateId, label: '既有状态' }],
    },
  ];
  const existing = { binding, snapshot: null, sourceGap: false, updateAvailable: false };
  const dom = await render(
    <PortfolioCharacterEditor
      state={f.state}
      store={f.store}
      existing={existing}
      onClose={() => {}}
    />,
  );
  const select = required(dom.querySelector<HTMLSelectElement>('[aria-label="角色状态"]'));
  await act(async () => {
    select.value = '';
    Simulate.change(select);
  });
  await act(async () => Simulate.submit(required(dom.querySelector('form'))));
  const command = f.mutate.mock.calls[0]?.[0];
  expect(Object.hasOwn(command.patch, 'stateId')).toBe(true);
  expect(command.patch.stateId).toBeUndefined();
  expect(Object.hasOwn(command.patch, 'relationshipNotes')).toBe(true);
  expect(command.patch.relationshipNotes).toBeUndefined();
});

it('shortens numbered outline titles while preserving numbering and unstructured names', () => {
  expect(compactActTitle('第二幕：暗涌·各自藏起的旧伤疤（00:30-01:00）', 2)).toBe('第二幕 · 暗涌');
  expect(compactSceneTitle('第2场：白衬衫谎言与天台画仙', 1)).toBe('第2场 · 白衬衫谎言');
  expect(compactSceneTitle('场 12 · 停在03:17的怀表与双重托付', 1)).toBe(
    '第12场 · 停在03:17的怀表',
  );
  expect(compactSceneTitle('屋檐下', 7)).toBe('第7场 · 屋檐下');
  expect(compactActTitle('远行·散作满天星火', 6)).toBe('第六幕 · 远行');
  expect(compactActTitle('第三幕', 3)).toBe('第三幕');
});

it('switches scene configuration tabs without replacing tool drafts or performing mutations', async () => {
  const f = portfolioUiFixture();
  const dom = await render(
    <PortfolioProductionView
      state={f.state}
      store={f.store}
      sceneMode
      onOpenPrompt={() => undefined}
    />,
  );
  expect(
    [...dom.querySelectorAll('.pf-config-pane > [data-panel]')].map((item) =>
      item.getAttribute('data-panel'),
    ),
  ).toEqual(['PROMPT', 'CHARACTER', 'MATERIAL']);
  const tabs = dom.querySelectorAll<HTMLButtonElement>('[role="tab"]');
  expect(tabs[0]?.getAttribute('aria-selected')).toBe('true');
  const characters = required(dom.querySelector('[data-panel="CHARACTER"]'));
  await act(async () => required(tabs[1]).click());
  expect(tabs[1]?.getAttribute('aria-selected')).toBe('true');
  expect(characters.closest<HTMLElement>('[role="tabpanel"]')?.hidden).toBe(false);
  expect(
    dom.querySelector('[data-panel="PROMPT"]')?.closest<HTMLElement>('[role="tabpanel"]')?.hidden,
  ).toBe(true);
  await act(async () => Simulate.keyDown(required(tabs[1]), { key: 'ArrowRight' }));
  expect(tabs[2]?.getAttribute('aria-selected')).toBe('true');
  expect(document.activeElement).toBe(tabs[2]);
  expect(dom.querySelector('[data-panel="CHARACTER"]')).toBe(characters);
  expect(dom.querySelector('.pf-side-preview')).not.toBeNull();
  expect(f.mutate).not.toHaveBeenCalled();
});

it('submits preset and custom movie segment durations through the existing create action', async () => {
  const f = portfolioUiFixture();
  const data = required(f.state.production).state;
  data.timelines = [];
  data.nodes = [];
  data.segments = [];
  const dom = await render(<PortfolioTimeline state={f.state} store={f.store} sceneMode />);
  const choose = async (text: string) => {
    const toggle = required(dom.querySelector<HTMLButtonElement>('[aria-label="选择新增段时长"]'));
    if (toggle.getAttribute('aria-expanded') !== 'true') await act(async () => toggle.click());
    const button = required(
      [...dom.querySelectorAll<HTMLButtonElement>('.pf-duration-presets button')].find(
        (b) => b.textContent === text,
      ),
    );
    await act(async () => button.click());
  };
  expect(dom.querySelector('.pf-create-segment')?.textContent).toContain('10秒');
  const form = required(dom.querySelector('form'));
  await act(async () => Simulate.submit(form));
  expect(f.mutate).toHaveBeenLastCalledWith(
    expect.objectContaining({ action: 'create-segment', durationSeconds: 10 }),
  );
  await choose('15 秒');
  await act(async () => Simulate.submit(form));
  expect(f.mutate).toHaveBeenLastCalledWith(expect.objectContaining({ durationSeconds: 15 }));
  await choose('自定义');
  const input = required(dom.querySelector<HTMLInputElement>('[aria-label="新增段时长"]'));
  await act(async () => {
    input.value = '7.5';
    Simulate.change(input);
  });
  await act(async () => Simulate.submit(form));
  expect(f.mutate).toHaveBeenLastCalledWith(expect.objectContaining({ durationSeconds: 7.5 }));
});
it('selects an existing scene interval and opens a separate midpoint split action', async () => {
  const f = portfolioUiFixture();
  const segmentId = f.state.navigation?.selectedSegmentId;
  required(f.state.navigation).selectedSegmentId = null;
  const dom = await render(<PortfolioTimeline state={f.state} store={f.store} sceneMode />);
  await act(async () =>
    required(dom.querySelector<HTMLButtonElement>('.pf-scene-segment')).click(),
  );
  expect(f.selectSegment).toHaveBeenCalledWith(segmentId);
  expect(dom.querySelector('.pf-segment-plus,.pf-segment-switch')).toBeNull();
  expect(dom.querySelector('.pf-node,.pf-timeline-line')).toBeNull();
  expect(dom.querySelector('.pf-scene-segment-time')?.textContent).toBe('0:00');
  await act(async () => required(dom.querySelector<HTMLButtonElement>('.pf-insert-node')).click());
  expect(required(dom.querySelector<HTMLInputElement>('[aria-label="节点时间"]')).value).toBe('10');
  expect(f.mutate).not.toHaveBeenCalled();
});
it('shows playable scene media immediately beside the configuration tabs', async () => {
  const f = portfolioUiFixture();
  const binding = {
    ...required(required(f.state.production).state.results[0]),
    status: 'SUCCEEDED' as const,
    assetId: 'test-video',
  };
  required(f.state.segmentView).results = [
    { binding, status: 'SUCCEEDED', sourceGap: false, adopted: true },
  ];
  const media = vi.fn(async () => ({ mimeType: 'video/mp4', data: 'AAAA' }));
  Object.assign(f.store, { scope: () => ({}), api: { portfolio: { MEDIA: media } } });
  const dom = await render(
    <PortfolioProductionView
      state={f.state}
      store={f.store}
      sceneMode
      onOpenPrompt={() => undefined}
    />,
  );
  expect(dom.querySelector('details.pf-scene-video')).toBeNull();
  expect(media).toHaveBeenCalledTimes(1);
  expect(dom.querySelector('video')?.getAttribute('src')).toBe('data:video/mp4;base64,AAAA');
  expect(dom.querySelectorAll('.pf-management [role="tab"]')).toHaveLength(3);
  expect(dom.querySelectorAll('.pf-side-preview .pf-vt-stabs [role="tab"]')).toHaveLength(2);
  expect(dom.querySelector('.pf-side-preview video')).not.toBeNull();
});

it('a saved selected-node draft stays closed until explicitly editing and retains its text', async () => {
  const f = portfolioUiFixture(),
    node = required(f.state.production?.state.nodes[1]);
  required(f.state.navigation).selectedNodeId = node.id;
  const selected = required(f.state.navigation);
  f.state.draft = {
    id: 'saved-draft',
    projectId: node.projectId,
    revision: 1,
    updatedAt: '',
    state: {
      schemaVersion: 'hairuibo-portfolio-draft/1',
      projectId: node.projectId,
      workId: node.workId,
      actOrEpisodeId: node.actOrEpisodeId,
      segmentId: required(selected.selectedSegmentId),
      nodeId: node.id,
      label: '保留的草稿',
      timeSeconds: 5,
    },
  };
  const dom = await render(<PortfolioTimeline state={f.state} store={f.store} />);
  expect(dom.querySelector('.pf-modal-backdrop')).toBeNull();
  const button = required(dom.querySelectorAll<HTMLButtonElement>('.pf-node')[1]);
  await act(async () => button.click());
  expect(dom.querySelector('.pf-modal-backdrop')).toBeNull();
  await act(async () => Simulate.doubleClick(button));
  expect(required(dom.querySelector<HTMLInputElement>('[aria-label="节点名称"]')).value).toBe(
    '保留的草稿',
  );
  expect(required(dom.querySelector<HTMLInputElement>('[aria-label="节点时间"]')).value).toBe('5');
  expect(f.mutate).not.toHaveBeenCalled();
});
it('fits the timeline to the available width and exposes settings above the track', async () => {
  const original = globalThis.ResizeObserver;
  let resize: (width: number) => void = () => {};
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: (entries: unknown[]) => void) {
        resize = (width) => callback([{ contentRect: { width } }]);
      }
      observe() {}
      disconnect() {}
    },
  );
  try {
    const f = portfolioUiFixture();
    required(f.state.production?.state.timelines[0]).totalDurationSeconds = 1200;
    const dom = await render(<PortfolioTimeline state={f.state} store={f.store} sceneMode />);
    await act(async () => resize(1040));
    expect(required(dom.querySelector<HTMLElement>('.pf-timeline-track')).style.width).toBe(
      '1040px',
    );
    expect(required(dom.querySelectorAll<HTMLElement>('.pf-segment-boundary')[0]).style.left).toBe(
      '1008px',
    );
    await act(async () => resize(640));
    expect(required(dom.querySelector<HTMLElement>('.pf-timeline-track')).style.width).toBe(
      '640px',
    );
    expect(dom.querySelector('.pf-settings-disclosure')).toBeNull();
    const settings = required(dom.querySelector('.pf-timeline-settings'));
    expect(dom.querySelector('[aria-label="时间线设置"]')).toBeNull();
    const titleGroup = required(dom.querySelector('.pf-track-title-group'));
    const total = required(titleGroup.querySelector<HTMLInputElement>('[aria-label="总时长"]'));
    expect(total.value).toBe('1200');
    await act(async () => {
      total.value = '1300';
      Simulate.change(total);
    });
    await act(async () => Simulate.submit(required(total.closest('form'))));
    expect(f.mutate).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'timeline-settings',
        patch: { totalDurationSeconds: 1300 },
      }),
    );
    expect(settings.querySelector('[aria-label="时间比例"]')).toBeNull();
    expect(
      required(dom.querySelector('.pf-timeline-scroll')).compareDocumentPosition(settings) &
        Node.DOCUMENT_POSITION_PRECEDING,
    ).toBeTruthy();
  } finally {
    vi.stubGlobal('ResizeObserver', original);
  }
});

it('an ordinary node still drags and stays after its preceding boundary', async () => {
  const f = portfolioUiFixture(),
    dom = await render(<PortfolioTimeline state={f.state} store={f.store} />);
  const node = required(dom.querySelectorAll<HTMLButtonElement>('.pf-node')[1]);
  node.setPointerCapture = vi.fn();
  await act(async () => Simulate.pointerDown(node, { button: 0, clientX: 800 }));
  await act(async () => Simulate.pointerMove(node, { clientX: -1000 }));
  await act(async () => Simulate.pointerUp(node, {}));
  expect(f.mutate).toHaveBeenCalledWith(
    expect.objectContaining({
      action: 'resize-segment',
      segmentId: f.state.production?.state.segments[0]?.id,
      durationSeconds: 5,
    }),
  );
  expect(dom.querySelector('.pf-modal-backdrop')).toBeNull();
});

it('wheel zoom is bounded, remains local to the timeline and leaves business timing intact', async () => {
  const f = portfolioUiFixture(),
    before = structuredClone(f.state.production);
  Object.assign(f.store, { flushNavigation: vi.fn(async () => {}) });
  const dom = await render(<PortfolioTimeline state={f.state} store={f.store} sceneMode />);
  const scroll = required(dom.querySelector<HTMLElement>('.pf-timeline-scroll'));
  Object.defineProperty(scroll, 'clientWidth', { value: 784 });
  const viewport = vi.fn((patch: object) => {
    Object.assign(required(f.state.navigation), patch);
    required(roots.at(-1)).render(<PortfolioTimeline state={f.state} store={f.store} sceneMode />);
  });
  f.store.viewport = viewport;
  const up = new WheelEvent('wheel', {
    deltaY: -120,
    clientX: 400,
    bubbles: true,
    cancelable: true,
  });
  await act(async () => scroll.dispatchEvent(up));
  expect(up.defaultPrevented).toBe(true);
  expect(required(f.state.navigation).timelineScale).toBeGreaterThan(1);
  expect(
    parseFloat(required(dom.querySelector<HTMLElement>('.pf-timeline-track')).style.width),
  ).toBeGreaterThan(784);
  await act(async () =>
    scroll.dispatchEvent(
      new WheelEvent('wheel', { deltaY: -100000, clientX: 400, bubbles: true, cancelable: true }),
    ),
  );
  expect(required(f.state.navigation).timelineScale).toBe(8);
  await act(async () =>
    scroll.dispatchEvent(
      new WheelEvent('wheel', { deltaY: 100000, clientX: 400, bubbles: true, cancelable: true }),
    ),
  );
  expect(required(f.state.navigation).timelineScale).toBe(0.5);
  const outside = new WheelEvent('wheel', { deltaY: -120, bubbles: true, cancelable: true });
  await act(async () => dom.dispatchEvent(outside));
  expect(outside.defaultPrevented).toBe(false);
  expect(required(f.state.navigation).timelineScale).toBe(0.5);
  expect(f.state.production).toEqual(before);
  expect(f.mutate).not.toHaveBeenCalled();
});

it('keeps short scene blocks selectable without visible line or node markers', async () => {
  const f = portfolioUiFixture(),
    data = required(f.state.production).state;
  const end = required(data.nodes[1]),
    part = required(data.segments[0]);
  const middle = { ...end, id: crypto.randomUUID(), order: 1, timeSeconds: 5, label: '相邻节点' };
  end.order = 2;
  end.timeSeconds = 35;
  required(data.timelines[0]).totalDurationSeconds = 35;
  data.nodes.push(middle);
  part.endNodeId = middle.id;
  part.durationSeconds = 5;
  data.segments.push({
    ...part,
    id: crypto.randomUUID(),
    startNodeId: middle.id,
    endNodeId: end.id,
    order: 1,
    durationSeconds: 30,
  });
  required(f.state.navigation).selectedSegmentId = required(data.segments[1]).id;
  required(f.state.navigation).timelineScale = 0.5;
  Object.assign(f.store, { flushNavigation: vi.fn(async () => {}) });
  const before = structuredClone(data);
  const dom = await render(<PortfolioTimeline state={f.state} store={f.store} sceneMode />);
  const positions = () => [
    32,
    ...[...dom.querySelectorAll<HTMLElement>('.pf-segment-boundary')].map((el) =>
      parseFloat(el.style.left),
    ),
  ];
  const points = positions();
  expect(required(points[1]) - required(points[0])).toBeCloseTo(58);
  expect(dom.querySelector('.pf-short-segments')).toBeNull();
  const shortBlock = required(dom.querySelectorAll<HTMLButtonElement>('.pf-scene-segment')[0]);
  expect(shortBlock.textContent).toContain('5.0秒');
  await act(async () => shortBlock.click());
  expect(f.selectSegment).toHaveBeenCalledWith(part.id);
  const viewport = vi.fn((patch: object) => {
    Object.assign(required(f.state.navigation), patch);
    required(roots.at(-1)).render(<PortfolioTimeline state={f.state} store={f.store} sceneMode />);
  });
  f.store.viewport = viewport;
  await act(async () =>
    required(dom.querySelector('.pf-timeline-scroll')).dispatchEvent(
      new WheelEvent('wheel', { deltaY: 100000, bubbles: true, cancelable: true }),
    ),
  );
  const smaller = positions();
  expect(required(smaller[1]) - required(smaller[0])).toBeCloseTo(58);
  expect(required(f.state.navigation).timelineScale).toBe(0.5);
  expect(
    parseFloat(required(dom.querySelector<HTMLElement>('.pf-timeline-track')).style.width),
  ).toBe(424);
  expect(data).toEqual(before);
  expect(f.mutate).not.toHaveBeenCalled();
});

it.each([-2000, 2000])(
  'resizes only the edited block and translates every later boundary (%s)',
  async (clientX) => {
    const f = portfolioUiFixture(),
      data = required(f.state.production).state;
    const end = required(data.nodes[1]),
      part = required(data.segments[0]);
    const middle = {
      ...end,
      id: crypto.randomUUID(),
      order: 1,
      timeSeconds: 20,
      label: '中间节点',
    };
    end.order = 2;
    end.timeSeconds = 40;
    required(data.timelines[0]).totalDurationSeconds = 40;
    data.nodes.push(middle);
    part.endNodeId = middle.id;
    part.durationSeconds = 20;
    data.segments.push({
      ...part,
      id: crypto.randomUUID(),
      startNodeId: middle.id,
      endNodeId: end.id,
      order: 1,
    });
    const dom = await render(<PortfolioTimeline state={f.state} store={f.store} sceneMode />);
    const button = required(dom.querySelectorAll<HTMLButtonElement>('.pf-segment-boundary')[0]);
    button.setPointerCapture = vi.fn();
    const nextWidth = required(dom.querySelectorAll<HTMLElement>('.pf-scene-segment')[1]).style
      .width;
    await act(async () => Simulate.pointerDown(button, { button: 0, clientX: 392 }));
    await act(async () => Simulate.pointerMove(button, { clientX }));
    const positions = [
      32,
      ...[...dom.querySelectorAll<HTMLElement>('.pf-segment-boundary')].map((el) =>
        parseFloat(el.style.left),
      ),
    ];
    expect(required(positions[1]) - required(positions[0])).toBeGreaterThan(0);
    expect(required(positions[2]) - required(positions[1])).toBeGreaterThan(0);
    expect(button.getAttribute('aria-valuenow')).toBe(String(clientX < 0 ? 5 : 30));
    expect(required(dom.querySelectorAll<HTMLElement>('.pf-scene-segment')[1]).style.width).toBe(
      nextWidth,
    );
    expect(dom.querySelectorAll('.pf-scene-segment small')[1]?.textContent).toBe('20.0秒');
    expect(dom.querySelectorAll('.pf-segment-boundary')[1]?.getAttribute('aria-valuenow')).toBe(
      String(clientX < 0 ? 25 : 50),
    );
    await act(async () => Simulate.pointerUp(button, {}));
    expect(f.mutate).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'resize-segment',
        segmentId: part.id,
        durationSeconds: clientX < 0 ? 5 : 30,
      }),
    );
  },
);

it('requires five seconds for a new segment and ten seconds before a segment can be split', async () => {
  const f = portfolioUiFixture(),
    data = required(f.state.production).state;
  required(data.segments[0]).durationSeconds = 5;
  required(data.nodes[1]).timeSeconds = 5;
  required(data.timelines[0]).totalDurationSeconds = 5;
  const dom = await render(<PortfolioTimeline state={f.state} store={f.store} sceneMode />);
  expect(required(dom.querySelector<HTMLButtonElement>('.pf-insert-node')).disabled).toBe(true);
  await act(async () =>
    required(dom.querySelector<HTMLButtonElement>('[aria-label="选择新增段时长"]')).click(),
  );
  await act(async () =>
    required(
      [...dom.querySelectorAll<HTMLButtonElement>('.pf-duration-presets button')].find(
        (b) => b.textContent === '自定义',
      ),
    ).click(),
  );
  const input = required(dom.querySelector<HTMLInputElement>('[aria-label="新增段时长"]'));
  expect(input.min).toBe('5');
  await act(async () => {
    input.value = '4.9';
    Simulate.change(input);
  });
  expect(required(dom.querySelector<HTMLButtonElement>('.pf-create-segment')).disabled).toBe(true);
});
it('keyboard duration adjustment can extend the last segment beyond the old total', async () => {
  const f = portfolioUiFixture();
  const dom = await render(<PortfolioTimeline state={f.state} store={f.store} sceneMode />);
  const handle = required(dom.querySelector<HTMLButtonElement>('.pf-segment-boundary'));
  expect(handle.getAttribute('aria-valuemax')).toBe('30');
  await act(async () => Simulate.keyDown(handle, { key: 'End' }));
  expect(f.mutate).toHaveBeenCalledWith(
    expect.objectContaining({
      action: 'resize-segment',
      segmentId: f.state.navigation?.selectedSegmentId,
      durationSeconds: 30,
    }),
  );
});
it('edits a duration directly, rejects less than five seconds and sends a scoped ripple edit', async () => {
  const f = portfolioUiFixture();
  const dom = await render(<PortfolioTimeline state={f.state} store={f.store} sceneMode />);
  await act(async () =>
    Simulate.doubleClick(required(dom.querySelector<HTMLButtonElement>('.pf-scene-segment'))),
  );
  const input = required(dom.querySelector<HTMLInputElement>('[aria-label="段时长"]'));
  const form = required(input.closest('form'));
  const save = required(form.querySelector<HTMLButtonElement>('[type="submit"]'));
  expect(input.value).toBe('20.0');
  expect(save.disabled).toBe(true);
  await act(async () => {
    input.value = '4.9';
    Simulate.change(input);
  });
  expect(save.disabled).toBe(true);
  await act(async () => Simulate.submit(form));
  expect(f.mutate).not.toHaveBeenCalled();
  await act(async () => {
    input.value = '30.1';
    Simulate.change(input);
  });
  expect(input.max).toBe('30');
  expect(save.disabled).toBe(true);
  await act(async () => Simulate.submit(form));
  expect(f.mutate).not.toHaveBeenCalled();
  await act(async () => {
    input.value = '30';
    Simulate.change(input);
  });
  expect(save.disabled).toBe(false);
  await act(async () => Simulate.submit(form));
  const part = required(f.state.production?.state.segments[0]);
  expect(f.mutate).toHaveBeenCalledWith({
    action: 'resize-segment',
    workId: part.workId,
    actOrEpisodeId: part.actOrEpisodeId,
    segmentId: part.id,
    durationSeconds: 30,
  });
  expect(dom.querySelector('.pf-modal-backdrop')).toBeNull();
  await act(async () =>
    Simulate.doubleClick(required(dom.querySelector<HTMLButtonElement>('.pf-scene-segment'))),
  );
  expect(dom.querySelector('[aria-label="段时长"]')).not.toBeNull();
});
it('the node time editor rejects an interval shorter than five seconds', async () => {
  const f = portfolioUiFixture(),
    node = required(f.state.production?.state.nodes[1]);
  const dom = await render(
    <PortfolioNodeEditor
      state={f.state}
      store={f.store}
      node={node}
      time={node.timeSeconds}
      onClose={() => {}}
    />,
  );
  const input = required(dom.querySelector<HTMLInputElement>('[aria-label="节点时间"]'));
  expect(input.min).toBe('5');
  await act(async () => {
    input.value = '4.9';
    Simulate.change(input);
  });
  await act(async () => Simulate.submit(required(dom.querySelector('form'))));
  expect(f.mutate).not.toHaveBeenCalled();
});

it('simplifies the add-character modal, supplies default role/usage, and filters assets to the chosen character turnaround first', async () => {
  const f = portfolioUiFixture(),
    sources = required(f.state.sources);
  sources.characters = [
    {
      id: 'char-lz',
      label: '林知夏',
      states: [
        { id: 'st-lz-default', label: '默认状态' },
        { id: 'st-lz-night', label: '除夕大衣' },
      ],
    },
    {
      id: 'char-zjg',
      label: '周建国',
      states: [{ id: 'st-zjg-default', label: '默认状态' }],
    },
  ];
  sources.assets = [
    {
      id: 'asset-lz-turnaround',
      label: '林知夏_默认_四视图.png',
      type: 'IMAGE',
      mimeType: 'image/png',
      versionIds: [],
    },
    {
      id: 'asset-lz-face',
      label: '林知夏_默认_面部特写.png',
      type: 'IMAGE',
      mimeType: 'image/png',
      versionIds: [],
    },
    {
      id: 'asset-lz-back',
      label: '林知夏_默认_背面图.png',
      type: 'IMAGE',
      mimeType: 'image/png',
      versionIds: [],
    },
    {
      id: 'asset-lz-night-turnaround',
      label: '林知夏_除夕_四视图.png',
      type: 'IMAGE',
      mimeType: 'image/png',
      versionIds: [],
    },
    {
      id: 'asset-zjg-turnaround',
      label: '周建国_默认_四视图.png',
      type: 'IMAGE',
      mimeType: 'image/png',
      versionIds: [],
    },
    {
      id: 'asset-scene-gate',
      label: '栖霞里黑木大门.png',
      type: 'IMAGE',
      mimeType: 'image/png',
      versionIds: [],
    },
  ];
  sources.assetMeta = {
    'asset-lz-turnaround': {
      kind: 'CHARACTER',
      ownerName: '林知夏',
      stateName: '默认状态',
      roleLabel: '四视图',
      isTurnaround: true,
    },
    'asset-lz-face': {
      kind: 'CHARACTER',
      ownerName: '林知夏',
      stateName: '默认状态',
      roleLabel: '面部特写',
      isTurnaround: false,
    },
    'asset-lz-back': {
      kind: 'CHARACTER',
      ownerName: '林知夏',
      stateName: '默认状态',
      roleLabel: '背面图',
      isTurnaround: false,
    },
    'asset-lz-night-turnaround': {
      kind: 'CHARACTER',
      ownerName: '林知夏',
      stateName: '除夕大衣',
      roleLabel: '四视图',
      isTurnaround: true,
    },
    'asset-zjg-turnaround': {
      kind: 'CHARACTER',
      ownerName: '周建国',
      stateName: '默认状态',
      roleLabel: '四视图',
      isTurnaround: true,
    },
    'asset-scene-gate': { kind: 'SCENE', ownerName: '栖霞里大门', roleLabel: '场景设定图' },
  };

  const dom = await render(
    <PortfolioCharacterEditor state={f.state} store={f.store} existing={null} onClose={() => {}} />,
  );

  // Complex role & usage fields must not clutter adding a character.
  expect(dom.querySelector('[aria-label="角色定位"]')).toBeNull();
  expect(dom.querySelector('[aria-label="出场用途"]')).toBeNull();
  expect(dom.querySelector('[data-od-id="pf-char-advanced"]')).toBeNull();

  const submitBtn = required(dom.querySelector<HTMLButtonElement>('button[type="submit"]'));
  expect(submitBtn.disabled).toBe(true);
  // Unrelated scene/other-character assets must not appear before a character is selected.
  const assetGroup = required(dom.querySelector('[data-od-id="pf-char-asset-select"]'));
  expect(assetGroup.textContent).not.toContain('栖霞里黑木大门');
  expect(assetGroup.textContent).not.toContain('周建国_默认_四视图');

  const charSelect = required(
    dom.querySelector<HTMLSelectElement>('select[aria-label="正式角色库"]'),
  );
  await act(async () => {
    charSelect.value = 'char-lz';
    Simulate.change(charSelect);
  });

  // Immediately submittable without filling role or usage, with 默认状态 and 四视图 preselected.
  expect(submitBtn.disabled).toBe(false);
  expect(assetGroup.textContent).toContain('林知夏_默认_四视图.png');
  expect(assetGroup.textContent).not.toContain('林知夏_默认_面部特写.png');
  expect(assetGroup.textContent).not.toContain('栖霞里黑木大门.png');
  expect(assetGroup.textContent).not.toContain('周建国_默认_四视图.png');

  const toggleBtn = required(
    dom.querySelector<HTMLButtonElement>('[data-od-id="pf-char-toggle-all-views"]'),
  );
  expect(toggleBtn.textContent).toContain('+2');
  await act(async () => toggleBtn.click());
  expect(assetGroup.textContent).toContain('林知夏_默认_面部特写.png');
  expect(assetGroup.textContent).toContain('林知夏_默认_背面图.png');
  expect(assetGroup.textContent).not.toContain('栖霞里黑木大门.png');

  await act(async () => Simulate.submit(required(dom.querySelector('form'))));
  expect(f.mutate).toHaveBeenCalledWith(
    expect.objectContaining({
      action: 'add-character',
      characterId: 'char-lz',
      options: {
        role: '出场角色',
        usage: '本段出场',
        stateId: 'st-lz-default',
        selectedAssetIds: ['asset-lz-turnaround'],
      },
    }),
  );
});

it('keeps role, usage, and category-filtered costume/prop pickers inside collapsed advanced settings when editing', async () => {
  const f = portfolioUiFixture(),
    binding = required(f.state.production?.state.characterBindings[0]);
  required(f.state.sources).characters = [
    { id: binding.characterId, label: '林知夏', states: [{ id: 'st-1', label: '默认状态' }] },
  ];
  required(f.state.sources).assets = [
    {
      id: 'asset-costume-1',
      label: '酒红毛衣.png',
      type: 'IMAGE',
      mimeType: 'image/png',
      versionIds: [],
    },
    {
      id: 'asset-prop-1',
      label: '银壳怀表.png',
      type: 'IMAGE',
      mimeType: 'image/png',
      versionIds: [],
    },
    {
      id: 'asset-scene-1',
      label: '雨夜码头.png',
      type: 'IMAGE',
      mimeType: 'image/png',
      versionIds: [],
    },
  ];
  required(f.state.sources).assetMeta = {
    'asset-costume-1': { kind: 'COSTUME', ownerName: '林知夏', roleLabel: '服装细节' },
    'asset-prop-1': { kind: 'PROP', ownerName: '银壳怀表', roleLabel: '道具设定图' },
    'asset-scene-1': { kind: 'SCENE', ownerName: '雨夜码头', roleLabel: '场景设定图' },
  };
  const existing = { binding, snapshot: null, sourceGap: false, updateAvailable: false };

  const dom = await render(
    <PortfolioCharacterEditor
      state={f.state}
      store={f.store}
      existing={existing}
      onClose={() => {}}
    />,
  );

  const details = required(
    dom.querySelector<HTMLDetailsElement>('[data-od-id="pf-char-advanced"]'),
  );
  expect(details.open).toBe(false);
  expect(details.textContent).toContain('酒红毛衣.png');
  expect(details.textContent).toContain('银壳怀表.png');
  expect(details.textContent).not.toContain('雨夜码头.png');
});

it('renders empty scene timeline AI auto-segment and batch create (30x15s) while preserving first add-segment form', async () => {
  const f = portfolioUiFixture();
  const data = required(f.state.production).state;
  data.timelines = [];
  data.nodes = [];
  data.segments = [];

  const dom = await render(<PortfolioTimeline state={f.state} store={f.store} sceneMode />);
  expect(dom.querySelector('[data-od-id="pf-timeline-empty"]')).not.toBeNull();
  expect(dom.querySelector('[data-od-id="pf-btn-ai-auto-segment"]')).not.toBeNull();
  expect(dom.querySelector('form')?.classList.contains('pf-add-segment-form')).toBe(true);

  const countInput = required(
    dom.querySelector<HTMLInputElement>('input[aria-label="批量创建段数"]'),
  );
  const secInput = required(
    dom.querySelector<HTMLInputElement>('input[aria-label="每段时长（秒）"]'),
  );
  const batchForm = required(
    dom.querySelector<HTMLFormElement>('[data-od-id="pf-batch-create-segments"]'),
  );
  await act(async () => {
    countInput.value = '30';
    Simulate.change(countInput);
    secInput.value = '15';
    Simulate.change(secInput);
  });
  await act(async () => Simulate.submit(batchForm));
  expect(f.mutate).toHaveBeenCalledWith(
    expect.objectContaining({
      action: 'align-scene-duration',
      targetDurationSeconds: 450,
      segmentDurations: Array.from({ length: 30 }, () => 15),
      replaceEmptySegments: true,
    }),
  );
});
