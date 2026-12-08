import { useState } from 'react';
import {
  collectCharacterBehaviors,
  characterBehaviorProfileFields,
  characterLookNotes,
  resolveEffectiveBehaviorsForState,
  type Character,
  type CharacterState,
} from '@hairuibo/shared-types';
import { Dialog } from '../../shell/Dialog';
import { Icon } from '../../shell/Icon';
import { describeIpcError } from '../../shell/ipc-error';
import { lookColor } from '../../shell/look-color';
import { useCharacters } from '../CharactersProvider';
import { parseJsonRecord, readVisualMetadata } from '../character-visual-meta';
import { CHARACTER_GENDER_OPTIONS, normalizeCharacterGenderZh } from '../character-gender';
import { readField, SECTIONS, validateField } from '../profile-sections';
import type { FieldDef, SectionDef, SectionId } from '../profile-sections';
import { StoryExtras } from './StoryExtras';
interface ExtraFieldEntry {
  readonly key: string;
  readonly label: string;
  readonly effective: string;
  readonly isInherited: boolean;
  readonly long: boolean;
}
const ASSET_ROLE_LABELS: Readonly<Record<string, string>> = {
  clothing: '代表服装',
  OUTFIT_DETAIL: '代表服装',
  item: '随身物品',
  PROP: '随身物品',
  ACCESSORY: '饰品',
};
function readAssetBriefs(metadata: string | null): readonly {
  readonly id: string;
  readonly label: string;
  readonly text: string;
}[] {
  const obj = parseJsonRecord(metadata);
  const cards = obj?.['relatedAssetCards'];
  if (!Array.isArray(cards)) return [];
  const items: { id: string; label: string; text: string }[] = [];
  for (const entry of cards) {
    if (!entry || typeof entry !== 'object') continue;
    const card = entry as Record<string, unknown>;
    const id = typeof card['id'] === 'string' ? card['id'] : '';
    const role = typeof card['role'] === 'string' ? card['role'] : '';
    const label = typeof card['label'] === 'string' ? card['label'].trim() : '';
    const notes = typeof card['notes'] === 'string' ? card['notes'].trim() : '';
    if (!label && !notes) continue;
    items.push({
      id: id || `${role}-${items.length}`,
      label: ASSET_ROLE_LABELS[role] ?? (role || '关联资产'),
      text: [label, notes].filter(Boolean).join(' · '),
    });
  }
  return items;
}
function resolveExtra(
  key: string,
  label: string,
  long: boolean,
  ownValue: string,
  inheritedValue: string,
): ExtraFieldEntry | null {
  const own = ownValue.trim();
  const inherited = inheritedValue.trim();
  const effective = own || inherited;
  if (!effective) return null;
  return {
    key,
    label,
    effective,
    isInherited: !own && inherited !== '',
    long,
  };
}
function buildSectionExtras(
  sectionId: SectionId,
  state: CharacterState,
  defaultState: CharacterState | null,
  isDefaultLook: boolean,
  filledIds: ReadonlySet<string>,
): readonly ExtraFieldEntry[] {
  const ownVm = readVisualMetadata(state.visualMetadata);
  const baseVm =
    !isDefaultLook && defaultState ? readVisualMetadata(defaultState.visualMetadata) : {};
  const list: (ExtraFieldEntry | null)[] = [];
  if (sectionId === 'base') {
    list.push(
      resolveExtra(
        'birthDate',
        '生辰 / 生日',
        false,
        state.birthDateOverride ?? '',
        !isDefaultLook && defaultState ? (defaultState.birthDateOverride ?? '') : '',
      ),
      resolveExtra(
        'birthplace',
        '籍贯 / 出生地',
        false,
        state.birthplaceOverride ?? '',
        !isDefaultLook && defaultState ? (defaultState.birthplaceOverride ?? '') : '',
      ),
    );
  } else if (sectionId === 'look') {
    if (!filledIds.has('bodyType')) {
      list.push(
        resolveExtra('vm-bodyType', '体型体态', false, ownVm['bodyType'] ?? '', baseVm['bodyType'] ?? ''),
      );
    }
    if (!filledIds.has('face')) {
      list.push(resolveExtra('vm-face', '面容神态', false, ownVm['face'] ?? '', baseVm['face'] ?? ''));
    }
    list.push(
      resolveExtra(
        'appearanceNotes',
        '造型与外貌描述',
        true,
        characterLookNotes(state.metadata) ?? '',
        !isDefaultLook && defaultState ? (characterLookNotes(defaultState.metadata) ?? '') : '',
      ),
      resolveExtra(
        'vm-visualNotes',
        '视觉风格备注',
        true,
        ownVm['visualNotes'] ?? '',
        baseVm['visualNotes'] ?? '',
      ),
    );
  } else if (sectionId === 'cloth') {
    list.push(
      resolveExtra(
        'vm-palette',
        '服饰色系',
        false,
        ownVm['costumePalette'] ?? '',
        baseVm['costumePalette'] ?? '',
      ),
      resolveExtra(
        'vm-items',
        '标志随身物',
        false,
        ownVm['signatureItems'] ?? '',
        baseVm['signatureItems'] ?? '',
      ),
    );
    const ownCards = readAssetBriefs(state.metadata);
    const baseCards =
      !isDefaultLook && defaultState && ownCards.length === 0
        ? readAssetBriefs(defaultState.metadata)
        : [];
    const cards = ownCards.length > 0 ? ownCards : baseCards;
    const inherited = ownCards.length === 0 && baseCards.length > 0;
    for (const card of cards) {
      list.push({
        key: `asset-${card.id}`,
        label: card.label,
        effective: card.text,
        isInherited: inherited,
        long: true,
      });
    }
  } else if (sectionId === 'lang') {
    list.push(
      resolveExtra(
        'voiceRef',
        '声线参考',
        true,
        state.baseVoiceReferenceOverride ?? '',
        !isDefaultLook && defaultState ? (defaultState.baseVoiceReferenceOverride ?? '') : '',
      ),
    );
  } else if (sectionId === 'story') {
    list.push(
      resolveExtra(
        'generalNotes',
        '角色备注',
        true,
        state.generalNotesOverride ?? '',
        !isDefaultLook && defaultState ? (defaultState.generalNotesOverride ?? '') : '',
      ),
      resolveExtra(
        'relationshipNotes',
        '人际倾向备注',
        true,
        state.baseRelationshipNotesOverride ?? '',
        !isDefaultLook && defaultState ? (defaultState.baseRelationshipNotesOverride ?? '') : '',
      ),
    );
  }
  return list.filter((entry): entry is ExtraFieldEntry => entry !== null);
}
interface ProfileProps {
  readonly character: Character;
  readonly state: CharacterState;
  readonly states: readonly CharacterState[];
  readonly defaultState: CharacterState | null;
  readonly isDefaultLook: boolean;
  readonly readOnly: boolean;
  readonly save: (field: FieldDef, value: string) => Promise<void>;
  readonly openBehaviors: () => void;
}
function ProfileEditor({
  section,
  character,
  state,
  defaultState,
  isDefaultLook,
  readOnly,
  save,
  onClose,
  behaviorValues,
  hasBehaviors,
  openBehaviors,
}: ProfileProps & {
  readonly section: SectionDef;
  readonly onClose: () => void;
  readonly behaviorValues: Readonly<Record<string, string | undefined>>;
  readonly hasBehaviors: boolean;
}): React.ReactElement {
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      section.fields.map((field) => {
        const raw = behaviorValues[field.id] ?? readField(field, character, state);
        return [field.id, field.id === 'gender' ? normalizeCharacterGenderZh(raw) : raw];
      }),
    ),
  );
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const submit = async (): Promise<void> => {
    if (saving || readOnly) return;
    setSubmitted(true);
    if (section.fields.some((field) => validateField(field, values[field.id] ?? ''))) return;
    setSaving(true);
    setProblem(null);
    try {
      for (const field of section.fields) {
        const rawValue = values[field.id] ?? '';
        const value = field.id === 'gender' ? normalizeCharacterGenderZh(rawValue) : rawValue;
        if (value !== readField(field, character, state)) await save(field, value);
      }
      onClose();
    } catch (error: unknown) {
      setProblem(describeIpcError(error));
    } finally {
      setSaving(false);
    }
  };
  return (
    <Dialog
      title={section.title}
      wide
      busy={saving}
      onClose={onClose}
      boxClass="character-profile-dialog"
      dataOdId="character-profile-editor"
      footer={
        <>
          <button type="button" className="btn btn-secondary" disabled={saving} onClick={onClose}>
            {readOnly ? '关闭' : '取消'}
          </button>
          {!readOnly && (
            <button
              type="submit"
              form="character-profile-form"
              className="btn btn-primary"
              disabled={saving}
            >
              {saving ? '保存中…' : '保存'}
            </button>
          )}
        </>
      }
    >
      <form
        id="character-profile-form"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <div className="grid2">
          {section.fields.map((field) => {
            const value = values[field.id] ?? '';
            const rawInheritedVal =
              !isDefaultLook &&
              defaultState &&
              (field.store.kind === 'aliases' || field.store.kind === 'state' || field.store.kind === 'profile')
                ? readField(field, character, defaultState).trim()
                : '';
            const inheritedVal =
              field.id === 'gender' ? normalizeCharacterGenderZh(rawInheritedVal) : rawInheritedVal;
            const error = submitted ? validateField(field, value) : null;
            const id = `profile-${field.id}`;
            const input = {
              id,
              value,
              readOnly,
              disabled: saving,
              title: readOnly ? '当前项目为只读' : undefined,
              'data-bind': `c-${field.id}`,
              'aria-invalid': error ? (true as const) : undefined,
              'aria-describedby': error ? `${id}-error` : undefined,
              placeholder: inheritedVal
                ? `继承：${inheritedVal}`
                : field.id === 'gender'
                  ? '请选择或输入，如：男 / 女'
                  : field.id === 'aliases'
                    ? '多个别名可用逗号或顿号分隔'
                    : '未填写',
              onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
                if (!readOnly)
                  setValues((current) => ({ ...current, [field.id]: event.target.value }));
              },
            };
            return (
              <div className={`field${field.multiline ? ' span2' : ''}`} key={field.id}>
                <label htmlFor={id}>{field.label}</label>
                {field.multiline ? (
                  <textarea
                    className="textarea"
                    rows={field.maxLength >= 1000 ? 5 : 3}
                    {...input}
                  />
                ) : (
                  <input className="input" type="text" {...input} />
                )}
                {field.id === 'gender' && !readOnly && (
                  <div className="char-create-chips" aria-label="性别快选">
                    {CHARACTER_GENDER_OPTIONS.map((option) => (
                      <button
                        key={option}
                        type="button"
                        className={`char-create-chip${normalizeCharacterGenderZh(value) === option ? ' is-active' : ''}`}
                        disabled={saving}
                        onClick={() =>
                          setValues((current) => ({
                            ...current,
                            [field.id]: normalizeCharacterGenderZh(current[field.id]) === option ? '' : option,
                          }))
                        }
                      >
                        {option}
                      </button>
                    ))}
                  </div>
                )}
                {error && (
                  <span className="character-profile-error" id={`${id}-error`} role="alert">
                    {error}
                  </span>
                )}
              </div>
            );
          })}
        </div>
        {section.id === 'act' && hasBehaviors && (
          <div className="character-behavior-preview">
            <button type="button" className="btn btn-ghost sm" disabled={saving} onClick={() => {
              onClose();
              openBehaviors();
            }}>{readOnly ? '前往特征行为页查看 →' : '前往特征行为页编辑 →'}</button>
          </div>
        )}
        {problem && (
          <p className="character-profile-error" role="alert">
            {problem}
          </p>
        )}
      </form>
    </Dialog>
  );
}
function ProfileCards(props: ProfileProps): React.ReactElement {
  const { character, state, states, defaultState, isDefaultLook, readOnly } = props;
  const [editing, setEditing] = useState<SectionDef | null>(null);
  const allBehaviors = collectCharacterBehaviors(states, character.defaultStateId);
  const behaviors = isDefaultLook ? allBehaviors : resolveEffectiveBehaviorsForState(
    allBehaviors,
    { defaultStateId: character.defaultStateId, states },
    { stateId: state.id },
  );
  const summaries: Readonly<Record<string, string | undefined>> = characterBehaviorProfileFields(behaviors);
  const behaviorValues = Object.fromEntries(SECTIONS.find(({ id }) => id === 'act')!.fields.map((field) => {
    const saved = readField(field, character, state);
    return [field.id, saved.trim() ? saved : summaries[field.id] ??
      (!isDefaultLook && defaultState ? readField(field, character, defaultState) : saved)];
  }));
  return (
    <div className="col character-profile">
      {!isDefaultLook && (
        <div className="character-base-look-bar">
          <span className="character-base-look-current">
            <i style={{ background: lookColor(state.id, false) }} />
            当前形象：<b>{state.name}</b>
          </span>
          <span className="character-base-look-hint">
            未填写项继承自「{defaultState?.name ?? '默认'}」
          </span>
        </div>
      )}
      <div className="character-profile-cards">
        {SECTIONS.map((section) => {
          const entries = section.fields.map((field) => {
            const rawOwn = readField(field, character, state).trim();
            const rawInherited =
              !isDefaultLook &&
              defaultState &&
              (field.store.kind === 'aliases' || field.store.kind === 'state' || field.store.kind === 'profile')
                ? readField(field, character, defaultState).trim()
                : '';
            const own = field.id === 'gender' ? normalizeCharacterGenderZh(rawOwn) : rawOwn;
            const inherited =
              field.id === 'gender' ? normalizeCharacterGenderZh(rawInherited) : rawInherited;
            const effective = section.id === 'act' ? behaviorValues[field.id] ?? '' : own || inherited;
            return { field, own, inherited, effective };
          });
          const filled = entries.filter((entry) => entry.effective !== '');
          const missing = entries.filter((entry) => entry.effective === '');
          const filledIds = new Set(filled.map((entry) => entry.field.id));
          const extras = buildSectionExtras(
            section.id,
            state,
            defaultState,
            isDefaultLook,
            filledIds,
          );
          const isEmpty = filled.length === 0 && extras.length === 0;
          const isFull = filled.length === section.fields.length;
          const progressText =
            filled.length > 0
              ? `${filled.length}/${section.fields.length}`
              : extras.length > 0
                ? '已补充'
                : '待填写';
          return (
            <button
              key={section.id}
              type="button"
              className={`character-profile-card${section.id === 'base' ? ' character-profile-card-base' : ''}${isEmpty ? ' is-empty' : ''}`}
              data-profile-section={section.id}
              data-od-id={`char-sec-${section.id}`}
              aria-label={`${readOnly ? '查看' : '编辑'}${section.title}`}
              aria-haspopup="dialog"
              onClick={() => setEditing(section)}
            >
              <span className="character-profile-card-head">
                <span className="character-profile-card-title">{section.title}</span>
                <span className="character-profile-card-meta">
                  <span
                    className={`character-profile-progress${isFull ? ' is-full' : isEmpty ? ' is-empty' : ''}`}
                  >
                    {progressText}
                  </span>
                  <span className="character-profile-edit-cue">
                    <Icon name={readOnly ? 'arrowR' : 'edit'} size={12} />
                    {readOnly ? '查看' : '编辑'}
                  </span>
                </span>
              </span>
              {filled.length > 0 || extras.length > 0 ? (
                <>
                  <span className="character-profile-values">
                    {filled.map(({ field, own, inherited, effective }) => {
                      const isInherited = !own && inherited !== '' && (section.id !== 'act' || summaries[field.id] === undefined);
                      return (
                        <span
                          className={`character-profile-value${field.multiline || field.maxLength >= 1000 ? ' is-long' : ''}${isInherited ? ' is-inherited' : ''}`}
                          key={field.id}
                        >
                          <span className="character-profile-label">
                            {field.label}
                            {isInherited && <em className="character-inherit-badge">继承</em>}
                          </span>
                          <span title={effective}>{effective}</span>
                        </span>
                      );
                    })}
                    {extras.map((extra) => (
                      <span
                        className={`character-profile-value${extra.long ? ' is-long' : ''}${extra.isInherited ? ' is-inherited' : ''}`}
                        key={extra.key}
                      >
                        <span className="character-profile-label">
                          {extra.label}
                          {extra.isInherited && <em className="character-inherit-badge">继承</em>}
                        </span>
                        <span title={extra.effective}>{extra.effective}</span>
                      </span>
                    ))}
                  </span>
                  {filled.length > 0 && missing.length > 0 && (
                    <span className="character-profile-missing">
                      未填：{missing.map((entry) => entry.field.label).join(' · ')}
                    </span>
                  )}
                </>
              ) : (
                <span className="character-profile-empty-chips">
                  {section.fields.map((field) => (
                    <span className="character-profile-field-chip" key={field.id}>
                      {field.label}
                    </span>
                  ))}
                </span>
              )}
            </button>
          );
        })}
      </div>
      <div className="character-profile-links">
        <StoryExtras key={character.id} characterId={character.id} />
      </div>
      {editing && (
        <ProfileEditor
          key={editing.id}
          {...props}
          section={editing}
          behaviorValues={editing.id === 'act' ? behaviorValues : {}}
          hasBehaviors={allBehaviors.length > 0}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}
export function BaseTab(): React.ReactElement | null {
  const { character, state, states, stateError, readOnly, saveField, setSection } = useCharacters();
  if (character === null) return null;
  if (stateError !== null) {
    return (
      <div className="col">
        <div className="pending" role="alert">
          <b>无法读取角色资料</b>
          <span>{stateError}</span>
        </div>
      </div>
    );
  }
  if (state === null) {
    return (
      <div className="col">
        <div className="muted" role="status">
          正在读取角色资料……
        </div>
      </div>
    );
  }
  const defaultState = states.find((item) => item.id === character.defaultStateId) ?? null;
  const isDefaultLook = state.id === character.defaultStateId;
  return (
    <ProfileCards
      key={`${character.id}:${state.id}`}
      character={character}
      state={state}
      states={states}
      defaultState={defaultState}
      isDefaultLook={isDefaultLook}
      readOnly={readOnly}
      save={saveField}
      openBehaviors={() => setSection('behavior')}
    />
  );
}
