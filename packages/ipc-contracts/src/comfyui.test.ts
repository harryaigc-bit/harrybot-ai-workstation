import { describe, expect, it } from 'vitest';
import {
  COMFYUI_CHANNELS,
  COMFYUI_EVENTS,
  COMFYUI_OVERLAY_CHANNELS,
  COMFYUI_OVERLAY_EVENTS,
  isAllowedChannel,
} from './index';

const all = [
  ...Object.values(COMFYUI_CHANNELS),
  ...Object.values(COMFYUI_EVENTS),
  ...Object.values(COMFYUI_OVERLAY_CHANNELS),
  ...Object.values(COMFYUI_OVERLAY_EVENTS),
];

describe('ComfyUI M12 channels', () => {
  it('are unique and live in the Workflow domain prefix', () => {
    expect(new Set(all).size).toBe(all.length);
    for (const channel of all) expect(channel).toMatch(/^hairuibo:workflow:comfyui-[a-z-]+$/u);
  });
  it('allow the main renderer the mirror, import and colab channels', () => {
    for (const channel of Object.values(COMFYUI_CHANNELS))
      expect(isAllowedChannel(channel)).toBe(true);
  });
  it('never allow the main renderer to invoke overlay import channels or push events', () => {
    for (const channel of [
      ...Object.values(COMFYUI_OVERLAY_CHANNELS),
      ...Object.values(COMFYUI_EVENTS),
      ...Object.values(COMFYUI_OVERLAY_EVENTS),
    ])
      expect(isAllowedChannel(channel)).toBe(false);
  });
});
