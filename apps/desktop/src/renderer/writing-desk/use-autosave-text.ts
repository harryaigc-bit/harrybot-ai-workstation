/**
 * Autosaving text field: saves a moment after the last keystroke, immediately on blur, and once more
 * when the field goes away with unsaved text. The caller's `save` does the real write; its outcome
 * is what the save indicator shows. IME composition is respected: nothing is saved mid-composition.
 */
import { useCallback, useEffect, useRef, useState } from 'react';

const DEFAULT_DELAY_MILLISECONDS = 600;

export interface AutosaveText {
  readonly value: string;
  readonly onChange: (next: string) => void;
  readonly onBlur: () => void;
  readonly onCompositionStart: () => void;
  readonly onCompositionEnd: () => void;
  /** Saves now if there is unsaved text. */
  readonly flush: () => void;
  /** Replaces the text without scheduling a save (for example restoring the last saved value). */
  readonly reset: (next: string) => void;
}

export function useAutosaveText(
  initial: string,
  save: (value: string) => Promise<unknown>,
  delay: number = DEFAULT_DELAY_MILLISECONDS,
): AutosaveText {
  const [value, setValue] = useState(initial);
  const latest = useRef(initial);
  // `null` = the last write failed, so the next flush retries even when the text did not change.
  const lastSaved = useRef<string | null>(initial);
  const timer = useRef<number | null>(null);
  const composing = useRef(false);
  const saveRef = useRef(save);
  saveRef.current = save;

  const clear = useCallback((): void => {
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
  }, []);

  const flush = useCallback((): void => {
    clear();
    if (composing.current || latest.current === lastSaved.current) return;
    const text = latest.current;
    lastSaved.current = text;
    saveRef.current(text).catch(() => {
      // The failed write is reported by the save indicator; the text stays editable and unsaved.
      lastSaved.current = '\u0000unsaved';
    });
  }, [clear]);

  const onChange = useCallback(
    (next: string): void => {
      latest.current = next;
      setValue(next);
      clear();
      timer.current = window.setTimeout(flush, delay);
    },
    [clear, delay, flush],
  );

  const reset = useCallback(
    (next: string): void => {
      clear();
      latest.current = next;
      lastSaved.current = next;
      setValue(next);
    },
    [clear],
  );

  useEffect(
    () => () => {
      // Leaving with unsaved text (tab switch, work switch, module unmount): write it now.
      flush();
    },
    [flush],
  );

  return {
    value,
    onChange,
    onBlur: flush,
    onCompositionStart: () => {
      composing.current = true;
    },
    onCompositionEnd: () => {
      composing.current = false;
      if (timer.current === null) timer.current = window.setTimeout(flush, delay);
    },
    flush,
    reset,
  };
}
