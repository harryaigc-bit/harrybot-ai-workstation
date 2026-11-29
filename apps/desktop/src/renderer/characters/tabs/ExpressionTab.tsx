/**
 * 表情联动: the expressions of the 数据库 表情库 this character references. The character keeps a
 * frozen snapshot of each one; 同步表情库 refreshes the ones whose source changed. FACS data is only
 * displayed (AU chips come from the expression's own composition) and never edited here.
 */
import { useState } from 'react';
import type { Expression } from '@hairuibo/shared-types';
import { Dialog } from '../../shell/Dialog';
import { ConfirmDialog } from '../../shell/DialogKit';
import { useFeedback } from '../../shell/FeedbackProvider';
import { Icon } from '../../shell/Icon';
import { describeIpcError } from '../../shell/ipc-error';
import { useLoaded } from '../../writing-desk/tabs/use-loaded';
import { bindingsFrom } from '../character-shapes';
import type { ExpressionBinding } from '../character-shapes';
import {
  extractBuiltinExpressionPayload,
  loadBuiltinReferenceExpressions,
  refSourceOf,
} from '../reference-library-picker';
import type { BuiltinReferenceExpression } from '../reference-library-picker';
import { useCharacters } from '../CharactersProvider';

const SYNC_LABELS: Readonly<Record<string, { readonly text: string; readonly tone: string }>> = {
  CURRENT: { text: '已同步', tone: 'tag ok' },
  UPDATE_AVAILABLE: { text: '有更新', tone: 'tag' },
  SOURCE_MISSING: { text: '来源缺失', tone: 'tag char-tone-neg' },
  ARCHIVED: { text: '已归档', tone: 'tag' },
  DISCONNECTED: { text: '已断开', tone: 'tag' },
};

const ROLE_OPTIONS: readonly { readonly value: string; readonly label: string }[] = [
  { value: 'DEFAULT', label: '默认表情' },
  { value: 'EMOTION', label: '情绪表情' },
  { value: 'PERFORMANCE', label: '表演表情' },
  { value: 'SCENE_CONTEXT', label: '场景表情' },
  { value: 'CUSTOM', label: '自定义' },
];

const NOTES_MAX = 1000;

/** AU numbers of an expression's FACS composition, read defensively (anything else shows none). */
export function auCodesOf(expression: Expression | undefined): readonly string[] {
  if (!expression?.facsCompositionJson) return [];
  try {
    const parsed: unknown = JSON.parse(expression.facsCompositionJson);
    const candidate: unknown =
      typeof parsed === 'object' && parsed !== null && 'aus' in parsed ? parsed.aus : parsed;
    if (!Array.isArray(candidate)) return [];
    const list: unknown[] = candidate;
    return list.flatMap((item): string[] => {
      if (typeof item === 'string' || typeof item === 'number') return [String(item)];
      if (typeof item === 'object' && item !== null) {
        const code =
          (item as Record<string, unknown>)['auNumber'] ?? (item as Record<string, unknown>)['au'];
        if (typeof code === 'string' || typeof code === 'number') return [String(code)];
      }
      return [];
    });
  } catch {
    return [];
  }
}

type ExpressionDialog =
  | { readonly kind: 'bind' }
  | { readonly kind: 'edit'; readonly binding: ExpressionBinding }
  | { readonly kind: 'unbind'; readonly binding: ExpressionBinding };

interface Loaded {
  readonly bindings: readonly ExpressionBinding[];
  readonly library: readonly Expression[];
  readonly builtin: readonly BuiltinReferenceExpression[];
}

type BindCandidate =
  | {
      readonly kind: 'local';
      readonly key: string;
      readonly name: string;
      readonly category: string | null;
      readonly description: string | null;
      readonly aus: readonly string[];
      readonly imageUrl: string | null;
      readonly expression: Expression;
    }
  | {
      readonly kind: 'builtin';
      readonly key: string;
      readonly name: string;
      readonly category: string;
      readonly description: string | null;
      readonly aus: readonly string[];
      readonly imageUrl: string | null;
      readonly builtin: BuiltinReferenceExpression;
    };

export function ExpressionTab(): React.ReactElement | null {
  const { character, readOnly, syncVersion, syncSelected, trackSave, navigate } = useCharacters();
  const { toast } = useFeedback();
  const [dialog, setDialog] = useState<ExpressionDialog | null>(null);
  const [syncing, setSyncing] = useState(false);
  const characterId = character?.id ?? '';
  const { data, error, reload } = useLoaded<Loaded>(async () => {
    const api = window.hairuiboAPI;
    const [bindings, library, builtin] = await Promise.all([
      api.listCharacterExpressions({ characterId }),
      api.listExpressions({}),
      loadBuiltinReferenceExpressions(),
    ]);
    return { bindings: bindingsFrom(bindings), library, builtin };
  }, `${characterId}:${syncVersion}`);
  if (character === null) return null;

  const fail = (reason: unknown): void =>
    toast(reason instanceof Error ? reason.message : describeIpcError(reason));
  const expressionOf = (binding: ExpressionBinding): Expression | undefined =>
    data?.library.find((item) => item.id === binding.expressionId);
  const bound = new Set(data?.bindings.map((item) => item.expressionId) ?? []);
  const materializedSources = new Set(
    (data?.library ?? []).map((item) => refSourceOf(item.metadata)).filter(Boolean),
  );
  const availableLocal = (data?.library ?? []).filter((item) => !bound.has(item.id));
  const availableBuiltin = (data?.builtin ?? []).filter(
    (item) => !materializedSources.has(item.id),
  );
  const candidates: readonly BindCandidate[] = [
    ...availableLocal.map((expression) => ({
      kind: 'local' as const,
      key: expression.id,
      name: expression.name,
      category: expression.category,
      description: expression.description,
      aus: auCodesOf(expression),
      imageUrl: null,
      expression,
    })),
    ...availableBuiltin.map((item) => ({
      kind: 'builtin' as const,
      key: item.id,
      name: item.name,
      category: item.category,
      description: item.description,
      aus: [],
      imageUrl: item.imageUrl,
      builtin: item,
    })),
  ];
  const bindings = data?.bindings ?? [];
  const hasDefault = bindings.some((binding) => binding.isDefault === 1);

  return (
    <div className="col character-link-page">
      <div className="character-link-head">
        <div className="character-link-head-main">
          <h3>
            表情联动
            <span className="character-link-count">{bindings.length}</span>
          </h3>
          <p className="character-link-sub">来自数据库表情库（FACS / AU）</p>
        </div>
        <div className="character-link-head-actions">
          <button
            type="button"
            className="btn btn-secondary sm"
            onClick={() => navigate('database', 'expr')}
          >
            <Icon name="external" size={14} />
            前往表情库
          </button>
          <button
            type="button"
            className="btn btn-secondary sm"
            disabled={readOnly || syncing}
            onClick={() => {
              setSyncing(true);
              syncSelected()
                .then(toast)
                .catch(fail)
                .finally(() => setSyncing(false));
            }}
          >
            <Icon name="sync" size={14} />
            {syncing ? '同步中…' : '同步表情库'}
          </button>
          <button
            type="button"
            className="btn btn-primary sm"
            data-od-id="expression-bind"
            disabled={readOnly || data === null}
            onClick={() => setDialog({ kind: 'bind' })}
          >
            <Icon name="plus" size={15} />
            绑定表情
          </button>
        </div>
      </div>
      {error !== null && (
        <div className="pstate bad" role="alert">
          <b>无法读取表情联动</b>
          {error}
        </div>
      )}
      <div className="group character-link-list" data-od-id="character-expressions">
        {data !== null && bindings.length === 0 && (
          <div className="character-link-empty">
            <span className="character-link-empty-icon" aria-hidden="true">
              <Icon name="smile" size={22} />
            </span>
            <b>还没有引用表情</b>
            <button
              type="button"
              className="btn btn-primary sm"
              disabled={readOnly}
              onClick={() => setDialog({ kind: 'bind' })}
            >
              <Icon name="plus" size={14} />
              绑定表情
            </button>
          </div>
        )}
        {bindings.map((binding) => {
          const expression = expressionOf(binding);
          const sync = SYNC_LABELS[binding.syncState] ?? { text: binding.syncState, tone: 'tag' };
          const roleLabel =
            ROLE_OPTIONS.find((role) => role.value === binding.referenceRole)?.label ??
            binding.referenceRole;
          const aus = auCodesOf(expression);
          const noteText = binding.notes?.trim() ?? '';
          const descText = expression?.description?.trim() ?? '';
          return (
            <div className="item char-link-item" key={binding.id}>
              <span className={`av md t1${binding.isDefault === 1 ? ' is-default' : ''}`}>
                <Icon name="smile" size={18} />
              </span>
              <div className="char-link-main">
                <div className="char-link-title">
                  <b>{expression?.name ?? '（来源已不存在）'}</b>
                  {binding.isDefault === 1 && <span className="tag ok">默认</span>}
                  <span className="char-role-pill">{roleLabel}</span>
                  <span className={sync.tone}>{sync.text}</span>
                </div>
                <div className="char-au-list">
                  {aus.length > 0 ? (
                    aus.map((code) => (
                      <span className="au" key={code}>{`AU${code}`}</span>
                    ))
                  ) : (
                    <span className="char-link-muted">未标注 AU</span>
                  )}
                </div>
                {(noteText || descText) && (
                  <p className="char-link-desc">
                    {noteText ? (
                      <>
                        <span>备注：</span>
                        {noteText}
                      </>
                    ) : (
                      descText
                    )}
                  </p>
                )}
              </div>
              <div className="char-link-actions">
                <button
                  type="button"
                  className="icon-btn char-link-edit"
                  aria-label={`编辑表情 ${expression?.name ?? '表情'}`}
                  title="编辑表情联动"
                  disabled={readOnly}
                  onClick={() => setDialog({ kind: 'edit', binding })}
                >
                  <Icon name="edit" size={15} />
                </button>
                <button
                  type="button"
                  className="row-act danger"
                  aria-label={`取消引用 ${expression?.name ?? '表情'}`}
                  title="取消引用"
                  disabled={readOnly}
                  onClick={() => setDialog({ kind: 'unbind', binding })}
                >
                  <Icon name="trash" size={15} />
                </button>
              </div>
            </div>
          );
        })}
      </div>
      {dialog?.kind === 'bind' && (
        <BindExpressionDialog
          characterId={characterId}
          available={candidates}
          hasDefault={hasDefault}
          trackSave={trackSave}
          onNavigateDatabase={() => {
            setDialog(null);
            navigate('database', 'expr');
          }}
          onBound={async () => {
            await reload();
            toast('已绑定表情');
          }}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'edit' && (
        <EditExpressionDialog
          key={dialog.binding.id}
          characterId={characterId}
          binding={dialog.binding}
          expression={expressionOf(dialog.binding)}
          trackSave={trackSave}
          onNavigateDatabase={() => {
            setDialog(null);
            navigate('database', 'expr');
          }}
          onSaved={async () => {
            await reload();
            toast('已更新表情联动');
          }}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'unbind' && (
        <ConfirmDialog
          title="取消引用表情"
          body="只会移除角色对该表情的引用，数据库表情库中的表情不会被删除。"
          okLabel="取消引用"
          danger
          onConfirm={async () => {
            await trackSave(
              window.hairuiboAPI.unbindCharacterExpression({ referenceId: dialog.binding.id }),
            );
            await reload();
            toast('已取消引用');
          }}
          onClose={() => setDialog(null)}
        />
      )}
    </div>
  );
}

function BindExpressionDialog({
  characterId,
  available,
  hasDefault,
  trackSave,
  onNavigateDatabase,
  onBound,
  onClose,
}: {
  readonly characterId: string;
  readonly available: readonly BindCandidate[];
  readonly hasDefault: boolean;
  readonly trackSave: <T>(write: Promise<T>) => Promise<T>;
  readonly onNavigateDatabase: () => void;
  readonly onBound: () => Promise<void>;
  readonly onClose: () => void;
}): React.ReactElement {
  const categories = [
    ...new Set(available.map((item) => item.category?.trim() ?? '').filter(Boolean)),
  ].sort();
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [selectedKey, setSelectedKey] = useState(() => available[0]?.key ?? '');
  const [role, setRole] = useState(() => (hasDefault ? 'EMOTION' : 'DEFAULT'));
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const trimmedQuery = query.trim().toLowerCase();
  const filtered = available.filter((item) => {
    if (category && (item.category?.trim() ?? '') !== category) return false;
    if (!trimmedQuery) return true;
    const aus = item.aus.map((code) => `au${code}`).join(' ');
    const haystack =
      `${item.name} ${item.category ?? ''} ${item.description ?? ''} ${aus}`.toLowerCase();
    return haystack.includes(trimmedQuery);
  });
  const activeItem = filtered.find((item) => item.key === selectedKey) ?? filtered[0] ?? null;

  const submit = async (): Promise<void> => {
    if (busy) return;
    if (!activeItem) {
      setError('请选择要绑定的表情。');
      return;
    }
    const cleanNotes = notes.trim();
    if ([...cleanNotes].length > NOTES_MAX) {
      setError(`备注最多 ${NOTES_MAX} 个字符。`);
      return;
    }
    setBusy(true);
    setError('');
    try {
      let expressionId: string;
      if (activeItem.kind === 'local') {
        expressionId = activeItem.expression.id;
      } else {
        const payload = await extractBuiltinExpressionPayload(activeItem.builtin);
        const created = await trackSave(window.hairuiboAPI.createExpression(payload));
        expressionId = created.id;
      }
      await trackSave(
        window.hairuiboAPI.bindCharacterExpression({
          characterId,
          expressionId,
          referenceRole: role,
          ...(cleanNotes ? { notes: cleanNotes } : {}),
        }),
      );
      await onBound();
      onClose();
    } catch (reason: unknown) {
      setError(describeIpcError(reason));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      title="绑定表情"
      lead={
        available.length === 0
          ? '数据库表情库中没有可绑定的表情（已全部绑定，或表情库为空）。'
          : '从数据库表情库中选择一个表情，角色会保存它的快照。'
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
              前往表情库
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy || !activeItem}
              onClick={() => void submit()}
            >
              {busy ? '绑定中…' : '绑定'}
            </button>
          )}
        </>
      }
    >
      {available.length > 0 && (
        <div className="char-dialog-stack">
          <div className="field">
            <label htmlFor="expr-bind-search">检索表情</label>
            <input
              id="expr-bind-search"
              type="search"
              className="input"
              aria-label="搜索表情"
              disabled={busy}
              value={query}
              placeholder={`搜索表情名称或 AU 编号（共 ${available.length} 项）`}
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>
          {categories.length >= 2 && (
            <div className="char-filter-pills" role="group" aria-label="按分类筛选">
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
            <label htmlFor="expr-bind-select">表情</label>
            <div className="select-wrap">
              <select
                id="expr-bind-select"
                className="select"
                disabled={busy}
                value={activeItem?.key ?? ''}
                onChange={(event) => setSelectedKey(event.target.value)}
              >
                {filtered.map((item) => (
                  <option key={item.key} value={item.key}>
                    {item.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          {activeItem ? (
            <div className="char-picker-preview">
              <div className="char-picker-preview-row">
                {activeItem.imageUrl && (
                  <img
                    className="char-picker-thumb"
                    src={activeItem.imageUrl}
                    alt={activeItem.name}
                  />
                )}
                <div className="char-picker-preview-body">
                  <div className="char-picker-preview-head">
                    <b>{activeItem.name}</b>
                    {activeItem.category && <span className="tag">{activeItem.category}</span>}
                  </div>
                  {activeItem.aus.length > 0 && (
                    <div className="char-au-list">
                      {activeItem.aus.map((code) => (
                        <span className="au" key={code}>{`AU${code}`}</span>
                      ))}
                    </div>
                  )}
                  {activeItem.description && <p>{activeItem.description}</p>}
                </div>
              </div>
            </div>
          ) : (
            <p className="muted">没有匹配的表情。</p>
          )}
          <div className="field">
            <label htmlFor="expr-bind-role">用途</label>
            <div className="select-wrap">
              <select
                id="expr-bind-role"
                className="select"
                disabled={busy}
                value={role}
                onChange={(event) => setRole(event.target.value)}
              >
                {ROLE_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="field">
            <label htmlFor="expr-bind-notes">角色专属备注（可选）</label>
            <textarea
              id="expr-bind-notes"
              className="textarea"
              rows={2}
              maxLength={NOTES_MAX}
              disabled={busy}
              value={notes}
              placeholder="例如：调查现场时的微皱眉状态"
              onChange={(event) => setNotes(event.target.value)}
            />
          </div>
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

function EditExpressionDialog({
  characterId,
  binding,
  expression,
  trackSave,
  onNavigateDatabase,
  onSaved,
  onClose,
}: {
  readonly characterId: string;
  readonly binding: ExpressionBinding;
  readonly expression: Expression | undefined;
  readonly trackSave: <T>(write: Promise<T>) => Promise<T>;
  readonly onNavigateDatabase: () => void;
  readonly onSaved: () => Promise<void>;
  readonly onClose: () => void;
}): React.ReactElement {
  const [role, setRole] = useState(binding.referenceRole);
  const [notes, setNotes] = useState(binding.notes ?? '');
  const [isDefault, setIsDefault] = useState(binding.isDefault === 1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const aus = auCodesOf(expression);

  const submit = async (): Promise<void> => {
    if (busy) return;
    if ([...notes.trim()].length > NOTES_MAX) {
      setError(`备注最多 ${NOTES_MAX} 个字符。`);
      return;
    }
    const wasDefault = binding.isDefault === 1;
    setBusy(true);
    setError('');
    try {
      await trackSave(
        window.hairuiboAPI.updateCharacterExpressionReference({
          id: binding.id,
          referenceRole: role,
          isDefault: isDefault ? 1 : 0,
          notes: notes.trim() || null,
        }),
      );
      if (isDefault && !wasDefault) {
        await trackSave(
          window.hairuiboAPI.setCharacterDefaultExpression({
            characterId,
            referenceId: binding.id,
          }),
        );
      }
      await onSaved();
      onClose();
    } catch (reason: unknown) {
      setError(describeIpcError(reason));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      title="编辑表情联动"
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
        <div className="char-picker-preview">
          <div className="char-picker-preview-head">
            <b>{expression?.name ?? '（来源已不存在）'}</b>
            <button type="button" className="link-btn" onClick={onNavigateDatabase}>
              前往表情库查看源数据 ↗
            </button>
          </div>
          {aus.length > 0 && (
            <div className="char-au-list">
              {aus.map((code) => (
                <span className="au" key={code}>{`AU${code}`}</span>
              ))}
            </div>
          )}
          {expression?.description && <p>{expression.description}</p>}
        </div>
        <div className="field">
          <label htmlFor="expr-edit-role">用途</label>
          <div className="select-wrap">
            <select
              id="expr-edit-role"
              className="select"
              disabled={busy}
              value={role}
              onChange={(event) => setRole(event.target.value)}
            >
              {ROLE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
        </div>
        <label className="char-check-row">
          <input
            type="checkbox"
            checked={isDefault}
            disabled={busy}
            onChange={(event) => setIsDefault(event.target.checked)}
          />
          <span>设为该角色默认表情</span>
        </label>
        <div className="field">
          <label htmlFor="expr-edit-notes">角色专属备注</label>
          <textarea
            id="expr-edit-notes"
            className="textarea"
            rows={3}
            maxLength={NOTES_MAX}
            disabled={busy}
            value={notes}
            placeholder="填写该角色在此表情下的表演说明或神态补充"
            onChange={(event) => setNotes(event.target.value)}
          />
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
