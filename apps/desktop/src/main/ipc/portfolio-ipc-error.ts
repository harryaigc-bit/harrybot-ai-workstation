import { serializeIpcError, withRejectionTransport } from '@hairuibo/ipc-contracts';
import { HairuiboError, PORTFOLIO_ERROR_CODES } from '@hairuibo/error-codes';
export function portfolioIpcError(error: unknown): ReturnType<typeof serializeIpcError> {
  const code =
    error instanceof HairuiboError &&
    Object.values(PORTFOLIO_ERROR_CODES).some((entry) => entry === error.code)
      ? error.code
      : PORTFOLIO_ERROR_CODES.PORTFOLIO_PERSISTENCE_INVALID;
  return withRejectionTransport(
    serializeIpcError(
      new HairuiboError(code, 'Portfolio production operation could not be completed.'),
    ),
  );
}
