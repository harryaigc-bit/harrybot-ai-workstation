/**
 * 动作联动: the actions of the 数据库 动作库 this character uses. Using an action stores an independent
 * snapshot in the project, so a later change of the library entry never rewrites it.
 */
import { useState } from 'react';
import type { Action, CharacterActionLink } from '@hairuibo/shared-types';
import { Dialog } from '../../shell/Dialog';
import { ConfirmDialog } from '../../shell/DialogKit';
import { useFeedback } from '../../shell/FeedbackProvider';
import { Icon } from '../../shell/Icon';
import { describeIpcError } from '../../shell/ipc-error';
import { lookColor } from '../../shell/look-color';
import {
  loadBuiltinReferenceActions,
  resolveBuiltinActionSnapshot,
} from '../reference-library-picker';
import type { BuiltinReferenceAction } from '../reference-library-picker';
import { useCharacters } from '../CharactersProvider';

type ActionOption =
  | { readonly kind: 'local'; readonly action: Action }
  | { readonly kind: 'builtin'; readonly action: BuiltinReferenceAction };

type MovementDialog =
  | {
      readonly kind: 'add';
      readonly library: readonly Action[];
      readonly builtin: readonly BuiltinReferenceAction[];
    }
  | { readonly kind: 'edit'; readonly link: CharacterActionLink }
  | { readonly kind: 'remove'; readonly link: CharacterActionLink };

const NAME_MAX = 200;
const META_MAX = 100;
const PROMPT_MAX = 1000;

export function MovementTab(): React.ReactElement | null {
  const { character, state, states, stateError, readOnly, saveActionLinks, navigate } =
    useCharacters();
  const { toast } = useFeedback();
  const [dialog, setDialog] = useState<MovementDialog | null>(null);
  const [loading, setLoading] = useState(false);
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
  const links = state.actionLinks ?? [];
  const isDefaultLook = state.id === character.defaultStateId;

  const openAdd = (): void => {
    setLoading(true);
    Promise.all([window.hairuiboAPI.listActions({}), loadBuiltinReferenceActions()])
      .then(([library, builtin]) => setDialog({ kind: 'add', library, builtin }))
      .catch((error: unknown) =>
        toast(error instanceof Error ? error.message : '无法读取数据库动作库，请重试。'),
      )
      .finally(() => setLoading(false));
  };

  return (
    <div className="col character-link-page">
      <div className="character-link-head">
        <div className="character-link-head-main">
          <h3>
            动作联动
            <span className="character-link-count">{links.length}</span>
            {states.length > 1 && (
              <span className="character-assets-look" title="当前形象">
                <i style={{ background: lookColor(state.id, isDefaultLook) }} />
                {state.name}
              </span>
            )}
          </h3>
          <p className="character-link-sub">
            正式使用后，动作会在 Project 中形成独立副本；Global 动作库更新不会自动覆盖已使用的数据。
          </p>
        </div>
        <div className="character-link-head-actions">
          <button
            type="button"
            className="btn btn-secondary sm"
            onClick={() => navigate('database', 'action')}
          >
            <Icon name="external" size={14} />
            前往动作库
          </button>
          <button
            type="button"
            className="btn btn-primary sm"
            data-od-id="movement-add"
            disabled={readOnly || loading}
            onClick={openAdd}
          >
            <Icon name="plus" size={15} />
            引用动作
          </button>
        </div>
      </div>
      <div className="group character-link-list" data-od-id="character-movements">
        {links.length === 0 && (
          <div className="character-link-empty">
            <span className="character-link-empty-icon" aria-hidden="true">
              <Icon name="play" size={20} />
            </span>
            <b>还没有引用动作</b>
            <button
              type="button"
              className="btn btn-primary sm"
              disabled={readOnly || loading}
              onClick={openAdd}
            >
              <Icon name="plus" size={14} />
              引用动作
            </button>
          </div>
        )}
        {links.map((link) => (
          <div className="item char-link-item" key={link.id}>
            <span className="av md t1">
              <Icon name="play" size={16} />
            </span>
            <div className="char-link-main">
              <div className="char-link-title">
                <b>{link.name}</b>
                <span className="char-role-pill">大类 · {link.category ?? '未分类'}</span>
                {link.bodyRegion && <span className="au">{link.bodyRegion}</span>}
                <span className="tag">已使用快照</span>
              </div>
              {link.promptDescription && (
                <p className="char-link-desc">{link.promptDescription}</p>
              )}
            </div>
            <div className="char-link-actions">
              <button
                type="button"
                className="icon-btn char-link-edit"
                aria-label={`编辑动作 ${link.name}`}
                title="编辑动作快照"
                disabled={readOnly}
                onClick={() => setDialog({ kind: 'edit', link })}
              >
                <Icon name="edit" size={15} />
              </button>
              <button
                type="button"
                className="row-act danger"
                aria-label={`取消引用 ${link.name}`}
                title="取消引用"
                disabled={readOnly}
                onClick={() => setDialog({ kind: 'remove', link })}
              >
                <Icon name="trash" size={15} />
              </button>
            </div>
          </div>
        ))}
      </div>
      {dialog?.kind === 'add' && (
        <AddActionDialog
          library={dialog.library}
          builtinLibrary={dialog.builtin}
          linked={new Set(links.map((link) => link.actionId))}
          onNavigateDatabase={() => {
            setDialog(null);
            navigate('database', 'action');
          }}
          onAdd={async (option) => {
            const snapshot =
              option.kind === 'local'
                ? {
                    actionId: option.action.id,
                    name: option.action.name,
                    category: option.action.category,
                    bodyRegion: option.action.bodyRegion,
                    promptDescription: option.action.promptDescription,
                  }
                : {
                    actionId: option.action.id,
                    ...(await resolveBuiltinActionSnapshot(option.action)),
                  };
            await saveActionLinks({ add: [snapshot] });
            toast('已引用动作，并在项目中保存了独立副本');
          }}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'edit' && (
        <EditActionDialog
          key={dialog.link.id}
          link={dialog.link}
          onNavigateDatabase={() => {
            setDialog(null);
            navigate('database', 'action');
          }}
          onSave={async (updated) => {
            // `apply` executes `add` (INSERT OR IGNORE) before `remove`, so remove must commit first.
            const original = dialog.link;
            await saveActionLinks({ remove: [original.id] });
            try {
              await saveActionLinks({
                add: [
                  {
                    actionId: original.actionId,
                    name: updated.name,
                    category: updated.category,
                    bodyRegion: updated.bodyRegion,
                    promptDescription: updated.promptDescription,
                  },
                ],
              });
            } catch (error: unknown) {
              await saveActionLinks({
                add: [
                  {
                    actionId: original.actionId,
                    name: original.name,
                    category: original.category,
                    bodyRegion: original.bodyRegion,
                    promptDescription: original.promptDescription,
                  },
                ],
              }).catch(() => undefined);
              throw error;
            }
            toast('已更新动作快照');
          }}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'remove' && (
        <ConfirmDialog
          title="取消引用动作"
          body="只会移除角色对该动作的引用和它在项目中的副本，数据库动作库中的动作不会被删除。"
          okLabel="取消引用"
          danger
          onConfirm={async () => {
            await saveActionLinks({ remove: [dialog.link.id] });
            toast('已取消引用');
          }}
          onClose={() => setDialog(null)}
        />
      )}
    </div>
  );
}

function AddActionDialog({
  library,
  builtinLibrary,
  linked,
  onNavigateDatabase,
  onAdd,
  onClose,
}: {
  readonly library: readonly Action[];
  readonly builtinLibrary: readonly BuiltinReferenceAction[];
  readonly linked: ReadonlySet<string>;
  readonly onNavigateDatabase: () => void;
  readonly onAdd: (option: ActionOption) => Promise<void>;
  readonly onClose: () => void;
}): React.ReactElement {
  const available: readonly ActionOption[] = [
    ...library
      .filter((action) => !linked.has(action.id))
      .map((action) => ({ kind: 'local' as const, action })),
    ...builtinLibrary
      .filter((action) => !linked.has(action.id))
      .map((action) => ({ kind: 'builtin' as const, action })),
  ];
  const categories = [
    ...new Set(available.map((item) => item.action.category?.trim() ?? '').filter(Boolean)),
  ].sort();
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [selectedId, setSelectedId] = useState(() => available[0]?.action.id ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const trimmedQuery = query.trim().toLowerCase();
  const filtered = available.filter(({ action }) => {
    if (category && (action.category?.trim() ?? '') !== category) return false;
    if (!trimmedQuery) return true;
    const haystack =
      `${action.name} ${action.category ?? ''} ${action.bodyRegion ?? ''} ${action.promptDescription ?? ''}`.toLowerCase();
    return haystack.includes(trimmedQuery);
  });
  const activeOption =
    filtered.find((item) => item.action.id === selectedId) ?? filtered[0] ?? null;
  const activeAction = activeOption?.action ?? null;

  const submit = async (): Promise<void> => {
    if (busy) return;
    if (!activeOption) {
      setError('请选择要引用的动作。');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await onAdd(activeOption);
      onClose();
    } catch (reason: unknown) {
      setError(describeIpcError(reason));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      title="引用动作"
      lead={
        available.length === 0
          ? '数据库动作库中没有可引用的动作（已全部引用，或动作库为空）。'
          : '从数据库动作库中选择一个动作，项目会保存它的独立副本。'
      }
      busy={busy}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={onClose}>
            取消
          </button>
          {available.length === 0 ? (
            <button type="button" className="btn btn-primary" onClick={onNavigateDatabase}>
              前往动作库
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy || !activeAction}
              onClick={() => void submit()}
            >
              {busy ? '引用中…' : '引用'}
            </button>
          )}
        </>
      }
    >
      {available.length > 0 && (
        <div className="char-dialog-stack">
          <div className="field">
            <label htmlFor="move-add-search">检索动作</label>
            <input
              id="move-add-search"
              type="search"
              className="input"
              aria-label="搜索动作"
              disabled={busy}
              value={query}
              placeholder={`搜索动作名称、大类或部位（共 ${available.length} 项）`}
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>
          {categories.length >= 2 && (
            <div className="char-filter-pills" role="group" aria-label="按大类筛选">
              <button
                type="button"
                className="char-filter-pill"
                aria-pressed={category === ''}
                onClick={() => setCategory('')}
              >
                全部
              </button>
              {categories.map((cat) => (
                <button
                  type="button"
                  key={cat}
                  className="char-filter-pill"
                  aria-pressed={category === cat}
                  onClick={() => setCategory(cat)}
                >
                  {cat}
                </button>
              ))}
            </div>
          )}
          <div className="field">
            <label htmlFor="move-add-select">动作</label>
            <div className="select-wrap">
              <select
                id="move-add-select"
                className="select"
                disabled={busy}
                value={activeAction?.id ?? ''}
                onChange={(event) => setSelectedId(event.target.value)}
              >
                {filtered.map(({ action }) => (
                  <option key={action.id} value={action.id}>
                    {action.category ? `${action.name}（${action.category}）` : action.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          {activeAction ? (
            <div className="char-picker-preview">
              <div className="char-picker-preview-head">
                <b>{activeAction.name}</b>
                {activeAction.category && <span className="tag">{activeAction.category}</span>}
                {activeAction.bodyRegion && <span className="au">{activeAction.bodyRegion}</span>}
              </div>
              {activeAction.promptDescription ? (
                <p>{activeAction.promptDescription}</p>
              ) : (
                <p className="char-link-muted">该动作暂无 Prompt 描述</p>
              )}
            </div>
          ) : (
            <p className="muted">没有匹配的动作。</p>
          )}
          {error && (
            <p className="character-profile-error" role="alert">
              {error}
            </p>
          )}
        </div>
      )}
    </Dialog>
  );
}

function EditActionDialog({
  link,
  onNavigateDatabase,
  onSave,
  onClose,
}: {
  readonly link: CharacterActionLink;
  readonly onNavigateDatabase: () => void;
  readonly onSave: (updated: {
    readonly name: string;
    readonly category: string | null;
    readonly bodyRegion: string | null;
    readonly promptDescription: string | null;
  }) => Promise<void>;
  readonly onClose: () => void;
}): React.ReactElement {
  const [name, setName] = useState(link.name);
  const [category, setCategory] = useState(link.category ?? '');
  const [bodyRegion, setBodyRegion] = useState(link.bodyRegion ?? '');
  const [promptDescription, setPromptDescription] = useState(link.promptDescription ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (): Promise<void> => {
    if (busy) return;
    const cleanName = name.trim();
    const cleanCategory = category.trim();
    const cleanBody = bodyRegion.trim();
    const cleanPrompt = promptDescription.trim();
    if (!cleanName) {
      setError('请填写动作名称。');
      return;
    }
    if ([...cleanName].length > NAME_MAX) {
      setError(`动作名称最多 ${NAME_MAX} 个字符。`);
      return;
    }
    if ([...cleanCategory].length > META_MAX) {
      setError(`动作大类最多 ${META_MAX} 个字符。`);
      return;
    }
    if ([...cleanBody].length > META_MAX) {
      setError(`身体部位最多 ${META_MAX} 个字符。`);
      return;
    }
    if ([...cleanPrompt].length > PROMPT_MAX) {
      setError(`Prompt 描述最多 ${PROMPT_MAX} 个字符。`);
      return;
    }
    setBusy(true);
    setError('');
    try {
      await onSave({
        name: cleanName,
        category: cleanCategory || null,
        bodyRegion: cleanBody || null,
        promptDescription: cleanPrompt || null,
      });
      onClose();
    } catch (reason: unknown) {
      setError(describeIpcError(reason));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      title="编辑动作快照"
      wide
      busy={busy}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy}
            onClick={() => void submit()}
          >
            {busy ? '保存中…' : '保存'}
          </button>
        </>
      }
    >
      <div className="char-dialog-stack">
        <div className="char-picker-preview-head">
          <span className="muted" style={{ fontSize: 12 }}>
            独立副本仅作用于当前角色状态，不影响全局动作库
          </span>
          <button type="button" className="link-btn" onClick={onNavigateDatabase}>
            前往动作库 ↗
          </button>
        </div>
        <div className="grid2">
          <div className="field span2">
            <label htmlFor="move-edit-name">动作名称</label>
            <input
              id="move-edit-name"
              type="text"
              className="input"
              maxLength={NAME_MAX}
              disabled={busy}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="move-edit-category">动作大类</label>
            <input
              id="move-edit-category"
              type="text"
              className="input"
              maxLength={META_MAX}
              disabled={busy}
              value={category}
              placeholder="例如：手部、行走"
              onChange={(event) => setCategory(event.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="move-edit-region">身体部位</label>
            <input
              id="move-edit-region"
              type="text"
              className="input"
              maxLength={META_MAX}
              disabled={busy}
              value={bodyRegion}
              placeholder="例如：全身、右臂、肩颈"
              onChange={(event) => setBodyRegion(event.target.value)}
            />
          </div>
          <div className="field span2">
            <label htmlFor="move-edit-prompt">Prompt 动作描述</label>
            <textarea
              id="move-edit-prompt"
              className="textarea"
              rows={4}
              maxLength={PROMPT_MAX}
              disabled={busy}
              value={promptDescription}
              placeholder="用于分镜与生图提示词的动作姿态细节"
              onChange={(event) => setPromptDescription(event.target.value)}
            />
          </div>
        </div>
        {error && (
          <p className="character-profile-error" role="alert">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  );
}
