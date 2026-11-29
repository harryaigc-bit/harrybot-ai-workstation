/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import {
  SegmentRangeTilePicker,
  SegmentScopeRangeDropdown,
  SegmentTileDropdown,
  SegmentTilePicker,
} from './SegmentTilePicker';
import { press, settle } from '../testing/dom-helpers';

describe('SegmentTilePicker components', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });

  it('renders flat numbered tiles without duration text or neighbor-wave style mutation, and supports click/keyboard', async () => {
    const onChange = vi.fn();
    let val = 's1';
    const renderPicker = async (): Promise<void> => {
      await act(async () => {
        root.render(
          createElement(SegmentTilePicker, {
            id: 'seg-test',
            ariaLabel: '生成范围',
            dataOdId: 'seg-test',
            value: val,
            options: [
              { value: '', label: '整场', wide: true, title: '整场提示词' },
              { value: 's1', label: '1', status: 'occupied', title: '第 1 段 · 已有内容' },
              { value: 's2', label: '2', title: '第 2 段' },
              { value: 's3', label: '3', status: 'ready', title: '第 3 段 · 已就绪' },
            ],
            onChange: (next) => {
              val = next;
              onChange(next);
            },
          }),
        );
      });
    };

    await renderPicker();
    const grid = host.querySelector<HTMLElement>('[data-od-id="seg-test-tiles"]')!;
    expect(grid).not.toBeNull();
    const tiles = [...grid.querySelectorAll<HTMLButtonElement>('.seg-tile')];
    expect(tiles.map((el) => el.textContent?.trim())).toEqual(['整场', '1', '2', '3']);
    for (const el of tiles) {
      expect(el.textContent).not.toMatch(/\d+\s*(s|秒)/);
      expect(el.style.getPropertyValue('--seg-wave')).toBe('');
    }

    await press(tiles[2]);
    await renderPicker();
    expect(onChange).toHaveBeenCalledWith('s2');

    await act(async () => {
      grid.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    });
    expect(onChange).toHaveBeenLastCalledWith('s3');
  });

  it('opens a portaled square-tile popover on SegmentTileDropdown, selects an option, and blocks Escape from parent dialogs', async () => {
    const onChange = vi.fn();
    const docEscapeSpy = vi.fn();
    const onDocKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') docEscapeSpy();
    };
    document.addEventListener('keydown', onDocKeyDown, true);

    try {
      await act(async () => {
        root.render(
          createElement(SegmentTileDropdown, {
            id: 'dd-seg',
            ariaLabel: '生成范围',
            dataOdId: 'dd-seg',
            value: '',
            options: [
              { value: '', label: '整场', triggerLabel: '整场（共 3 段）', wide: true },
              { value: 's1', label: '1', triggerLabel: '单独重生成 · 第 1 段' },
              { value: 's2', label: '2', triggerLabel: '单独重生成 · 第 2 段', status: 'occupied' },
            ],
            onChange,
          }),
        );
      });

      const trigger = host.querySelector<HTMLElement>('[data-od-id="dd-seg-trigger"]')!;
      expect(trigger.textContent?.trim()).toBe('整场（共 3 段）');
      expect(document.body.querySelector('[data-od-id="dd-seg-menu"]')).toBeNull();

      await press(trigger);
      await settle(2);

      const menu = document.body.querySelector<HTMLElement>('[data-od-id="dd-seg-menu"]')!;
      expect(menu).not.toBeNull();
      const tiles = [...menu.querySelectorAll<HTMLButtonElement>('.seg-tile')];
      expect(tiles.map((t) => t.textContent?.trim())).toEqual(['整场', '1', '2']);

      // Pressing Escape closes menu without reaching document capture listeners.
      await act(async () => {
        window.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
        );
      });
      await settle(2);
      expect(document.body.querySelector('[data-od-id="dd-seg-menu"]')).toBeNull();
      expect(docEscapeSpy).not.toHaveBeenCalled();

      // Reopen and click tile 2.
      await press(trigger);
      await settle(2);
      const tile2 = document.body.querySelector<HTMLButtonElement>(
        '[data-od-id="dd-seg-tiles"] [data-seg-value="s2"]',
      )!;
      await press(tile2);
      await settle(1);
      expect(onChange).toHaveBeenCalledWith('s2');
      expect(document.body.querySelector('[data-od-id="dd-seg-menu"]')).toBeNull();
    } finally {
      document.removeEventListener('keydown', onDocKeyDown, true);
    }
  });

  it('supports two-click range selection regardless of click order via SegmentRangeTilePicker', async () => {
    const onChange = vi.fn();
    let currentStart = 's1';
    let currentEnd = 's5';
    const renderRange = async (): Promise<void> => {
      await act(async () => {
        root.render(
          createElement(SegmentRangeTilePicker, {
            startAriaLabel: '起始段',
            endAriaLabel: '结束段',
            dataOdId: 'range-test',
            startValue: currentStart,
            endValue: currentEnd,
            options: [
              { value: 's1', label: '1' },
              { value: 's2', label: '2' },
              { value: 's3', label: '3' },
              { value: 's4', label: '4' },
              { value: 's5', label: '5' },
            ],
            onChange: (nextStart, nextEnd) => {
              currentStart = nextStart;
              currentEnd = nextEnd;
              onChange(nextStart, nextEnd);
            },
          }),
        );
      });
    };

    await renderRange();
    const tiles = [...host.querySelectorAll<HTMLButtonElement>('[data-od-id="range-test"] .seg-tile')];
    await press(tiles[3]); // Click tile 4 first
    await renderRange();
    await press(tiles[1]); // Click tile 2 second -> ordered ['s2', 's4']
    await renderRange();
    await settle(1);

    expect(onChange).toHaveBeenLastCalledWith('s2', 's4');
    const updatedTiles = [
      ...host.querySelectorAll<HTMLButtonElement>('[data-od-id="range-test"] .seg-tile'),
    ];
    expect(updatedTiles[1]?.classList.contains('is-selected')).toBe(true);
    expect(updatedTiles[2]?.classList.contains('is-in-range')).toBe(true);
    expect(updatedTiles[3]?.classList.contains('is-selected')).toBe(true);
  });

  it('supports compact 总 square tile, status legend, single-segment confirm, and two-click range selection via SegmentScopeRangeDropdown', async () => {
    const onChange = vi.fn();
    let startVal = '';
    let endVal = '';

    const renderDropdown = async (): Promise<void> => {
      await act(async () => {
        root.render(
          createElement(SegmentScopeRangeDropdown, {
            id: 'scope-dd',
            ariaLabel: '生成范围',
            dataOdId: 'scope-dd',
            allLabel: '总',
            allTriggerLabel: '总（共 4 段）',
            allTitle: '生成本场全部提示词（共 4 段）',
            startValue: startVal,
            endValue: endVal,
            maxMenuWidth: 304,
            segments: [
              { value: 's1', label: '1', status: 'ready', title: '第 1 段 · 已有提示词与视频' },
              { value: 's2', label: '2', status: 'occupied', title: '第 2 段 · 已有提示词' },
              { value: 's3', label: '3', title: '第 3 段 · 未生成提示词' },
              { value: 's4', label: '4', title: '第 4 段 · 未生成提示词' },
            ],
            onChange: (nextStart, nextEnd) => {
              startVal = nextStart;
              endVal = nextEnd;
              onChange(nextStart, nextEnd);
            },
          }),
        );
      });
    };

    await renderDropdown();
    const trigger = host.querySelector<HTMLElement>('[data-od-id="scope-dd-trigger"]')!;
    expect(trigger.textContent?.trim()).toBe('总（共 4 段）');

    // Open popover -> verify 1-char non-wide 总 tile, status dots, and legend.
    await press(trigger);
    await settle(2);
    const menu = document.body.querySelector<HTMLElement>('[data-od-id="scope-dd-menu"]')!;
    expect(menu).not.toBeNull();
    const tiles = [...menu.querySelectorAll<HTMLButtonElement>('.seg-tile')];
    expect(tiles.map((t) => t.textContent?.trim())).toEqual(['总', '1', '2', '3', '4']);
    expect(tiles[0]?.classList.contains('is-wide')).toBe(false);
    expect(tiles[1]?.querySelector('.seg-tile-dot.is-ready')).not.toBeNull();
    expect(tiles[2]?.querySelector('.seg-tile-dot.is-occupied')).not.toBeNull();
    expect(tiles[3]?.querySelector('.seg-tile-dot')).toBeNull();
    expect(menu.querySelector('.seg-scope-legend')?.textContent).toContain('视频');
    expect(menu.querySelector('.seg-scope-legend')?.textContent).toContain('提示词');
    expect(menu.querySelector('.seg-scope-legend')?.textContent).toContain('未生成');

    // Single click on tile 3 selects ('s3', 's3') and shows 仅该段 confirm button.
    await press(tiles[3]!);
    await renderDropdown();
    await settle(1);
    expect(onChange).toHaveBeenLastCalledWith('s3', 's3');
    const confirmSingle = menu.querySelector<HTMLButtonElement>('[data-od-id="scope-dd-confirm-single"]')!;
    expect(confirmSingle).not.toBeNull();
    expect(confirmSingle.textContent?.trim()).toBe('仅该段');
    await press(confirmSingle);
    await settle(1);
    expect(document.body.querySelector('[data-od-id="scope-dd-menu"]')).toBeNull();
    expect(trigger.textContent?.trim()).toBe('第 3 段（未生成提示词）');

    // Reopen, click tile 4 then tile 2 (reverse order) -> contiguous range ('s2', 's4').
    await press(trigger);
    await settle(2);
    const reopenedTiles = [
      ...document.body.querySelectorAll<HTMLButtonElement>('[data-od-id="scope-dd-tiles"] .seg-tile'),
    ];
    await press(reopenedTiles[4]!); // '4'
    await renderDropdown();
    await settle(1);
    const midTiles = [
      ...document.body.querySelectorAll<HTMLButtonElement>('[data-od-id="scope-dd-tiles"] .seg-tile'),
    ];
    await press(midTiles[2]!); // '2'
    await renderDropdown();
    await settle(1);

    expect(onChange).toHaveBeenLastCalledWith('s2', 's4');
    expect(document.body.querySelector('[data-od-id="scope-dd-menu"]')).toBeNull();
    expect(trigger.textContent?.trim()).toBe('第 2—4 段（共 3 段）');

    // Reopen, click 总 -> resets to ('', '').
    await press(trigger);
    await settle(2);
    const allTile = document.body.querySelector<HTMLButtonElement>(
      '[data-od-id="scope-dd-tiles"] [data-seg-value=""]',
    )!;
    await press(allTile);
    await renderDropdown();
    await settle(1);
    expect(onChange).toHaveBeenLastCalledWith('', '');
    expect(document.body.querySelector('[data-od-id="scope-dd-menu"]')).toBeNull();
    expect(trigger.textContent?.trim()).toBe('总（共 4 段）');
  });
});
