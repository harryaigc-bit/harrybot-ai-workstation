/** Turns anything an IPC call rejected with into the Chinese message the user may see. */
import { decodeIpcError } from '@hairuibo/ipc-contracts';

export function describeIpcError(error: unknown): string {
  return decodeIpcError(error).message;
}
