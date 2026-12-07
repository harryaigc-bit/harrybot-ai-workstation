/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { applyOrder, dropIndexFor, moveItem } from './u1-order';
import { SHELL_MODULES } from './modules';
import { U1Nav } from './U1Nav';
import type { ShellModuleId } from './shell-types';

describe('u1-order helpers', () => {
  const defaults = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }];

  it('applies a saved order, ignores unknown ids and appends modules the order does not know', () => {
    expect(applyOrder(defaults, ['c', 'a']).map((m) => m.id)).toEqual(['c', 'a', 'b', 'd']);
    expect(applyOrder(defaults, ['x', 'd', 'a', 'a']).map((m) => m.id)).toEqual([
      'd',
      'a',
      'b',
      'c',
    ]);
    expect(applyOrder(defaults, []).map((m) => m.id)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('moves one module to a place among the others (clamped)', () => {
    expect(moveItem(['a', 'b', 'c', 'd'], 'a', 2)).toEqual(['b', 'c', 'a', 'd']);
    expect(moveItem(['a', 'b', 'c', 'd'], 'd', 0)).toEqual(['d', 'a', 'b', 'c']);
    expect(moveItem(['a', 'b', 'c'], 'b', 99)).toEqual(['a', 'c', 'b']);
    expect(moveItem(['a', 'b', 'c'], 'b', -5)).toEqual(['b', 'a', 'c']);
    expect(moveItem(['a', 'b'], 'zzz', 0)).toEqual(['a', 'b']);
  });

  it('drops after the others whose centre is above the pointer', () => {
    const others = [{ center: 10 }, { center: 30 }, { center: 50 }];
    expect(dropIndexFor(others, 5)).toBe(0);
    expect(dropIndexFor(others, 35)).toBe(2);
    expect(dropIndexFor(others, 90)).toBe(3);
  });
});

describe('U1 quarter-circle radial navigation', () => {
  let host: HTMLDivElement;
  let root: Root;
  const onSelect = vi.fn();
  const onExpandedChange = vi.fn();
  const upperIds = SHELL_MODULES.filter((m) => m.placement === 'upper').map((m) => m.id);

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.useFakeTimers();
    window.localStorage.clear();
    onSelect.mockReset();
    onExpandedChange.mockReset();
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });
  afterEach(async () => {
    vi.useRealTimers();
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });

  const mount = async (
    active: ShellModuleId = upperIds[0]!,
    corner?: 'bottom-left' | 'top-left',
  ): Promise<void> => {
    await act(async () => {
      root.render(
        createElement(U1Nav, {
          modules: SHELL_MODULES,
          active,
          ...(corner ? { corner } : {}),
          onExpandedChange,
          onSelect,
        }),
      );
    });
  };

  const nav = (): HTMLElement => host.querySelector('#u1') as HTMLElement;
  const satellites = (): HTMLAnchorElement[] => [
    ...host.querySelectorAll<HTMLAnchorElement>('#u1 .u1-sat'),
  ];

  it('defaults to top-left, renders 7 upper satellites + nested concentric 总设置 quarter-circle, and respects saved order', async () => {
    window.localStorage.setItem(
      'hairuibo.shell.u1Order',
      JSON.stringify(['workflow', 'gone', 'prompts']),
    );
    await mount('prompts');
    expect(nav().getAttribute('data-corner')).toBe('top-left');
    expect(nav().classList.contains('is-top-left')).toBe(true);
    expect(satellites().map((el) => el.getAttribute('data-mod')).slice(0, 2)).toEqual([
      'workflow',
      'prompts',
    ]);
    expect(satellites()).toHaveLength(upperIds.length);
    expect(satellites()[0]?.querySelector('.u1-sat-tip')?.textContent).toBe('工作流');
    expect(host.querySelector('#u1 [data-mod="prompts"]')?.getAttribute('aria-current')).toBe(
      'page',
    );
    const settingsInner = host.querySelector<HTMLAnchorElement>('#u1 .u1-quarter-settings[data-mod="settings"]');
    expect(settingsInner).not.toBeNull();
    expect(settingsInner?.querySelector('.u1-sat-tip')?.textContent).toBe('总设置');
    expect(host.querySelector('.u1-stealth-settings')).toBeNull();
    await act(async () => {
      settingsInner?.click();
    });
    expect(onSelect).toHaveBeenCalledWith('settings');
  });

  it('switches off native link drag on every satellite circle', async () => {
    await mount();
    for (const el of satellites()) {
      expect(el.getAttribute('draggable')).toBe('false');
      const event = new Event('dragstart', { bubbles: true, cancelable: true });
      el.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(true);
    }
  });

  it('expands on hover, stays open cleanly, selects a module on click, and collapses quickly on mouseleave/Escape', async () => {
    await mount('prompts', 'bottom-left');
    expect(nav().getAttribute('data-corner')).toBe('bottom-left');
    expect(nav().classList.contains('is-expanded')).toBe(false);

    await act(async () => {
      nav().dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    });
    expect(nav().classList.contains('is-expanded')).toBe(true);
    expect(onExpandedChange).toHaveBeenLastCalledWith(true);

    // Fast mouseleave collapse completes within 50ms
    await act(async () => {
      nav().dispatchEvent(new MouseEvent('mouseout', { bubbles: true }));
      vi.advanceTimersByTime(50);
    });
    expect(nav().classList.contains('is-expanded')).toBe(false);

    // Reopen and select a module
    await act(async () => {
      nav().dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    });
    await act(async () => {
      host.querySelector<HTMLAnchorElement>('#u1 [data-mod="portfolio"]')?.click();
    });
    expect(onSelect).toHaveBeenCalledWith('portfolio');
    expect(nav().classList.contains('is-expanded')).toBe(false);

    // Trigger open + Escape collapses
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-od-id="u1-quarter-trigger"]')?.click();
    });
    expect(nav().classList.contains('is-expanded')).toBe(true);
    await act(async () => {
      nav().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(nav().classList.contains('is-expanded')).toBe(false);
  });

  it('enables transparent stealth mode and keeps nested 总设置 1/4-circle icon-only when active module is comfyui', async () => {
    await mount('comfyui');
    expect(nav().getAttribute('data-stealth')).toBe('true');
    expect(nav().classList.contains('is-stealth')).toBe(true);
    expect(host.querySelector('.u1-stealth-settings')).toBeNull();
    const settingsInner = host.querySelector<HTMLAnchorElement>(
      '#u1 .u1-quarter-settings[data-mod="settings"]',
    );
    expect(settingsInner).not.toBeNull();
    expect(settingsInner?.querySelector('.u1-sat-tip')?.textContent).toBe('总设置');
    await act(async () => {
      settingsInner?.click();
    });
    expect(onSelect).toHaveBeenCalledWith('settings');
  });

  it('retracts the outer orbs when hovering nested 总设置 and expands again when moving back to core', async () => {
    await mount('prompts');
    const trigger = host.querySelector<HTMLButtonElement>('[data-od-id="u1-quarter-trigger"]')!;
    const settingsInner = host.querySelector<HTMLAnchorElement>('#u1 .u1-quarter-settings[data-mod="settings"]')!;

    await act(async () => {
      trigger.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    });
    expect(nav().classList.contains('is-expanded')).toBe(true);
    expect(onExpandedChange).toHaveBeenLastCalledWith(true);

    await act(async () => {
      settingsInner.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    });
    expect(nav().classList.contains('is-expanded')).toBe(false);
    expect(nav().classList.contains('is-settings-hover')).toBe(true);
    expect(onExpandedChange).toHaveBeenLastCalledWith(false);

    await act(async () => {
      trigger.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    });
    expect(nav().classList.contains('is-expanded')).toBe(true);
    expect(nav().classList.contains('is-settings-hover')).toBe(false);
    expect(onExpandedChange).toHaveBeenLastCalledWith(true);
  });
});
