/**
 * useIpcInvoke — Generic IPC invocation hook
 *
 * Encapsulates loading/error/data state for any window.hairuiboAPI call.
 * Automatically invokes the API call on mount and re-invokes when deps change.
 *
 * A36 Minimum Database UI: validates the full Renderer→Preload→IPC→Main→Domain chain.
 */

import { useState, useEffect, useCallback, useRef } from 'react';
import { decodeIpcError } from '@hairuibo/ipc-contracts';

export interface IpcInvokeState<T> {
  /** The resolved data from the IPC call, or null if not yet loaded or on error */
  readonly data: T | null;
  /** True while the IPC call is in flight */
  readonly loading: boolean;
  /** Chinese error message if the IPC call failed, or null (never "[object Object]") */
  readonly error: string | null;
  /** Machine-readable error code if the IPC call failed, or null */
  readonly errorCode: string | null;
  /** Manually re-trigger the IPC call */
  readonly refresh: () => void;
}

/**
 * Hook to invoke a window.hairuiboAPI method and track its loading/error/data state.
 *
 * @param apiCall - A function that calls a window.hairuiboAPI method and returns a Promise
 * @param deps - Dependency array; when deps change, the call is re-invoked
 *
 * @example
 * ```tsx
 * const { data, loading, error } = useIpcInvoke(
 *   () => window.hairuiboAPI.listDbEntries({ limit: 50 }),
 *   []
 * );
 * ```
 */
export function useIpcInvoke<T>(
  apiCall: () => Promise<T>,
  deps: readonly unknown[] = [],
): IpcInvokeState<T> {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const apiCallRef = useRef(apiCall);
  apiCallRef.current = apiCall;

  const invoke = useCallback(() => {
    setLoading(true);
    setError(null);
    setErrorCode(null);
    apiCallRef
      .current()
      .then((result) => {
        setData(result);
        setLoading(false);
      })
      .catch((err: unknown) => {
        // Legacy handlers reject with a JSON payload inside Electron's error string.
        const decoded = decodeIpcError(err);
        setError(decoded.message);
        setErrorCode(decoded.code);
        setLoading(false);
      });
  }, []);

  useEffect(() => {
    invoke();
  }, [invoke, ...deps]);

  return { data, loading, error, errorCode, refresh: invoke };
}
