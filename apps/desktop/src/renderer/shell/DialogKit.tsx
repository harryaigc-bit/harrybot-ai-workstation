/**
 * Small dialogs every module needs, in the frozen design's style: a one-line text prompt
 * (`promptBox`) and a confirmation (`confirmBox`, optionally with an "I understand" checkbox for
 * irreversible actions).
 */
import { useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { Dialog } from './Dialog';

export interface TextPromptDialogProps {
  readonly title: string;
  readonly label: string;
  readonly initialValue?: string;
  readonly okLabel: string;
  readonly maxLength?: number;
  readonly placeholder?: string;
  /** Returns an error text to keep the dialog open, or null when the value is accepted. */
  readonly validate?: (value: string) => string | null;
  readonly onSubmit: (value: string) => unknown;
  readonly onClose: () => void;
}

export function TextPromptDialog({
  title,
  label,
  initialValue = '',
  okLabel,
  maxLength,
  placeholder,
  validate,
  onSubmit,
  onClose,
}: TextPromptDialogProps): React.ReactElement {
  const [value, setValue] = useState(initialValue);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = (event: FormEvent): void => {
    event.preventDefault();
    const trimmed = value.trim();
    const problem = validate ? validate(trimmed) : trimmed ? null : '请填写内容。';
    setError(problem ?? '');
    if (problem) return;
    setBusy(true);
    Promise.resolve()
      .then(() => onSubmit(trimmed))
      .then(onClose)
      .catch((reason: unknown) => {
        setError(reason instanceof Error ? reason.message : '操作没有完成，请重试。');
        setBusy(false);
      });
  };

  return (
    <Dialog
      title={title}
      busy={busy}
      onClose={onClose}
      dataOdId="text-prompt"
      footer={
        <>
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={onClose}>
            取消
          </button>
          <button type="submit" form="text-prompt-form" className="btn btn-primary" disabled={busy}>
            {okLabel}
          </button>
        </>
      }
    >
      <form id="text-prompt-form" onSubmit={submit}>
        <div className="field">
          <label htmlFor="text-prompt-input">{label}</label>
          <input
            className="input"
            id="text-prompt-input"
            value={value}
            maxLength={maxLength}
            placeholder={placeholder}
            disabled={busy}
            onChange={(event) => setValue(event.target.value)}
          />
          <span className="dlg-note" role="alert" style={{ color: 'var(--danger)' }}>
            {error}
          </span>
        </div>
      </form>
    </Dialog>
  );
}

export interface ConfirmDialogProps {
  readonly title: string;
  readonly body: ReactNode;
  readonly okLabel: string;
  readonly danger?: boolean;
  /** When set, the confirm button stays disabled until this checkbox text is ticked. */
  readonly requireCheck?: string;
  /** Keeps the confirm button disabled (for example while an impact check is still running). */
  readonly okDisabled?: boolean;
  readonly onConfirm: () => unknown;
  readonly onClose: () => void;
}

export function ConfirmDialog({
  title,
  body,
  okLabel,
  danger,
  requireCheck,
  okDisabled,
  onConfirm,
  onClose,
}: ConfirmDialogProps): React.ReactElement {
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const confirm = (): void => {
    setBusy(true);
    Promise.resolve()
      .then(() => onConfirm())
      .then(onClose)
      .catch((reason: unknown) => {
        setError(reason instanceof Error ? reason.message : '操作没有完成，请重试。');
        setBusy(false);
      });
  };

  return (
    <Dialog
      title={title}
      busy={busy}
      onClose={onClose}
      dataOdId="confirm-dialog"
      footer={
        <>
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`}
            disabled={busy || okDisabled === true || (requireCheck !== undefined && !checked)}
            onClick={confirm}
          >
            {okLabel}
          </button>
        </>
      }
    >
      <div>{body}</div>
      {requireCheck !== undefined && (
        <label className="pro-sw">
          <input
            type="checkbox"
            checked={checked}
            disabled={busy}
            onChange={(event) => setChecked(event.target.checked)}
          />{' '}
          {requireCheck}
        </label>
      )}
      {error && (
        <div className="pstate bad" role="alert">
          {error}
        </div>
      )}
    </Dialog>
  );
}

export interface FormOption {
  readonly value: string;
  readonly label: string;
}

export interface FormField {
  readonly id: string;
  readonly label: string;
  readonly type?: 'text' | 'textarea' | 'select';
  readonly value?: string;
  readonly placeholder?: string;
  /** Select options, fixed or derived from the other fields' current values. */
  readonly options?:
    readonly FormOption[] | ((values: Readonly<Record<string, string>>) => readonly FormOption[]);
}

export interface FormDialogProps {
  readonly title: string;
  readonly lead?: ReactNode;
  readonly fields: readonly FormField[];
  readonly okLabel: string;
  /** False for an information dialog that only has the confirm button. */
  readonly cancellable?: boolean;
  /** Field that receives focus and the error highlight (defaults to the first). */
  readonly errorField?: string;
  readonly note?: (values: Readonly<Record<string, string>>) => string;
  /** Returns an error text to keep the dialog open, or null when the values are accepted. */
  readonly check?: (values: Readonly<Record<string, string>>) => string | null;
  readonly onSubmit: (values: Readonly<Record<string, string>>) => unknown;
  readonly onClose: () => void;
}

function optionsOf(
  field: FormField,
  values: Readonly<Record<string, string>>,
): readonly FormOption[] {
  return typeof field.options === 'function' ? field.options(values) : (field.options ?? []);
}

/** Initial values; a select starts at its field value when that is an option, else its first option. */
function initialValues(fields: readonly FormField[]): Record<string, string> {
  const values: Record<string, string> = {};
  for (const field of fields) values[field.id] = field.value ?? '';
  for (const field of fields) {
    if (field.type !== 'select') continue;
    const options = optionsOf(field, values);
    if (!options.some((option) => option.value === values[field.id])) {
      values[field.id] = options[0]?.value ?? '';
    }
  }
  return values;
}

/** The design's small form dialog: Enter confirms, Esc cancels, a failed check keeps it open and says why. */
export function FormDialog({
  title,
  lead,
  fields,
  okLabel,
  cancellable = true,
  errorField,
  note,
  check,
  onSubmit,
  onClose,
}: FormDialogProps): React.ReactElement {
  const [values, setValues] = useState<Record<string, string>>(() => initialValues(fields));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const change = (id: string, next: string): void => {
    setError('');
    setValues((current) => {
      const merged = { ...current, [id]: next };
      // Selects that depend on other fields keep their value only while it is still an option.
      for (const field of fields) {
        if (field.type !== 'select' || typeof field.options !== 'function') continue;
        const options = optionsOf(field, merged);
        if (!options.some((option) => option.value === merged[field.id])) {
          merged[field.id] = options[0]?.value ?? '';
        }
      }
      return merged;
    });
  };

  const submit = (): void => {
    if (busy) return;
    const problem = check ? check(values) : null;
    if (problem) {
      setError(problem);
      document.getElementById(`fd-${errorField ?? fields[0]?.id ?? ''}`)?.focus();
      return;
    }
    setBusy(true);
    Promise.resolve()
      .then(() => onSubmit(values))
      .then(onClose)
      .catch((reason: unknown) => {
        setError(reason instanceof Error ? reason.message : '操作没有完成，请重试。');
        setBusy(false);
      });
  };

  return (
    <Dialog
      title={title}
      lead={lead}
      busy={busy}
      onClose={onClose}
      dataOdId="form-dialog"
      footer={
        <>
          {cancellable && (
            <button type="button" className="btn btn-secondary" disabled={busy} onClick={onClose}>
              取消
            </button>
          )}
          <button type="button" className="btn btn-primary" disabled={busy} onClick={submit}>
            {okLabel}
          </button>
        </>
      }
    >
      <div
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing || event.keyCode === 229) return;
          if (event.key === 'Enter' && event.target instanceof HTMLInputElement) {
            event.preventDefault();
            submit();
          }
        }}
      >
        {fields.map((field) => (
          <div className="field" key={field.id} style={{ marginBottom: 12 }}>
            <label htmlFor={`fd-${field.id}`}>{field.label}</label>
            {field.type === 'textarea' ? (
              <textarea
                className="textarea"
                id={`fd-${field.id}`}
                rows={3}
                value={values[field.id] ?? ''}
                disabled={busy}
                onChange={(event) => change(field.id, event.target.value)}
              />
            ) : field.type === 'select' ? (
              <span className="select-wrap">
                <select
                  className="select"
                  id={`fd-${field.id}`}
                  value={values[field.id] ?? ''}
                  disabled={busy}
                  onChange={(event) => change(field.id, event.target.value)}
                >
                  {optionsOf(field, values).map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </span>
            ) : (
              <input
                className="input"
                id={`fd-${field.id}`}
                value={values[field.id] ?? ''}
                placeholder={field.placeholder}
                autoComplete="off"
                disabled={busy}
                onChange={(event) => change(field.id, event.target.value)}
              />
            )}
          </div>
        ))}
        {note && (
          <div className="muted" style={{ fontSize: 12.5 }}>
            {note(values)}
          </div>
        )}
        <div role="alert" style={{ color: 'var(--danger)', fontSize: 12.5, minHeight: '1.2em' }}>
          {error}
        </div>
      </div>
    </Dialog>
  );
}
