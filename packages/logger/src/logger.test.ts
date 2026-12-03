import { describe, it, expect } from 'vitest';
import {
  createLogger,
  sanitizeContext,
  formatLogEntry,
  LOG_MODULES,
  isLogLevelEnabled,
} from './index';
import type { LogEntry } from './index';

describe('logger', () => {
  describe('isLogLevelEnabled', () => {
    it('trace is enabled when min level is trace', () => {
      expect(isLogLevelEnabled('trace', 'trace')).toBe(true);
    });

    it('trace is disabled when min level is info', () => {
      expect(isLogLevelEnabled('trace', 'info')).toBe(false);
    });

    it('error is always enabled', () => {
      expect(isLogLevelEnabled('error', 'trace')).toBe(true);
      expect(isLogLevelEnabled('error', 'info')).toBe(true);
    });
  });

  describe('sanitizeContext', () => {
    it('redacts sensitive keys', () => {
      const result = sanitizeContext({ password: 'secret', name: 'test', apiKey: 'key123' });
      expect(result['password']).toBe('[REDACTED]');
      expect(result['apiKey']).toBe('[REDACTED]');
      expect(result['name']).toBe('test');
    });

    it('handles empty context', () => {
      expect(sanitizeContext({})).toEqual({});
    });

    it('preserves Date, RegExp, Error, BigInt, Map, Set and summarizes binary buffers', () => {
      const when = new Date('2026-12-03T00:00:00.000Z');
      const err = new Error('boom');
      const result = sanitizeContext({
        when,
        pattern: /abc/i,
        err,
        big: 123n,
        buf: Buffer.from([1, 2, 3]),
        map: new Map<string, unknown>([
          ['accessToken', 'secret-val'],
          ['count', 2],
        ]),
        set: new Set(['a', 'b']),
      });
      expect(result['when']).toBe('2026-12-03T00:00:00.000Z');
      expect(result['pattern']).toBe('/abc/i');
      expect(result['err']).toEqual({ name: 'Error', message: 'boom' });
      expect(result['big']).toBe('123');
      expect(result['buf']).toBe('[Binary 3 bytes]');
      expect(result['map']).toEqual({ accessToken: '[REDACTED]', count: 2 });
      expect(result['set']).toEqual(['a', 'b']);
    });
  });

  describe('formatLogEntry', () => {
    it('formats basic log entry', () => {
      const entry: LogEntry = {
        timestamp: '2026-09-09T00:00:00.000Z',
        level: 'info',
        module: 'DB',
        message: 'Database connected',
      };
      const formatted = formatLogEntry(entry);
      expect(formatted).toContain('[2026-09-09T00:00:00.000Z]');
      expect(formatted).toContain('[INFO ]');
      expect(formatted).toContain('[DB]');
      expect(formatted).toContain('Database connected');
    });

    it('formats log entry with error code', () => {
      const entry: LogEntry = {
        timestamp: '2026-09-09T00:00:00.000Z',
        level: 'error',
        module: 'DB',
        message: 'Connection failed',
        errorCode: 'HAIRUIBO_DB_E_0001',
      };
      const formatted = formatLogEntry(entry);
      expect(formatted).toContain('[HAIRUIBO_DB_E_0001]');
    });
  });

  describe('createLogger', () => {
    it('creates a logger with module', () => {
      const logger = createLogger(LOG_MODULES.DB);
      expect(logger).toBeDefined();
    });

    it('does not throw when logging', () => {
      const logger = createLogger(LOG_MODULES.DB, 'trace');
      expect(() => {
        logger.info('test message', { key: 'value' });
        logger.error('error message', 'HAIRUIBO_DB_E_0001', { detail: 'info' });
      }).not.toThrow();
    });
  });
});
