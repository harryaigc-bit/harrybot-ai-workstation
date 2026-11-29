import { useMemo, useState } from 'react';
import type { WorkEntryDto } from '@hairuibo/ipc-contracts';
import type {
  Action,
  CharacterBehavior,
  CharacterBehaviorBeat,
  CharacterBehaviorKind,
  Expression,
} from '@hairuibo/shared-types';
import { Dialog } from '../../shell/Dialog';
import { Icon } from '../../shell/Icon';
import {
  loadBuiltinReferenceActions,
  loadBuiltinReferenceExpressions,
  resolveBuiltinActionSnapshot,
  type BuiltinReferenceAction,
  type BuiltinReferenceExpression,
} from '../reference-library-picker';
import { useLoaded } from '../../writing-desk/tabs/use-loaded';

type ImportSourceTab = 'work' | 'global' | 'builtin';

interface ImportCandidate {
  readonly key: string;
  readonly sourceTab: ImportSourceTab;
  readonly sourceKind: 'WORK_LIBRARY' | 'GLOBAL_LIBRARY' | 'REFERENCE_LIBRARY';
  readonly sourceId: string;
  readonly sourceLabel: string;
  readonly suggestedKind: CharacterBehaviorKind;
  readonly name: string;
  readonly category: string | null;
  readonly description: string;
  readonly triggers: readonly string[];
  readonly triggerContext?: string;
  readonly beats?: readonly CharacterBehaviorBeat[];
  readonly builtinAction?: BuiltinReferenceAction;
}

const nextId = (prefix: string): string =>
  typeof globalThis.crypto?.randomUUID === 'function'
    ? `${prefix}-${globalThis.crypto.randomUUID().slice(0, 8)}`
    : `${prefix}-${Date.now().toString(36)}`;

function splitTags(raw: string | undefined, extra: readonly string[] = []): string[] {
  const out = new Set<string>();
  for (const tag of extra) {
    const clean = tag.trim();
    if (clean) out.add(clean);
  }
  if (raw) {
    for (const part of raw.split(/[,，、;；\s]+/u)) {
      const clean = part.trim();
      if (clean) out.add(clean);
    }
  }
  return [...out];
}

function parseWorkBeats(raw: string | undefined): CharacterBehaviorBeat[] {
  if (!raw?.trim()) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is CharacterBehaviorBeat =>
        typeof item === 'object' &&
        item !== null &&
        typeof (item as Record<string, unknown>)['title'] === 'string' &&
        typeof (item as Record<string, unknown>)['action'] === 'string',
    );
  } catch {
    return [];
  }
}

export function BehaviorImportDialog({
  projectId,
  workId,
  workTitle,
  readOnly,
  onImport,
  onClose,
}: {
  readonly projectId: string;
  readonly workId: string | null;
  readonly workTitle: string | null;
  readonly readOnly: boolean;
  readonly onImport: (behavior: CharacterBehavior, openEditor: boolean) => Promise<void>;
  readonly onClose: () => void;
}): React.ReactElement {
  const [sourceTab, setSourceTab] = useState<ImportSourceTab>(workId ? 'work' : 'global');
  const [query, setQuery] = useState('');
  const [targetKind, setTargetKind] = useState<CharacterBehaviorKind | 'AUTO'>('AUTO');
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const { data, error: loadError } = useLoaded<{
    readonly workEntries: readonly WorkEntryDto[];
    readonly globalActions: readonly Action[];
    readonly globalExpressions: readonly Expression[];
    readonly builtinActions: readonly BuiltinReferenceAction[];
    readonly builtinExpressions: readonly BuiltinReferenceExpression[];
  }>(async () => {
    const api = window.hairuiboAPI;
    const [workActionRes, workExprRes, globalActions, globalExpressions, builtinActions, builtinExpressions] =
      await Promise.all([
        workId
          ? api.listWorkEntries({ projectId, workId, libraryKey: 'ACTION', limit: 100 })
          : Promise.resolve({ entries: [] as WorkEntryDto[] }),
        workId
          ? api.listWorkEntries({ projectId, workId, libraryKey: 'EXPRESSION', limit: 100 })
          : Promise.resolve({ entries: [] as WorkEntryDto[] }),
        api.listActions({}),
        api.listExpressions({}),
        loadBuiltinReferenceActions(),
        loadBuiltinReferenceExpressions(),
      ]);
    return {
      workEntries: [...workActionRes.entries, ...workExprRes.entries],
      globalActions,
      globalExpressions,
      builtinActions,
      builtinExpressions,
    };
  }, `behavior-import:${projectId}:${workId ?? 'none'}`);

  const candidates = useMemo<ImportCandidate[]>(() => {
    if (!data) return [];
    const list: ImportCandidate[] = [];

    for (const entry of data.workEntries) {
      const beats = parseWorkBeats(entry.fields['beatsJson']);
      const kindField = entry.fields['behaviorKind'];
      const suggestedKind: CharacterBehaviorKind =
        kindField === 'SIGNATURE_SEQUENCE' ||
        kindField === 'HABIT_ACTION' ||
        kindField === 'MICRO_EXPRESSION'
          ? kindField
          : entry.libraryKey === 'EXPRESSION'
            ? 'MICRO_EXPRESSION'
            : beats.length > 0
              ? 'SIGNATURE_SEQUENCE'
              : 'HABIT_ACTION';
      list.push({
        key: `work:${entry.id}`,
        sourceTab: 'work',
        sourceKind: 'WORK_LIBRARY',
        sourceId: entry.id,
        sourceLabel: workTitle ? `本作品库《${workTitle}》` : '本作品库',
        suggestedKind,
        name: entry.name,
        category: entry.categoryPath[0] ?? (entry.libraryKey === 'EXPRESSION' ? '表情' : '动作'),
        description:
          entry.fields['promptDescription']?.trim() || entry.description?.trim() || entry.name,
        triggers: splitTags(entry.fields['triggers'], entry.tags),
        ...(entry.fields['triggerContext'] ? { triggerContext: entry.fields['triggerContext'] } : {}),
        ...(beats.length > 0 ? { beats } : {}),
      });
    }

    for (const action of data.globalActions) {
      list.push({
        key: `global-act:${action.id}`,
        sourceTab: 'global',
        sourceKind: 'GLOBAL_LIBRARY',
        sourceId: action.id,
        sourceLabel: '通用总库 · 动作',
        suggestedKind: action.mode === 'SEQUENCE' ? 'SIGNATURE_SEQUENCE' : 'HABIT_ACTION',
        name: action.name,
        category: action.category ?? '动作',
        description:
          action.promptDescription?.trim() || action.description?.trim() || action.name,
        triggers: [],
        ...(action.emotionContext ? { triggerContext: action.emotionContext } : {}),
      });
    }

    for (const expr of data.globalExpressions) {
      list.push({
        key: `global-expr:${expr.id}`,
        sourceTab: 'global',
        sourceKind: 'GLOBAL_LIBRARY',
        sourceId: expr.id,
        sourceLabel: '通用总库 · 表情',
        suggestedKind: 'MICRO_EXPRESSION',
        name: expr.name,
        category: expr.category ?? '表情',
        description: expr.promptDescription?.trim() || expr.description?.trim() || expr.name,
        triggers: [],
        ...(expr.emotionContext ? { triggerContext: expr.emotionContext } : {}),
      });
    }

    for (const item of data.builtinActions) {
      list.push({
        key: `builtin-act:${item.id}`,
        sourceTab: 'builtin',
        sourceKind: 'REFERENCE_LIBRARY',
        sourceId: item.id,
        sourceLabel: '内置动作资料库',
        suggestedKind:
          item.refTable === 'action_sequences' ? 'SIGNATURE_SEQUENCE' : 'HABIT_ACTION',
        name: item.name,
        category: item.category ?? '内置动作',
        description: item.promptDescription?.trim() || item.name,
        triggers: [],
        builtinAction: item,
      });
    }

    for (const item of data.builtinExpressions) {
      list.push({
        key: `builtin-expr:${item.id}`,
        sourceTab: 'builtin',
        sourceKind: 'REFERENCE_LIBRARY',
        sourceId: item.id,
        sourceLabel: '内置表情资料库',
        suggestedKind: 'MICRO_EXPRESSION',
        name: item.name,
        category: item.category || '内置表情',
        description: item.description?.trim() || item.name,
        triggers: [],
      });
    }

    return list;
  }, [data, workTitle]);

  const trimmedQuery = query.trim().toLowerCase();
  const visible = useMemo(
    () =>
      candidates
        .filter((item) => item.sourceTab === sourceTab)
        .filter(
          (item) =>
            !trimmedQuery ||
            item.name.toLowerCase().includes(trimmedQuery) ||
            item.description.toLowerCase().includes(trimmedQuery) ||
            (item.category?.toLowerCase().includes(trimmedQuery) ?? false),
        )
        .slice(0, 80),
    [candidates, sourceTab, trimmedQuery],
  );

  const countOf = (tab: ImportSourceTab): number =>
    candidates.filter((item) => item.sourceTab === tab).length;

  const choose = async (item: ImportCandidate, openEditor: boolean): Promise<void> => {
    if (busyKey || readOnly) return;
    setBusyKey(item.key);
    setError(null);
    try {
      let videoPrompt = item.description;
      if (item.builtinAction) {
        const snapshot = await resolveBuiltinActionSnapshot(item.builtinAction);
        if (snapshot.promptDescription) videoPrompt = snapshot.promptDescription;
      }
      const behavior: CharacterBehavior = {
        id: nextId('beh'),
        kind: targetKind === 'AUTO' ? item.suggestedKind : targetKind,
        name: item.name,
        triggers: item.triggers,
        ...(item.triggerContext ? { triggerContext: item.triggerContext } : {}),
        ...(item.beats?.length ? { beats: item.beats } : {}),
        videoPrompt,
        source: {
          kind: item.sourceKind,
          id: item.sourceId,
          label: item.sourceLabel,
        },
        ...(item.sourceTab === 'work' ? { syncedWorkEntryId: item.sourceId } : {}),
        updatedAt: new Date().toISOString(),
      };
      await onImport(behavior, openEditor);
      onClose();
    } catch (reason: unknown) {
      setError(reason instanceof Error ? reason.message : '引入失败，请重试。');
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <Dialog
      title="从库引入特征行为"
      wide
      busy={busyKey !== null}
      dataOdId="behavior-import-dialog"
      onClose={onClose}
      footer={
        <button type="button" className="btn btn-secondary" onClick={onClose}>
          关闭
        </button>
      }
    >
      <div className="char-dialog-stack">
        {(error || loadError) && (
          <div className="pstate bad" role="alert">
            {error ?? loadError}
          </div>
        )}
        <div className="char-beh-import-tabs" role="tablist" aria-label="引入来源">
          {workId && (
            <button
              type="button"
              role="tab"
              className="char-filter-pill"
              aria-pressed={sourceTab === 'work'}
              onClick={() => setSourceTab('work')}
            >
              本作品库 · {countOf('work')}
            </button>
          )}
          <button
            type="button"
            role="tab"
            className="char-filter-pill"
            aria-pressed={sourceTab === 'global'}
            onClick={() => setSourceTab('global')}
          >
            通用总库 · {countOf('global')}
          </button>
          <button
            type="button"
            role="tab"
            className="char-filter-pill"
            aria-pressed={sourceTab === 'builtin'}
            onClick={() => setSourceTab('builtin')}
          >
            内置资料库 · {countOf('builtin')}
          </button>
        </div>

        <div className="grid2">
          <div className="field">
            <label htmlFor="beh-import-search">搜索条目</label>
            <input
              id="beh-import-search"
              className="input"
              placeholder="输入动作、表情或关键词..."
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="beh-import-kind">引入分组</label>
            <select
              id="beh-import-kind"
              className="select"
              value={targetKind}
              onChange={(event) =>
                setTargetKind(event.target.value as CharacterBehaviorKind | 'AUTO')
              }
            >
              <option value="AUTO">自动识别（动作/序列/微表情）</option>
              <option value="SIGNATURE_SEQUENCE">招牌动作序列</option>
              <option value="HABIT_ACTION">习惯小动作</option>
              <option value="MICRO_EXPRESSION">下意识微表情</option>
            </select>
          </div>
        </div>

        <div className="char-beh-import-list">
          {!data && <span className="muted">正在加载资料库…</span>}
          {data && visible.length === 0 && (
            <span className="muted">当前来源下没有匹配的条目，换个关键词或来源试试。</span>
          )}
          {visible.map((item) => (
            <div key={item.key} className="char-beh-import-row">
              <div className="char-beh-import-row-body">
                <div className="char-beh-card-title">
                  <b>{item.name}</b>
                  {item.category && <span className="char-role-pill">{item.category}</span>}
                  {item.beats && item.beats.length > 0 && (
                    <span className="char-beh-pill sig">{item.beats.length} 拍</span>
                  )}
                </div>
                <small>{item.description}</small>
              </div>
              <div className="row-flex" style={{ gap: 6, flex: 'none' }}>
                <button
                  type="button"
                  className="btn btn-secondary sm"
                  disabled={readOnly || busyKey !== null}
                  onClick={() => void choose(item, true)}
                >
                  引入并编辑
                </button>
                <button
                  type="button"
                  className="btn btn-primary sm"
                  disabled={readOnly || busyKey !== null}
                  onClick={() => void choose(item, false)}
                >
                  <Icon name="plus" size={13} />
                  引入
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </Dialog>
  );
}
