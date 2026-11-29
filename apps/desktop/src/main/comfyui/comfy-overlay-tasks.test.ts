import { describe, expect, it, vi } from 'vitest';
import { EXECUTION_CHANNELS } from '@hairuibo/ipc-contracts';
import { EXECUTION_ERROR_CODES, HairuiboError } from '@hairuibo/error-codes';
import { ComfyTasksError, createOverlayTasksHandler } from './comfy-overlay-tasks';

const PROJECT = {
  projectId: '11111111-1111-4111-8111-111111111111',
  sessionId: 's-1',
  readOnly: false,
};
const ID = '22222222-2222-4222-8222-222222222222';

function handler(
  overrides: { current?: () => typeof PROJECT | null; run?: ReturnType<typeof vi.fn> } = {},
) {
  const run = overrides.run ?? vi.fn(async () => ({ ok: true }));
  const current = overrides.current ?? ((): typeof PROJECT | null => PROJECT);
  return { run, handle: createOverlayTasksHandler({ current, run }) };
}

async function caught(promise: Promise<unknown>): Promise<ComfyTasksError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof ComfyTasksError) return error;
    throw error;
  }
  throw new Error('expected a ComfyTasksError');
}

describe('overlay task bridge (M14)', () => {
  it('forwards each operation to the matching execution channel with the scope Main owns', async () => {
    const { run, handle } = handler();
    const cases: [Record<string, unknown>, string, Record<string, unknown>][] = [
      [{ op: 'SOURCES' }, EXECUTION_CHANNELS.SOURCES, {}],
      [{ op: 'LIST', offset: 50 }, EXECUTION_CHANNELS.LIST, { offset: 50 }],
      [{ op: 'DETAIL', taskId: ID }, EXECUTION_CHANNELS.DETAIL, { taskId: ID }],
      [
        { op: 'CREATE', workflowRecordId: ID, generationSegmentId: ID },
        EXECUTION_CHANNELS.CREATE,
        { workflowRecordId: ID, generationSegmentId: ID },
      ],
      [{ op: 'CANCEL', taskId: ID }, EXECUTION_CHANNELS.CANCEL, { taskId: ID }],
      [{ op: 'RETRY', taskId: ID }, EXECUTION_CHANNELS.RETRY, { taskId: ID }],
      [
        { op: 'OPEN_RESULT', taskId: ID, resultId: ID },
        EXECUTION_CHANNELS.OPEN_RESULT,
        { taskId: ID, resultId: ID },
      ],
    ];
    for (const [request, channel, fields] of cases) {
      run.mockClear();
      const view = await handle(request);
      expect(view).toEqual({ op: request['op'], value: { ok: true } });
      expect(run).toHaveBeenCalledWith(channel, {
        ...fields,
        projectId: PROJECT.projectId,
        sessionId: PROJECT.sessionId,
      });
    }
  });

  it('answers PROJECT from the open project and never from the overlay', async () => {
    expect(await handler().handle({ op: 'PROJECT' })).toEqual({ op: 'PROJECT', value: PROJECT });
    expect(await handler({ current: () => null }).handle({ op: 'PROJECT' })).toEqual({
      op: 'PROJECT',
      value: null,
    });
  });

  it('ignores any scope the overlay tries to send: an extra field is refused, not forwarded', async () => {
    const { run, handle } = handler();
    const error = await caught(
      handle({ op: 'LIST', projectId: '33333333-3333-4333-8333-333333333333' }),
    );
    expect(error.payload.message).toContain('请求无效');
    expect(run).not.toHaveBeenCalled();
  });

  it('refuses unknown operations, non-objects and prototype names', async () => {
    const { run, handle } = handler();
    for (const input of [null, 'LIST', [], { op: 'DELETE' }, { op: 'toString' }, { op: 1 }, {}]) {
      expect((await caught(handle(input))).payload.message).toContain('请求无效');
    }
    expect(run).not.toHaveBeenCalled();
  });

  it('refuses task operations when no project is open', async () => {
    const { run, handle } = handler({ current: () => null });
    expect((await caught(handle({ op: 'SOURCES' }))).payload.message).toBe(
      '请先在作品集中打开项目。',
    );
    expect(run).not.toHaveBeenCalled();
  });

  it('turns service errors into renderer-safe Chinese messages and hides anything else', async () => {
    const own = handler({
      run: vi.fn(async () => {
        throw new HairuiboError(
          EXECUTION_ERROR_CODES.EXECUTION_CONTRACT,
          '生成需要已连接的 ComfyUI。',
        );
      }),
    });
    expect((await caught(own.handle({ op: 'SOURCES' }))).payload).toMatchObject({
      message: '生成需要已连接的 ComfyUI。',
    });
    const raw = handler({
      run: vi.fn(async () => {
        throw new Error('SQLITE_CONSTRAINT: C:\\secret\\project.db');
      }),
    });
    const hidden = await caught(raw.handle({ op: 'SOURCES' }));
    expect(hidden.payload.message).toBe('生成任务操作未完成，请重试。');
    expect(JSON.stringify(hidden.payload)).not.toContain('secret');
  });
});
