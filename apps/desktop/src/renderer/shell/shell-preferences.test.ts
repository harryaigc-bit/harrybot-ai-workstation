// @vitest-environment jsdom
import { describe, expect, it, beforeEach } from 'vitest';
import { readLastRenderEngine, writeLastRenderEngine } from './shell-preferences';

describe('shell render engine persistence', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('defaults to comfyui and persists switching between tela and comfyui', () => {
    expect(readLastRenderEngine()).toBe('comfyui');
    writeLastRenderEngine('tela');
    expect(readLastRenderEngine()).toBe('tela');
    writeLastRenderEngine('comfyui');
    expect(readLastRenderEngine()).toBe('comfyui');
  });
});
