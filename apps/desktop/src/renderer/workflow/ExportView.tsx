/**
 * 工作流导出: 01 当前导出内容 · 02 模型与工作流模板 · 03 导出检查 · 04 导出工作流包, each bound to the
 * real workflow service through the store (source, check and export are separate typed requests;
 * nothing is simulated and a block that cannot run says what is missing).
 */
import { useState } from 'react';
import { Icon } from '../shell/Icon';
import { NleExportDialog } from '../shared/NleExportDialog';
import { Block, Ci, PendingBlock, Skeleton, Tag } from './parts';
import { WorkflowComfyImportStrip } from './WorkflowComfyImportStrip';
import { useWorkflow, inspectionKey } from './WorkflowProvider';
import type { InspectionEntry } from './WorkflowProvider';
import {
  AUDIT_TEXT,
  auditOf,
  EXPORT_MODELS,
  formatLabel,
  issueAction,
  PACKAGE_PARTS,
  segmentName,
  sourceFacts,
  sourceLabels,
  summarizeCheck,
} from './workflow-view';

export type ExportDialog = 'source' | 'template' | 'matrix' | 'tree' | 'skips';

interface Props {
  readonly open: (dialog: ExportDialog) => void;
  readonly onImport: () => void;
}

const READ_ONLY_TEXT = '项目为只读模式，不能导出工作流包。';

export function ExportView({ open, onImport }: Props): React.ReactElement {
  const { state, store, readOnly, project, preparation, navigate } = useWorkflow();
  const [showNleExport, setShowNleExport] = useState(false);
  const source = state.source;
  const nleWorkId = source?.selection.workId ?? preparation.work?.id ?? null;
  const nleWorkTitle = preparation.work?.id === nleWorkId ? preparation.work.title : undefined;
  const nleDivisionId = source?.selection.actOrEpisodeId;
  const catalogWork =
    nleWorkId !== null
      ? (state.context?.catalog.works.find((item) => item.id === nleWorkId) ?? null)
      : null;
  const isMovieNleWork =
    source !== null
      ? source.workKind === 'MOVIE'
      : catalogWork !== null
        ? catalogWork.kind === 'MOVIE'
        : Boolean(
            preparation.work?.scenes.some(
              (sc) => sc.divisionKind === 'SCENE' || sc.dpLock !== undefined,
            ),
          );
  const busy = store.busy;
  const connected = state.context !== null;
  const reading = state.status === 'READING' && source === null;

  return (
    <>
      <div className="u3-top">
        <div className="xt">
          <h1>工作流导出</h1>
          <span className="sub">将作品集中已规划的生成内容编译为本地工作流包</span>
        </div>
        {source !== null && (
          <span className="live">
            <span className="dot" />
            已读取作品集内容
          </span>
        )}
      </div>
      <div className="u3-body" id="xbody">
        <div className="xcol">
          {state.error !== null && (
            <div className="issue bad" role="alert" data-od-id="wf-error">
              <Ci tone="bad" />
              <div className="t">
                <b>工作流操作未完成</b>
                <p>{state.error}</p>
              </div>
              {!connected && !busy && (
                <div className="ia">
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={() => void store.init()}
                  >
                    重新读取项目
                  </button>
                </div>
              )}
            </div>
          )}
          {reading ? (
            <>
              <Skeleton>正在读取作品集内容…</Skeleton>
              <button type="button" className="link-btn" onClick={() => store.cancel()}>
                取消操作
              </button>
            </>
          ) : source === null ? (
            <>
              <section className="blk empty" data-od-id="wf-empty">
                <div className="ico">
                  <Icon name="folder" size={26} />
                </div>
                <h2>尚未选择导出内容</h2>
                <p>请先选择作品集中的作品、幕、集或段。</p>
                <div className="row-flex">
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={busy || !connected}
                    onClick={() => open('source')}
                  >
                    选择作品集内容
                  </button>
                </div>
              </section>
              <PendingBlock
                no="02"
                title="模型与工作流模板"
                text="请先选择作品集中的作品、幕、集或段。"
              />
              <PendingBlock no="03" title="导出检查" text="请先选择作品集中的作品、幕、集或段。" />
              <PendingBlock
                no="04"
                title="导出工作流包"
                odId="wf-export"
                text="请先选择作品集中的作品、幕、集或段。"
              />
            </>
          ) : (
            <div className="wf-export-layout">
              <aside className="wf-export-stepper" aria-label="导出步骤导览">
                {[
                  {
                    no: '01',
                    title: '导出内容',
                    done: true,
                    active: state.templateIds.length === 0,
                  },
                  {
                    no: '02',
                    title: '模型与模板',
                    done: state.templateIds.length > 0,
                    active: state.templateIds.length > 0 && state.check === null,
                  },
                  {
                    no: '03',
                    title: '导出检查',
                    done: Boolean(state.check?.readiness.canExport),
                    active: state.check !== null && !state.completed,
                  },
                  {
                    no: '04',
                    title: '导出工作流包',
                    done: state.completed !== null,
                    active: Boolean(state.check?.readiness.canExport) && state.completed === null,
                  },
                ].map((step) => (
                  <div
                    key={step.no}
                    className={`wf-exp-step ${step.done ? 'is-done' : step.active ? 'is-active' : ''}`}
                  >
                    <span className="wf-exp-step-no">{step.done ? '✓' : step.no}</span>
                    <span>{step.title}</span>
                  </div>
                ))}
              </aside>
              <div className="wf-export-main">
                <ContentBlock open={open} />
                <TemplateBlock open={open} onImport={onImport} />
                <CheckBlock />
                <ExportBlock open={open} />
                <Advanced />
              </div>
            </div>
          )}
          {readOnly && source !== null && (
            <p className="dlg-note" style={{ marginTop: 12 }}>
              {READ_ONLY_TEXT}
            </p>
          )}
          <section className="blk wf-comfy-bridge-card" data-od-id="wf-export-comfy-bridge">
            <div className="blk-h">
              <h2>已有工作流？直接导入到 ComfyUI</h2>
            </div>
            <WorkflowComfyImportStrip onOpenComfyApp={() => navigate('comfyui')} />
          </section>
          {project && nleWorkId && isMovieNleWork && (
            <section className="blk" data-od-id="wf-nle-export">
              <div className="blk-h">
                <h2>专业非编工程导出（FCPXML 1.10 / OTIO）</h2>
              </div>
              <p className="dlg-note" style={{ marginBottom: 10 }}>
                将场记选片室已选定成片（含同拍多机位叠轨、审片穿帮 Marker 与媒体档案）一键导出为
                DaVinci Resolve / Final Cut Pro / Premiere 兼容工程包。
              </p>
              <button
                type="button"
                className="btn btn-secondary"
                data-testid="wf-open-nle-export"
                onClick={() => setShowNleExport(true)}
              >
                导出 NLE 工程
              </button>
            </section>
          )}
          {showNleExport && project && nleWorkId && isMovieNleWork && (
            <NleExportDialog
              projectId={project.projectId}
              workId={nleWorkId}
              workTitle={nleWorkTitle}
              divisionId={nleDivisionId}
              onClose={() => setShowNleExport(false)}
            />
          )}
        </div>
      </div>
    </>
  );
}

// ---- 01 ---------------------------------------------------------------------------------------

function ContentBlock({ open }: Pick<Props, 'open'>): React.ReactElement | null {
  const { state, store, modelName } = useWorkflow();
  const [detail, setDetail] = useState(false);
  const source = state.source;
  if (source === null) return null;
  const labels = sourceLabels(state.context?.catalog ?? null, source.selection, source.workKind);
  const facts = sourceFacts(source, modelName);
  const single = source.selection.mode === 'SEGMENT';
  const total = facts.segments + facts.skipped;
  const strategy = state.strategy;
  const strategyText =
    strategy.kind === 'INHERIT'
      ? '沿用作品集配置'
      : strategy.kind === 'UNIFORM'
        ? `仅本次导出改用 ${modelName(strategy.modelId)}`
        : '按段使用不同模型';
  return (
    <Block
      no="01"
      title="当前导出内容"
      odId="wf-content"
      actions={
        <>
          <button
            type="button"
            className="btn btn-secondary sm"
            data-od-id="wf-change-source"
            disabled={store.busy}
            onClick={() => open('source')}
          >
            更换导出内容
          </button>
          <button
            type="button"
            className="link-btn"
            aria-expanded={detail}
            onClick={() => setDetail(!detail)}
          >
            {detail ? '收起段列表' : '查看段列表'}
          </button>
        </>
      }
    >
      <p className="scope" data-od-id="wf-export-scope">
        《{labels.workTitle}》{labels.divisionTitle} ·{' '}
        {single && source.selection.mode === 'SEGMENT'
          ? `导出段 · ${segmentName(labels.division, source.selection.segmentId)}`
          : `导出${labels.word}`}
      </p>
      <dl className="kv">
        <div>
          <dt>作品</dt>
          <dd>
            《{labels.workTitle}》<small>{source.workKind === 'MOVIE' ? '电影' : '短剧'}</small>
          </dd>
        </div>
        <div>
          <dt>{labels.word}</dt>
          <dd>{labels.divisionTitle}</dd>
        </div>
        <div>
          <dt>作品集段</dt>
          <dd>
            {facts.segments} / {total} 个可导出
            <small>
              {facts.skipped > 0 ? (
                <button type="button" className="link-btn" onClick={() => open('skips')}>
                  {single ? '所选段未完成' : `跳过 ${facts.skipped} 个未完成`}
                </button>
              ) : (
                '全部已完成'
              )}
            </small>
          </dd>
        </div>
        <div>
          <dt>生成单元</dt>
          <dd>
            {facts.units} 个<small>{facts.units > 0 ? `共 ${facts.seconds} 秒` : '—'}</small>
          </dd>
        </div>
        <div>
          <dt>Prompt 版本</dt>
          <dd>
            {facts.promptVersions} 个<small>采纳时锁定，只读</small>
          </dd>
        </div>
        <div>
          <dt>参考素材</dt>
          <dd>
            图片 {facts.images} · 视频 {facts.videos} · 音频 {facts.audios}
            <small>按实际采纳的素材版本统计</small>
          </dd>
        </div>
        <div className="w2">
          <dt>作品集模型配置</dt>
          <dd>
            {facts.models.length > 0 ? facts.models.join('；') : '—'}
            <small>来自已采纳的生成执行包</small>
          </dd>
        </div>
        <div className="w2">
          <dt>本次导出模型</dt>
          <dd>
            {strategyText}
            <small>
              {strategy.kind === 'INHERIT' ? '默认使用采纳时的模型与生成模式' : '只影响本次导出'}
            </small>
          </dd>
        </div>
      </dl>
      {detail && <SegmentTable />}
    </Block>
  );
}

function SegmentTable(): React.ReactElement | null {
  const { state } = useWorkflow();
  const source = state.source;
  if (source === null) return null;
  const labels = sourceLabels(state.context?.catalog ?? null, source.selection, source.workKind);
  return (
    <div className="segtbl">
      <table className="tbl">
        <thead>
          <tr>
            <th>作品集段</th>
            <th style={{ width: 170 }}>生成单元</th>
            <th style={{ width: 120 }}>状态</th>
          </tr>
        </thead>
        <tbody>
          {source.segments.map((segment) => (
            <tr key={segment.id}>
              <td>
                <b style={{ fontWeight: 500 }}>{segmentName(labels.division, segment.id)}</b>
              </td>
              <td>
                {segment.generationCount} 个 ·{' '}
                {segment.units.map((unit) => `${unit.durationSeconds}s`).join(' / ')}
                <small>
                  {segment.models.map((model) => `${model.id} · ${model.mode}`).join('；')}
                </small>
              </td>
              <td>
                <span className="sst">
                  <span className="dot" />
                  已完成
                </span>
              </td>
            </tr>
          ))}
          {source.skipped.map((skipped) => (
            <tr key={skipped.segmentId}>
              <td>
                <b style={{ fontWeight: 500 }}>{segmentName(labels.division, skipped.segmentId)}</b>
              </td>
              <td>
                <span className="muted">—</span>
              </td>
              <td>
                <span className="sst warn">
                  <span className="dot warn" />
                  未完成
                </span>
                <small>{skipped.reason}</small>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="dlg-note" style={{ marginTop: 8 }}>
        作品集段是业务时间线上的段；生成单元是生成规划为该段拆出的实际视频生成单位，一个段可以有多个生成单元。
      </p>
    </div>
  );
}

// ---- 02 ---------------------------------------------------------------------------------------

function TemplateBlock({ open, onImport }: Props): React.ReactElement {
  const { state, store, inspections, modelName, readOnly } = useWorkflow();
  const source = state.source;
  const strategy = state.strategy;
  const available = new Set(state.context?.models.map((model) => model.id) ?? []);
  const sourceModels = new Set(source?.segments.flatMap((s) => s.models.map((m) => m.id)) ?? []);
  const choices = EXPORT_MODELS.filter((model) => !sourceModels.has(model.id));
  const firstUsable = choices.find((model) => available.has(model.id));
  const override = strategy.kind === 'UNIFORM';
  const templates = (state.context?.templates ?? []).filter((template) =>
    state.templateIds.includes(template.id),
  );
  const busy = store.busy;
  return (
    <Block
      no="02"
      title="模型与工作流模板"
      odId="wf-template"
      actions={
        <button type="button" className="link-btn" onClick={() => open('matrix')}>
          适配支持范围
        </button>
      }
    >
      <div className="field" data-od-id="wf-model-strategy">
        <label>导出模型策略</label>
        <div className="rads" role="radiogroup">
          <button
            type="button"
            className="rad"
            role="radio"
            aria-checked={strategy.kind === 'INHERIT'}
            data-mstrat="inherit"
            disabled={busy}
            onClick={() => store.setStrategy({ kind: 'INHERIT' })}
          >
            <span className="rc" />
            沿用作品集配置
            {sourceModels.size > 0 && ` · ${[...sourceModels].map(modelName).join('、')}`}
          </button>
          <button
            type="button"
            className="rad"
            role="radio"
            aria-checked={override}
            data-mstrat="override"
            disabled={busy || firstUsable === undefined}
            title={firstUsable === undefined ? '当前没有其他可选的模型。' : undefined}
            onClick={() => {
              if (firstUsable) store.setStrategy({ kind: 'UNIFORM', modelId: firstUsable.id });
            }}
          >
            <span className="rc" />
            仅本次导出改用其他模型
          </button>
        </div>
        {strategy.kind === 'UNIFORM' && (
          <span className="select-wrap" style={{ maxWidth: 260, marginTop: 8 }}>
            <select
              className="select"
              aria-label="本次导出使用的模型"
              data-mpick
              value={strategy.modelId}
              disabled={busy}
              onChange={(event) =>
                store.setStrategy({ kind: 'UNIFORM', modelId: event.target.value })
              }
            >
              {choices.map((model) => (
                <option key={model.id} value={model.id} disabled={!available.has(model.id)}>
                  {model.label}
                  {available.has(model.id)
                    ? model.id === 'minimax_h3'
                      ? ''
                      : ' · 未通过适配验证'
                    : '（不可用：当前模型库里没有这个模型）'}
                </option>
              ))}
            </select>
          </span>
        )}
        <span className="dlg-note">
          {override
            ? '只影响本次导出，不会修改作品集中的模型配置。不支持的模型不会被强制转换。'
            : '默认使用作品集中该内容采纳时的模型与生成模式。'}
        </span>
      </div>
      {templates.length === 0 ? (
        <div className="tplr" style={{ marginTop: 16 }}>
          <span className="ico">
            <Icon name="workflow" size={22} />
          </span>
          <div className="t">
            <b>尚未选择工作流模板</b>
            <div className="meta">
              <Tag>ComfyUI</Tag>
            </div>
          </div>
          {(state.context?.templates.length ?? 0) > 0 ? (
            <button type="button" className="link-btn" onClick={() => open('template')}>
              选择模板
            </button>
          ) : (
            <button
              type="button"
              className="link-btn"
              disabled={busy || readOnly}
              onClick={onImport}
            >
              导入外部工作流（JSON）
            </button>
          )}
        </div>
      ) : (
        templates.map((template, index) => {
          const entry: InspectionEntry | undefined = inspections[inspectionKey(template)];
          const inspection = entry === 'failed' ? null : entry;
          const audit = entry === 'failed' ? 'unknown' : auditOf(inspection);
          return (
            <div className="tplr" style={{ marginTop: 16 }} key={template.id}>
              <span className="ico">
                <Icon name="workflow" size={22} />
              </span>
              <div className="t">
                <b>{template.name}</b>
                <div className="meta">
                  <Tag>ComfyUI</Tag>
                  {inspection && <Tag>{formatLabel(inspection.format)}</Tag>}
                  <Tag>v{template.version}</Tag>
                  <Tag>我的模板</Tag>
                </div>
              </div>
              <span className="match">
                <span className={`dot${audit === 'ok' ? '' : ' idle'}`} />
                {entry === 'failed' ? '无法读取导出可用性' : AUDIT_TEXT[audit]}
              </span>
              {index === 0 && (
                <button
                  type="button"
                  className="link-btn"
                  style={{ marginLeft: 6 }}
                  disabled={busy}
                  onClick={() => open('template')}
                >
                  更换模板
                </button>
              )}
            </div>
          );
        })
      )}
      <p className="say">
        每个生成单元按其模型与生成模式匹配已审计的模板；没有匹配的模板时，检查会明确阻止导出。
      </p>
      {state.status === 'STALE' && (
        <div className="issue warn-soft" style={{ marginTop: 12 }} data-od-id="wf-recheck-needed">
          <Ci tone="warn" />
          <div className="t">
            <b>模型或模板已更改，之前的检查结果已失效</b>
            <p>需要重新检查后才能导出。</p>
          </div>
          <div className="ia">
            <button
              type="button"
              className="btn btn-outline"
              disabled={busy || state.templateIds.length === 0}
              onClick={() => void store.check()}
            >
              重新检查
            </button>
          </div>
        </div>
      )}
    </Block>
  );
}

// ---- 03 ---------------------------------------------------------------------------------------

function CheckBlock(): React.ReactElement {
  const { state, store, navigate } = useWorkflow();
  const [details, setDetails] = useState(false);
  const check = state.check;
  const busy = store.busy;
  if (state.status === 'CHECKING') {
    return (
      <Block no="03" title="导出检查" odId="wf-check">
        <Skeleton>正在检查来源、模型、模板与素材…</Skeleton>
      </Block>
    );
  }
  if (check === null) {
    const reason = state.templateIds.length === 0 ? '请先选择工作流模板。' : null;
    return (
      <Block no="03" title="导出检查" odId="wf-check">
        <div className="sum">
          <span className="state idle" data-od-id="wf-check-state">
            <Ci tone="idle" />
            尚未检查
          </span>
        </div>
        <p className="say">检查结果只对当前的模型与模板有效。</p>
        <div className="cta-row" style={{ marginTop: 12, paddingTop: 12 }}>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={busy || reason !== null}
            title={reason ?? undefined}
            onClick={() => void store.check()}
          >
            开始检查
          </button>
          {reason !== null && <span className="cta-msg">{reason}</span>}
        </div>
      </Block>
    );
  }
  const summary = summarizeCheck(check);
  const issues = [...check.readiness.issues].sort(
    (a, b) => (a.severity === 'BLOCKING' ? -1 : 1) - (b.severity === 'BLOCKING' ? -1 : 1),
  );
  const labels = state.source
    ? sourceLabels(state.context?.catalog ?? null, state.source.selection, state.source.workKind)
    : null;
  const count = (tone: 'ok' | 'warn' | 'bad', amount: number, text: string): React.ReactElement => (
    <span className={`cnt${amount > 0 ? '' : ' zero'}`}>
      <Ci tone={tone} />
      {amount} {text}
    </span>
  );
  return (
    <Block
      no="03"
      title="导出检查"
      odId="wf-check"
      actions={
        <>
          <button
            type="button"
            className="link-btn"
            disabled={busy}
            onClick={() => void store.check()}
          >
            重新检查
          </button>
          <button
            type="button"
            className="link-btn"
            aria-expanded={details}
            onClick={() => setDetails(!details)}
          >
            {details ? '收起检查详情' : '查看检查详情'}
          </button>
        </>
      }
    >
      <div className="sum">
        {count('ok', summary.passed, '个段通过')}
        {count('warn', summary.warnings, '项提醒')}
        {count('bad', summary.blocking, '项阻断')}
        <span className={`state ${summary.tone}`} data-od-id="wf-check-state">
          {summary.tone === 'ok' ? <span className="dot" /> : <Ci tone={summary.tone} />}
          {summary.label}
        </span>
      </div>
      {issues.length > 0 && (
        <div className="issues">
          {issues.map((issue, index) => {
            const bad = issue.severity === 'BLOCKING';
            const action = issueAction(issue.code, issue.message);
            return (
              <div
                className={`issue ${bad ? 'bad' : 'warn'}`}
                key={`${issue.code}/${index}`}
                data-od-id={`wf-issue-${issue.code}`}
              >
                <span className={`lvl ${bad ? 'bad' : 'warn'}`}>{bad ? '阻断' : '提醒'}</span>
                <div className="t">
                  <b>{issue.message}</b>
                  {issue.segmentId !== undefined && (
                    <p>{segmentName(labels?.division ?? null, issue.segmentId)}</p>
                  )}
                </div>
                {action === 'portfolio' && (
                  <div className="ia">
                    <button
                      type="button"
                      className="btn btn-outline"
                      onClick={() => navigate('portfolio')}
                    >
                      前往作品集重新适配
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
      {details && (
        <div className="chks">
          {check.readiness.includedSegmentIds.map((id) => (
            <div className="r" key={id}>
              <Ci tone="ok" />
              <b>{segmentName(labels?.division ?? null, id)}</b>
              <span className="m">已采纳的生成单元、素材与模板匹配通过</span>
            </div>
          ))}
          {check.readiness.skipped.map((item) => (
            <div className="r" key={item.segmentId}>
              <Ci tone="warn" />
              <b>{segmentName(labels?.division ?? null, item.segmentId)}</b>
              <span className="m">已跳过：{item.reason}</span>
            </div>
          ))}
          {check.readiness.includedSegmentIds.length === 0 &&
            check.readiness.skipped.length === 0 && (
              <div className="r">
                <Ci tone="idle" />
                <b>检查范围</b>
                <span className="m">没有可检查的段</span>
              </div>
            )}
        </div>
      )}
    </Block>
  );
}

// ---- 04 ---------------------------------------------------------------------------------------

function ExportBlock({ open }: Pick<Props, 'open'>): React.ReactElement {
  const { state, store, readOnly, runExport, cancelled } = useWorkflow();
  const check = state.check;
  const packaging = state.status === 'PACKAGING';
  const busy = store.busy;
  const summary = check ? summarizeCheck(check) : null;
  const firstBlocking = check?.readiness.issues.find((issue) => issue.severity === 'BLOCKING');
  const reason = readOnly
    ? READ_ONLY_TEXT
    : check === null
      ? state.status === 'CHECKING'
        ? '正在检查…'
        : '请先完成导出检查。'
      : !check.readiness.canExport
        ? (firstBlocking?.message ?? '导出被阻止，请先处理检查中的问题。')
        : '';
  const completed = state.completed;
  return (
    <Block
      no="04"
      title="导出工作流包"
      odId="wf-export"
      actions={
        <button type="button" className="link-btn" onClick={() => open('tree')}>
          查看包内容
        </button>
      }
    >
      <div className="row-flex" style={{ gap: 10, alignItems: 'flex-start' }}>
        <span className="muted" style={{ fontSize: 13, paddingTop: 2, flex: 'none' }}>
          将导出：
        </span>
        <div className="out">
          {PACKAGE_PARTS.map((part) => (
            <Tag key={part[0]}>{part[0]}</Tag>
          ))}
        </div>
      </div>
      <p className="multi">
        导出为本地<b>文件夹</b>（不是
        ZIP），名称为「工作流-导出编号」；每个生成单元各有一份工作流配置。
      </p>
      <div className="cta-row">
        <button
          type="button"
          className="btn btn-primary big"
          data-od-id="wf-export-cta"
          disabled={reason !== '' || busy}
          onClick={() => void runExport()}
        >
          {packaging ? <span className="spin" /> : <Icon name="download" size={17} />}
          {packaging ? '正在选择保存位置并写入…' : '导出工作流包'}
        </button>
        {packaging ? (
          <button type="button" className="link-btn" onClick={() => store.cancel()}>
            取消操作
          </button>
        ) : reason !== '' ? (
          <span
            className={`cta-msg ${check !== null || readOnly ? 'bad' : ''}`}
            data-od-id="wf-export-reason"
          >
            {reason}
          </span>
        ) : (
          <span className="cta-msg ok" data-od-id="wf-export-reason">
            检查通过，可以导出。
            {summary && summary.warnings > 0 ? `（${summary.warnings} 项提醒）` : ''}
          </span>
        )}
      </div>
      {completed && <ExportResult />}
      {cancelled && completed === null && (
        <div className="result" data-od-id="wf-export-cancelled">
          <Ci tone="idle" />
          <div className="grow">
            <b>已取消选择保存位置</b>
            <span>没有导出任何内容。</span>
          </div>
        </div>
      )}
    </Block>
  );
}

function ExportResult(): React.ReactElement | null {
  const { state, store } = useWorkflow();
  const record = state.completed;
  if (record === null) return null;
  return (
    <div className="result" data-od-id="wf-export-result">
      <Ci tone="ok" />
      <div className="grow">
        <b>工作流包已导出</b>
        <p className="dlg-note" style={{ marginTop: 4 }}>
          {record.generationCount} 个生成单元
          {record.skippedCount > 0
            ? ` · 已跳过 ${record.skippedCount} 个未完成的段（记录在 segments.json）`
            : ''}
          。导出包与项目记录已写入；本地导出完成不代表工作流已在 ComfyUI 中加载或运行。
        </p>
      </div>
      <button
        type="button"
        className="link-btn"
        disabled={store.busy}
        onClick={() => void store.openRecord(record.id, 'FOLDER')}
      >
        打开文件夹
      </button>
      <button
        type="button"
        className="link-btn"
        disabled={store.busy}
        onClick={() => void store.openRecord(record.id, 'MANIFEST')}
      >
        查看清单
      </button>
    </div>
  );
}

// ---- 高级设置 -----------------------------------------------------------------------------------

const PARAMETER_ROWS: readonly (readonly [string, string])[] = [
  ['时长', '按每个生成单元的采纳时长，24fps、17k+5 帧对齐（最多 3600 帧）'],
  ['分辨率', '沿用模板中关联的分辨率选择，不猜测未声明的宽高'],
  ['Seed', '按已保存映射中的 Seed 规则'],
  ['FPS', '24（适配器固定）'],
];

function Advanced(): React.ReactElement {
  const { state, inspections } = useWorkflow();
  const [open, setOpen] = useState(false);
  const selected = (state.context?.templates ?? []).filter((template) =>
    state.templateIds.includes(template.id),
  );
  const loaded = selected.flatMap((template) => {
    const entry: InspectionEntry | undefined = inspections[inspectionKey(template)];
    return entry === undefined || entry === 'failed' ? [] : [{ template, inspection: entry }];
  });
  const dependencies = loaded.flatMap((item) => item.inspection.dependencies);
  return (
    <>
      <button
        type="button"
        className="adv-t"
        aria-expanded={open}
        data-od-id="wf-advanced-toggle"
        onClick={() => setOpen(!open)}
      >
        高级设置
        <span className="chv">
          <Icon name="chevR" size={14} />
        </span>
      </button>
      {open && (
        <div className="adv" data-od-id="wf-advanced">
          <details>
            <summary>
              <span className="chv">
                <Icon name="chevR" size={14} />
              </span>
              生成参数<span className="s">只读</span>
            </summary>
            <div className="in">
              <table className="tbl">
                <tbody>
                  {PARAMETER_ROWS.map((row) => (
                    <tr key={row[0]}>
                      <td style={{ width: 96 }}>
                        <b>{row[0]}</b>
                      </td>
                      <td>{row[1]}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="dlg-note" style={{ marginTop: 8 }}>
                参数来自生成执行包与适配器，导出页不提供改写。
              </p>
            </div>
          </details>
          <details>
            <summary>
              <span className="chv">
                <Icon name="chevR" size={14} />
              </span>
              节点映射摘要<span className="s">已保存的映射</span>
            </summary>
            <div className="in">
              {loaded.length === 0 ? (
                <p className="dlg-note">选择模板后显示它已保存的输入映射。</p>
              ) : (
                loaded.map(({ template, inspection }) => (
                  <div key={template.id}>
                    <p className="dlg-note">{template.name}</p>
                    <table className="tbl">
                      <tbody>
                        {inspection.mappings.map((mapping) => (
                          <tr key={mapping.slotId}>
                            <td style={{ width: 160 }}>
                              <b>{mapping.role}</b>
                            </td>
                            <td className="mono" style={{ fontSize: 12.5 }}>
                              {mapping.slotId}
                              {mapping.parameter !== undefined && ` → ${mapping.parameter}`}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ))
              )}
            </div>
          </details>
          <details>
            <summary>
              <span className="chv">
                <Icon name="chevR" size={14} />
              </span>
              依赖详情<span className="s">安装情况未检测</span>
            </summary>
            <div className="in">
              {dependencies.length === 0 ? (
                <p className="dlg-note">所选模板没有记录到节点或模型依赖。</p>
              ) : (
                <table className="tbl">
                  <thead>
                    <tr>
                      <th>依赖</th>
                      <th>类型</th>
                      <th>安装情况</th>
                    </tr>
                  </thead>
                  <tbody>
                    {dependencies.map((dependency) => (
                      <tr key={`${dependency.kind}/${dependency.name}`}>
                        <td className="mono" style={{ fontSize: 12.5 }}>
                          {dependency.name}
                        </td>
                        <td className="muted">{dependency.kind === 'NODE' ? '节点' : '模型'}</td>
                        <td>
                          <span className="muted">未检测 · 导出包会记录</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              <p className="dlg-note" style={{ marginTop: 8 }}>
                导出不会安装依赖。
              </p>
            </div>
          </details>
        </div>
      )}
    </>
  );
}
