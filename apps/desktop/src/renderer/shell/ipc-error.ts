import { decodeIpcError } from '@hairuibo/ipc-contracts';
export function describeIpcError(error: unknown): string {
  return decodeIpcError(error).message;
}
