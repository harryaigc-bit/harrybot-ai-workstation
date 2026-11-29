/** Loads data for a Writing Desk tab and re-reads it on demand; stale results of an older load are dropped. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { describeIpcError } from '../../shell/ipc-error';

export interface Loaded<T> {
  readonly data: T | null;
  readonly error: string | null;
  readonly reload: () => Promise<void>;
  /** Replaces the loaded data after a write whose response already carries the new state. */
  readonly setData: (next: T | ((current: T | null) => T | null)) => void;
}

export function useLoaded<T>(load: () => Promise<T>, key: string): Loaded<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const ticket = useRef(0);
  const loader = useRef(load);
  loader.current = load;

  const reload = useCallback(async (): Promise<void> => {
    const mine = ++ticket.current;
    try {
      const next = await loader.current();
      if (mine !== ticket.current) return;
      setData(next);
      setError(null);
    } catch (reason) {
      if (mine !== ticket.current) return;
      setError(describeIpcError(reason));
    }
  }, []);

  useEffect(() => {
    setData(null);
    setError(null);
    void reload();
    return () => {
      ticket.current += 1;
    };
  }, [key, reload]);

  return { data, error, reload, setData };
}
