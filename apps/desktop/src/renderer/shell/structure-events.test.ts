import { describe, expect, it, vi } from 'vitest';
import { emitStructureChanged, onStructureChanged } from './structure-events';

describe('structure change events between the modules of one work', () => {
  it('every subscriber hears a change, with its source, until it unsubscribes', () => {
    const first = vi.fn();
    const second = vi.fn();
    const stopFirst = onStructureChanged(first);
    const stopSecond = onStructureChanged(second);
    emitStructureChanged({ projectId: 'p', storyId: 's', source: 'writing' });
    expect(first).toHaveBeenCalledWith({ projectId: 'p', storyId: 's', source: 'writing' });
    expect(second).toHaveBeenCalledTimes(1);
    stopFirst();
    emitStructureChanged({ projectId: 'p', source: 'portfolio' });
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(2);
    stopSecond();
  });
});
