import { describe, expect, it, vi } from 'vitest';
import { normalizeComfyEndpoint } from '@hairuibo/workflow-domain';

vi.mock('electron', () => ({ WebContentsView: class {} }));
const { classifyMirrorNavigation } = await import('./comfy-views');
const ENDPOINT = normalizeComfyEndpoint('127.0.0.1:8188');

describe('M13: mirror navigation classification (startup with an environment endpoint)', () => {
  it('ignores the workstation placeholder document committed after the endpoint was selected', () => {
    expect(classifyMirrorNavigation(ENDPOINT, 'about:blank', 0)).toBe('IGNORE');
  });
  it('keeps the M12 verdicts for real navigations', () => {
    expect(classifyMirrorNavigation(ENDPOINT, 'http://127.0.0.1:8188/', 200)).toBe('OK');
    expect(classifyMirrorNavigation(ENDPOINT, 'http://127.0.0.1:8188/', 403)).toBe('ACCESS_DENIED');
    expect(classifyMirrorNavigation(ENDPOINT, 'http://127.0.0.1:8188/', 502)).toBe('UNREACHABLE');
    expect(classifyMirrorNavigation(ENDPOINT, 'http://evil.example/', 200)).toBe('UNREACHABLE');
  });
});
