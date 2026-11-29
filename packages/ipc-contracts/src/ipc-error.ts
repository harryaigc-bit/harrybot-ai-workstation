/**
 * Canonical IPC boundary error serializer.
 *
 * Every main-process IPC handler converts a thrown domain error into a plain,
 * structured, JSON-serializable object before sending it across the contextBridge.
 * This is the single implementation of that conversion; handler modules must not
 * define their own copies.
 *
 * Sanitization contract (renderer-safe):
 * - `HairuiboError` preserves its registered `code`, its public `message`, and its
 *   public `context` (the context is part of the error's public contract).
 * - Any other `Error` collapses to the generic `UNKNOWN_ERROR` code with its message.
 * - Non-Error throws are stringified.
 * - `stack`, raw SQL, internal filesystem paths, and other internal-only metadata are
 *   never emitted (they are not part of the HairuiboError public surface).
 *
 * Note: the World Map boundary uses a separate, World-Map-specific mapper
 * (`toWorldMapIpcError`) and is intentionally not merged with this helper.
 */
import { HairuiboError } from '@hairuibo/error-codes';

/** Plain, renderer-safe shape returned across an IPC boundary. */
export interface SerializedIpcError {
  code: string;
  message: string;
  context?: Record<string, unknown>;
}

/**
 * Serialize an unknown thrown value for an IPC response.
 *
 * @param error The value caught in an IPC handler (domain error, plain Error, or any
 *              non-Error throw).
 * @returns A structured, JSON-serializable, renderer-safe error object.
 */
export function serializeIpcError(error: unknown): SerializedIpcError {
  if (error instanceof HairuiboError) {
    return {
      code: error.code,
      message: error.message,
      context: error.context,
    };
  }
  if (error instanceof Error) {
    return {
      code: 'UNKNOWN_ERROR',
      message: error.message,
    };
  }
  return {
    code: 'UNKNOWN_ERROR',
    message: String(error),
  };
}
