/** @vitest-environment jsdom */
import { describe, expect, it } from 'vitest';
import { act } from 'react';
import { byText, press, selectOption, settle } from '../../testing/dom-helpers';
import { setupDesk } from '../testing/desk-harness';
import type { DeskSeed } from '../testing/desk-harness';

const desk = setupDesk('assets');

const withWork: DeskSeed = (fake) => {
  fake.seedWork('潮汐之下', 'MOVIE');
};
const withFiles: DeskSeed = (fake) => {
  withWork(fake);
  const storyId = fake.works[0]?.storyId ?? '';
  fake.seedResearch(storyId, {
    name: '雾港老照片.png',
    mimeType: 'image/png',
    sizeBytes: 2_411_000,
  });
  fake.seedResearch(storyId, { name: '汽笛.wav', mimeType: 'audio/wav', sizeBytes: 900 });
  fake.seedResearch(storyId, {
    name: '航道调查.pdf',
    mimeType: 'application/pdf',
    sizeBytes: 31_000,
  });
  fake.seedResearch(storyId, { title: '渡轮时刻表（手抄）' });
};

const storyIdOf = (): string => desk.fake.works[0]?.storyId ?? '';
const navRow = (pick: string): HTMLElement | null =>
  desk.host.querySelector<HTMLElement>(`.pnav [data-pick="${pick}"]`);
const cardNames = (): (string | null | undefined)[] =>
  [...desk.host.querySelectorAll('.asset b')].map((el) => el.textContent);
const dialogEl = (): Element | null => document.querySelector('.dialog');
const submit = (label: string): Promise<void> =>
  press(byText(document, '.dialog .foot button', label));
const rightClick = (element: Element | null | undefined): Promise<void> =>
  act(async () => {
    element?.dispatchEvent(
      new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 30, clientY: 30 }),
    );
  });
const addButton = (): Element | null => desk.host.querySelector('[data-od-id="assets-add"]');

describe('资料', () => {
  it('starts empty with the approved wording', async () => {
    await desk.mount(withWork);
    expect(desk.host.querySelector('.pnav .u2-title')?.textContent).toBe('资料');
    expect(
      [...desk.host.querySelectorAll('.pnav .nav-row .grow')].map((el) => el.textContent),
    ).toEqual(['全部', '图片', '音频', '视频', '参考资料']);
    expect(desk.host.querySelector('.pending')?.textContent).toContain('还没有资料');
    expect(desk.fake.api.listWritingNotes).toHaveBeenCalledWith({
      projectId: 'p-1',
      storyId: storyIdOf(),
      kind: 'RESEARCH',
    });
  });

  it('shows one card per file with kind and size, counts per kind, and filters', async () => {
    await desk.mount(withFiles);
    expect(cardNames()).toEqual([
      '雾港老照片.png',
      '汽笛.wav',
      '航道调查.pdf',
      '渡轮时刻表（手抄）',
    ]);
    const subs = ['all', '图片', '音频', '视频', '参考资料'].map(
      (id) => navRow(id)?.querySelector('.sub')?.textContent,
    );
    expect(subs).toEqual(['4', '1', '1', '0', '2']);
    expect(desk.host.querySelector('.asset span')?.textContent).toBe('图片 · 2.3 MB');
    expect(desk.host.querySelectorAll('.asset span')[1]?.textContent).toBe('音频 · 900 B');
    expect(desk.host.querySelectorAll('.asset span')[3]?.textContent).toBe('参考资料 · 文字资料');

    await press(navRow('音频'));
    expect(cardNames()).toEqual(['汽笛.wav']);
    expect(desk.host.querySelector('.sect-head .muted')?.textContent).toBe('1 项');
    await press(navRow('视频'));
    expect(desk.host.querySelector('.pending')?.textContent).toContain('还没有资料');
  });

  it('adds a file through the main-process dialog: import, research note, attachment', async () => {
    await desk.mount(withWork);
    desk.fake.importQueue.push({
      name: '潮汐表.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 5000,
    });
    await press(addButton());
    await settle();
    expect(desk.fake.api.importAsset).toHaveBeenCalledWith({ projectId: 'p-1' });
    expect(desk.fake.api.createWritingNote).toHaveBeenCalledWith({
      projectId: 'p-1',
      storyId: storyIdOf(),
      kind: 'RESEARCH',
      title: '潮汐表.pdf',
    });
    expect(desk.fake.notes[0]?.attachments[0]?.assetName).toBe('潮汐表.pdf');
    expect(cardNames()).toEqual(['潮汐表.pdf']);
    expect(document.body.textContent).toContain('已添加资料');
  });

  it('does nothing when the file dialog is cancelled', async () => {
    await desk.mount(withWork);
    await press(addButton());
    await settle();
    expect(desk.fake.api.createWritingNote).not.toHaveBeenCalled();
    expect(desk.host.querySelector('.pending')?.textContent).toContain('还没有资料');
  });

  it('asks what to do with a file the project already has', async () => {
    await desk.mount((fake) => {
      withFiles(fake);
      fake.importQueue.push({
        name: '老照片 副本.png',
        mimeType: 'image/png',
        sizeBytes: 2_411_000,
        duplicateOf: '雾港老照片.png',
      });
    });
    await press(addButton());
    await settle();
    expect(dialogEl()?.textContent).toContain('老照片 副本.png');
    expect(dialogEl()?.textContent).toContain('雾港老照片.png');
    await selectOption(document.querySelector('.dialog select'), 'KEEP_BOTH');
    await submit('继续');
    await settle();
    expect(desk.fake.api.importAsset).toHaveBeenLastCalledWith({
      projectId: 'p-1',
      stagingId: expect.stringContaining('staging') as string,
      duplicateDecision: 'KEEP_BOTH',
    });
    expect(cardNames()).toContain('老照片 副本.png');
  });

  it('adds nothing when the duplicate question is dismissed', async () => {
    await desk.mount((fake) => {
      withFiles(fake);
      fake.importQueue.push({
        name: '老照片 副本.png',
        mimeType: 'image/png',
        sizeBytes: 1,
        duplicateOf: '雾港老照片.png',
      });
    });
    await press(addButton());
    await settle();
    await press(byText(document, '.dialog .foot button', '取消'));
    await settle();
    expect(desk.fake.api.importAsset).toHaveBeenCalledTimes(1);
    expect(cardNames()).toHaveLength(4);
  });

  it('removes the reference after confirmation and keeps the project file', async () => {
    await desk.mount(withFiles);
    await rightClick(desk.host.querySelector('.asset'));
    await press(byText(document, '.menu button', '移除引用'));
    expect(dialogEl()?.textContent).toContain('文件本身仍保留');
    await press(byText(document, '.dialog .foot button', '取消'));
    expect(desk.fake.notes).toHaveLength(4);

    await rightClick(desk.host.querySelector('.asset'));
    await press(byText(document, '.menu button', '移除引用'));
    await submit('移除');
    await settle();
    expect(desk.fake.notes).toHaveLength(3);
    expect(cardNames()).not.toContain('雾港老照片.png');
    expect(desk.fake.assets.size).toBe(3);
  });

  it('detaches only the file when a note holds several', async () => {
    await desk.mount((fake) => {
      withWork(fake);
      const note = fake.seedResearch(fake.works[0]?.storyId ?? '', {
        name: 'a.png',
        mimeType: 'image/png',
        sizeBytes: 1,
      });
      fake.assets.set('asset-extra', { name: 'b.png', mimeType: 'image/png', sizeBytes: 1 });
      Object.assign(note, {
        attachments: [
          ...note.attachments,
          {
            referenceId: 'ref-extra',
            assetId: 'asset-extra',
            assetName: 'b.png',
            mimeType: 'image/png',
            sizeBytes: 1,
            role: 'REFERENCE',
          },
        ],
      });
    });
    await rightClick(desk.host.querySelector('.asset'));
    await press(byText(document, '.menu button', '移除引用'));
    await submit('移除');
    await settle();
    expect(desk.fake.api.detachWritingNoteAsset).toHaveBeenCalledTimes(1);
    expect(desk.fake.api.deleteWritingNote).not.toHaveBeenCalled();
    expect(cardNames()).toEqual(['b.png']);
  });

  it('shows the file information', async () => {
    await desk.mount(withFiles);
    await press(desk.host.querySelector('.asset'));
    expect(dialogEl()?.textContent).toContain('雾港老照片.png');
    expect(dialogEl()?.textContent).toContain('image/png');
    expect(dialogEl()?.textContent).toContain('2.3 MB');
  });

  it('removes the note when a failed attach would leave an empty one', async () => {
    await desk.mount(withWork);
    desk.fake.importQueue.push({
      name: '潮汐表.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 5000,
    });
    desk.fake.api.attachWritingNoteAsset.mockRejectedValueOnce(
      new Error(JSON.stringify({ code: 'ASSET_NOT_FOUND', message: '素材不存在' })),
    );
    await press(addButton());
    await settle();
    expect(desk.fake.notes).toHaveLength(0);
    expect(document.body.textContent).toContain('素材不存在');
  });

  it('remembers the kind filter on this device', async () => {
    await desk.mount(withFiles);
    await press(navRow('图片'));
    await settle();
    expect(desk.fake.workspace.get(storyIdOf())).toMatchObject({ subView: { assets: '图片' } });
  });

  it('disables adding and removing in a read-only project', async () => {
    await desk.mount(withFiles, { readOnly: true });
    expect(addButton()?.hasAttribute('disabled')).toBe(true);
    await rightClick(desk.host.querySelector('.asset'));
    expect(byText(document, '.menu button', '移除引用')?.hasAttribute('disabled')).toBe(true);
  });

  it('reports a failed read instead of an empty list', async () => {
    await desk.mount((fake) => {
      withWork(fake);
      fake.api.listWritingNotes.mockRejectedValueOnce(
        new Error(JSON.stringify({ code: 'IPC', message: '资料读取失败' })),
      );
    });
    expect(desk.host.querySelector('.pstate.bad')?.textContent).toContain('资料读取失败');
    expect(desk.host.querySelector('.pending')).toBeNull();
  });
});
