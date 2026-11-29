/** @vitest-environment jsdom */
/**
 * The head preview is a user-facing surface: it must never show diagnostic controls (the FACS runtime test
 * sliders used to appear under the loaded head of the landing page). It is exercised with the real production
 * head, so the runtime really is loaded when the assertions run.
 */
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { resolve } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { readProductionHead } from '../../main/ipc/production-head';
import { HeadPreview } from './HeadPreview';
import { loadPreviewModel } from './model-loader';
import type { PreviewDependencies } from './head-preview-controller';
import type { AssetReadModelResponse } from '@hairuibo/ipc-contracts';

let production: AssetReadModelResponse;
beforeAll(async () => {
  vi.stubGlobal('self', globalThis);
  vi.stubGlobal('createImageBitmap', async () => ({ width: 1, height: 1, close() {} }));
  // jsdom has no object URLs (the glTF loader makes them for embedded textures)
  URL.createObjectURL = () => 'blob:stub';
  URL.revokeObjectURL = () => undefined;
  production = await readProductionHead(resolve('resources/facs-head'));
});
afterAll(() => {
  vi.unstubAllGlobals();
});

function dependencies(): PreviewDependencies {
  const canvas = document.createElement('canvas');
  return {
    createRenderer: () =>
      ({
        domElement: canvas,
        setPixelRatio() {},
        setSize() {},
        render() {},
        dispose() {},
        info: { memory: { geometries: 0, textures: 0 } },
      }) as never,
    createControls: () =>
      ({
        target: { copy() {}, fromArray() {}, toArray: () => [0, 0, 0] },
        addEventListener() {},
        removeEventListener() {},
        update() {},
        dispose() {},
      }) as never,
    readModel: () => Promise.resolve(production),
    parseModel: loadPreviewModel,
    requestFrame: () => 0,
    cancelFrame() {},
  };
}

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
});

describe('HeadPreview shows no diagnostic controls', () => {
  it('a loaded production head has the view controls only: no sliders, no AU selector, no test fieldset', async () => {
    const states: string[] = [];
    await act(async () => {
      root.render(
        createElement(HeadPreview, {
          assetId: 'cf01-production-head',
          createDependencies: dependencies,
          onStateChange: (state) => states.push(state.status),
        }),
      );
    });
    for (let i = 0; i < 40 && !states.includes('loaded'); i += 1)
      await act(async () => {
        await new Promise((r) => setTimeout(r, 50));
      });
    expect(states).toContain('loaded');
    expect(host.querySelector('.head-preview-viewport[data-status="loaded"]')).not.toBeNull();
    // the legitimate view controls are there ...
    expect(host.textContent).toContain('重置视角');
    expect(host.textContent).toContain('拖动旋转');
    // ... and nothing of the runtime test surface
    expect(host.querySelector('input[type="range"]')).toBeNull();
    expect(host.querySelector('select')).toBeNull();
    expect(host.querySelector('fieldset')).toBeNull();
    expect(host.textContent).not.toMatch(/FACS 运行时|恢复中性|标准 AU|左侧强度|右侧强度|双侧强度/);
  });
});
