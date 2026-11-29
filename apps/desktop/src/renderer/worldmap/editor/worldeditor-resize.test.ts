/** @vitest-environment jsdom */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WorldEditor } from './WorldEditor';

function makeFakeEditor(rect: { width: number; height: number }) {
  const editor = Object.create(WorldEditor.prototype) as WorldEditor & Record<string, unknown>;
  const stage = document.createElement('div');
  stage.getBoundingClientRect = () => ({
    width: rect.width,
    height: rect.height,
    top: 0,
    left: 0,
    right: rect.width,
    bottom: rect.height,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  });
  const two = document.createElement('canvas');
  const three = document.createElement('canvas');
  const overlay = document.createElement('canvas');
  two.width = three.width = overlay.width = 1920;
  two.height = three.height = overlay.height = 1080;

  const updateProjectionMatrix = vi.fn();
  const setPixelRatio = vi.fn();
  const setSize = vi.fn();
  const markDirty = vi.fn();

  Object.assign(editor, {
    disposed: false,
    dpr: 2,
    cssWidth: 960,
    cssHeight: 540,
    dom: { stage, two, three, overlay },
    three: {
      renderer: { setPixelRatio, setSize },
      camera: { aspect: 16 / 9, updateProjectionMatrix },
    },
    redraw: vi.fn(),
    requestCoverage: vi.fn(),
    viewport: { markDirty },
  });

  return { editor, stage, two, three, overlay, setPixelRatio, setSize, updateProjectionMatrix };
}

describe('WorldEditor resize crispness guard', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('ignores hidden <16px layout measurements so switching modules never downscales canvases', () => {
    vi.stubGlobal('devicePixelRatio', 2);
    const { editor, stage, two, three, overlay, setSize } = makeFakeEditor({ width: 0, height: 0 });

    editor.resize();
    expect(two.width).toBe(1920);
    expect(two.height).toBe(1080);
    expect(three.width).toBe(1920);
    expect(overlay.width).toBe(1920);
    expect(setSize).not.toHaveBeenCalled();

    stage.getBoundingClientRect = () => ({
      width: 10,
      height: 10,
      top: 0,
      left: 0,
      right: 10,
      bottom: 10,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
    editor.resize();
    expect(three.width).toBe(1920);
    expect(setSize).not.toHaveBeenCalled();
  });

  it('scales backing buffers by DPR up to 3x when container has real dimensions', () => {
    vi.stubGlobal('devicePixelRatio', 4);
    const { editor, two, three, overlay, setPixelRatio, setSize, updateProjectionMatrix } =
      makeFakeEditor({ width: 1000, height: 500 });

    editor.resize();
    expect(two.width).toBe(3000);
    expect(two.height).toBe(1500);
    expect(three.width).toBe(3000);
    expect(overlay.height).toBe(1500);
    expect(setPixelRatio).toHaveBeenCalledWith(1);
    expect(setSize).toHaveBeenCalledWith(3000, 1500, false);
    expect(updateProjectionMatrix).toHaveBeenCalledTimes(1);
  });
});
