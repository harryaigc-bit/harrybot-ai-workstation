import { describe, expect, it } from 'vitest';
import { applyWorkspacePatch } from './workspace-patch';

describe('applyWorkspacePatch', () => {
  it('keeps what is not sent and replaces what is', () => {
    expect(applyWorkspacePatch({ tab: 'story', nodeId: 'a' }, { tab: 'outline' })).toEqual({
      tab: 'outline',
      nodeId: 'a',
    });
  });

  it('removes a key with null', () => {
    expect(applyWorkspacePatch({ tab: 'story', nodeId: 'a' }, { nodeId: null })).toEqual({
      tab: 'story',
    });
  });

  it('merges subView and scroll key by key', () => {
    const start = {
      subView: { world: 'rules', timeline: 'events' },
      scroll: { story: 120 },
    } as const;
    expect(
      applyWorkspacePatch(start, { subView: { world: 'factions' }, scroll: { outline: 40 } }),
    ).toEqual({
      subView: { world: 'factions', timeline: 'events' },
      scroll: { story: 120, outline: 40 },
    });
  });

  it('does not change the object it was given', () => {
    const start = { subView: { world: 'rules' } } as const;
    applyWorkspacePatch(start, { subView: { world: 'factions' } });
    expect(start).toEqual({ subView: { world: 'rules' } });
  });
});
