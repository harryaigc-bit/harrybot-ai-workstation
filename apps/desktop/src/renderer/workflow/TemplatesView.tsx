/**
 * 工作流模板: the templates saved in this project (external ComfyUI graphs analysed and mapped by the
 * user). Whether a template can be used for an export is read from the template itself (its audited
 * capability), never from its name. Importing only analyses a file and saves a reusable template; it
 * never loads anything into ComfyUI.
 */
import { Icon } from '../shell/Icon';
import { Tag } from './parts';
import { inspectionKey, useWorkflow } from './WorkflowProvider';
import type { InspectionEntry } from './WorkflowProvider';
import { AUDIT_TEXT, auditOf, formatLabel } from './workflow-view';

interface Props {
  readonly onImport: (templateId?: string) => void;
  readonly onMatrix: () => void;
}

export function TemplatesView({ onImport, onMatrix }: Props): React.ReactElement {
  const { state, store, readOnly, inspections, setView } = useWorkflow();
  const templates = state.context?.templates ?? [];
  const busy = store.busy;
  return (
    <>
      <div className="u3-top">
        <div className="xt">
          <h1>工作流模板</h1>
          <span className="sub">我的模板</span>
        </div>
        <button
          type="button"
          className="btn btn-secondary sm"
          data-od-id="wf-template-import"
          disabled={busy || readOnly}
          title={readOnly ? '项目为只读模式，不能保存模板。' : undefined}
          onClick={() => onImport()}
        >
          <Icon name="upload" size={14} />
          导入外部工作流（JSON）
        </button>
      </div>
      <div className="u3-body">
        <div className="xcol">
          <div className="note" style={{ marginBottom: 14 }}>
            <Icon name="info" size={16} />
            <span className="grow">
              这里导入的工作流只会保存为可复用的模板。如果要直接发给运行中的 ComfyUI，可在「AI
              助手」右侧栏「工作流」页或「工作流导出」页直接导入到 ComfyUI。
            </span>
            <button type="button" className="link-btn" onClick={onMatrix}>
              适配支持范围
            </button>
          </div>
          {templates.length === 0 ? (
            <section className="blk empty" data-od-id="wf-templates-empty">
              <div className="ico">
                <Icon name="workflow" size={26} />
              </div>
              <h2>还没有保存的模板</h2>
              <p>导入一个外部 ComfyUI 工作流并确认输入映射后，它会保存在这里。</p>
              <div className="row-flex">
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={busy || readOnly}
                  onClick={() => onImport()}
                >
                  导入外部工作流（JSON）
                </button>
              </div>
            </section>
          ) : (
            <div className="tgrid">
              {templates.map((template) => {
                const entry: InspectionEntry | undefined = inspections[inspectionKey(template)];
                const inspection = entry === 'failed' ? null : entry;
                const audit = entry === 'failed' ? 'unknown' : auditOf(inspection);
                const audited = audit === 'ok';
                return (
                  <div
                    className={`blk wf-tpl-card ${audited ? 'is-audited' : 'is-unaudited'}`}
                    key={template.id}
                    data-od-id={`wf-tpl-${template.id}`}
                  >
                    <div className="tplr">
                      <span className="ico">
                        <Icon name="workflow" size={20} />
                      </span>
                      <div className="t">
                        <b>{template.name}</b>
                        <div className="meta">
                          {inspection && <Tag>{formatLabel(inspection.format)}</Tag>}
                          <Tag>v{template.version}</Tag>
                          <Tag>我的模板</Tag>
                        </div>
                      </div>
                    </div>
                    <p className="say">
                      <span className="match">
                        <span className={`dot${audited ? '' : ' idle'}`} />
                        {entry === 'failed' ? '无法读取导出可用性' : AUDIT_TEXT[audit]}
                      </span>
                    </p>
                    <div className="wf-tpl-foot">
                      {audited ? (
                        <button
                          type="button"
                          className="btn btn-primary sm"
                          disabled={busy}
                          onClick={() => {
                            store.setTemplates([template.id]);
                            setView('export');
                          }}
                        >
                          立即使用
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-secondary sm"
                          disabled={busy}
                          onClick={() => void store.inspectTemplate(template.id)}
                        >
                          模板详情
                        </button>
                      )}
                      {audited && (
                        <button
                          type="button"
                          className="link-btn"
                          disabled={busy}
                          onClick={() => void store.inspectTemplate(template.id)}
                        >
                          模板详情
                        </button>
                      )}
                      <button
                        type="button"
                        className="link-btn"
                        disabled={busy || readOnly}
                        onClick={() => onImport(template.id)}
                      >
                        更新外部文件
                      </button>
                      {!audited && (
                        <button
                          type="button"
                          className="link-btn"
                          disabled
                          title="未通过适配审计，不能用于导出"
                        >
                          立即使用
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
              {templates.length <= 2 && (
                <button
                  type="button"
                  className="blk wf-tpl-add-card"
                  data-od-id="wf-template-add-card"
                  disabled={busy || readOnly}
                  title={readOnly ? '项目为只读模式，不能保存模板。' : undefined}
                  onClick={() => onImport()}
                >
                  <Icon name="plus" size={20} />
                  <b>导入外部工作流（JSON）</b>
                  <span>添加新的 ComfyUI 模板并验证输入映射</span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </>
  );
}
