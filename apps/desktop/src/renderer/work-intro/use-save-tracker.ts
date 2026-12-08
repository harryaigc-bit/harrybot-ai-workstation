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
