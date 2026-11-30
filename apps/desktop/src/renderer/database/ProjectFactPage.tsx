/**
 * A project fact: the project's own copy of a library entry, with where it came from. Every sync
 * decision is explicit and the author's choice — 同步 overwrites the project's copy with the library's
 * current content, 保持当前 leaves it, 断联 cuts the link — nothing is ever synchronised silently.
 */
import { useState } from 'react';
import { Dialog } from '../shell/Dialog';
import { ConfirmDialog } from '../shell/DialogKit';
import { useFeedback } from '../shell/FeedbackProvider';
import { describeIpcError } from '../shell/ipc-error';
import { useLoaded } from '../writing-desk/tabs/use-loaded';
import { useDatabase } from './DatabaseProvider';
import { diffRows } from './diff-rows';
import { CopyToWorkDialog } from './CopyToWorkDialog';
import { GenericEntryView } from './GenericEntry';
import { LIBRARY_BY_KEY } from './library-meta';
import { STATUS_LABELS } from './project-facts';
import type { ProjectFact } from './project-facts';
import { workFieldsOf } from './work-fields';

type Decision = 'UPDATE' | 'KEEP_CURRENT' | 'DISCONNECT';
type FactDialog =
  { readonly kind: 'diff' } | { readonly kind: 'confirm'; readonly decision: Decision };

export function ProjectFactPage({ fact }: { readonly fact: ProjectFact }): React.ReactElement {
  const db = useDatabase();
  const { toast } = useFeedback();
  const [dialog, setDialog] = useState<FactDialog | null>(null);
  const [copying, setCopying] = useState(false);
  const scope = { scopeType: 'PROJECT', scopeId: db.projectId ?? '' };
  const status = useLoaded(
    () => window.hairuiboAPI.syncResolveStatus({ sourceEntryId: fact.sourceEntryId, ...scope }),
    `${scope.scopeId}:${fact.sourceEntryId}:${fact.status}`,
  );
  const showDiff = dialog?.kind === 'diff';
  const diff = useLoaded(
    () => showDiff
      ? window.hairuiboAPI.workScopeCompareBinding({ sourceEntryId: fact.sourceEntryId, ...scope })
      : Promise.resolve(null),
    `diff:${scope.scopeId}:${fact.sourceEntryId}:${fact.status}:${showDiff}`,
  );
  const available = new Set<string>(status.data?.availableDecisions ?? []);
  const rows = diffRows(diff.data?.differences ?? [], LIBRARY_BY_KEY.get(fact.library ?? 'SCENE'));
  const library = LIBRARY_BY_KEY.get(fact.library ?? 'SCENE');

  const decide = async (decision: Decision): Promise<void> => {
    await window.hairuiboAPI.syncExecuteDecision({
      sourceEntryId: fact.sourceEntryId,
      ...scope,
      decision,
    });
    await db.reloadFacts();
    toast(
      decision === 'UPDATE'
        ? '已同步通用库的最新内容'
        : decision === 'KEEP_CURRENT'
          ? '已保留当前资料'
          : '已断联',
    );
  };
  const run = (decision: Decision): void => {
    decide(decision).catch((error: unknown) => toast(describeIpcError(error)));
  };

  const disabledReason = db.readOnly ? '当前项目以只读方式打开，不能修改。' : undefined;
  const button = (decision: Decision, label: string, danger = false): React.ReactElement => (
    <button
      type="button"
      className={`btn ${danger ? 'btn-outline' : 'btn-secondary'} sm`}
      data-act={decision}
      disabled={db.readOnly || !available.has(decision)}
      title={disabledReason ?? (available.has(decision) ? undefined : '当前状态下不需要这个操作。')}
      onClick={() =>
        decision === 'KEEP_CURRENT' ? run(decision) : setDialog({ kind: 'confirm', decision })
      }
    >
      {label}
    </button>
  );

  return (
    <div data-od-id="project-fact">
      <div className="prov">
        <span className="grow">
          项目共享资料
          <span className="tag" style={{ marginLeft: 8 }}>
            {STATUS_LABELS[fact.status] ?? fact.status}
          </span>
        </span>
        <button
          type="button"
          className="btn btn-secondary sm"
          data-act="diff"
          onClick={() => setDialog({ kind: 'diff' })}
        >
          查看差异
        </button>
        {button('UPDATE', '同步')}
        {button('KEEP_CURRENT', '保持当前')}
        {button('DISCONNECT', '断联', true)}
        {fact.library && (
          <button
            type="button"
            className="btn btn-secondary sm"
            disabled={db.readOnly || db.works.length === 0}
            onClick={() => setCopying(true)}
          >
            复制到作品…
          </button>
        )}
      </div>
      {copying && fact.library && (
        <CopyToWorkDialog
          libraryKey={fact.library}
          name={fact.name}
          description={fact.description}
          fields={fact.fields}
          onClose={() => setCopying(false)}
        />
      )}
      <div style={{ marginTop: 24 }}>
        {library && library.fields.length > 0 ? (
          <GenericEntryView
            library={library}
            detail={{
              id: fact.sourceEntryId,
              libraryKey: library.key,
              entryType: fact.entryType,
              categoryId: null,
              name: fact.name,
              description: fact.description,
              sourceIdentity: 'PROJECT',
              createdAt: '',
              updatedAt: '',
              categoryPath: [],
              fields: fact.fields,
              tags: [],
              expressionRefs: [],
              actionRefs: [],
            }}
          />
        ) : (
          <>
            <section className="dsec">
              <h3>简介</h3>
              <p style={{ lineHeight: 1.6 }}>{fact.description ?? '—'}</p>
            </section>
            {fact.library === 'SCENE' && workFieldsOf('SCENE').map(({ key, label }) => {
              const value = fact.fields[key];
              return typeof value === 'string' && value.trim() ? (
                <section className="dsec" key={key}>
                  <h3>{label}</h3>
                  <p>{value}</p>
                </section>
              ) : null;
            })}
          </>
        )}
      </div>
      {dialog?.kind === 'diff' && (
        <Dialog
          title="查看差异"
          wide
          dataOdId="fact-diff"
          onClose={() => setDialog(null)}
          footer={
            <button type="button" className="btn btn-secondary" onClick={() => setDialog(null)}>
              关闭
            </button>
          }
          lead={`通用库「${fact.name}」与项目里的副本。仅列出不同的内容。`}
        >
          {diff.error !== null && (
            <div className="pstate bad" role="alert">
              {diff.error}
            </div>
          )}
          {diff.data !== null && rows.length === 0 && <p className="muted">两边的内容一致。</p>}
          {rows.length > 0 && (
            <table className="tbl">
              <thead>
                <tr>
                  <th>字段</th>
                  <th>通用库</th>
                  <th>项目共享资料</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.key}>
                    <td>
                      <b>{row.label}</b>
                    </td>
                    <td>{row.global}</td>
                    <td>{row.project}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Dialog>
      )}
      {dialog?.kind === 'confirm' && (
        <ConfirmDialog
          title={dialog.decision === 'UPDATE' ? '同步通用库的最新内容？' : '断开与通用库的联系？'}
          body={
            dialog.decision === 'UPDATE'
              ? `项目里的「${fact.name}」将被通用库的当前内容覆盖，项目中的修改会丢失。`
              : '断联后，这条资料不再关联通用库，也不再提示差异。'
          }
          okLabel={dialog.decision === 'UPDATE' ? '同步' : '断联'}
          danger={dialog.decision === 'DISCONNECT'}
          onConfirm={() => decide(dialog.decision)}
          onClose={() => setDialog(null)}
        />
      )}
    </div>
  );
}
