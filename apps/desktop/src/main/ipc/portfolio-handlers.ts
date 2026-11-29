import { ipcMain } from 'electron';
import { PORTFOLIO_CHANNELS } from '@hairuibo/ipc-contracts';
import { validatePortfolioRequest } from './portfolio-request-guard';
import { getPortfolioMainService } from './portfolio-service-factory';
import { portfolioIpcError } from './portfolio-ipc-error';
export function registerPortfolioHandlers(): () => void {
  for (const channel of Object.values(PORTFOLIO_CHANNELS))
    ipcMain.handle(channel, async (_event, input: unknown) => {
      try {
        const request: unknown = globalThis.structuredClone(input);
        validatePortfolioRequest(channel, request);
        return await (await getPortfolioMainService(request)).run(channel, request);
      } catch (error) {
        throw portfolioIpcError(error);
      }
    });
  return () => {
    for (const channel of Object.values(PORTFOLIO_CHANNELS)) ipcMain.removeHandler(channel);
  };
}
