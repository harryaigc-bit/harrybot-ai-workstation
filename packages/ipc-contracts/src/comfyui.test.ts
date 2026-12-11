import { describe, expect, it } from 'vitest';
import {
  COMFYUI_CHANNELS,
  IPC_CHANNELS,
  isAllowedChannel,
  TELA_CHANNELS,
  TELA_EVENTS,
  TELA_WRITE_CHANNELS,
} from './index';

describe('runner IPC namespaces', () => {
  it('keeps the ComfyUI request namespace intact', () => {
    for (const channel of Object.values(COMFYUI_CHANNELS)) {
      expect(channel).toMatch(/^hairuibo:workflow:comfyui-[a-z-]+$/u);
    }
  });

  it('declares each Tela request exactly once and keeps events separate', () => {
    const declared = Object.values(IPC_CHANNELS);
    const requests = Object.values(TELA_CHANNELS);
    for (const channel of requests) {
      expect(channel).toMatch(/^hairuibo:tela:[a-z-]+$/u);
      expect(declared.filter((entry) => entry === channel)).toHaveLength(1);
      expect(isAllowedChannel(channel)).toBe(true);
    }
    for (const channel of Object.values(TELA_EVENTS)) {
      expect(isAllowedChannel(channel)).toBe(false);
    }
    expect(TELA_WRITE_CHANNELS).toEqual([
      TELA_CHANNELS.ENQUEUE_JOB,
      TELA_CHANNELS.CANCEL_JOB,
      TELA_CHANNELS.RETRY_JOB,
      TELA_CHANNELS.DELETE_JOB,
      TELA_CHANNELS.POST_PROCESS,
    ]);
  });
});
