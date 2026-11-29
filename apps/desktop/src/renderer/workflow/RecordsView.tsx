/**
 * 导出记录: the project's export history, exactly the records the workflow service keeps. "已导出"
 * only says the local package was written and verified; it never claims anything ran in ComfyUI.
 */
import type { WorkflowRecordView } from '@hairuibo/ipc-contracts';
import { Icon } from '../shell/Icon';
import { Ci } from './parts';
import { useWorkflow } from './WorkflowProvider';
import { LOCATION_TEXT, kindLabel, recordTime, sourceLabels } from './workflow-view';

interface Props {
  readonly onDetail: (record: WorkflowRecordView) => void;
  readonly onAgain: (record: WorkflowRecordView) => void;
}

export function RecordsView({ onDetail, onAgain }: Props): React.ReactElement {
  const { state, store } = useWorkflow();
  const records = state.records;
  const busy = store.busy;
  return (
    <>
      <div className="u3-top">
        <div className="xt">
          <h1>导出记录</h1>
          <span className="sub">当前项目的工作流包导出历史</span>
        </div>
        <button
          type="button"
          className="btn btn-secondary sm"
          disabled={busy}
          onClick={() => void store.records()}
        >
          <Icon name="refresh" size={14} />
          刷新记录
        </button>
      </div>
      <div className="u3-body">
        <div className="rec-c">
          {records.length === 0 ? (
            <section className="blk empty" data-od-id="wf-records-empty">
              <div className="ico">
                <Icon name="clock" size={26} />
              </div>
              <h2>还没有导出记录</h2>
              <p>完成一次导出后会出现在这里。</p>
            </section>
          ) : (
            <>
            <div className="wf-records-card">
              <table className="tbl" data-od-id="wf-records">
                <thead>
                  <tr>
                    <th style={{ width: 110 }}>时间</th>
                    <th>作品 · 范围</th>
                    <th style={{ width: 110 }}>生成单元</th>
                    <th style={{ width: 150 }}>状态</th>
                    <th style={{ width: 170 }}>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {records.map((record) => {
                    const labels = sourceLabels(
                      state.context?.catalog ?? null,
                      record.selection,
                      record.workKind,
                    );
                    const failed = record.status === 'FAILED';
                    const done = !failed && record.locationState === 'AVAILABLE';
                    const stateClass = done ? 'st-ok' : failed ? 'st-bad' : 'st-warn';
                    const stateTone = done ? 'ok' : failed ? 'bad' : 'warn';
                    return (
                      <tr key={record.id} data-od-id={`wf-rec-${record.id}`}>
                        <td className="wf-rec-time" style={{ fontSize: 12.5, whiteSpace: 'nowrap' }}>
                          {recordTime(record.createdAt)}
                        </td>
                        <td className="two">
                          <b>《{labels.work ? labels.workTitle : '（作品已不存在）'}》</b>
                          <small>
                            {kindLabel(record.workKind)} · {labels.divisionTitle} ·{' '}
                            {record.selection.mode === 'SEGMENT' ? '导出段' : `导出${labels.word}`}
                          </small>
                        </td>
                        <td>
                          {record.generationCount} 个
                          {record.skippedCount > 0 && (
                            <small className="muted" style={{ display: 'block', fontSize: 12 }}>
                              跳过 {record.skippedCount} 段
                            </small>
                          )}
                        </td>
                        <td>
                          <span className={stateClass}>
                            <Ci tone={stateTone} />
                            {LOCATION_TEXT[failed ? 'FAILED' : record.locationState]}
                          </span>
                          {failed && record.failureReason && (
                            <small className="wf-rec-reason">{record.failureReason}</small>
                          )}
                        </td>
                        <td>
                          <div className="racts">
                            <button
                              type="button"
                              className="link-btn"
                              onClick={() => onDetail(record)}
                            >
                              查看详情
                            </button>
                            <button
                              type="button"
                              className={done ? 'link-btn' : 'btn btn-secondary sm'}
                              disabled={busy || state.project?.readOnly === true}
                              onClick={() => onAgain(record)}
                            >
                              再次导出
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
              {state.hasMore && (
                <button
                  type="button"
                  className="btn btn-secondary sm"
                  style={{ marginTop: 12 }}
                  disabled={busy}
                  onClick={() => void store.records(true)}
                >
                  加载更多记录
                </button>
              )}
              <p className="dlg-note" style={{ marginTop: 12 }}>
                “已导出”只表示本地工作流包已写入并通过校验，不表示已在 ComfyUI
                中加载或运行。再次导出会重新读取来源并重新检查。
              </p>
            </>
          )}
        </div>
      </div>
    </>
  );
}
