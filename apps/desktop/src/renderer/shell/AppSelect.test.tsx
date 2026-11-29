/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { AppSelect } from './AppSelect';
import { computeSelectMenuPlacement } from './select-placement';
import { press, selectOption, settle, typeInto } from '../testing/dom-helpers';

describe('computeSelectMenuPlacement', () => {
  it('flips upward when near the bottom edge and keeps bottom & top bounds inside viewport', () => {
    const placement = computeSelectMenuPlacement(
      { top: 716, bottom: 748, left: 40, width: 144 },
      { width: 1280, height: 768 },
      { optionCount: 6, preferSide: 'auto' },
    );
    expect(placement.side).toBe('above');
    expect(placement.bottom).toBeGreaterThanOrEqual(10);
    expect(placement.bottom).toBe(58);
    expect(placement.maxHeight).toBeLessThanOrEqual(768 - (placement.bottom ?? 0) - 44);
    expect(placement.maxHeight).toBe(320);
  });

  it('opens downward from top controls and clamps height and right edge inside viewport', () => {
    const placement = computeSelectMenuPlacement(
      { top: 120, bottom: 156, left: 1180, width: 90 },
      { width: 1280, height: 768 },
      { optionCount: 30, preferSide: 'auto', measuredWidth: 260 },
    );
    expect(placement.side).toBe('below');
    expect(placement.top).toBe(162);
    expect(placement.maxHeight).toBe(320);
    expect((placement.top ?? 0) + placement.maxHeight).toBeLessThanOrEqual(768 - 10);
    expect(placement.left + 260).toBeLessThanOrEqual(1280 - 12);
  });

  it('honors preferSide="above" cleanly even in short viewports while clearing top titlebar', () => {
    const placement = computeSelectMenuPlacement(
      { top: 180, bottom: 212, left: 20, width: 140 },
      { width: 400, height: 220 },
      { optionCount: 10, preferSide: 'above' },
    );
    expect(placement.side).toBe('above');
    expect(placement.bottom).toBeGreaterThanOrEqual(10);
    expect(220 - (placement.bottom ?? 0) - placement.maxHeight).toBeGreaterThanOrEqual(44);
  });
});

describe('AppSelect', () => {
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

  it('opens a portaled frosted listbox upward when trigger sits near bottom and selects enabled options', async () => {
    const onChange = vi.fn();
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1280 });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 768 });

    await act(async () => {
      root.render(
        createElement(AppSelect, {
          id: 'test-model',
          ariaLabel: '视频模型',
          dataOdId: 'test-model',
          value: 'a',
          options: [
            { value: 'a', label: '海螺 H3' },
            { value: 'b', label: '即梦 2.5' },
            { value: 'c', label: '可灵 3.0', hint: '不可用：未配置', disabled: true },
          ],
          onChange,
        }),
      );
    });

    const trigger = host.querySelector<HTMLElement>('[data-select-trigger="test-model"]');
    expect(trigger).not.toBeNull();
    vi.spyOn(trigger!, 'getBoundingClientRect').mockReturnValue({
      top: 716,
      bottom: 748,
      left: 36,
      right: 180,
      width: 144,
      height: 32,
      x: 36,
      y: 716,
      toJSON: () => ({}),
    });

    await press(trigger);
    await settle(2);

    const menu = document.body.querySelector<HTMLElement>('[data-od-id="test-model-menu"]');
    expect(menu).not.toBeNull();
    expect(menu?.getAttribute('data-side')).toBe('above');
    expect(menu?.style.bottom).toBe('58px');

    const options = [...menu!.querySelectorAll<HTMLButtonElement>('[role="option"]')];
    expect(options).toHaveLength(3);
    expect(options[2]?.disabled).toBe(true);
    expect(options[2]?.textContent).toContain('不可用：未配置');

    await press(options[1]);
    expect(onChange).toHaveBeenCalledWith('b');
    expect(document.body.querySelector('[data-od-id="test-model-menu"]')).toBeNull();
  });

  it('closes on Escape without letting parent document capture listeners close a dialog, and syncs native select', async () => {
    const onChange = vi.fn();
    const docCaptureSpy = vi.fn();
    const onDocKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') docCaptureSpy();
    };
    document.addEventListener('keydown', onDocKeyDown, true);

    try {
      await act(async () => {
        root.render(
          createElement(AppSelect, {
            id: 'test-skill',
            ariaLabel: '专业程度',
            dataOdId: 'test-skill',
            value: 'a',
            options: [
              { value: 'a', label: '快速档' },
              { value: 'b', label: '导演档' },
            ],
            onChange,
          }),
        );
      });

      await press(host.querySelector('[data-select-trigger="test-skill"]'));
      await settle(2);
      expect(document.body.querySelector('[data-od-id="test-skill-menu"]')).not.toBeNull();

      await act(async () => {
        window.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
        );
      });
      await settle(2);

      expect(document.body.querySelector('[data-od-id="test-skill-menu"]')).toBeNull();
      expect(docCaptureSpy).not.toHaveBeenCalled();

      await selectOption(host.querySelector('#test-skill'), 'b');
      expect(onChange).toHaveBeenCalledWith('b');
    } finally {
      document.removeEventListener('keydown', onDocKeyDown, true);
    }
  });

  it('filters visible menu options when searchable while keeping all options in the synced native select', async () => {
    const onChange = vi.fn();
    await act(async () => {
      root.render(
        createElement(AppSelect, {
          id: 'test-search',
          ariaLabel: '搜索选择',
          dataOdId: 'test-search',
          value: '',
          searchable: true,
          searchPlaceholder: '搜索版本号…',
          options: [
            { value: '', label: '请选择' },
            { value: 'v1', label: 'V1 · 第一版', hint: '除夕夜巷口场景' },
            { value: 'v2', label: 'V2 · 第二版', hint: '雨水滴落特写' },
          ],
          onChange,
        }),
      );
    });

    await press(host.querySelector('[data-select-trigger="test-search"]'));
    await settle(2);

    const searchInput = document.body.querySelector<HTMLInputElement>('.app-select-search');
    expect(searchInput).not.toBeNull();
    await typeInto(searchInput, '除夕');
    await settle(2);

    const visibleOptions = [...document.body.querySelectorAll('[role="option"]')];
    expect(visibleOptions).toHaveLength(1);
    expect(visibleOptions[0]?.textContent).toContain('V1 · 第一版');
    expect(host.querySelectorAll('#test-search option')).toHaveLength(3);

    await press(visibleOptions[0]);
    expect(onChange).toHaveBeenCalledWith('v1');
  });
});
