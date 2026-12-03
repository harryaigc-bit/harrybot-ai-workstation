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

  it('keeps unknown exception details private', () => {
    for (const value of [new Error('internal details'), { code: 'ENOENT' }, 'internal details', 42, null]) {
      expect(serializeIpcError(value)).toEqual({ code: 'UNKNOWN_ERROR', message: '操作失败，请稍后重试。' });
    }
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

  it('redacts Windows and POSIX paths cleanly without corrupting URLs or trailing Chinese text', async () => {
    const { HairuiboError: Err, ASSET_ERROR_CODES: Codes } = await import('@hairuibo/error-codes');
    const { normalizeIpcError } = await import('./ipc-rejection');

    expect(
      normalizeIpcError(new Err(Codes.ASSET_NOT_FOUND, '无法打开 C:\\Users\\John Doe\\Secret\\project.db 请检查权限'))
        .message,
    ).toBe('无法打开 [路径] 请检查权限');

    expect(
      normalizeIpcError(new Err(Codes.ASSET_NOT_FOUND, '无法打开 C:\\a\\b 请检查权限')).message,
    ).toBe('无法打开 [路径] 请检查权限');

    expect(
      normalizeIpcError(new Err(Codes.ASSET_NOT_FOUND, '读取 /Users/john/project/file.db 失败')).message,
    ).toBe('读取 [路径] 失败');

    expect(
      normalizeIpcError(new Err(Codes.ASSET_NOT_FOUND, '无法连接 https://api.example.com/v1/chat 请重试')).message,
    ).toBe('无法连接 https://api.example.com/v1/chat 请重试');

    expect(
      normalizeIpcError(
        new Err(Codes.ASSET_NOT_FOUND, '无法复制 C:\\Users\\John Doe\\a.db 到 D:\\My Work\\b.db 失败'),
      ).message,
    ).toBe('无法复制 [路径] 到 [路径] 失败');

    expect(
      normalizeIpcError(
        new Err(Codes.ASSET_NOT_FOUND, '无法复制 /Users/John Doe/a.db 到 /Users/Jane Roe/b.db 失败'),
      ).message,
    ).toBe('无法复制 [路径] 到 [路径] 失败');
  });
});
