import { describe, expect, it } from 'vitest';
import { needsSave } from './WorldMapProvider';
import type { WorldEditor } from './editor/WorldEditor';

function fake(over: {
  readOnly?: boolean;
  untouched?: boolean;
  dirty?: boolean;
  savedRevision?: number;
  retryPending?: boolean;
}): WorldEditor {
  return {
    readOnly: over.readOnly ?? false,
    isUntouchedAutoMap: () => over.untouched ?? false,
    getState: () => ({
      dirty: over.dirty ?? false,
      savedRevision: over.savedRevision ?? 0,
      retryPending: over.retryPending ?? false,
    }),
  } as unknown as WorldEditor;
}

describe('needsSave', () => {
  it('does not ask about a blank map the shell opened and nothing touched', () => {
    expect(needsSave(fake({ untouched: true }))).toBe(false);
  });
  it('asks about a never-saved map the user created or touched', () => {
    expect(needsSave(fake({ untouched: false, savedRevision: 0 }))).toBe(true);
    expect(needsSave(fake({ untouched: false, dirty: true, savedRevision: 3 }))).toBe(true);
  });
  it('asks when a save is waiting for a retry', () => {
    expect(needsSave(fake({ untouched: false, retryPending: true, savedRevision: 2 }))).toBe(true);
  });
  it('is quiet for a saved clean map, a read-only map and no map', () => {
    expect(needsSave(fake({ savedRevision: 2 }))).toBe(false);
    expect(needsSave(fake({ readOnly: true, dirty: true }))).toBe(false);
    expect(needsSave(null)).toBe(false);
  });
});
