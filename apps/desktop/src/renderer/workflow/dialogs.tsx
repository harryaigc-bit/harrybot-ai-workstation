/**
 * Dialogs of the 工作流 in the frozen design's style: 选择导出内容, 更换模板, 适配支持范围, 包内容,
 * 跳过的段, the template import steps (pick a file, analysis result, saved), 模板详情 and 导出详情.
 * Their bodies sit in `.wf-dlg` because the dialog is portalled to <body>, outside the module.
 */
import { useState } from 'react';
import type {
  WorkflowAnalysisView,
  WorkflowRecordView,
  WorkflowSourceView,
  WorkflowTemplateBrief,
  WorkflowTemplateInspection,
} from '@hairuibo/ipc-contracts';
import type {
  MappingDefinition,
  WorkflowBindingRole,
  WorkflowExportSelection,
  WorkflowSourceCatalog,
} from '@hairuibo/workflow-domain';
import { Dialog } from '../shell/Dialog';
import { Icon } from '../shell/Icon';
import { Ci, Tag } from './parts';
import type { InspectionEntry } from './WorkflowProvider';
import {
  AUDIT_TEXT,
  auditOf,
  divisionTitle,
  divisionWord,
  formatLabel,
  kindLabel,
  LOCATION_TEXT,
  PACKAGE_TREE,
  recordTime,
  SUPPORT_MATRIX,
  segmentName,
  sourceLabels,
} from './workflow-view';
import type { CatalogDivision, CatalogWork } from './workflow-view';

function Body({ children }: { readonly children: React.ReactNode }): React.ReactElement {
  return <div className="wf-dlg">{children}</div>;
}

function CloseButton({
  onClose,
  label = '关闭',
}: {
  readonly onClose: () => void;
  readonly label?: string;
}): React.ReactElement {
  return (
    <button type="button" className="btn btn-secondary" onClick={onClose}>
      {label}
    </button>
  );
}

// ---- 选择导出内容 -------------------------------------------------------------------------------

export function SourceDialog({
  catalog,
  projectId,
  initial,
  onConfirm,
  onClose,
}: {
  readonly catalog: WorkflowSourceCatalog;
  readonly projectId: string;
  readonly initial: WorkflowExportSelection | null;
  readonly onConfirm: (selection: WorkflowExportSelection) => void;
  readonly onClose: () => void;
}): React.ReactElement {
  const [workId, setWork] = useState(initial?.workId ?? '');
  const [divisionId, setDivision] = useState(initial?.actOrEpisodeId ?? '');
  const [mode, setMode] = useState<'DIVISION' | 'SEGMENT'>(initial?.mode ?? 'DIVISION');
  const [segmentId, setSegment] = useState(initial?.mode === 'SEGMENT' ? initial.segmentId : '');
  const [showBad, setShowBad] = useState(false);
  const work: CatalogWork | undefined = catalog.works.find((item) => item.id === workId);
  const division: CatalogDivision | undefined = work?.divisions.find(
    (item) => item.id === divisionId,
  );
  const segment = division?.segments.find((item) => item.id === segmentId);
  const word = work ? divisionWord(work.kind) : '集';
  const unfinished = division?.segments.filter((item) => item.readiness === 'UNFINISHED') ?? [];
  const ready = division?.segments.filter((item) => item.readiness === 'CHECK_REQUIRED') ?? [];

  const hint = ((): string => {
    if (catalog.works.length === 0) return '当前项目还没有作品，请先在作品集中创建。';
    if (!work) return '请先选择作品集中的作品、幕、集或段。';
    if (work.divisions.length === 0) return `当前作品暂无${word}`;
    if (!division) return `请选择${word}`;
    if (division.segments.length === 0) return `这一${word}在作品集中还没有段`;
    if (mode === 'SEGMENT') {
      if (!segment) return '请选择段';
      return segment.readiness === 'UNFINISHED' ? '该段未准备好，不能导出' : '';
    }
    return ready.length === 0 ? `本${word}没有可导出的段` : '';
  })();

  const confirm = (): void => {
    if (!work || !division || hint !== '') return;
    onConfirm({
      projectId,
      workId: work.id,
      actOrEpisodeId: division.id,
      ...(mode === 'SEGMENT' ? { mode, segmentId } : { mode }),
    });
  };

  return (
    <Dialog
      title="选择导出内容"
      lead="从作品集中选择需要导出的真实创作内容。"
      wide
      dataOdId="wf-source-dialog"
      onClose={onClose}
      footer={
        <>
          <span className="cta-msg" style={{ marginRight: 'auto' }}>
            {hint}
          </span>
          <CloseButton onClose={onClose} label="取消" />
          <button
            type="button"
            className="btn btn-primary"
            disabled={hint !== ''}
            onClick={confirm}
          >
            确认并读取内容
          </button>
        </>
      }
    >
      <Body>
        {catalog.works.length === 0 ? (
          <div className="issue" style={{ background: 'var(--card)' }}>
            <Ci tone="warn" />
            <div className="t">
              <b>作品集中还没有作品</b>
              <p>先在作品集或写作台中创建作品。</p>
            </div>
          </div>
        ) : (
          <>
            <div className="field">
              <label htmlFor="ds-work">作品</label>
              <span className="select-wrap">
                <select
                  className="select"
                  id="ds-work"
                  value={workId}
                  onChange={(event) => {
                    setWork(event.target.value);
                    setDivision('');
                    setSegment('');
                    setMode('DIVISION');
                    setShowBad(false);
                  }}
                >
                  <option value="">请选择作品</option>
                  {catalog.works.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.title} · {kindLabel(item.kind)}
                    </option>
                  ))}
                </select>
              </span>
            </div>
            {work && (
              <div className="field">
                <label htmlFor="ds-ep">{word}</label>
                {work.divisions.length === 0 ? (
                  <div className="issue" style={{ background: 'var(--card)' }}>
                    <Ci tone="warn" />
                    <div className="t">
                      <b>当前作品暂无{word}，请先在作品集中创建。</b>
                    </div>
                  </div>
                ) : (
                  <span className="select-wrap">
                    <select
                      className="select"
                      id="ds-ep"
                      value={divisionId}
                      onChange={(event) => {
                        setDivision(event.target.value);
                        setSegment('');
                        setShowBad(false);
                      }}
                    >
                      <option value="">请选择{word}</option>
                      {work.divisions.map((item) => (
                        <option key={item.id} value={item.id}>
                          {divisionTitle(work, item)}
                        </option>
                      ))}
                    </select>
                  </span>
                )}
              </div>
            )}
            {work && division && (
              <>
                <div className="field">
                  <label>导出范围</label>
                  <div className="rads" role="radiogroup">
                    {(
                      [
                        ['DIVISION', `导出${word}`],
                        ['SEGMENT', '导出段'],
                      ] as const
                    ).map(([value, text]) => (
                      <button
                        key={value}
                        type="button"
                        className="rad"
                        role="radio"
                        aria-checked={mode === value}
                        data-ds-scope={value}
                        onClick={() => setMode(value)}
                      >
                        <span className="rc" />
                        {text}
                      </button>
                    ))}
                  </div>
                  <span className="dlg-note">
                    只包含「{divisionTitle(work, division)}」内的段，不会带入其他{word}。
                  </span>
                </div>
                {division.segments.length === 0 ? (
                  <div className="issue" style={{ background: 'var(--card)' }}>
                    <Ci tone="bad" />
                    <div className="t">
                      <b>这一{word}还没有段</b>
                      <p>作品集中这一{word}还没有建立时间线段，无法导出。</p>
                    </div>
                  </div>
                ) : mode === 'DIVISION' ? (
                  <div className="epsum" data-od-id="wf-src-episode">
                    <p>
                      <b>
                        本{word}共 {division.segments.length} 个段，可导出 {ready.length} 个，未完成{' '}
                        {unfinished.length} 个。
                      </b>
                    </p>
                    {ready.length > 0 && unfinished.length > 0 && (
                      <p className="dlg-note">导出时会跳过未完成的段，不会为它们生成空白工作流。</p>
                    )}
                    {ready.length === 0 && (
                      <p className="cta-msg bad" style={{ marginTop: 4 }}>
                        没有可导出的段，不能继续。
                      </p>
                    )}
                    {unfinished.length > 0 && (
                      <>
                        <button
                          type="button"
                          className="link-btn"
                          onClick={() => setShowBad(!showBad)}
                        >
                          {showBad ? '收起未完成的段' : '查看未完成的段'}
                        </button>
                        {showBad && (
                          <div className="badl">
                            {unfinished.map((item) => (
                              <div key={item.id}>
                                <b>第 {item.order + 1} 段</b>
                                <span className="muted"> · {item.durationSeconds} 秒</span>
                                <p>尚未采纳完整内容</p>
                              </div>
                            ))}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                ) : (
                  <div className="field">
                    <label>
                      段{' '}
                      <span className="muted" style={{ fontWeight: 400 }}>
                        · 共 {division.segments.length} 个
                      </span>
                    </label>
                    <div className="segl" role="radiogroup" data-od-id="wf-src-segments">
                      {division.segments.map((item) => {
                        const bad = item.readiness === 'UNFINISHED';
                        const on = segmentId === item.id;
                        return (
                          <div key={item.id}>
                            <button
                              type="button"
                              className="sg"
                              role="radio"
                              aria-checked={on}
                              data-ds-seg={item.order}
                              onClick={() => setSegment(item.id)}
                            >
                              <span className="rc" />
                              <span className="t">
                                <b>第 {item.order + 1} 段</b>
                                <span className="muted">{item.durationSeconds} 秒</span>
                              </span>
                              <span className={`sst ${bad ? 'bad' : 'idle'}`}>
                                <span className={`dot ${bad ? 'bad' : 'idle'}`} />
                                {bad ? '未准备好' : '待检查'}
                              </span>
                            </button>
                            {on && bad && (
                              <div className="why">
                                <p>尚未采纳完整内容，无法单独导出。</p>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </>
            )}
          </>
        )}
      </Body>
    </Dialog>
  );
}

// ---- 更换模板 -----------------------------------------------------------------------------------

export function TemplatePickDialog({
  templates,
  selected,
  inspections,
  inspectionKey,
  readOnly,
  onConfirm,
  onImport,
  onClose,
}: {
  readonly templates: readonly WorkflowTemplateBrief[];
  readonly selected: readonly string[];
  readonly inspections: Readonly<Record<string, InspectionEntry>>;
  readonly inspectionKey: (template: WorkflowTemplateBrief) => string;
  readonly readOnly: boolean;
  readonly onConfirm: (ids: string[]) => void;
  readonly onImport: () => void;
  readonly onClose: () => void;
}): React.ReactElement {
  const [chosen, setChosen] = useState<readonly string[]>(selected);
  const rows = templates.map((template) => {
    const entry: InspectionEntry | undefined = inspections[inspectionKey(template)];
    const audit = entry === 'failed' ? ('unknown' as const) : auditOf(entry);
    const reason =
      entry === 'failed' ? '无法读取导出可用性' : audit === 'ok' ? '' : AUDIT_TEXT[audit];
    return { template, inspection: entry === 'failed' ? undefined : entry, reason };
  });
  const usable = rows.filter((row) => row.reason === '').map((row) => row.template.id);
  const toggle = (id: string): void =>
    setChosen(chosen.includes(id) ? chosen.filter((item) => item !== id) : [...chosen, id]);
  const final = chosen.filter((id) => usable.includes(id));
  return (
    <Dialog
      title="更换模板"
      lead="只能选择已审计、可用于导出的模板；每个生成单元按其模型与生成模式匹配其中一个。"
      wide
      dataOdId="wf-template-dialog"
      onClose={onClose}
      footer={
        <>
          <CloseButton onClose={onClose} label="取消" />
          <button
            type="button"
            className="btn btn-primary"
            disabled={final.length === 0}
            onClick={() => onConfirm(final)}
          >
            使用所选模板
          </button>
        </>
      }
    >
      <Body>
        {rows.length === 0 ? (
          <p className="dlg-note">当前项目还没有保存的模板。</p>
        ) : (
          <div className="pick" role="group">
            {rows.map(({ template, inspection, reason }) => (
              <button
                key={template.id}
                type="button"
                className="pk"
                role="checkbox"
                aria-checked={chosen.includes(template.id)}
                disabled={reason !== ''}
                data-tp={template.id}
                onClick={() => toggle(template.id)}
              >
                <span className="t">
                  <b>{template.name}</b>
                  <span className="d">
                    ComfyUI{inspection ? ` · ${formatLabel(inspection.format)}` : ''} · v
                    {template.version} · {reason === '' ? '可用' : reason}
                  </span>
                </span>
              </button>
            ))}
          </div>
        )}
        <button
          type="button"
          className="link-btn"
          style={{ alignSelf: 'flex-start' }}
          disabled={readOnly}
          title={readOnly ? '项目为只读模式，不能保存模板。' : undefined}
          onClick={onImport}
        >
          <Icon name="upload" size={14} /> 导入外部工作流（JSON）
        </button>
      </Body>
    </Dialog>
  );
}

// ---- 适配支持范围 · 包内容 · 跳过的段 -------------------------------------------------------------------

export function MatrixDialog({ onClose }: { readonly onClose: () => void }): React.ReactElement {
  return (
    <Dialog
      title="适配支持范围"
      lead="只有经过适配审计的组合可以导出。“可导出”只指本地工作流包，不代表已在 ComfyUI 中加载或运行（均未测试）。"
      wide
      dataOdId="wf-support-dialog"
      onClose={onClose}
      footer={<CloseButton onClose={onClose} />}
    >
      <Body>
        <div className="mtx-wrap">
          <table className="tbl mtx" data-od-id="wf-support-matrix">
            <thead>
              <tr>
                <th>模型</th>
                <th>生成模式</th>
                <th>目标 / 格式</th>
                <th>本地导出</th>
              </tr>
            </thead>
            <tbody>
              {SUPPORT_MATRIX.map((row) => (
                <tr key={`${row.model}/${row.mode}/${row.target}`}>
                  <td>{row.model}</td>
                  <td className="mono" style={{ fontSize: 12.5 }}>
                    {row.mode}
                  </td>
                  <td>{row.target}</td>
                  <td>
                    {row.ok ? (
                      <span className="st-ok">
                        <Ci tone="ok" />
                        {row.note}
                      </span>
                    ) : (
                      <span className="muted">{row.note}</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="dlg-note">不按模型名称、导入时识别出的格式或模板显示的名称推断支持情况。</p>
      </Body>
    </Dialog>
  );
}

export function TreeDialog({ onClose }: { readonly onClose: () => void }): React.ReactElement {
  return (
    <Dialog
      title="包内容"
      lead="导出的本地目录包的结构。"
      wide
      dataOdId="wf-tree-dialog"
      onClose={onClose}
      footer={<CloseButton onClose={onClose} />}
    >
      <Body>
        <pre className="code">{PACKAGE_TREE}</pre>
        <p className="dlg-note">
          只有路径、没有实际文件内容的素材引用不算完整导出，会在检查时被阻止。
        </p>
      </Body>
    </Dialog>
  );
}

export function SkipsDialog({
  source,
  catalog,
  onClose,
}: {
  readonly source: WorkflowSourceView;
  readonly catalog: WorkflowSourceCatalog | null;
  readonly onClose: () => void;
}): React.ReactElement {
  const labels = sourceLabels(catalog, source.selection, source.workKind);
  const single = source.selection.mode === 'SEGMENT';
  return (
    <Dialog
      title={single ? '所选段未完成' : '跳过的段'}
      lead={`《${labels.workTitle}》${labels.divisionTitle}`}
      dataOdId="wf-skips-dialog"
      onClose={onClose}
      footer={<CloseButton onClose={onClose} />}
    >
      <Body>
        <div className="badl" style={{ margin: 0 }}>
          {source.skipped.map((item) => (
            <div key={item.segmentId}>
              <b>{segmentName(labels.division, item.segmentId)}</b>
              <p>{item.reason}</p>
            </div>
          ))}
        </div>
        <p className="dlg-note">
          {single
            ? `单独导出的段必须已完成。请先在提示词页完成该段，或改为完整导出所在的${labels.word}。`
            : '完整导出时跳过未完成的段，不会为它们生成空白工作流；跳过的段与原因写入包内 segments.json。'}
        </p>
      </Body>
    </Dialog>
  );
}

// ---- 导入外部工作流 -------------------------------------------------------------------------------

export function ImportPickDialog({
  busy,
  error,
  updating,
  onChoose,
  onClose,
}: {
  readonly busy: boolean;
  readonly error: string | null;
  readonly updating: boolean;
  readonly onChoose: () => void;
  readonly onClose: () => void;
}): React.ReactElement {
  return (
    <Dialog
      title="导入外部工作流（JSON）"
      lead={
        updating
          ? '选择新的工作流文件，更新这个模板；原来的模板版本会保留。这里不会把工作流加载到 ComfyUI。'
          : '分析外部 ComfyUI 工作流，并保存为可复用的工作流模板。这里不会把工作流加载到 ComfyUI；要在 ComfyUI 中打开，请使用 ComfyUI 页悬浮球里的“导入到 ComfyUI（JSON）”。'
      }
      wide
      busy={busy}
      dataOdId="wf-import-dialog"
      onClose={onClose}
      footer={<CloseButton onClose={onClose} label="取消" />}
    >
      <Body>
        <div className="drop" data-od-id="wf-import-drop">
          <Icon name="upload" size={24} />
          <b>选择工作流文件</b>
          <button type="button" className="btn btn-primary" disabled={busy} onClick={onChoose}>
            {busy ? '正在读取…' : '选择 JSON 文件'}
          </button>
          <span className="dlg-note">当前支持 .json 格式，文件由系统对话框选择</span>
        </div>
        {error !== null && (
          <div className="issue" style={{ background: 'var(--card)' }} role="alert">
            <Ci tone="bad" />
            <div className="t">
              <b>无法读取工作流文件</b>
              <p>{error}</p>
            </div>
          </div>
        )}
        <p className="row-flex dlg-note" style={{ gap: 6 }}>
          <Icon name="info" size={14} />
          导入文件不会运行工作流。
        </p>
      </Body>
    </Dialog>
  );
}

const TEXT_CHOICES = [
  ['prompt', '最终 Prompt'],
  ['neg', 'Negative Prompt'],
  ['other', '其他文本'],
  ['none', '不使用'],
] as const;
type TextChoice = (typeof TEXT_CHOICES)[number][0];

const PARAMETERS = [
  'width',
  'height',
  'frames',
  'length',
  'fps',
  'seed',
  'steps',
  'cfg',
  'sampler',
  'scheduler',
  'durationSeconds',
];

const IMAGE_SEMANTICS: readonly string[] = [
  'input_image',
  'first_frame',
  'last_frame',
  'reference_image',
];
const VIDEO_SEMANTICS: readonly string[] = ['reference_video', 'source_video'];

export function ImportResultDialog({
  analysis,
  busy,
  error,
  onSave,
  onClose,
}: {
  readonly analysis: WorkflowAnalysisView;
  readonly busy: boolean;
  readonly error: string | null;
  readonly onSave: (choices: MappingDefinition[], name: string) => void;
  readonly onClose: () => void;
}): React.ReactElement {
  const slots = analysis.slots ?? [];
  const dependencies = analysis.dependencies ?? [];
  const [name, setName] = useState((analysis.sourceName ?? '').replace(/\.json$/iu, ''));
  const [text, setText] = useState<Readonly<Record<string, TextChoice>>>({});
  const [parameter, setParameter] = useState<Readonly<Record<string, string>>>({});
  const [mapOpen, setMapOpen] = useState(false);
  const [tech, setTech] = useState<Readonly<Record<string, boolean>>>({});

  const known = slots.filter((slot) => slot.semantic !== 'UNKNOWN');
  const unknown = slots.filter((slot) => slot.semantic === 'UNKNOWN' && !slot.linked);
  const prompt = known.filter((slot) => slot.semantic === 'positive_prompt');
  const negative = known.filter((slot) => slot.semantic === 'negative_prompt');
  const images = known.filter((slot) => IMAGE_SEMANTICS.includes(slot.semantic));
  const videos = known.filter((slot) => VIDEO_SEMANTICS.includes(slot.semantic));
  const audios = known.filter((slot) => slot.semantic === 'reference_audio');
  const parameters = known.filter((slot) => slot.semantic === 'parameter');
  const decided = (slot: (typeof unknown)[number]): boolean =>
    slot.valueType === 'STRING' ? text[slot.id] !== undefined : parameter[slot.id] !== undefined;
  const todo = unknown.filter((slot) => !decided(slot)).length;
  const nothing =
    prompt.length +
      negative.length +
      unknown.length +
      images.length +
      videos.length +
      audios.length ===
    0;
  const trimmed = name.trim();

  const choices = (): MappingDefinition[] =>
    unknown.flatMap((slot): MappingDefinition[] => {
      const evidence = '用户明确选择输入用途';
      if (slot.valueType === 'STRING') {
        const pick = text[slot.id];
        const role: WorkflowBindingRole | null =
          pick === 'prompt' ? 'positive_prompt' : pick === 'neg' ? 'negative_prompt' : null;
        return role ? [{ slotId: slot.id, role, approvedBy: 'USER', evidence }] : [];
      }
      const chosen = parameter[slot.id];
      return chosen !== undefined && chosen !== 'none'
        ? [{ slotId: slot.id, role: 'parameter', parameter: chosen, approvedBy: 'USER', evidence }]
        : [];
    });

  const row = (label: string, list: readonly unknown[]): React.ReactElement => (
    <div className="r">
      {list.length > 0 ? (
        <Ci tone="ok" />
      ) : (
        <span className="ci" style={{ background: 'var(--fill-2)' }} />
      )}
      <b>{label}</b>
      <span className="m">{list.length > 0 ? `${list.length} 个，已识别` : '此工作流没有'}</span>
    </div>
  );
  const hint = nothing
    ? ''
    : todo > 0
      ? `还有 ${todo} 项需要处理`
      : trimmed === ''
        ? '请填写模板名称'
        : '';

  return (
    <Dialog
      title="工作流分析结果"
      lead={`已分析「${analysis.sourceName ?? '外部工作流'}」`}
      wide
      busy={busy}
      dataOdId="wf-import-result"
      onClose={onClose}
      footer={
        nothing ? (
          <CloseButton onClose={onClose} label="取消" />
        ) : (
          <>
            <span className="cta-msg" style={{ marginRight: 'auto' }}>
              {hint}
            </span>
            <button type="button" className="btn btn-secondary" disabled={busy} onClick={onClose}>
              取消
            </button>
            <button
              type="button"
              className="btn btn-primary"
              data-imp-save
              disabled={busy || hint !== ''}
              onClick={() => onSave(choices(), trimmed)}
            >
              保存为我的模板
            </button>
          </>
        )
      }
    >
      <Body>
        {error !== null && (
          <div className="issue bad" role="alert" data-od-id="wf-import-error">
            <Ci tone="bad" />
            <div className="t">
              <b>模板没有保存</b>
              <p>{error}</p>
            </div>
          </div>
        )}
        <div className="chks" style={{ margin: 0 }} data-od-id="wf-import-summary">
          <div className="r">
            <Ci tone={analysis.format === 'COMFYUI_UI' ? 'ok' : 'warn'} />
            <b>文件格式</b>
            <span className="m">
              {analysis.format === 'COMFYUI_UI'
                ? 'ComfyUI 界面格式（UI）'
                : 'ComfyUI 接口格式（API）'}
            </span>
          </div>
          <div className="r">
            <Ci tone="idle" />
            <b>导出可用性</b>
            <span className="m" data-od-id="wf-import-audit">
              保存后在模板详情中显示；是否可导出只取决于适配审计
            </span>
          </div>
          {row('Prompt 输入', prompt)}
          {negative.length > 0 && row('Negative Prompt', negative)}
          {row('图片输入', images)}
          {row('视频输入', videos)}
          {audios.length > 0 && row('音频输入', audios)}
          <div className="r">
            {parameters.length > 0 ? (
              <Ci tone="ok" />
            ) : (
              <span className="ci" style={{ background: 'var(--fill-2)' }} />
            )}
            <b>参数</b>
            <span className="m">
              {parameters.length > 0 ? `${parameters.length} 个，已识别` : '此工作流没有'}
            </span>
          </div>
          {unknown.length > 0 && (
            <div className="r">
              <Ci tone={todo > 0 ? 'warn' : 'ok'} />
              <b>未识别项</b>
              <span className="m">
                {todo > 0 ? `${todo} 项，需要处理` : `${unknown.length} 项，已处理`}
              </span>
            </div>
          )}
        </div>
        {nothing && (
          <div className="issue" style={{ background: 'var(--card)' }}>
            <Ci tone="bad" />
            <div className="t">
              <b>没有找到可以填入内容的输入</b>
              <p>这个工作流里没有 Prompt、图片、视频或音频输入，无法创建可复用的模板。</p>
            </div>
          </div>
        )}
        {!nothing &&
          prompt.length === 0 &&
          unknown.every((slot) => slot.valueType !== 'STRING') && (
            <div className="issue" style={{ background: 'var(--card)' }}>
              <Ci tone="warn" />
              <div className="t">
                <b>未找到 Prompt 输入</b>
                <p>导出时无法自动填入 Prompt。可以继续保存，之后在模板中补充。</p>
              </div>
            </div>
          )}
        {dependencies.length > 0 && (
          <div className="issue" style={{ background: 'var(--card)' }}>
            <Ci tone="warn" />
            <div className="t">
              <b>包含 {dependencies.length} 项外部依赖</b>
              <p>
                已记录为依赖（{[...new Set(dependencies.map((item) => item.name))].join('、')}
                ），导出包会提示在目标 ComfyUI 中确认安装；不会自动安装。
              </p>
            </div>
          </div>
        )}
        {!nothing && unknown.length > 0 && (
          <div data-od-id="wf-import-todo">
            <h4 className="imp-h">需要处理的项目</h4>
            {unknown.map((slot) => (
              <div className="unk" key={slot.id}>
                <div className="row-flex" style={{ gap: 10 }}>
                  <div className="grow">
                    <b>{slot.valueType === 'STRING' ? '未识别文本输入' : '未识别数值输入'}</b>
                    <span className="muted" style={{ display: 'block', fontSize: 12.5 }}>
                      节点：{slot.nodeId} · {slot.inputName}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="link-btn"
                    onClick={() => setTech({ ...tech, [slot.id]: tech[slot.id] !== true })}
                  >
                    {tech[slot.id] === true ? '收起技术详情' : '查看技术详情'}
                  </button>
                </div>
                {tech[slot.id] === true && (
                  <div className="tech">
                    Node #{slot.nodeId} · {slot.inputName} · {slot.valueType}
                    {'\n'}
                    {slot.evidence}
                  </div>
                )}
                <p className="dlg-note" style={{ margin: '8px 0 6px' }}>
                  请选择这个输入应该使用：
                </p>
                {slot.valueType === 'STRING' ? (
                  <div className="seg" role="radiogroup">
                    {TEXT_CHOICES.map(([value, label]) => (
                      <button
                        key={value}
                        type="button"
                        role="radio"
                        aria-pressed={text[slot.id] === value}
                        aria-checked={text[slot.id] === value}
                        data-imp-ch={slot.id}
                        data-v={value}
                        onClick={() => setText({ ...text, [slot.id]: value })}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                ) : (
                  <span className="select-wrap" style={{ maxWidth: 260 }}>
                    <select
                      className="select"
                      aria-label={`参数 ${slot.id}`}
                      value={parameter[slot.id] ?? ''}
                      onChange={(event) =>
                        setParameter({ ...parameter, [slot.id]: event.target.value })
                      }
                    >
                      <option value="" disabled>
                        请选择
                      </option>
                      <option value="none">不使用</option>
                      {PARAMETERS.map((item) => (
                        <option key={item} value={item}>
                          {item}
                        </option>
                      ))}
                    </select>
                  </span>
                )}
              </div>
            ))}
          </div>
        )}
        {!nothing && (
          <>
            <button
              type="button"
              className="link-btn"
              style={{ alignSelf: 'flex-start' }}
              onClick={() => setMapOpen(!mapOpen)}
            >
              {mapOpen ? '收起映射详情' : '查看映射详情'}
            </button>
            {mapOpen && (
              <table className="tbl">
                <thead>
                  <tr>
                    <th>导出时填入</th>
                    <th>工作流中的节点</th>
                  </tr>
                </thead>
                <tbody>
                  {known.map((slot) => (
                    <tr key={slot.id}>
                      <td>{slot.semantic}</td>
                      <td className="mono" style={{ fontSize: 12.5 }}>
                        #{slot.nodeId} · {slot.inputName}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <div className="field">
              <label htmlFor="imp-name">模板名称</label>
              <input
                className="input"
                id="imp-name"
                value={name}
                maxLength={40}
                onChange={(event) => setName(event.target.value)}
              />
              <span className="dlg-note">
                保存到“我的模板”，映射会被复用。能否用于导出只取决于适配审计，与是否保存无关。
              </span>
            </div>
          </>
        )}
        <button
          type="button"
          className="link-btn"
          style={{ alignSelf: 'flex-start' }}
          onClick={() => setTech({ ...tech, file: tech['file'] !== true })}
        >
          {tech['file'] === true ? '收起文件详情' : '查看文件详情'}
        </button>
        {tech['file'] === true && (
          <div className="tech">
            {analysis.sourceName}
            {'\n'}SHA-256：{analysis.hashSha256}
          </div>
        )}
      </Body>
    </Dialog>
  );
}

export function SavedDialog({
  template,
  onUse,
  onView,
  onClose,
}: {
  readonly template: WorkflowTemplateBrief;
  readonly onUse: () => void;
  readonly onView: () => void;
  readonly onClose: () => void;
}): React.ReactElement {
  return (
    <Dialog
      title="模板已保存"
      dataOdId="wf-saved-dialog"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-primary" onClick={onUse}>
            立即使用
          </button>
          <button type="button" className="btn btn-secondary" onClick={onView}>
            查看模板
          </button>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            完成
          </button>
        </>
      }
    >
      <Body>
        <div className="saved">
          <span className="ci ok" style={{ width: 28, height: 28 }}>
            <Icon name="check" size={15} />
          </span>
          <div>
            <b>“{template.name}”</b>
            <span className="dlg-note" style={{ display: 'block' }}>
              已保存到我的模板 · 模式与目标能力在导出检查中验证
            </span>
          </div>
        </div>
      </Body>
    </Dialog>
  );
}

// ---- 模板详情 · 导出详情 --------------------------------------------------------------------------------

export function TemplateDetailDialog({
  inspection,
  onClose,
}: {
  readonly inspection: WorkflowTemplateInspection;
  readonly onClose: () => void;
}): React.ReactElement {
  const audit = auditOf(inspection);
  return (
    <Dialog
      title={inspection.template.name}
      lead="我的模板"
      dataOdId="wf-template-detail"
      onClose={onClose}
      footer={<CloseButton onClose={onClose} />}
    >
      <Body>
        <div className="group">
          <div className="item">
            <span className="t">目标 / 格式</span>
            <b>ComfyUI · {formatLabel(inspection.format)}</b>
          </div>
          <div className="item">
            <span className="t">模板版本</span>
            <b>v{inspection.template.version}</b>
          </div>
          <div className="item">
            <span className="t">文件 SHA256</span>
            <span
              className="mono"
              style={{ fontSize: 11.5, wordBreak: 'break-all', textAlign: 'right' }}
            >
              {inspection.hashSha256}
            </span>
          </div>
          <div className="item">
            <span className="t">导出可用性</span>
            <span className="match">
              <span className={`dot${audit === 'ok' ? '' : ' idle'}`} />
              {AUDIT_TEXT[audit]}
            </span>
          </div>
          <div className="item">
            <span className="t">目标加载</span>
            <span className="muted">未测试</span>
          </div>
          <div className="item">
            <span className="t">输入映射</span>
            <span>{inspection.mappings.length} 项已保存</span>
          </div>
        </div>
        <p className="dlg-note">
          {audit === 'ok'
            ? '与已审计的工作流字节一致。依赖的安装状态未确认。'
            : '保存映射只让模板可以复用，不会让未审计的工作流获得导出能力。'}
        </p>
        <details>
          <summary>高级设置 · 查看技术详情</summary>
          <div className="tech">
            {inspection.mappings
              .map(
                (mapping) =>
                  `${mapping.slotId} → ${mapping.role}${mapping.parameter ? ` ${mapping.parameter}` : ''}`,
              )
              .join('\n')}
            {inspection.dependencies.length > 0 && '\n'}
            {inspection.dependencies
              .map((dependency) => `${dependency.name} · 版本未确认`)
              .join('\n')}
          </div>
        </details>
      </Body>
    </Dialog>
  );
}

export function RecordDialog({
  record,
  catalog,
  busy,
  onOpen,
  onClose,
}: {
  readonly record: WorkflowRecordView;
  readonly catalog: WorkflowSourceCatalog | null;
  readonly busy: boolean;
  readonly onOpen: (action: 'FOLDER' | 'MANIFEST') => void;
  readonly onClose: () => void;
}): React.ReactElement {
  const labels = sourceLabels(catalog, record.selection, record.workKind);
  const available = record.locationState === 'AVAILABLE';
  return (
    <Dialog
      title="导出详情"
      lead={`${recordTime(record.createdAt)} · 《${labels.work ? labels.workTitle : '（作品已不存在）'}》${labels.divisionTitle}`}
      wide
      dataOdId="wf-record-detail"
      onClose={onClose}
      footer={
        <>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={busy || !available}
            onClick={() => onOpen('MANIFEST')}
          >
            查看清单
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={busy || !available}
            onClick={() => onOpen('FOLDER')}
          >
            打开文件夹
          </button>
          <CloseButton onClose={onClose} />
        </>
      }
    >
      <Body>
        <div className="group">
          <div className="item">
            <span className="t">导出编号</span>
            <span className="mono" style={{ fontSize: 12.5 }}>
              {record.id}
            </span>
          </div>
          <div className="item">
            <span className="t">类型</span>
            <b>
              {kindLabel(record.workKind)} ·{' '}
              {record.selection.mode === 'SEGMENT' ? '导出段' : `导出${labels.word}`}
            </b>
          </div>
          <div className="item">
            <span className="t">生成单元</span>
            <b>
              {record.generationCount} 个
              {record.skippedCount > 0 ? `，跳过 ${record.skippedCount} 个未完成的段` : ''}
            </b>
          </div>
          <div className="item">
            <span className="t">状态</span>
            <span>
              {record.status === 'FAILED'
                ? LOCATION_TEXT.FAILED
                : LOCATION_TEXT[record.locationState]}
            </span>
          </div>
          {record.manifestHashSha256 !== null && (
            <div className="item">
              <span className="t">清单 SHA256</span>
              <span
                className="mono"
                style={{ fontSize: 11.5, wordBreak: 'break-all', textAlign: 'right' }}
              >
                {record.manifestHashSha256}
              </span>
            </div>
          )}
          <div className="item">
            <span className="t">ComfyUI 加载与运行</span>
            <span className="muted">未测试</span>
          </div>
        </div>
        {record.locationState === 'MISSING' && (
          <div className="issue bad">
            <Ci tone="bad" />
            <div className="t">
              <b>导出文件夹不存在或已被移动</b>
              <p>记录还在，但原位置找不到这个工作流包。需要时请重新导出。</p>
            </div>
          </div>
        )}
        {record.locationState === 'HISTORICAL_ORIGIN' && (
          <div className="issue">
            <Ci tone="idle" />
            <div className="t">
              <b>来自原项目的历史记录</b>
              <p>这个包的位置属于原项目，请重新选择内容导出。</p>
            </div>
          </div>
        )}
        {record.failureReason !== null && (
          <div className="issue bad">
            <Ci tone="bad" />
            <div className="t">
              <b>导出失败</b>
              <p>{record.failureReason}</p>
            </div>
          </div>
        )}
        {record.issues.length > 0 && (
          <div className="issues">
            {record.issues.map((issue, index) => (
              <div
                className={`issue ${issue.severity === 'BLOCKING' ? 'bad' : 'warn'}`}
                key={`${issue.code}/${index}`}
              >
                <span className={`lvl ${issue.severity === 'BLOCKING' ? 'bad' : 'warn'}`}>
                  {issue.severity === 'BLOCKING' ? '阻断' : '提醒'}
                </span>
                <div className="t">
                  <b>{issue.message}</b>
                </div>
              </div>
            ))}
          </div>
        )}
        <p className="dlg-note">
          <Tag>本地文件包</Tag> 此次记录表示本地文件包写入完成，不表示视频已经生成。
        </p>
      </Body>
    </Dialog>
  );
}
