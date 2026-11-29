import { describe, expect, it } from 'vitest';
import { EXECUTION_CHANNELS, EXECUTION_EVENTS, IPC_CHANNELS, isAllowedChannel } from './index';

describe('M13 execution IPC contract', () => {
  it('uses the Generation domain prefix and is on the invoke allowlist', () => {
    for (const channel of Object.values(EXECUTION_CHANNELS)) {
      expect(channel.startsWith('hairuibo:generation:execution-')).toBe(true);
      expect(isAllowedChannel(channel)).toBe(true);
      expect(Object.values(IPC_CHANNELS)).toContain(channel);
    }
  });

  it('keeps the push event off the invoke allowlist', () => {
    expect(isAllowedChannel(EXECUTION_EVENTS.CHANGED)).toBe(false);
  });
});
