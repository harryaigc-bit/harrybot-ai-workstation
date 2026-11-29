/**
 * The page of an entry of one of the six generic libraries (镜头 / 光影 / 服装 / 道具 / 声音 / 俗语).
 * Official entries are read-only; entries the author created are edited in place and autosave to the
 * Library Catalog service, which validates every field and answers in Chinese.
 */
import { useRef, useState } from 'react';
import type { LibraryEntryDetailDto, LibraryRefDto } from '@hairuibo/ipc-contracts';
import { FormDialog } from '../shell/DialogKit';
import { useFeedback } from '../shell/FeedbackProvider';
import { Icon } from '../shell/Icon';
import { describeIpcError } from '../shell/ipc-error';
import { AutosaveField } from '../writing-desk/AutosaveField';
import { useAutosaveText } from '../writing-desk/use-autosave-text';
import { SaveBadge } from '../characters/SaveBadge';
import type { SaveStatus } from '../characters/CharactersProvider';
import { useDatabase } from './DatabaseProvider';
import { fieldText, fieldsFromText, partsOf, stringList } from './field-text';
import { LIBRARY_BY_KEY } from './library-meta';
import type { LibraryFieldMeta, LibraryMeta } from './library-meta';

export const isEditable = (detail: LibraryEntryDetailDto): boolean =>
  detail.sourceIdentity === 'USER_CREATED';

function Section({
  title,
  children,
}: {
  readonly title: string;
  readonly children: React.ReactNode;
}): React.ReactElement {
  return (
    <section className="dsec">
      <h3>{title}</h3>
      {children}
    </section>
  );
}

/** The read-only rendering of one field value. */
function FieldValue({
  field,
  value,
}: {
  readonly field: LibraryFieldMeta;
  readonly value: unknown;
}): React.ReactElement {
  if (field.kind === 'textList') {
    const items = stringList(value);
    return items.length > 0 ? (
      <div className="chips">
        {items.map((item) => (
          <span className="chip" key={item}>
            {item}
          </span>
        ))}
      </div>
    ) : (
      <span className="muted">—</span>
    );
  }
  if (field.kind === 'parts') {
    const parts = partsOf(value);
    return parts.length > 0 ? (
      <div className="chips">
        {parts.map((part) => (
          <span className="chip" key={part.name}>
            {part.name}
            {part.note && <span className="muted">· {part.note}</span>}
          </span>
        ))}
      </div>
    ) : (
      <span className="muted">—</span>
    );
  }
  return typeof value === 'string' && value !== '' ? (
    <p style={{ lineHeight: 1.6, whiteSpace: 'pre-wrap' }}>{value}</p>
  ) : (
    <span className="muted">—</span>
  );
}

function RefChips({ refs }: { readonly refs: readonly LibraryRefDto[] }): React.ReactElement {
  return refs.length > 0 ? (
    <div className="chips">
      {refs.map((item) => (
        <span className="chip" key={item.id}>
          {item.missing ? '（条目已不存在）' : (item.name ?? item.id)}
        </span>
      ))}
    </div>
  ) : (
    <span className="muted">尚未关联</span>
  );
}

export function GenericEntryView({
  detail,
  library,
}: {
  readonly detail: LibraryEntryDetailDto;
  readonly library: LibraryMeta;
}): React.ReactElement {
  return (
    <>
      {detail.description && (
        <Section title="简介">
          <p style={{ lineHeight: 1.6 }}>{detail.description}</p>
        </Section>
      )}
      {library.fields.map((field) => (
        <Section key={field.key} title={field.label}>
          {field.kind === 'expressionRefs' ? (
            <RefChips refs={detail.expressionRefs} />
          ) : field.kind === 'actionRefs' ? (
            <RefChips refs={detail.actionRefs} />
          ) : (
            <FieldValue field={field} value={detail.fields[field.key]} />
          )}
        </Section>
      ))}
      <Section title="标签">
        {detail.tags.length > 0 ? (
          <div className="chips">
            {detail.tags.map((tag) => (
              <span className="chip" key={`${tag.namespace}:${tag.tag}`}>
                {tag.tag}
              </span>
            ))}
          </div>
        ) : (
          <span className="muted">—</span>
        )}
      </Section>
    </>
  );
}

function EditorField({
  field,
  initial,
  save,
}: {
  readonly field: LibraryFieldMeta;
  readonly initial: unknown;
  readonly save: (field: LibraryFieldMeta, text: string) => Promise<unknown>;
}): React.ReactElement {
  const text = useAutosaveText(fieldText(field, initial), (value) => save(field, value));
  return (
    <AutosaveField
      label={field.label}
      name={`db-${field.key}`}
      text={text}
      kind="textarea"
      rows={field.kind === 'text' ? 3 : 2}
      span2
      readOnly={false}
      placeholder={
        field.kind === 'textList'
          ? '每行一项'
          : field.kind === 'parts'
            ? '每行一件：名称 | 备注'
            : '未填写'
      }
    />
  );
}

/** The editor of an entry the author created (autosaves; refs are chosen from the other libraries). */
export function GenericEntryEditor({
  detail,
  library,
}: {
  readonly detail: LibraryEntryDetailDto;
  readonly library: LibraryMeta;
}): React.ReactElement {
  const db = useDatabase();
  const { toast } = useFeedback();
  const fieldsRef = useRef<Record<string, unknown>>({ ...detail.fields });
  const [status, setStatus] = useState<SaveStatus>('saved');
  const [picker, setPicker] = useState<'expressionRefs' | 'actionRefs' | null>(null);
  const [candidates, setCandidates] = useState<readonly { id: string; name: string }[]>([]);
  const pending = useRef(0);

  const track = async <T,>(write: Promise<T>): Promise<T> => {
    pending.current += 1;
    setStatus('saving');
    try {
      const result = await write;
      pending.current -= 1;
      if (pending.current === 0) setStatus('saved');
      return result;
    } catch (error) {
      pending.current -= 1;
      setStatus('failed');
      throw new Error(describeIpcError(error), { cause: error });
    }
  };

  const saveFields = (next: Record<string, unknown>): Promise<unknown> => {
    const previous = fieldsRef.current;
    fieldsRef.current = next;
    return track(window.hairuiboAPI.updateLibraryEntry({ entryId: detail.id, fields: next })).catch(
      (error: unknown) => {
        fieldsRef.current = previous;
        throw error;
      },
    );
  };

  const saveField = (field: LibraryFieldMeta, textValue: string): Promise<unknown> =>
    saveFields({ ...fieldsRef.current, [field.key]: fieldsFromText(field, textValue) });

  const refIds = (key: string): string[] => stringList(fieldsRef.current[key]);
  const openPicker = (key: 'expressionRefs' | 'actionRefs'): void => {
    window.hairuiboAPI
      .listLibraryEntries({
        libraryKey: key === 'expressionRefs' ? 'EXPRESSION' : 'ACTION',
        limit: 200,
      })
      .then((answer) => {
        setCandidates(
          answer.entries
            .filter((entry) => !refIds(key).includes(entry.id))
            .map((entry) => ({ id: entry.id, name: entry.name })),
        );
        setPicker(key);
      })
      .catch((error: unknown) => toast(describeIpcError(error)));
  };
  const changeRefs = (key: string, ids: string[]): void => {
    saveFields({ ...fieldsRef.current, [key]: ids })
      .then(() => db.reloadDetail())
      .catch((error: unknown) =>
        toast(error instanceof Error ? error.message : describeIpcError(error)),
      );
  };

  const nameText = useAutosaveText(detail.name, (value) =>
    track(window.hairuiboAPI.updateLibraryEntry({ entryId: detail.id, name: value.trim() })).then(
      () => db.reload(),
    ),
  );
  const descriptionText = useAutosaveText(detail.description ?? '', (value) =>
    track(
      window.hairuiboAPI.updateLibraryEntry({
        entryId: detail.id,
        description: value.trim() === '' ? null : value.trim(),
      }),
    ),
  );

  return (
    <div data-od-id="library-entry-editor">
      <div className="row-flex" style={{ marginBottom: 12 }}>
        <span className="muted grow">你创建的条目，修改会自动保存。</span>
        <SaveBadge status={status} />
      </div>
      <div className="grid2">
        <AutosaveField
          label="名称"
          name="db-name"
          text={nameText}
          readOnly={false}
          validate={(value) => (value.trim() === '' ? '名称不能为空。' : null)}
        />
        <AutosaveField
          label="简介"
          name="db-description"
          text={descriptionText}
          readOnly={false}
          kind="textarea"
          rows={2}
        />
        {library.fields.map((field) =>
          field.kind === 'expressionRefs' || field.kind === 'actionRefs' ? (
            <div className="field span2" key={field.key}>
              <label>{field.label}</label>
              <div className="chips">
                {(field.kind === 'expressionRefs' ? detail.expressionRefs : detail.actionRefs).map(
                  (ref) => (
                    <span className="chip" key={ref.id}>
                      {ref.missing ? '（条目已不存在）' : (ref.name ?? ref.id)}
                      <button
                        type="button"
                        className="x"
                        aria-label="移除"
                        onClick={() =>
                          changeRefs(
                            field.key,
                            refIds(field.key).filter((id) => id !== ref.id),
                          )
                        }
                      >
                        <Icon name="close" size={12} />
                      </button>
                    </span>
                  ),
                )}
                <button
                  type="button"
                  className="chip"
                  onClick={() =>
                    openPicker(field.kind === 'expressionRefs' ? 'expressionRefs' : 'actionRefs')
                  }
                >
                  <Icon name="plus" size={14} />
                  {field.kind === 'expressionRefs' ? '关联表情' : '关联动作'}
                </button>
              </div>
            </div>
          ) : (
            <EditorField
              key={field.key}
              field={field}
              initial={detail.fields[field.key]}
              save={saveField}
            />
          ),
        )}
      </div>
      {picker !== null && (
        <FormDialog
          title={picker === 'expressionRefs' ? '关联表情' : '关联动作'}
          lead={
            candidates.length === 0 ? '没有可关联的条目（已全部关联，或对应的库为空）。' : undefined
          }
          fields={[
            {
              id: 'target',
              label: picker === 'expressionRefs' ? '表情' : '动作',
              type: 'select',
              options: candidates.map((item) => ({ value: item.id, label: item.name })),
            },
          ]}
          okLabel="关联"
          check={(values) => (values['target'] ? null : '请选择要关联的条目。')}
          onSubmit={(values) => {
            const key = picker;
            changeRefs(key, [...refIds(key), values['target'] ?? '']);
          }}
          onClose={() => setPicker(null)}
        />
      )}
    </div>
  );
}

export function genericLibraryOf(detail: LibraryEntryDetailDto): LibraryMeta | null {
  const library = LIBRARY_BY_KEY.get(detail.libraryKey);
  return library && library.fields.length > 0 ? library : null;
}
