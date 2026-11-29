import { useEffect, useMemo, useState } from 'react';
import type {
  PortfolioLoadView,
  ScriptDocumentDto,
  ScriptDocumentFullResponse,
} from '@hairuibo/ipc-contracts';
import { promptScriptScenes } from '@hairuibo/prompt-domain';
import { AppSelect } from '../shell/AppSelect';
import { Dialog } from '../shell/Dialog';
import { describeIpcError } from '../shell/ipc-error';
import { matchScriptSceneToPortfolioUnit } from './script-scene-match';
import {
  roundScriptSeconds,
  scriptTaskDedupeKey,
  summarizeScenePortfolioStatus,
  type ScenePortfolioStatusSummary,
  type ScriptTaskDraftInput,
  type ScriptTaskPolicy,
} from './script-task-queue';

export interface ScriptWorkSplitDialogProps {
  readonly projectId: string;
  readonly storyId: string;
  readonly workTitle: string;
  readonly documents: readonly ScriptDocumentDto[] | null;
  readonly currentDoc: ScriptDocumentFullResponse | null;
  readonly portfolio: PortfolioLoadView | null;
  readonly smartSegmentation?: boolean;
  readonly defaultDirection: string;
  readonly pendingKeys: ReadonlySet<string>;
  readonly onConfirm: (items: readonly ScriptTaskDraftInput[], startImmediately: boolean) => void;
  readonly onClose: () => void;
}

interface DiscoveredSceneRow {
  readonly key: string;
  readonly groupKey: string;
  readonly groupTitle: string;
  readonly scriptId: string;
  readonly scriptTitle: string;
  readonly sceneHeadingBlockId: string;
  readonly sceneTitle: string;
  readonly actTitle?: string;
  readonly sceneId?: string;
  readonly portfolioUnit?: { readonly id: string; readonly kind: 'SCENE' | 'EPISODE' };
  readonly estimatedSeconds: number | null;
  readonly status: ScenePortfolioStatusSummary;
  readonly alreadyQueued: boolean;
}

function formatMinutesSeconds(seconds: number): string {
  const whole = Math.round(roundScriptSeconds(seconds));
  if (whole >= 60) {
    const mins = Math.floor(whole / 60);
    const rem = whole % 60;
    return rem > 0 ? `${mins}分${rem}秒` : `${mins}分钟`;
  }
  return `${roundScriptSeconds(seconds)}秒`;
}

function completionBadge(
  summary: ScenePortfolioStatusSummary,
  smartSegmentation: boolean,
): {
  readonly text: string;
  readonly tone: 'done' | 'partial' | 'empty';
} {
  if (summary.completion === 'done') {
    return {
      text: `已完成 ${summary.totalSegments}/${summary.totalSegments}段`,
      tone: 'done',
    };
  }
  if (summary.completion === 'partial') {
    return {
      text: `断点 ${summary.filledPrompts}/${summary.totalSegments}段`,
      tone: 'partial',
    };
  }
  if (summary.completion === 'empty_segments') {
    return {
      text: `空分段 ${summary.totalSegments}段`,
      tone: 'empty',
    };
  }
  return { text: smartSegmentation ? '未生成（将自动分段）' : '未分段（需先分段）', tone: 'empty' };
}

/** Splits an entire focused work's script scenes into an ordered batch of script-to-prompt tasks. */
export function ScriptWorkSplitDialog({
  projectId,
  storyId,
  workTitle,
  documents,
  currentDoc,
  portfolio,
  smartSegmentation = false,
  defaultDirection,
  pendingKeys,
  onConfirm,
  onClose,
}: ScriptWorkSplitDialogProps): React.ReactElement {
  const [loadedDocs, setLoadedDocs] = useState<readonly ScriptDocumentFullResponse[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedKeys, setSelectedKeys] = useState<ReadonlySet<string>>(() => new Set());
  const [policy, setPolicy] = useState<ScriptTaskPolicy>('smart');
  const [direction, setDirection] = useState(defaultDirection);
  const [query, setQuery] = useState('');

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setLoadError(null);

    void (async () => {
      try {
        const list =
          documents && documents.length > 0
            ? [...documents]
            : (await window.hairuiboAPI.listScriptDocuments({ projectId, storyId })).records.filter(
                (item) =>
                  item.projectId === projectId &&
                  item.storyId === storyId &&
                  item.status === 'ACTIVE',
              );

        const fullDocs: ScriptDocumentFullResponse[] = [];
        for (const doc of list) {
          if (currentDoc && currentDoc.document.id === doc.id) {
            fullDocs.push(currentDoc);
          } else {
            const loaded = await window.hairuiboAPI.getScriptDocument({
              projectId,
              documentId: doc.id,
            });
            fullDocs.push(loaded);
          }
        }
        if (!alive) return;
        setLoadedDocs(fullDocs);
      } catch (reason: unknown) {
        if (alive) setLoadError(describeIpcError(reason));
      } finally {
        if (alive) setLoading(false);
      }
    })();

    return () => {
      alive = false;
    };
  }, [currentDoc, documents, projectId, storyId]);

  const divisionTitleById = useMemo(
    () => new Map((portfolio?.sources.divisions ?? []).map((div) => [div.id, div.title])),
    [portfolio?.sources.divisions],
  );

  const rows = useMemo<DiscoveredSceneRow[]>(() => {
    const out: DiscoveredSceneRow[] = [];
    const multiDoc = loadedDocs.length > 1;
    for (const doc of loadedDocs) {
      const parsed = promptScriptScenes(doc.blocks);
      for (const scene of parsed) {
        const unit = matchScriptSceneToPortfolioUnit(scene, storyId, portfolio);
        const actTitle = unit?.parentActId ? divisionTitleById.get(unit.parentActId) : undefined;
        const estimated =
          scene.estimatedDurationSeconds ??
          (unit
            ? (portfolio?.sources.divisions.find((div) => div.id === unit.id)?.scene
                ?.estimatedDurationSeconds ?? null)
            : null);
        const status = summarizeScenePortfolioStatus(unit?.id, portfolio);
        const key = scriptTaskDedupeKey({
          scriptId: doc.document.id,
          sceneHeadingBlockId: scene.headingBlockId,
        });
        const groupTitle = actTitle ?? (multiDoc ? doc.document.title : '全部场次');
        const groupKey = actTitle
          ? `act:${unit?.parentActId ?? actTitle}`
          : multiDoc
            ? `doc:${doc.document.id}`
            : 'all';
        out.push({
          key,
          groupKey,
          groupTitle,
          scriptId: doc.document.id,
          scriptTitle: doc.document.title,
          sceneHeadingBlockId: scene.headingBlockId,
          sceneTitle: scene.title,
          ...(actTitle ? { actTitle } : {}),
          ...(scene.sceneId ? { sceneId: scene.sceneId } : {}),
          ...(unit && (unit.kind === 'SCENE' || unit.kind === 'EPISODE')
            ? { portfolioUnit: { id: unit.id, kind: unit.kind } }
            : {}),
          estimatedSeconds: estimated,
          status,
          alreadyQueued: pendingKeys.has(key),
        });
      }
    }
    return out;
  }, [divisionTitleById, loadedDocs, pendingKeys, portfolio, storyId]);

  const unfinishedKeys = useMemo(
    () => rows.filter((row) => row.status.completion !== 'done' && !row.alreadyQueued).map((row) => row.key),
    [rows],
  );
  const selectableKeys = useMemo(
    () => rows.filter((row) => !row.alreadyQueued).map((row) => row.key),
    [rows],
  );

  const initializedRef = useState(() => ({ done: false }))[0];
  useEffect(() => {
    if (loading || rows.length === 0 || initializedRef.done) return;
    initializedRef.done = true;
    const defaults = unfinishedKeys.length > 0 ? unfinishedKeys : selectableKeys;
    setSelectedKeys(new Set(defaults));
  }, [initializedRef, loading, rows.length, selectableKeys, unfinishedKeys]);

  const groups = useMemo(() => {
    const map = new Map<string, { key: string; title: string; rows: DiscoveredSceneRow[] }>();
    for (const row of rows) {
      const existing = map.get(row.groupKey);
      if (existing) {
        existing.rows.push(row);
      } else {
        map.set(row.groupKey, { key: row.groupKey, title: row.groupTitle, rows: [row] });
      }
    }
    return [...map.values()];
  }, [rows]);

  const filteredGroups = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return groups;
    return groups
      .map((group) => ({
        ...group,
        rows: group.rows.filter(
          (row) =>
            row.sceneTitle.toLowerCase().includes(needle) ||
            group.title.toLowerCase().includes(needle),
        ),
      }))
      .filter((group) => group.rows.length > 0);
  }, [groups, query]);

  const toggleRow = (key: string): void => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const toggleGroup = (groupRows: readonly DiscoveredSceneRow[]): void => {
    const eligible = groupRows.filter((row) => !row.alreadyQueued);
    if (eligible.length === 0) return;
    const allChecked = eligible.every((row) => selectedKeys.has(row.key));
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      for (const row of eligible) {
        if (allChecked) next.delete(row.key);
        else next.add(row.key);
      }
      return next;
    });
  };

  const buildSelectedInputs = (): ScriptTaskDraftInput[] => {
    const trimmedDirection = direction.trim();
    return rows
      .filter((row) => selectedKeys.has(row.key) && !row.alreadyQueued)
      .map((row) => ({
        storyId,
        scriptId: row.scriptId,
        scriptTitle: row.scriptTitle,
        sceneHeadingBlockId: row.sceneHeadingBlockId,
        sceneTitle: row.sceneTitle,
        ...(row.actTitle ? { actTitle: row.actTitle } : {}),
        ...(row.sceneId ? { sceneId: row.sceneId } : {}),
        ...(row.portfolioUnit ? { portfolioUnit: row.portfolioUnit } : {}),
        estimatedSeconds: row.estimatedSeconds,
        policy,
        direction: trimmedDirection,
      }));
  };

  const selectedRows = rows.filter(
    (row) => selectedKeys.has(row.key) && !row.alreadyQueued,
  );
  const selectedCount = selectedRows.length;
  const allSelected =
    selectableKeys.length > 0 && selectableKeys.every((key) => selectedKeys.has(key));
  const selectedTotalSeconds = selectedRows.reduce(
    (sum, row) => sum + (row.estimatedSeconds ?? 0),
    0,
  );

  return (
    <Dialog
      title={`制定批量任务 · ${workTitle || '当前作品'}`}
      lead="将作品剧本按幕或场次拆分为顺序任务，提交到下方「待生成」列表依次转换并导入作品集。"
      wide
      dataOdId="script-work-split-dialog"
      boxClass="work-split-dialog"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            data-od-id="btn-work-split-enqueue"
            disabled={loading || selectedCount === 0}
            onClick={() => {
              onConfirm(buildSelectedInputs(), false);
              onClose();
            }}
          >
            加入待生成（{selectedCount}）
          </button>
          <button
            type="button"
            className="btn btn-primary"
            data-od-id="btn-work-split-run"
            disabled={loading || selectedCount === 0}
            onClick={() => {
              onConfirm(buildSelectedInputs(), true);
              onClose();
            }}
          >
            加入并开始生成（{selectedCount}）
          </button>
        </>
      }
    >
      {loading ? (
        <p className="muted" role="status">
          正在读取剧本全部场次与作品集进度…
        </p>
      ) : loadError ? (
        <p role="alert">{loadError}</p>
      ) : rows.length === 0 ? (
        <p className="muted" role="status">
          当前作品剧本下还没有可拆分的场次标题。
        </p>
      ) : (
        <div className="work-split-body">
          <div className="work-split-toolbar">
            <div className="work-split-quick-btns">
              <button
                type="button"
                className="btn btn-secondary sm"
                data-od-id="btn-work-split-unfinished"
                onClick={() => setSelectedKeys(new Set(unfinishedKeys))}
              >
                未完成/断点（{unfinishedKeys.length}）
              </button>
              <button
                type="button"
                className="btn btn-secondary sm"
                data-od-id="btn-work-split-all"
                disabled={selectableKeys.length === 0}
                aria-pressed={allSelected}
                onClick={() => setSelectedKeys(allSelected ? new Set() : new Set(selectableKeys))}
              >
                {allSelected ? '取消全选' : `全选（${selectableKeys.length}）`}
              </button>
              <button
                type="button"
                className="btn btn-secondary sm"
                data-od-id="btn-work-split-clear"
                disabled={selectedCount === 0}
                onClick={() => setSelectedKeys(new Set())}
              >
                清空
              </button>
            </div>
            <div className="work-split-toolbar-right">
              {rows.length > 6 && (
                <input
                  type="search"
                  className="input work-split-search"
                  aria-label="筛选场次"
                  placeholder="筛选场次或幕标题…"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                />
              )}
              <span className="work-split-count">
                已选 <b>{selectedCount}</b> / {rows.length} 场
                {selectedTotalSeconds > 0 ? ` · 约 ${formatMinutesSeconds(selectedTotalSeconds)}` : ''}
              </span>
            </div>
          </div>

          <div className="work-split-options">
            <label className="work-split-field" htmlFor="work-split-policy">
              <span>已有分段处理</span>
              <AppSelect
                id="work-split-policy"
                ariaLabel="已有分段处理策略"
                maxMenuWidth={420}
                value={policy}
                options={[
                  { value: 'smart', label: '智能续跑（断点补齐 / 空段重分 / 已有新版）' },
                  { value: 'reuse', label: '沿用已有分段生成新版本' },
                  { value: 'overwrite', label: '覆盖重新分段（自动备份快照）' },
                ]}
                onChange={(value) => setPolicy(value as ScriptTaskPolicy)}
              />
            </label>
            <label className="work-split-field work-split-direction" htmlFor="work-split-direction">
              <span>统一导演补充要求（可选）</span>
              <input
                id="work-split-direction"
                type="text"
                className="input"
                aria-label="统一导演补充要求"
                placeholder="例如：统一保持写实胶片光影与中慢节奏…"
                value={direction}
                onChange={(event) => setDirection(event.target.value)}
              />
            </label>
          </div>

          <div className="work-split-groups" role="list" aria-label="可拆分场次清单">
            {filteredGroups.length === 0 ? (
              <p className="muted" role="status" style={{ padding: '18px 8px', textAlign: 'center' }}>
                没有匹配“{query.trim()}”的场次
              </p>
            ) : (
              filteredGroups.map((group) => {
                const eligible = group.rows.filter((row) => !row.alreadyQueued);
                const groupChecked =
                  eligible.length > 0 && eligible.every((row) => selectedKeys.has(row.key));
                const groupSelectedCount = eligible.filter((row) => selectedKeys.has(row.key)).length;
                return (
                  <section className="work-split-group" key={group.key}>
                    <header className="work-split-group-h">
                      <label className="work-split-group-toggle">
                        <input
                          type="checkbox"
                          disabled={eligible.length === 0}
                          checked={groupChecked}
                          onChange={() => toggleGroup(group.rows)}
                        />
                        <strong>{group.title}</strong>
                      </label>
                      <span className="work-split-group-meta">
                        已选 {groupSelectedCount} / {group.rows.length} 场
                      </span>
                    </header>
                    <ul className="work-split-scene-list">
                      {group.rows.map((row) => {
                        const badge = completionBadge(row.status, smartSegmentation);
                        const isSelected = selectedKeys.has(row.key);
                        return (
                          <li className="work-split-scene-li" key={row.key}>
                            <label
                              className={`work-split-scene-row${isSelected ? ' is-selected' : ''}${row.alreadyQueued ? ' is-queued' : ''}`}
                            >
                              <span className="work-split-scene-check">
                                <input
                                  type="checkbox"
                                  disabled={row.alreadyQueued}
                                  checked={isSelected}
                                  onChange={() => toggleRow(row.key)}
                                />
                                <span className="work-split-scene-name">{row.sceneTitle}</span>
                              </span>
                              <span className="work-split-scene-meta">
                                {row.estimatedSeconds !== null && (
                                  <span className="work-seg-pill">
                                    约 {formatMinutesSeconds(row.estimatedSeconds)}
                                  </span>
                                )}
                                <span
                                  className={`work-seg-pill ${
                                    badge.tone === 'done'
                                      ? 'is-ok'
                                      : badge.tone === 'partial'
                                        ? 'is-warn'
                                        : ''
                                  }`}
                                >
                                  {badge.text}
                                </span>
                                {row.alreadyQueued && (
                                  <span className="work-seg-pill is-warn">已在待生成</span>
                                )}
                              </span>
                            </label>
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                );
              })
            )}
          </div>
        </div>
      )}
    </Dialog>
  );
}
