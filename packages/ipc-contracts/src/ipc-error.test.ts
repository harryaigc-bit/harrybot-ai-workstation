import { describe, it, expect } from 'vitest';
import { HairuiboError, ASSET_ERROR_CODES } from '@hairuibo/error-codes';
import { serializeIpcError } from './ipc-error';

describe('serializeIpcError (canonical IPC boundary serializer)', () => {
  it('preserves a HairuiboError code, message, and public context', () => {
    const err = new HairuiboError(ASSET_ERROR_CODES.ASSET_NOT_FOUND, 'Asset not found: a1', {
      assetId: 'a1',
      projectId: 'p1',
    });
    const out = serializeIpcError(err);
    expect(out).toEqual({
      code: ASSET_ERROR_CODES.ASSET_NOT_FOUND,
      message: 'Asset not found: a1',
      context: { assetId: 'a1', projectId: 'p1' },
    });
  });

  it('keeps the registered code verbatim (code preservation)', () => {
    const err = new HairuiboError(ASSET_ERROR_CODES.ASSET_NOT_FOUND, 'boom');
    expect(serializeIpcError(err).code).toBe('HAIRUIBO_ASSET_E_0001');
  });

  it('omits no data beyond the public contract and never leaks a stack', () => {
    const err = new HairuiboError(ASSET_ERROR_CODES.ASSET_NOT_FOUND, 'boom', { id: 'x' });
    const out = serializeIpcError(err) as unknown as Record<string, unknown>;
    expect(out).not.toHaveProperty('stack');
    expect(out).not.toHaveProperty('name');
    expect(Object.keys(out).sort()).toEqual(['code', 'context', 'message']);
  });

  it('serializes a HairuiboError without context with an undefined context', () => {
    const out = serializeIpcError(new HairuiboError(ASSET_ERROR_CODES.ASSET_NOT_FOUND, 'boom'));
    expect(out.code).toBe(ASSET_ERROR_CODES.ASSET_NOT_FOUND);
    expect(out.message).toBe('boom');
    expect(out.context).toBeUndefined();
  });

  it('maps a plain Error to UNKNOWN_ERROR with its message', () => {
    const out = serializeIpcError(new Error('something broke'));
    expect(out).toEqual({ code: 'UNKNOWN_ERROR', message: 'something broke' });
  });

  it('does not treat a Node system error carrying a code as a HairuiboError', () => {
    const fsError = Object.assign(new Error('no such file'), { code: 'ENOENT' });
    const out = serializeIpcError(fsError);
    expect(out.code).toBe('UNKNOWN_ERROR');
    expect(out.message).toBe('no such file');
  });

  it('stringifies non-Error throws (string, number, plain object)', () => {
    expect(serializeIpcError('nope')).toEqual({ code: 'UNKNOWN_ERROR', message: 'nope' });
    expect(serializeIpcError(42)).toEqual({ code: 'UNKNOWN_ERROR', message: '42' });
    expect(serializeIpcError(null)).toEqual({ code: 'UNKNOWN_ERROR', message: 'null' });
    expect(serializeIpcError({ a: 1 }).message).toBe('[object Object]');
  });

  it('returns a JSON-serializable object with no stack on any input', () => {
    for (const input of [
      new HairuiboError(ASSET_ERROR_CODES.ASSET_NOT_FOUND, 'x'),
      new Error('y'),
      'z',
      undefined,
    ]) {
      const out = serializeIpcError(input);
      expect(() => JSON.stringify(out)).not.toThrow();
      expect(out).not.toHaveProperty('stack');
    }
  });
});

describe('a wrong-runtime database addon', () => {
  it('reaches the renderer as an explained, actionable Chinese message (not the generic 数据库连接失败)', async () => {
    const { DB_ERROR_CODES } = await import('@hairuibo/error-codes');
    const { normalizeIpcError } = await import('./ipc-rejection');
    const payload = normalizeIpcError(
      new HairuiboError(DB_ERROR_CODES.NATIVE_MODULE_UNAVAILABLE, 'NODE_MODULE_VERSION 137'),
    );
    expect(payload.message).toContain('数据库组件与当前运行环境不匹配');
    expect(payload.message).toContain('pnpm native:electron');
    expect(payload.message).toContain('数据没有被改动');
    expect(payload.message).not.toContain('NODE_MODULE_VERSION');
  });
});
