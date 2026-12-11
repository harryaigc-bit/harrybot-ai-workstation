// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { fireEvent } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { U1Nav } from './U1Nav';
import type { ShellModuleDefinition } from './shell-types';

const StubView = (): null => null;

const MODULES: readonly ShellModuleDefinition[] = [
  {
    id: 'workflow',
    label: '工作流',
    icon: 'workflow',
    placement: 'upper',
    keepMounted: true,
    requiresProject: true,
    U3: StubView,
  },
  {
    id: 'comfyui',
    label: 'ComfyUI',
    icon: 'monitor',
    placement: 'upper',
    keepMounted: false,
    requiresProject: false,
    U3: StubView,
  },
  {
    id: 'settings',
    label: '总设置',
    icon: 'gear',
    placement: 'footer',
    keepMounted: true,
    requiresProject: false,
    U3: StubView,
  },
];

describe('U1Nav split quarter ring for ComfyUI / Tela', () => {
  it('keeps a single core button on non-comfyui modules', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const node = document.createElement('div');
    document.body.appendChild(node);
    const root = createRoot(node);
    try {
      await act(async () =>
        root.render(
          <U1Nav
            modules={MODULES}
            active="workflow"
            comfyTelaEnabled={true}
            onSelect={vi.fn()}
          />,
        ),
      );
      expect(node.querySelector('.u1-quarter-core')).not.toBeNull();
      expect(node.querySelector('.u1-quarter-split')).toBeNull();
    } finally {
      await act(async () => root.unmount());
      node.remove();
      vi.unstubAllGlobals();
    }
  });

  it('splits the 1/4 ring on comfyui with stealth mode and switches between ComfyUI and Tela', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const onSelect = vi.fn();
    const node = document.createElement('div');
    document.body.appendChild(node);
    const root = createRoot(node);
    try {
      await act(async () =>
        root.render(
          <U1Nav
            modules={MODULES}
            active="comfyui"
            activeSubRoute={null}
            stealth={true}
            comfyTelaEnabled={true}
            onSelect={onSelect}
          />,
        ),
      );
      const nav = node.querySelector('nav#u1');
      expect(nav?.classList.contains('is-stealth')).toBe(true);
      expect(node.querySelector('.u1-quarter-split')).not.toBeNull();
      expect(node.querySelector('.u1-sat-layer a[data-mod="comfyui"]')).not.toBeNull();

      const trigger = node.querySelector('.u1-quarter-stealth-trigger') as HTMLButtonElement;
      await act(async () => {
        trigger.click();
      });
      expect(nav?.classList.contains('is-expanded')).toBe(true);

      const upperBtn = node.querySelector('[data-od-id="u1-comfyui-mirror"]') as HTMLButtonElement;
      const lowerBtn = node.querySelector('[data-od-id="u1-tela-studio"]') as HTMLButtonElement;
      expect(upperBtn.getAttribute('aria-pressed')).toBe('true');
      expect(lowerBtn.getAttribute('aria-pressed')).toBe('false');

      await act(async () => {
        fireEvent.mouseEnter(lowerBtn);
      });
      const tip = node.querySelector('.u1-split-tip');
      expect(tip?.textContent).toBe('Tela 操作台');
      expect(node.querySelector('.u1-quarter-split-disc .u1-split-tip')).toBeNull();

      await act(async () => {
        lowerBtn.click();
      });
      expect(onSelect).toHaveBeenCalledWith('comfyui', 'tela');

      await act(async () =>
        root.render(
          <U1Nav
            modules={MODULES}
            active="comfyui"
            activeSubRoute="tela"
            stealth={true}
            comfyTelaEnabled={true}
            onSelect={onSelect}
          />,
        ),
      );
      expect(node.querySelector('nav#u1')?.classList.contains('is-stealth')).toBe(true);
      await act(async () => {
        (node.querySelector('.u1-quarter-stealth-trigger') as HTMLButtonElement).click();
      });
      expect(upperBtn.getAttribute('aria-pressed')).toBe('false');
      expect(lowerBtn.getAttribute('aria-pressed')).toBe('true');

      await act(async () => {
        upperBtn.click();
      });
      expect(onSelect).toHaveBeenLastCalledWith('comfyui', null);
    } finally {
      await act(async () => root.unmount());
      node.remove();
      vi.unstubAllGlobals();
    }
  });

  it('keeps onExpandedChange(true) when moving pointer onto Settings corner', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const onExpandedChange = vi.fn();
    const node = document.createElement('div');
    document.body.appendChild(node);
    const root = createRoot(node);
    try {
      await act(async () =>
        root.render(
          <U1Nav
            modules={MODULES}
            active="comfyui"
            stealth={true}
            comfyTelaEnabled={true}
            onSelect={vi.fn()}
            onExpandedChange={onExpandedChange}
          />,
        ),
      );
      expect(onExpandedChange).toHaveBeenLastCalledWith(false);

      const trigger = node.querySelector('.u1-quarter-stealth-trigger') as HTMLButtonElement;
      await act(async () => {
        trigger.click();
      });
      expect(onExpandedChange).toHaveBeenLastCalledWith(true);

      const settingsLink = node.querySelector('.u1-quarter-settings') as HTMLAnchorElement;
      await act(async () => {
        fireEvent.mouseEnter(settingsLink);
      });
      expect(node.querySelector('nav#u1')?.classList.contains('is-settings-hover')).toBe(true);
      expect(onExpandedChange).toHaveBeenLastCalledWith(true);
    } finally {
      await act(async () => root.unmount());
      node.remove();
      vi.unstubAllGlobals();
    }
  });
});
