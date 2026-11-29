// @vitest-environment jsdom
/**
 * FACSPreviewStage adapter: F01 mount / lifecycle independent of the shell, stable status,
 * and the Draft → Preview Driver hook. Three.js stays behind F01's controller (faked here).
 */

import { useEffect, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { Vector3 } from 'three';
import { HeadPreview } from '../HeadPreview';
import type { PreviewDependencies, PreviewState } from '../head-preview-controller';
import { AuthoringPreview } from './AuthoringPreview';
import { NoopFacialPreviewDriver } from './facial-preview-driver';
import type { FacialPreviewState } from './facial-preview-driver';
import { createDraftWithAus } from '../ui-contract/test-fixtures';

beforeEach(() => {
  Object.defineProperty(window, 'hairuiboAPI', {
    configurable: true,
    value: { getCurrentProjectId: () => Promise.resolve(null) },
  });
});
afterEach(() => {
  cleanup();
});

function fakeDeps(): {
  deps: PreviewDependencies;
  created: { dispose: ReturnType<typeof vi.fn> }[];
} {
  const created: { dispose: ReturnType<typeof vi.fn> }[] = [];
  const deps: PreviewDependencies = {
    createRenderer: () => {
      const renderer = {
        domElement: document.createElement('canvas'),
        setPixelRatio: vi.fn(),
        setSize: vi.fn(),
        render: vi.fn(),
        dispose: vi.fn(),
      };
      created.push(renderer);
      return renderer;
    },
    createControls: () => ({
      target: new Vector3(),
      minDistance: 0,
      maxDistance: 0,
      update: () => undefined,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispose: vi.fn(),
    }),
    readModel: () => Promise.resolve({ status: 'missing-asset' } as never),
    parseModel: () => Promise.reject(new Error('unused')),
    requestFrame: () => 1,
    cancelFrame: () => undefined,
  };
  return { deps, created };
}

describe('HeadPreview state observer (additive)', () => {
  it('reports controller states without recreating the controller', async () => {
    const { deps, created } = fakeDeps();
    const states: PreviewState[] = [];
    const { rerender } = render(
      <HeadPreview
        assetId={null}
        createDependencies={() => deps}
        onStateChange={(s) => states.push(s)}
      />,
    );
    // The controller is created once; changing the asset reuses it.
    rerender(
      <HeadPreview
        assetId="missing"
        createDependencies={() => deps}
        onStateChange={(s) => states.push(s)}
      />,
    );
    await waitFor(() => {
      expect(states.at(-1)).toMatchObject({ status: 'error', errorKind: 'missing-asset' });
    });
    expect(states.map((s) => s.status)).toContain('loading');
    expect(created).toHaveLength(1);
  });

  it('reports renderer-init when WebGL cannot start', async () => {
    const { deps } = fakeDeps();
    const states: PreviewState[] = [];
    render(
      <HeadPreview
        assetId={null}
        createDependencies={() => ({
          ...deps,
          createRenderer: () => {
            throw new Error('no webgl');
          },
        })}
        onStateChange={(s) => states.push(s)}
      />,
    );
    await waitFor(() => {
      expect(states.at(-1)).toMatchObject({ status: 'error', errorKind: 'renderer-init' });
    });
  });

  it('works without an observer (existing callers are unaffected)', () => {
    const { deps } = fakeDeps();
    const { container } = render(<HeadPreview assetId={null} createDependencies={() => deps} />);
    expect(container.querySelector('.head-preview')).not.toBeNull();
  });
});

describe('AuthoringPreview stage', () => {
  it('maps F01 states to the stable status and reports neutral deformation', async () => {
    const driver = new NoopFacialPreviewDriver();
    const draft = createDraftWithAus(['AU1']);
    const seen: string[] = [];
    let push: (state: PreviewState) => void = () => undefined;
    render(
      <AuthoringPreview
        draft={draft}
        phase={null}
        selectedAu="AU1"
        driver={driver}
        onStatusChange={(s) => seen.push(s)}
        renderHead={(_assetId, onState) => {
          push = onState;
          return <div data-testid="head" />;
        }}
      />,
    );
    const stage = screen.getByTestId('face-preview');
    expect(stage.getAttribute('data-preview-status')).toBe('idle');
    expect(stage.getAttribute('data-deformation-mode')).toBe('neutral');

    act(() => {
      push({ status: 'loading' });
    });
    expect(stage.getAttribute('data-preview-status')).toBe('loading');
    act(() => {
      push({ status: 'loaded' });
    });
    expect(stage.getAttribute('data-preview-status')).toBe('ready');
    act(() => {
      push({ status: 'error', errorKind: 'missing-asset', message: 'x' });
    });
    expect(stage.getAttribute('data-preview-status')).toBe('asset-missing');
    act(() => {
      push({ status: 'error', errorKind: 'renderer-init', message: 'x' });
    });
    expect(stage.getAttribute('data-preview-status')).toBe('renderer-unavailable');
    expect(seen).toEqual(['loading', 'ready', 'asset-missing', 'renderer-unavailable']);
    // The UI sees statuses only; no F01 / Three.js object is reachable from the stage markup.
    expect(screen.getByTestId('preview-driver-note').textContent).toMatch(/面部形变暂未应用/);
  });

  it('F01 mounts once; shell / draft / wrapper changes never remount it', () => {
    let mounts = 0;
    let unmounts = 0;
    function Probe(): React.ReactElement {
      useEffect(() => {
        mounts += 1;
        return () => {
          unmounts += 1;
        };
      }, []);
      return <div data-testid="head-probe" />;
    }
    const driver = new NoopFacialPreviewDriver();
    function Shell(): React.ReactElement {
      const [draft, setDraft] = useState(createDraftWithAus(['AU1']));
      const [wide, setWide] = useState(false);
      return (
        <div style={{ width: wide ? 1200 : 600 }}>
          <button
            type="button"
            onClick={() => {
              setDraft(createDraftWithAus(['AU1', 'AU4']));
              setWide(true);
            }}
          >
            change
          </button>
          <AuthoringPreview
            draft={draft}
            phase={null}
            selectedAu={null}
            driver={driver}
            renderHead={() => <Probe />}
          />
        </div>
      );
    }
    const { unmount } = render(<Shell />);
    expect(mounts).toBe(1);
    act(() => {
      screen.getByText('change').click();
    });
    expect(mounts).toBe(1);
    expect(unmounts).toBe(0);
    unmount();
    expect(unmounts).toBe(1);
  });

  it('hands every draft change to the driver (the future F02 seam) and deforms nothing', () => {
    const driver = new NoopFacialPreviewDriver();
    const states: FacialPreviewState[] = [];
    const spy = vi.spyOn(driver, 'applyFacialState').mockImplementation((s) => {
      states.push(s);
    });
    const { rerender } = render(
      <AuthoringPreview
        draft={createDraftWithAus(['AU1'])}
        phase={null}
        selectedAu={null}
        driver={driver}
        renderHead={() => <div />}
      />,
    );
    rerender(
      <AuthoringPreview
        draft={createDraftWithAus(['AU1', 'AU12'])}
        phase={null}
        selectedAu={null}
        driver={driver}
        renderHead={() => <div />}
      />,
    );
    expect(spy).toHaveBeenCalledTimes(2);
    expect(states.map((s) => s.activeAUs.map((au) => au.code))).toEqual([['AU1'], ['AU1', 'AU12']]);
    expect(driver.deforms).toBe(false);
  });

  it('folds the AU readout card into a one-line pill and back, and remembers it', async () => {
    window.localStorage.removeItem('facs.preview.auHud');
    const view = () =>
      render(
        <AuthoringPreview
          draft={createDraftWithAus(['AU1', 'AU12'])}
          phase={null}
          selectedAu="AU12"
          driver={new NoopFacialPreviewDriver()}
          renderHead={() => <div />}
        />,
      );
    view();
    expect(screen.getByTestId('preview-aux').textContent).toContain('AU 数值 · 驱动模型');
    act(() => screen.getByTestId('preview-aux-collapse').click());
    const pill = screen.getByTestId('preview-aux');
    expect(pill.textContent).toBe('AU 驱动（2 激活）展开 ▴');
    expect(pill.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByTestId('preview-selected-au')).toBeNull();
    expect(window.localStorage.getItem('facs.preview.auHud')).toBe('collapsed');
    cleanup();
    view(); // remembered
    expect(screen.getByTestId('preview-aux').textContent).toContain('展开');
    act(() => screen.getByTestId('preview-aux').click());
    expect(screen.getByTestId('preview-selected-au').textContent).toBe('AU12 · 50%');
    expect(window.localStorage.getItem('facs.preview.auHud')).toBe('open');
  });
});
