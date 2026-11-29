/**
 * Save status of a host that has no tracker of its own (the 作品集): counts the writes in flight and reports
 * `saving` while any is running, `failed` when the last one to finish failed, else `saved` — the same rule the
 * 写作台 uses, so both entrances' indicators say the same thing about the same page.
 */
import { useCallback, useRef, useState } from 'react';

export type IntroSaveStatus = 'saved' | 'saving' | 'failed';

export function useSaveTracker(): {
  readonly status: IntroSaveStatus;
  readonly trackSave: <T>(write: Promise<T>) => Promise<T>;
} {
  const [status, setStatus] = useState<IntroSaveStatus>('saved');
  const pending = useRef(0);
  const trackSave = useCallback(<T>(write: Promise<T>): Promise<T> => {
    pending.current += 1;
    setStatus('saving');
    return write.then(
      (value) => {
        pending.current -= 1;
        if (pending.current === 0) setStatus('saved');
        return value;
      },
      (error: unknown) => {
        pending.current -= 1;
        if (pending.current === 0) setStatus('failed');
        throw error;
      },
    );
  }, []);
  return { status, trackSave };
}
