import { PORTFOLIO_CHANNELS } from '@hairuibo/ipc-contracts';
import type {
  PortfolioApi,
  PortfolioIpcRequestMap,
  PortfolioIpcResponseMap,
  IpcChannel,
  IpcResponseMap,
} from '@hairuibo/ipc-contracts';
export function createPortfolioApi(
  invokeChannel: <TChannel extends IpcChannel>(
    channel: TChannel,
    ...args: unknown[]
  ) => Promise<TChannel extends keyof IpcResponseMap ? IpcResponseMap[TChannel] : unknown>,
): PortfolioApi {
  const invoke = <TChannel extends keyof PortfolioIpcRequestMap>(
    channel: TChannel,
    request: PortfolioIpcRequestMap[TChannel],
  ): Promise<PortfolioIpcResponseMap[TChannel]> =>
    invokeChannel(channel, request) as Promise<PortfolioIpcResponseMap[TChannel]>;
  return {
    LOAD: (r) => invoke(PORTFOLIO_CHANNELS.LOAD, r),
    SOURCE_VERSION: (r) => invoke(PORTFOLIO_CHANNELS.SOURCE_VERSION, r),
    PREPARATION: (r) => invoke(PORTFOLIO_CHANNELS.PREPARATION, r),
    MUTATE: (r) => invoke(PORTFOLIO_CHANNELS.MUTATE, r),
    SEGMENT_VIEW: (r) => invoke(PORTFOLIO_CHANNELS.SEGMENT_VIEW, r),
    WORKSPACE_LOAD: (r) => invoke(PORTFOLIO_CHANNELS.WORKSPACE_LOAD, r),
    WORKSPACE_SAVE: (r) => invoke(PORTFOLIO_CHANNELS.WORKSPACE_SAVE, r),
    DRAFT_LOAD: (r) => invoke(PORTFOLIO_CHANNELS.DRAFT_LOAD, r),
    DRAFT_SAVE: (r) => invoke(PORTFOLIO_CHANNELS.DRAFT_SAVE, r),
    MEDIA: (r) => invoke(PORTFOLIO_CHANNELS.MEDIA, r),
  };
}
