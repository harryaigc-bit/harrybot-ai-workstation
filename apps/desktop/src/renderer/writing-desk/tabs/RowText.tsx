/**
 * A bare autosaving input / textarea used inside list rows (rules, factions, events …).
 * `required` fields are never written empty: leaving the field blank restores the last saved text.
 */
import { useEffect, useRef } from 'react';
import { useAutosaveText } from '../use-autosave-text';

const READ_ONLY_HINT = '当前项目以只读方式打开，无法保存修改。';

export interface RowTextProps {
  readonly value: string;
  /** Writes the trimmed text; rejects when the write fails. */
  readonly save: (text: string, expectedRevision?: string) => Promise<unknown>;
  readonly revision?: string;
  readonly label: string;
  readonly placeholder: string;
  readonly readOnly: boolean;
  readonly textarea?: boolean;
  readonly required?: boolean;
  readonly maxLength: number;
  readonly name: string;
}

export function RowText({
  value,
  save,
  label,
  placeholder,
  readOnly,
  textarea,
  required,
  maxLength,
  name,
  revision,
}: RowTextProps): React.ReactElement {
  const committed = useRef(value);
  const previous = useRef(value);
  const editRevision = useRef(revision);
  const text = useAutosaveText(value, (next) => {
    const trimmed = next.trim();
    if (required && trimmed === '') return Promise.resolve();
    return (revision === undefined ? save(trimmed) : save(trimmed, editRevision.current)).then(
      (result) => {
        committed.current = trimmed;
        return result;
      },
    );
  });
  useEffect(() => {
    if (value !== previous.current) {
      // Adopt external edits only when this field has no local draft.
      if (text.value === previous.current || text.value === value) {
        text.reset(value);
        committed.current = value;
        editRevision.current = revision;
      }
      previous.current = value;
    }
    if (value === committed.current) editRevision.current = revision;
  }, [value, revision, text.value, text.reset]);
  const common = {
    value: text.value,
    placeholder,
    readOnly,
    maxLength,
    'aria-label': label,
    'data-bind': name,
    title: readOnly ? READ_ONLY_HINT : undefined,
    onChange: (event: { target: { value: string } }) => {
      if (text.value === committed.current) editRevision.current = revision;
      text.onChange(event.target.value);
    },
    onCompositionStart: text.onCompositionStart,
    onCompositionEnd: text.onCompositionEnd,
    onBlur: () => {
      if (required && text.value.trim() === '') text.reset(committed.current);
      else text.onBlur();
    },
  };
  return textarea ? (
    <textarea className="textarea" rows={2} {...common} />
  ) : (
    <input className="input" {...common} />
  );
}
