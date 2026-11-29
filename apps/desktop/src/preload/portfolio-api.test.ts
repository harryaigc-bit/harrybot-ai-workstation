import { expect, it, vi } from 'vitest';
import { PORTFOLIO_CHANNELS, isAllowedChannel } from '@hairuibo/ipc-contracts';
import type { IpcChannel, IpcResponseMap, PortfolioRequestScope } from '@hairuibo/ipc-contracts';
import { createPortfolioApi } from './portfolio-api';
it('keeps the ten typed Portfolio preload methods in exact whitelist and transport parity with no raw Node/SQL/Core surface', async () => {
  const called = vi.fn();
  const invoke = <TChannel extends IpcChannel>(
    channel: TChannel,
    ...args: unknown[]
  ): Promise<TChannel extends keyof IpcResponseMap ? IpcResponseMap[TChannel] : unknown> => {
    called(channel, ...args);
    return Promise.resolve({}) as Promise<
      TChannel extends keyof IpcResponseMap ? IpcResponseMap[TChannel] : unknown
    >;
  };
  const api = createPortfolioApi(invoke);
  expect(Object.keys(api).sort()).toEqual(Object.keys(PORTFOLIO_CHANNELS).sort());
  const request = {
    projectId: 'transport-parity-only',
    sessionId: 'session',
    requestId: 'request',
    revision: 0,
  };
  for (const key of Object.keys(PORTFOLIO_CHANNELS) as (keyof typeof PORTFOLIO_CHANNELS)[]) {
    expect(isAllowedChannel(PORTFOLIO_CHANNELS[key])).toBe(true);
    const method = api[key] as (r: PortfolioRequestScope) => Promise<unknown>;
    await method(request);
    expect(called).toHaveBeenLastCalledWith(PORTFOLIO_CHANNELS[key], request);
  }
});
