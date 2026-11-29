import { describe, expect, it } from 'vitest';
import type { WorldMapRendererCapabilities } from './world-map-integration';

type View3d = WorldMapRendererCapabilities['view3d'];
type Editing3d = WorldMapRendererCapabilities['terrainEditing3d'];

describe('WorldMapRendererCapabilities (CR-06c)', () => {
  it('view3d may be NOT_IMPLEMENTED or READY, nothing else', () => {
    const off: View3d = 'NOT_IMPLEMENTED';
    const on: View3d = 'READY';
    // @ts-expect-error view3d accepts only 'NOT_IMPLEMENTED' | 'READY'
    const invalid: View3d = 'ERROR';
    expect([off, on]).toEqual(['NOT_IMPLEMENTED', 'READY']);
    void invalid;
  });

  it('terrainEditing3d is the literal NOT_IMPLEMENTED and can never be READY', () => {
    const editing: Editing3d = 'NOT_IMPLEMENTED';
    // @ts-expect-error terrainEditing3d must stay 'NOT_IMPLEMENTED': there is no 3D editing
    const bad: Editing3d = 'READY';
    expect(editing).toBe('NOT_IMPLEMENTED');
    void bad;
  });
});
