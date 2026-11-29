import { useState } from 'react';
import type { FormEvent } from 'react';
import type { WorldEntryDto } from '@hairuibo/ipc-contracts';
import { Dialog } from '../../shell/Dialog';
import { describeIpcError } from '../../shell/ipc-error';
import {
  WORLD_BIBLE_PREFIX,
  WORLD_FIELD_LIMIT,
  WORLD_SECTIONS,
  decodeWorldSection,
  encodeWorldSection,
  validateWorldSection,
} from '../../../shared/world-bible';
import type { WorldSection } from '../../../shared/world-bible';
import type { WorldApi } from './use-world';

function fieldsOf(
  entry: WorldEntryDto | undefined,
  section: WorldSection,
): Readonly<Record<string, string>> {
  if (!entry) return {};
  try {
    return decodeWorldSection(entry.body, section).fields;
  } catch {
    return {};
  }
}

export function WorldBibleCards({
  world,
  onOpen,
}: {
  readonly world: WorldApi;
  readonly onOpen: (section: WorldSection, entry?: WorldEntryDto) => void;
}): React.ReactElement {
  return (
    <div className="world-bible-grid">
      {WORLD_SECTIONS.map((section) => {
        const entry = world.settings.find(
          (item) => item.subtype === WORLD_BIBLE_PREFIX + section.id,
        );
        const values = fieldsOf(entry, section);
        const filled = section.fields.filter((field) => values[field.id]?.trim()).length;
        const preview = section.fields.map((field) => values[field.id]?.trim()).find(Boolean);
        return (
          <button
            type="button"
            className="world-bible-card"
            data-world-section={section.id}
            key={section.id}
            onClick={() => onOpen(section, entry)}
          >
            <span className="world-bible-card-head">
              <b>{section.title}</b>
              <span className="muted">
                {filled}/{section.fields.length}
              </span>
            </span>
            <span className="world-bible-fields">
              {section.fields.map((field) => (
                <span key={field.id}>{field.label}</span>
              ))}
            </span>
            <span className="world-bible-preview">{preview ?? '未填写'}</span>
            {entry && <span className="tag">{entry.status === 'CANONICAL' ? '正式' : '草稿'}</span>}
          </button>
        );
      })}
    </div>
  );
}

export function WorldBibleDialog({
  section,
  entry,
  world,
  readOnly,
  onClose,
}: {
  readonly section: WorldSection;
  readonly entry: WorldEntryDto | undefined;
  readonly world: WorldApi;
  readonly readOnly: boolean;
  readonly onClose: () => void;
}): React.ReactElement {
  const [fields, setFields] = useState(() => fieldsOf(entry, section));
  const [status, setStatus] = useState<'DRAFT' | 'CANONICAL'>(
    entry?.status === 'CANONICAL' ? 'CANONICAL' : 'DRAFT',
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  let unreadable = false;
  if (entry) {
    try {
      decodeWorldSection(entry.body, section);
    } catch {
      unreadable = true;
    }
  }
  const submit = (event: FormEvent): void => {
    event.preventDefault();
    if (readOnly || busy) return;
    if (unreadable) {
      setError('原设定格式无法识别，原始内容已保留，本次未写入。');
      return;
    }
    const body = encodeWorldSection(section, fields);
    try {
      validateWorldSection('SETTING', WORLD_BIBLE_PREFIX + section.id, body, status);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '内容不符合规范。');
      return;
    }
    setBusy(true);
    setError('');
    const save = entry
      ? world.update(entry.id, { body, status }, entry.revision)
      : world.create('SETTING', section.title, {
          subtype: WORLD_BIBLE_PREFIX + section.id,
          body,
          status,
        });
    save.then(onClose).catch((reason: unknown) => {
      setError(describeIpcError(reason));
      setBusy(false);
    });
  };
  return (
    <Dialog
      title={section.title}
      boxClass="world-bible-dialog"
      dataOdId="world-bible-dialog"
      busy={busy}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={onClose}>
            {readOnly ? '关闭' : '取消'}
          </button>
          {!readOnly && (
            <button
              className="btn btn-primary"
              type="submit"
              form="world-bible-form"
              disabled={busy}
            >
              {busy ? '保存中…' : '保存'}
            </button>
          )}
        </>
      }
    >
      <form id="world-bible-form" onSubmit={submit}>
        {unreadable && (
          <div className="field">
            <label>原始内容</label>
            <textarea className="textarea" readOnly value={entry?.body ?? ''} />
            <p role="alert" className="world-bible-error">
              原设定格式无法识别，原始内容已保留。
            </p>
          </div>
        )}
        {section.fields.map((field) => (
          <div className="field" key={field.id}>
            <label htmlFor={`world-${field.id}`}>
              {field.label}
              {field.required && (
                <span className="world-required" aria-label="正式设定必填">
                  {' '}
                  *
                </span>
              )}
            </label>
            <textarea
              id={`world-${field.id}`}
              className="textarea"
              rows={3}
              maxLength={WORLD_FIELD_LIMIT}
              readOnly={readOnly || busy}
              placeholder={field.prompt}
              value={fields[field.id] ?? ''}
              onChange={(event) =>
                setFields((current) => ({ ...current, [field.id]: event.target.value }))
              }
            />
          </div>
        ))}
        <div className="field">
          <label htmlFor="world-status">状态</label>
          <select
            id="world-status"
            className="select"
            value={status}
            disabled={readOnly || busy}
            onChange={(event) => setStatus(event.target.value as 'DRAFT' | 'CANONICAL')}
          >
            <option value="DRAFT">草稿</option>
            <option value="CANONICAL">正式</option>
          </select>
        </div>
        {error && (
          <p role="alert" className="world-bible-error">
            {error}
          </p>
        )}
      </form>
    </Dialog>
  );
}
