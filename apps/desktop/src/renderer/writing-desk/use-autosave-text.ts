import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DraftSave } from '../shell/draft-save';
const DEFAULT_DELAY_MILLISECONDS = 600;
export interface AutosaveText {
  readonly value: string;
  readonly onChange: (next: string) => void;
  readonly onBlur: () => void;
  readonly onCompositionStart: () => void;
  readonly onCompositionEnd: () => void;
  readonly flush: () => void;
  readonly reset: (next: string) => void;
}
export function useAutosaveText(
  initial: string,
  save: (value: string) => Promise<unknown>,
  delay: number = DEFAULT_DELAY_MILLISECONDS,
): AutosaveText {
  const [value, setValue] = useState(initial);
  const queue = useMemo(() => new DraftSave(), []);
  const latest = useRef(initial);
  const lastSaved = useRef<string | null>(initial);
  const composing = useRef(false);
  const epochRef = useRef(0);
  const saveRef = useRef(save);
  saveRef.current = save;
  useEffect(() => queue.mount(), [queue]);
  useEffect(() => {
    if (!composing.current && latest.current === lastSaved.current && initial !== lastSaved.current) {
      latest.current = initial;
      lastSaved.current = initial;
      setValue(initial);
    }
  }, [initial]);
  const stage = useCallback((next: string, wait: number | null): void => {
    const epoch = epochRef.current;
    queue.queue(async () => {
      if (epochRef.current !== epoch) return;
      if (next !== lastSaved.current) {
        await saveRef.current(next);
        if (epochRef.current === epoch) lastSaved.current = next;
      }
    }, wait);
  }, [queue]);
  const flush = useCallback((): void => {
    if (composing.current) return;
    void queue.tryFlush();
  }, [queue]);
  const onChange = useCallback((next: string): void => {
    latest.current = next;
    setValue(next);
    if (composing.current) {
      queue.cancelTimer();
      return;
    }
    stage(next, delay);
  }, [delay, queue, stage]);
  const onBlur = useCallback((): void => {
    if (!composing.current) flush();
  }, [flush]);
  const onCompositionStart = useCallback((): void => {
    composing.current = true;
    queue.cancelTimer();
  }, [queue]);
  const onCompositionEnd = useCallback((): void => {
    composing.current = false;
    stage(latest.current, delay);
  }, [delay, stage]);
  const reset = useCallback((next: string): void => {
    const hadInFlight = queue.isRunning;
    epochRef.current += 1;
    queue.reset();
    latest.current = next;
    setValue(next);
    if (hadInFlight) {
      lastSaved.current = null;
      stage(next, 0);
    } else {
      lastSaved.current = next;
    }
  }, [queue, stage]);
  return {
    value,
    onChange,
    onBlur,
    onCompositionStart,
    onCompositionEnd,
    flush,
    reset,
  };
}
