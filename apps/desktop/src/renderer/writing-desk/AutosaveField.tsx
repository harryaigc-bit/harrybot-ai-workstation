/** A labelled text field of the Writing Desk bound to the autosave hook (input, number or textarea). */
import { useLayoutEffect, useRef, useState } from 'react';
import type { AutosaveText } from './use-autosave-text';

export interface AutosaveFieldProps {
  readonly label: string;
  readonly text: AutosaveText;
  readonly kind?: 'input' | 'textarea' | 'number';
  readonly rows?: number;
  readonly autoResize?: boolean;
  readonly placeholder?: string;
  readonly span2?: boolean;
  readonly readOnly: boolean;
  readonly name: string;
  /** Returns an error text for an invalid value; invalid values are never saved. */
  readonly validate?: (value: string) => string | null;
  readonly unit?: string;
}

const READ_ONLY_HINT = '当前项目以只读方式打开，无法保存修改。';

export function AutosaveField({
  label,
  text,
  kind = 'input',
  rows = 2,
  autoResize = false,
  placeholder = '未填写',
  span2,
  readOnly,
  name,
  validate,
  unit,
}: AutosaveFieldProps): React.ReactElement {
  const [problem, setProblem] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useLayoutEffect(() => {
    if (kind !== 'textarea' || !autoResize) return;
    const el = textareaRef.current;
    if (!el) return;
    const syncHeight = (): void => {
      el.style.height = 'auto';
      if (el.scrollHeight > 0) {
        el.style.height = `${el.scrollHeight + 2}px`;
      }
    };
    syncHeight();
    if (typeof ResizeObserver === 'undefined') return;
    let lastWidth = el.clientWidth;
    const observer = new ResizeObserver(() => {
      const width = el.clientWidth;
      if (width === lastWidth) return;
      lastWidth = width;
      syncHeight();
    });
    observer.observe(el);
    return () => {
      observer.disconnect();
    };
  }, [text.value, kind, autoResize]);

  const id = `wf-${name}`;
  const common = {
    id,
    'data-bind': name,
    value: text.value,
    placeholder,
    readOnly,
    title: readOnly ? READ_ONLY_HINT : undefined,
    'aria-invalid': problem ? true : undefined,
    onBlur: () => {
      const verdict = validate ? validate(text.value) : null;
      setProblem(verdict);
      if (!verdict) text.onBlur();
    },
    onCompositionStart: text.onCompositionStart,
    onCompositionEnd: text.onCompositionEnd,
  };
  const change = (next: string): void => {
    const verdict = validate ? validate(next) : null;
    setProblem(verdict);
    // The text is always kept; only a valid value is written.
    if (verdict) text.reset(next);
    else text.onChange(next);
  };
  return (
    <div className={`field${span2 ? ' span2' : ''}`}>
      <label htmlFor={id}>{label}</label>
      {kind === 'textarea' ? (
        <textarea
          ref={textareaRef}
          className={`textarea${autoResize ? ' is-auto-resize' : ''}`}
          rows={rows}
          {...common}
          onChange={(event) => change(event.target.value)}
        />
      ) : (
        <input
          className="input"
          type={kind === 'number' ? 'number' : 'text'}
          min={kind === 'number' ? 1 : undefined}
          {...common}
          onChange={(event) => change(event.target.value)}
        />
      )}
      {unit && !problem && <span className="muted">{unit}</span>}
      {problem && (
        <span className="dlg-note" role="alert" style={{ color: 'var(--danger)' }}>
          {problem}
        </span>
      )}
    </div>
  );
}
