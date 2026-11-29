/**
 * Pre-M14 G-01 — renderer-safe IPC rejection transport.
 */
import { describe, expect, it } from 'vitest';
import {
  ALL_ERROR_CODES,
  ASSET_ERROR_CODES,
  CHARACTER_ERROR_CODES,
  DB_ERROR_CODES,
  HairuiboError,
  PROJECT_ERROR_CODES,
  STORY_ERROR_CODES,
} from '@hairuibo/error-codes';
import {
  IPC_BOUNDARY_ERROR_CODES,
  IpcRejectionError,
  decodeIpcError,
  invalidIpcRequest,
  localizeIpcErrorMessage,
  normalizeIpcError,
  sanitizeIpcErrorContext,
  toIpcRejection,
} from './ipc-rejection';
import { serializeIpcError } from './ipc-error';

const HAS_CJK = /[\u4e00-\u9fff]/;

/** What Electron hands the Renderer for a rejected `ipcMain.handle`. */
function overElectron(error: Error, channel = 'hairuibo:story:get'): Error {
  return new Error(`Error invoking remote method '${channel}': ${String(error)}`);
}

class FakeSqliteError extends Error {
  constructor(
    message: string,
    readonly code: string,
  ) {
    super(message);
    this.name = 'SqliteError';
  }
}

describe('toIpcRejection', () => {
  it('keeps the business code and context, and shows a Chinese message', () => {
    const rejection = toIpcRejection(
      new HairuiboError(STORY_ERROR_CODES.STORY_NOT_FOUND, 'Story not found: s-1', {
        storyId: 's-1',
      }),
    );
    expect(rejection).toBeInstanceOf(Error);
    expect(rejection.code).toBe(STORY_ERROR_CODES.STORY_NOT_FOUND);
    expect(JSON.parse(rejection.message)).toEqual({
      code: STORY_ERROR_CODES.STORY_NOT_FOUND,
      message: '故事不存在',
      context: { storyId: 's-1' },
    });
    expect(String(rejection)).not.toContain('[object Object]');
  });

  it('keeps an existing Chinese message but redacts filesystem paths', () => {
    const rejection = toIpcRejection(
      new HairuiboError(ASSET_ERROR_CODES.ASSET_FILE_MISSING, '素材文件缺失：C:\\Users\\me\\a.png'),
    );
    expect(rejection.userMessage).toBe('素材文件缺失：[路径]');
    expect(rejection.message).not.toContain('Users');
  });

  it('never forwards an internal Error message, stack or raw database text', () => {
    const internal = new TypeError("Cannot read properties of undefined (reading 'id')");
    const rejection = toIpcRejection(internal);
    expect(rejection.payload).toEqual({
      code: IPC_BOUNDARY_ERROR_CODES.UNKNOWN,
      message: '操作失败，请稍后重试',
    });
    expect(rejection.message).not.toMatch(/Cannot read|at |\.ts/);
    expect(rejection.cause).toBe(internal);
  });

  it('maps SQLite failures to Chinese messages without the SQL text', () => {
    const cases: Array<[string, string, string]> = [
      [
        'SQLITE_READONLY',
        PROJECT_ERROR_CODES.PROJECT_PATH_NOT_WRITABLE,
        '当前项目以只读方式打开，不能修改',
      ],
      [
        'SQLITE_CONSTRAINT_UNIQUE',
        DB_ERROR_CODES.RECORD_ALREADY_EXISTS,
        '数据已存在，不能重复创建',
      ],
      [
        'SQLITE_CONSTRAINT_FOREIGNKEY',
        DB_ERROR_CODES.INVALID_QUERY_PARAMS,
        '引用的数据不存在或不属于当前项目',
      ],
      [
        'SQLITE_CONSTRAINT_NOTNULL',
        DB_ERROR_CODES.INVALID_QUERY_PARAMS,
        '提交的数据不完整或不符合要求',
      ],
      ['SQLITE_BUSY', DB_ERROR_CODES.TRANSACTION_TIMEOUT, '数据库正忙，请稍后重试'],
      ['SQLITE_CORRUPT', PROJECT_ERROR_CODES.PROJECT_DB_CORRUPT, '项目数据库已损坏，无法完成操作'],
      ['SQLITE_ERROR', DB_ERROR_CODES.TRANSACTION_FAILED, '数据库操作失败，请稍后重试'],
    ];
    for (const [sqlite, code, message] of cases) {
      const rejection = toIpcRejection(
        new FakeSqliteError(
          'UNIQUE constraint failed: t_story.title (INSERT INTO t_story ...)',
          sqlite,
        ),
      );
      expect(rejection.payload).toEqual({ code, message });
      expect(rejection.message).not.toMatch(/t_story|INSERT|constraint/);
    }
  });

  it('turns a read-only failure wrapped in an English domain message into the read-only message', () => {
    const rejection = toIpcRejection(
      new HairuiboError(
        CHARACTER_ERROR_CODES.CHARACTER_NOT_FOUND,
        'Failed: attempt to write a readonly database',
      ),
    );
    expect(rejection.code).toBe(CHARACTER_ERROR_CODES.CHARACTER_NOT_FOUND);
    expect(rejection.userMessage).toBe('当前项目以只读方式打开，不能修改');
  });

  it('normalizes an unknown structured error object and non-Error throws', () => {
    expect(toIpcRejection({ code: 'SOMETHING_NEW', message: 'raw english' }).payload).toEqual({
      code: 'SOMETHING_NEW',
      message: '操作失败，请稍后重试',
    });
    expect(toIpcRejection({ code: 'bad code with spaces <x>' }).code).toBe('UNKNOWN_ERROR');
    expect(toIpcRejection('plain string').payload.message).toBe('操作失败，请稍后重试');
    expect(toIpcRejection(undefined).code).toBe('UNKNOWN_ERROR');
    // A serialized legacy error (plain object) is re-normalized, keeping its code.
    const legacy = serializeIpcError(
      new HairuiboError(ASSET_ERROR_CODES.ASSET_NOT_FOUND, 'Asset not found'),
    );
    expect(toIpcRejection(legacy).payload).toEqual({
      code: ASSET_ERROR_CODES.ASSET_NOT_FOUND,
      message: '素材不存在',
    });
  });

  it('is idempotent', () => {
    const first = toIpcRejection(new Error('x'));
    expect(toIpcRejection(first)).toBe(first);
  });

  it('builds the invalid-request rejection', () => {
    expect(invalidIpcRequest('hairuibo:story:create').payload).toEqual({
      code: 'IPC_REQUEST_INVALID',
      message: '请求参数无效',
      context: { channel: 'hairuibo:story:create' },
    });
  });
});

describe('sanitizeIpcErrorContext', () => {
  it('keeps bounded primitives and drops paths, SQL, stacks, objects and long text', () => {
    const context = sanitizeIpcErrorContext({
      'projectId': 'p-1',
      'count': 3,
      'ok': false,
      'none': null,
      'ids': ['a', 'b', 'C:\\secret\\x'],
      'projectRoot': 'C:\\Users\\me\\proj',
      'sourcePath': '/home/me/file',
      'stack': 'Error\n at x',
      'sql': 'SELECT 1',
      'table': 't_story',
      'nested': { a: 1 },
      'long': 'x'.repeat(500),
      'windowsValue': 'D:\\data\\file.png',
      'unixValue': '/var/lib/x',
      'infinite': Number.POSITIVE_INFINITY,
      'errors': [{ message: 'raw' }],
      'bad key': 1,
    });
    expect(context).toEqual({ projectId: 'p-1', count: 3, ok: false, none: null, ids: ['a', 'b'] });
  });

  it('limits the number of keys and returns undefined when nothing survives', () => {
    const many = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`k${i}`, i]));
    expect(Object.keys(sanitizeIpcErrorContext(many) ?? {})).toHaveLength(12);
    expect(sanitizeIpcErrorContext({ path: 'C:\\x' })).toBeUndefined();
    expect(sanitizeIpcErrorContext('not an object')).toBeUndefined();
  });
});

describe('localizeIpcErrorMessage', () => {
  it('gives every registered error code a Chinese message without placeholders', () => {
    for (const code of Object.values(ALL_ERROR_CODES)) {
      const message = localizeIpcErrorMessage(code, 'English developer message');
      expect(message, code).toMatch(HAS_CJK);
      expect(message, code).not.toMatch(/undefined|\{e\}|English/);
      expect(message.length, code).toBeGreaterThan(2);
      // no registered code may fall back to the generic text
      expect(message, code).not.toMatch(/操作失败，请稍后重试$/);
    }
  });

  it('tells the user what the prompt service did, not a generic "try again later"', () => {
    const said = (code: string): string =>
      localizeIpcErrorMessage(code, 'Planning provider refused the request.');
    expect(said('HAIRUIBO_PRM_E_0014')).toContain('API Key');
    expect(said('HAIRUIBO_PRM_E_0015')).toContain('不提供所选模型');
    expect(said('HAIRUIBO_PRM_E_0016')).toContain('API 地址');
    expect(said('HAIRUIBO_PRM_E_0017')).toContain('余额或配额');
    expect(said('HAIRUIBO_PRM_E_0018')).toContain('连不上');
    expect(said('HAIRUIBO_PRM_E_0019')).toContain('无法识别');
    expect(said('HAIRUIBO_PRM_E_0020')).toContain('没有返回结果');
    expect(said('HAIRUIBO_PRM_E_0021')).toContain('导演引擎');
    for (const n of ['14', '15', '16', '17', '18', '19', '20', '21']) {
      expect(said('HAIRUIBO_PRM_E_00' + n)).not.toMatch(/请稍后重试$/);
    }
  });

  it('derives clear messages for the legacy domains', () => {
    expect(localizeIpcErrorMessage(PROJECT_ERROR_CODES.PROJECT_NOT_OPEN)).toBe(
      '当前没有打开的项目，请先打开项目',
    );
    expect(localizeIpcErrorMessage(STORY_ERROR_CODES.STORY_PROJECT_MISMATCH)).toBe(
      '故事不属于当前项目',
    );
    expect(localizeIpcErrorMessage(CHARACTER_ERROR_CODES.CHARACTER_COLLECTION_NOT_FOUND)).toBe(
      '角色合集不存在',
    );
    expect(localizeIpcErrorMessage(PROJECT_ERROR_CODES.PROJECT_DUPLICATE_FAILED)).toBe(
      '复制项目失败',
    );
    expect(localizeIpcErrorMessage('NOT_A_REGISTERED_CODE')).toBe('操作失败，请稍后重试');
  });
});

describe('decodeIpcError (Renderer side)', () => {
  it('recovers the payload from the Electron error string', () => {
    const rejection = toIpcRejection(
      new HairuiboError(STORY_ERROR_CODES.STORY_NOT_FOUND, 'Story not found', { storyId: 's' }),
    );
    expect(decodeIpcError(overElectron(rejection))).toEqual({
      code: STORY_ERROR_CODES.STORY_NOT_FOUND,
      message: '故事不存在',
      context: { storyId: 's' },
    });
  });

  it('decodes in-process rejections and existing JSON-carrying errors (World Map / Asset)', () => {
    const rejection = toIpcRejection(new HairuiboError(ASSET_ERROR_CODES.ASSET_NOT_FOUND, 'x'));
    expect(decodeIpcError(rejection).message).toBe('素材不存在');
    const worldMapStyle = new Error(
      `Error invoking remote method 'hairuibo:world-map:get': WorldMapIpcError: ${JSON.stringify({
        code: 'HAIRUIBO_WORLDMAP_E_0001',
        message: '世界地图不存在',
      })}`,
    );
    expect(decodeIpcError(worldMapStyle)).toEqual({
      code: 'HAIRUIBO_WORLDMAP_E_0001',
      message: '世界地图不存在',
    });
  });

  it('never yields "[object Object]" or raw English text', () => {
    const legacyObjectThrow = new Error(
      "Error invoking remote method 'hairuibo:story:get': [object Object]",
    );
    expect(decodeIpcError(legacyObjectThrow)).toEqual({
      code: 'UNKNOWN_ERROR',
      message: '操作失败，请稍后重试',
    });
    expect(decodeIpcError(new Error('ENOENT: no such file C:\\x')).message).toBe(
      '操作失败，请稍后重试',
    );
    expect(decodeIpcError({ foo: 1 }).message).toBe('操作失败，请稍后重试');
    expect(decodeIpcError(null).message).toBe('操作失败，请稍后重试');
    expect(
      decodeIpcError(new Error("Error invoking remote method 'x': Error: {not json")).code,
    ).toBe('UNKNOWN_ERROR');
  });

  it('keeps a Chinese message from other boundaries without the Electron prefix', () => {
    expect(
      decodeIpcError(new Error("Error invoking remote method 'x': WorkflowError: 工作流不存在")),
    ).toEqual({ code: 'UNKNOWN_ERROR', message: '工作流不存在' });
  });

  it('round-trips through normalizeIpcError', () => {
    const payload = normalizeIpcError(
      new HairuiboError(PROJECT_ERROR_CODES.PROJECT_PATH_MISSING, 'missing', {
        projectId: 'p',
        projectRoot: 'C:\\p',
      }),
    );
    expect(payload).toEqual({
      code: PROJECT_ERROR_CODES.PROJECT_PATH_MISSING,
      message: '项目文件夹不存在或已被移动',
      context: { projectId: 'p' },
    });
    expect(new IpcRejectionError(payload).payload).toEqual(payload);
  });
});
