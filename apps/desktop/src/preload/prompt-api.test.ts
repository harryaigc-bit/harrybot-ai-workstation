import { expect, it, vi } from 'vitest';
import { PROMPT_CHANNELS, isAllowedChannel } from '@hairuibo/ipc-contracts';
import type { IpcChannel, IpcResponseMap, PromptRequestScope } from '@hairuibo/ipc-contracts';
import { createPromptWorkspaceApi } from './prompt-api';

it('keeps typed preload methods in exact parity with the twelve whitelisted business channels', async () => {
  const called = vi.fn();
  const invoke = <C extends IpcChannel>(
    channel: C,
    ...args: unknown[]
  ): Promise<C extends keyof IpcResponseMap ? IpcResponseMap[C] : unknown> => {
    called(channel, ...args);
    return Promise.resolve({}) as Promise<
      C extends keyof IpcResponseMap ? IpcResponseMap[C] : unknown
    >;
  };
  const api = createPromptWorkspaceApi(invoke);
  expect(Object.keys(api).sort()).toEqual(Object.keys(PROMPT_CHANNELS).sort());
  // This checks transport parity; operation-specific DTOs are validated in Main.
  for (const key of Object.keys(api) as (keyof typeof api)[]) {
    const request = {} as PromptRequestScope;
    await (api[key] as (input: PromptRequestScope) => Promise<unknown>)(request);
    expect(called).toHaveBeenLastCalledWith(PROMPT_CHANNELS[key], request);
    expect(isAllowedChannel(PROMPT_CHANNELS[key])).toBe(true);
  }
  expect(JSON.stringify(Object.keys(api))).not.toMatch(/sql|require|process|credential|readFile/);
});
