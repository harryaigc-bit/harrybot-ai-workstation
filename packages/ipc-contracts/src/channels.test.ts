/**
 * IPC Channel Contract Tests
 *
 * Verifies the IPC channel whitelist and type guard.
 * M01 Engineering Shell — validates the typed IPC foundation.
 */

import { describe, it, expect } from 'vitest';
import { IPC_CHANNELS, APP_CHANNELS, isAllowedChannel } from './channels';
import type { IpcChannel } from './channels';

describe('IPC_CHANNELS', () => {
  it('should contain all APP_CHANNELS', () => {
    Object.entries(APP_CHANNELS).forEach(([key, value]) => {
      expect(IPC_CHANNELS[key as keyof typeof IPC_CHANNELS]).toBe(value);
    });
  });

  it('should have GET_VERSION channel with correct naming convention', () => {
    expect(IPC_CHANNELS.GET_VERSION).toBe('hairuibo:app:get-version');
  });

  it('all channel values should follow hairuibo:<domain>:<action> naming convention', () => {
    const channelValues = Object.values(IPC_CHANNELS) as string[];
    channelValues.forEach((channel) => {
      // the domain may carry a version digit (hairuibo:wmv2:…), never a path-like or mixed-case segment
      expect(channel).toMatch(/^hairuibo:[a-z][a-z0-9]*:[a-z-]+$/);
    });
  });

  it('should be readonly (frozen at compile time)', () => {
    // The `as const` assertion makes it readonly at compile time.
    // At runtime, we verify the structure is intact.
    expect(typeof IPC_CHANNELS.GET_VERSION).toBe('string');
  });
});

describe('isAllowedChannel', () => {
  it('should return true for whitelisted channels', () => {
    expect(isAllowedChannel('hairuibo:app:get-version')).toBe(true);
  });

  it('should return false for unknown channels', () => {
    expect(isAllowedChannel('hairuibo:unknown:action')).toBe(false);
  });

  it('should return false for arbitrary strings', () => {
    expect(isAllowedChannel('arbitrary-string')).toBe(false);
  });

  it('should return false for empty string', () => {
    expect(isAllowedChannel('')).toBe(false);
  });

  it('should narrow type to IpcChannel when true', () => {
    const channel = 'hairuibo:app:get-version';
    if (isAllowedChannel(channel)) {
      // TypeScript narrows to IpcChannel here
      const typedChannel: IpcChannel = channel;
      expect(typedChannel).toBe('hairuibo:app:get-version');
    } else {
      // Should not reach here for a valid channel
      expect.unreachable('Valid channel should pass type guard');
    }
  });

  it('should be case-sensitive', () => {
    expect(isAllowedChannel('HAIRUIBO:APP:GET-VERSION')).toBe(false);
    expect(isAllowedChannel('hairuibo:App:get-version')).toBe(false);
  });

  it('should reject channels with extra prefixes', () => {
    expect(isAllowedChannel('x-hairuibo:app:get-version')).toBe(false);
  });
});
