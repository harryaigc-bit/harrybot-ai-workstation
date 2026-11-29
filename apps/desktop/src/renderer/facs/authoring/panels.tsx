/**
 * Presentational panels of the integrated FACS editor (no IPC, no business state). The layout follows the frozen
 * Open Design `workstation.html` FACS Authoring screen: AU selector (left), active AU accordion and expression
 * information (right), phase editor (bottom). Each panel receives values + callbacks; visual values live in
 * authoring.css.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BLINK_MODES,
  EXPRESSION_LATERALITIES,
  EXPRESSION_PHASE_TYPES,
  GAZE_DIRECTIONS,
  JAW_STATES,
  LIPS_STATES,
} from '@hairuibo/ipc-contracts';
import type { ExpressionDraftPerformanceDto } from '@hairuibo/ipc-contracts';
import type { ExpressionMode, ExpressionPhaseType } from '@hairuibo/shared-types';
import type { AuCatalogEntry } from './authoring-api';
import { fromPercent, toPercent } from './draft-model';
import type { AuPatch, DraftAu, DraftPhase, ExpressionDraft, PhasePatch } from './draft-model';
import {
  BLINK_MODE_ZH,
  GAZE_DIRECTION_ZH,
  JAW_STATE_ZH,
  LATERALITY_LABEL_ZH,
  LIPS_STATE_ZH,
  PHASE_NAME_ZH,
} from '../ui-contract/zh-messages';

export type CatalogState =
  | { readonly status: 'loading' }
  | { readonly status: 'unavailable' }
  | { readonly status: 'ready'; readonly entries: readonly AuCatalogEntry[] };

const LATERALITY_LABEL: Readonly<Record<string, string>> = LATERALITY_LABEL_ZH;

/** Option text of an enumeration; a value the table does not know is shown as it is. */
const labelOf = (table: Readonly<Record<string, string>>, value: string): string =>
  table[value] ?? value;

function nameOf(catalog: CatalogState, code: string): string {
  if (catalog.status !== 'ready') return '';
  const entry = catalog.entries.find((candidate) => candidate.code === code);
  return entry?.name ?? entry?.summary ?? '';
}

const REGION_LABEL: Readonly<Record<string, string>> = {
  upper: '上面部',
  lower: '下面部',
  neck: '颈部',
};

/** Rows of a list that fills its container; a container without a size (tests) gets a default. */
function useFitRows(
  rowHeight: number,
  fallback: number,
  min: number,
): [React.RefObject<HTMLDivElement>, number] {
  const ref = useRef<HTMLDivElement>(null);
  const [rows, setRows] = useState(fallback);
  useEffect(() => {
    const element = ref.current;
    if (!element) return undefined;
    const measure = (): void => {
      const height = element.clientHeight;
      setRows(height > 0 ? Math.max(min, Math.floor(height / rowHeight)) : fallback);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, [rowHeight, fallback, min]);
  return [ref, rows];
}

/** The AU as the given phase sees it: the phase's own value when it has one, else the base value. */
const valueIn = (draft: ExpressionDraft, au: DraftAu, phase: ExpressionPhaseType | null): DraftAu =>
  (phase === null
    ? undefined
    : draft.phases
        .find((item) => item.phaseType === phase)
        ?.aus.find((candidate) => candidate.auNumber === au.auNumber)) ?? au;

function Pager({
  page,
  pages,
  onPage,
  label,
  mini,
}: {
  readonly page: number;
  readonly pages: number;
  readonly onPage: (page: number) => void;
  readonly label: string;
  readonly mini?: boolean;
}): React.ReactElement {
  return (
    <div className={`pager${mini === true ? ' mini' : ''}`} role="group" aria-label={label}>
      <button
        type="button"
        aria-label="上一页"
        disabled={page <= 0}
        onClick={() => {
          onPage(page - 1);
        }}
      >
        ‹
      </button>
      <span>
        {page + 1} / {pages}
      </span>
      <button
        type="button"
        aria-label="下一页"
        disabled={page >= pages - 1}
        onClick={() => {
          onPage(page + 1);
        }}
      >
        ›
      </button>
    </div>
  );
}

// ---- left: AU selector ----

export interface AuSelectorProps {
  readonly catalog: CatalogState;
  readonly aus: readonly DraftAu[];
  readonly selected: string | null;
  readonly readOnly: boolean;
  /** Adds or removes (toggle); returns an error message, or null. */
  readonly onToggle: (code: string) => string | null;
  readonly onSelect: (code: string) => void;
  readonly onRemove: (code: string) => void;
}

const CHIP_PAGE = 8;

export function AuSelectorPanel({
  catalog,
  aus,
  selected,
  readOnly,
  onToggle,
  onSelect,
  onRemove,
}: AuSelectorProps): React.ReactElement {
  const [query, setQuery] = useState('');
  const [region, setRegion] = useState('all');
  const [page, setPage] = useState(0);
  const [chipPage, setChipPage] = useState(0);
  const [manual, setManual] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [listRef, rows] = useFitRows(30, 8, 3);
  const active = useMemo(() => new Set(aus.map((au) => au.auNumber)), [aus]);

  const entries = useMemo(() => (catalog.status === 'ready' ? catalog.entries : []), [catalog]);
  const regions = useMemo(
    () => [...new Set(entries.map((entry) => entry.region).filter((r): r is string => !!r))],
    [entries],
  );
  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return entries.filter(
      (entry) =>
        (region === 'all' || entry.region === region) &&
        (needle === '' ||
          entry.code.toLowerCase().includes(needle) ||
          (entry.name ?? '').toLowerCase().includes(needle) ||
          entry.summary.toLowerCase().includes(needle)),
    );
  }, [entries, query, region]);
  const pages = Math.max(1, Math.ceil(visible.length / rows));
  const current = Math.min(page, pages - 1);
  const shown = visible.slice(current * rows, (current + 1) * rows);

  const chipPages = Math.max(1, Math.ceil(aus.length / CHIP_PAGE));
  const chipCurrent = Math.min(chipPage, chipPages - 1);
  const chips = aus.slice(chipCurrent * CHIP_PAGE, (chipCurrent + 1) * CHIP_PAGE);

  const toggle = (code: string): void => {
    setMessage(onToggle(code));
  };

  return (
    <aside
      className="panel pl"
      data-testid="au-browser"
      data-od-id="au-selector"
      aria-label="AU 选择"
    >
      <div className="ph">
        <h3>AU 选择</h3>
      </div>
      {catalog.status === 'loading' && <p className="loading lempty">正在加载 AU 列表…</p>}
      {catalog.status === 'unavailable' && (
        <div className="lzone-fill" data-testid="au-browser-unavailable">
          <p className="lempty" role="alert">
            FACS 知识库当前无法使用：应用内置的知识包缺失或没有通过完整性校验，所以不能浏览 AU
            列表。仍可手动输入 AU 编号（例如 AU12）；如果问题持续，请重新安装应用。
          </p>
          <div className="pickq manual">
            <input
              className="input"
              aria-label="AU 编号"
              placeholder="AU12"
              value={manual}
              onChange={(event) => {
                setManual(event.target.value);
              }}
            />
            <button
              type="button"
              className="btn btn-secondary sm"
              disabled={readOnly}
              onClick={() => {
                toggle(manual.trim());
              }}
            >
              添加
            </button>
          </div>
        </div>
      )}
      {catalog.status === 'ready' && (
        <>
          {regions.length > 0 && (
            <div className="regs" role="group" aria-label="部位">
              <button
                type="button"
                aria-pressed={region === 'all'}
                onClick={() => {
                  setRegion('all');
                  setPage(0);
                }}
              >
                全部
              </button>
              {regions.map((key) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={region === key}
                  onClick={() => {
                    setRegion(key);
                    setPage(0);
                  }}
                >
                  {labelOf(REGION_LABEL, key)}
                </button>
              ))}
            </div>
          )}
          <div className="pickq">
            <input
              className="input"
              type="search"
              aria-label="搜索 AU"
              placeholder="搜索 AU 编号或名称"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setPage(0);
              }}
            />
          </div>
          <div className="lzone" ref={listRef} data-testid="au-browser-list" data-od-id="au-list">
            {shown.map((entry) => {
              const on = active.has(entry.code);
              return (
                <button
                  key={entry.code}
                  type="button"
                  className={`aurow${on ? ' on' : ''}`}
                  data-testid={`add-${entry.code}`}
                  aria-pressed={on}
                  disabled={readOnly}
                  title={entry.summary}
                  onClick={() => {
                    if (entry.mode === 'behavior' || entry.mode === 'annotation') {
                      setMessage(`${entry.code} · ${entry.name}：${entry.note ?? entry.summary}`);
                    } else toggle(entry.code);
                  }}
                >
                  <span className="code">{entry.code}</span>
                  <span className="nmx">{entry.name ?? entry.summary}</span>
                  <span className="tg">
                    {entry.mode === 'neutral'
                      ? '复位'
                      : entry.mode === 'behavior'
                        ? '时序'
                        : entry.mode === 'annotation'
                          ? '说明'
                          : on
                            ? '✓'
                            : ''}
                  </span>
                </button>
              );
            })}
            {visible.length === 0 && <div className="lempty">没有匹配的 AU。</div>}
          </div>
          <Pager page={current} pages={pages} onPage={setPage} label="AU 列表翻页" />
        </>
      )}
      {message !== null && (
        <p className="msg-error" role="alert" data-testid="au-browser-message">
          {message}
        </p>
      )}
      <div className="achips" data-od-id="active-au-chips" aria-label="已激活 AU">
        {chips.map((au) => (
          <span
            key={au.auNumber}
            className={`achip${selected === au.auNumber ? ' sel' : ''}${au.enabled ? '' : ' muted'}`}
            data-testid={`chip-${au.auNumber}`}
          >
            <button
              type="button"
              className="lb"
              aria-label={`在右侧编辑 ${au.auNumber}`}
              onClick={() => {
                onSelect(au.auNumber);
              }}
            >
              {au.auNumber}
            </button>
            <button
              type="button"
              className="rm"
              data-testid={`chip-remove-${au.auNumber}`}
              aria-label={`移除 ${au.auNumber}`}
              disabled={readOnly}
              onClick={() => {
                onRemove(au.auNumber);
              }}
            >
              ×
            </button>
          </span>
        ))}
      </div>
      {chipPages > 1 && (
        <Pager
          mini
          page={chipCurrent}
          pages={chipPages}
          onPage={setChipPage}
          label="已激活 AU 翻页"
        />
      )}
    </aside>
  );
}

// ---- right: Active AU accordion ----

export interface ActiveAuAccordionProps {
  readonly draft: ExpressionDraft;
  readonly catalog: CatalogState;
  readonly selected: string | null;
  readonly readOnly: boolean;
  /** The phase being edited: its own AU values are edited (a dynamic expression with that phase defined). */
  readonly phase: DraftPhase | null;
  readonly onSelect: (code: string | null) => void;
  readonly onToggle: (code: string, enabled: boolean) => void;
  readonly onRemove: (code: string) => void;
  readonly onUpdate: (code: string, patch: AuPatch) => void;
  readonly onUpdatePhaseAu: (code: string, patch: AuPatch) => void;
  readonly onResetPhaseAu: (code: string) => void;
}

const ACC_PAGE = 6;

export function ActiveAuAccordion({
  draft,
  catalog,
  selected,
  readOnly,
  phase,
  onSelect,
  onToggle,
  onRemove,
  onUpdate,
  onUpdatePhaseAu,
  onResetPhaseAu,
}: ActiveAuAccordionProps): React.ReactElement {
  const [page, setPage] = useState(0);
  const aus = draft.aus;
  const pages = Math.max(1, Math.ceil(aus.length / ACC_PAGE));
  // follow the selection to its page
  const selectedIndex = aus.findIndex((au) => au.auNumber === selected);
  useEffect(() => {
    if (selectedIndex >= 0) setPage(Math.floor(selectedIndex / ACC_PAGE));
  }, [selectedIndex]);
  const current = Math.min(page, pages - 1);
  const items = aus.slice(current * ACC_PAGE, (current + 1) * ACC_PAGE);
  const phaseType = phase?.phaseType ?? null;

  if (aus.length === 0)
    return (
      <div className="rnone" data-testid="active-au-stack">
        还没有激活的 AU。
        <br />
        在左侧 AU 选择区点选即可加入。
      </div>
    );

  return (
    <div className="acclist-wrap" data-testid="active-au-stack" aria-label="已添加的 AU">
      <div className="acclist">
        {items.map((au) => {
          const open = selected === au.auNumber;
          const shownAu = valueIn(draft, au, phaseType);
          const override = phase?.aus.some((a) => a.auNumber === au.auNumber) ?? false;
          const edit = (patch: AuPatch): void => {
            if (phase !== null) onUpdatePhaseAu(au.auNumber, patch);
            else onUpdate(au.auNumber, patch);
          };
          return (
            <div
              key={au.auNumber}
              className={`acc${open ? ' open' : ''}${au.enabled ? '' : ' muted'}`}
              data-testid={`active-${au.auNumber}`}
            >
              <button
                type="button"
                className="hd fa-au-select"
                aria-expanded={open}
                onClick={() => {
                  onSelect(open ? null : au.auNumber);
                }}
              >
                <span className="code">{au.auNumber}</span>
                <span className="nm">{nameOf(catalog, au.auNumber)}</span>
                <span className="val">
                  {toPercent(shownAu.intensity)}%
                  {shownAu.laterality !== null
                    ? ` · ${LATERALITY_LABEL[shownAu.laterality] ?? shownAu.laterality}`
                    : ''}
                </span>
                <span className="ch">›</span>
              </button>
              {open && (
                <div className="body">
                  {phaseType !== null && (
                    <p className="fa-muted phase-hint" data-testid="phase-au-hint">
                      正在编辑 {phaseType}
                      {override ? ' 的专用数值' : '：修改后将成为本阶段专用数值'}
                    </p>
                  )}
                  <div className="xr1">
                    <span className="xl1">强度</span>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={1}
                      value={toPercent(shownAu.intensity)}
                      style={{ ['--p' as string]: `${toPercent(shownAu.intensity)}%` }}
                      disabled={readOnly}
                      aria-label="强度"
                      data-testid="intensity-range"
                      onChange={(event) => {
                        edit({ intensity: fromPercent(Number(event.target.value)) });
                      }}
                    />
                    <input
                      className="input"
                      type="number"
                      min={0}
                      max={100}
                      step={1}
                      value={toPercent(shownAu.intensity)}
                      disabled={readOnly}
                      aria-label="强度百分比"
                      data-testid="intensity-number"
                      onChange={(event) => {
                        edit({ intensity: fromPercent(Number(event.target.value)) });
                      }}
                    />
                  </div>
                  <div className="xr1 side">
                    <span className="xl1">侧别</span>
                    <select
                      className="select"
                      value={shownAu.laterality ?? ''}
                      disabled={readOnly}
                      aria-label="侧别"
                      data-testid="laterality-select"
                      onChange={(event) => {
                        const value =
                          EXPRESSION_LATERALITIES.find((item) => item === event.target.value) ??
                          null;
                        edit({ laterality: value });
                      }}
                    >
                      {!['AU36', 'AU46'].includes(au.auNumber) && <option value="">未指定</option>}
                      {EXPRESSION_LATERALITIES.filter(
                        (value) =>
                          !['AU36', 'AU46'].includes(au.auNumber) ||
                          value === 'left' ||
                          value === 'right',
                      ).map((value) => (
                        <option key={value} value={value}>
                          {LATERALITY_LABEL[value]}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="xr2">
                    <label className="fa-inline">
                      <input
                        type="checkbox"
                        checked={au.enabled}
                        disabled={readOnly}
                        aria-label={`启用 ${au.auNumber}`}
                        onChange={(event) => {
                          onToggle(au.auNumber, event.target.checked);
                        }}
                      />
                      启用
                    </label>
                    {phase !== null && override && (
                      <button
                        type="button"
                        className="tlink"
                        data-testid="phase-au-reset"
                        disabled={readOnly}
                        onClick={() => {
                          onResetPhaseAu(au.auNumber);
                        }}
                      >
                        沿用基础值
                      </button>
                    )}
                    <button
                      type="button"
                      className="tlink dg"
                      data-testid={`remove-${au.auNumber}`}
                      disabled={readOnly}
                      onClick={() => {
                        onRemove(au.auNumber);
                      }}
                    >
                      移除 {au.auNumber}
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
      {pages > 1 && <Pager page={current} pages={pages} onPage={setPage} label="已添加 AU 翻页" />}
    </div>
  );
}

// ---- right: expression information ----

export interface InfoPanelProps {
  readonly draft: ExpressionDraft;
  readonly readOnly: boolean;
  readonly identity: string;
  readonly onChange: (
    patch: Partial<
      Pick<
        ExpressionDraft,
        'name' | 'description' | 'category' | 'emotionContext' | 'narrativeContext'
      >
    >,
  ) => void;
  readonly onPerformance: (patch: Partial<ExpressionDraftPerformanceDto>) => void;
  readonly onActingNotes: (value: string) => void;
}

type InfoGroup = 'basic' | 'performance' | 'context';
const INFO_GROUPS: readonly (readonly [InfoGroup, string])[] = [
  ['basic', '基本信息'],
  ['performance', '表演'],
  ['context', '情境与说明'],
];

function percentOrNull(value: string): number | null {
  return value === '' ? null : fromPercent(Number(value));
}

function StateSelect(props: {
  readonly label: string;
  readonly value: string | null;
  readonly options: readonly string[];
  readonly names: Readonly<Record<string, string>>;
  readonly disabled: boolean;
  readonly onChange: (value: string | null) => void;
}): React.ReactElement {
  const known = props.value !== null && props.options.includes(props.value);
  return (
    <div>
      <label className="lbl">{props.label}</label>
      <select
        className="select"
        value={props.value ?? ''}
        disabled={props.disabled}
        aria-label={props.label}
        onChange={(event) => {
          props.onChange(event.target.value === '' ? null : event.target.value);
        }}
      >
        <option value="">未指定</option>
        {props.value !== null && !known && <option value={props.value}>{props.value}</option>}
        {props.options.map((option) => (
          <option key={option} value={option}>
            {labelOf(props.names, option)}
          </option>
        ))}
      </select>
    </div>
  );
}

function IntensityField(props: {
  readonly label: string;
  readonly value: number | null;
  readonly disabled: boolean;
  readonly onChange: (value: number | null) => void;
}): React.ReactElement {
  return (
    <div>
      <label className="lbl">{props.label}（%）</label>
      <input
        className="input"
        type="number"
        min={0}
        max={100}
        step={1}
        value={props.value === null ? '' : toPercent(props.value)}
        disabled={props.disabled}
        aria-label={props.label}
        onChange={(event) => {
          props.onChange(percentOrNull(event.target.value));
        }}
      />
    </div>
  );
}

export function InfoPanel({
  draft,
  readOnly,
  identity,
  onChange,
  onPerformance,
  onActingNotes,
}: InfoPanelProps): React.ReactElement {
  const [group, setGroup] = useState<InfoGroup>('basic');
  const p = draft.performance;
  return (
    <div className="info" data-testid="expression-metadata" aria-label="表情信息">
      <div className="regs" role="group" aria-label="信息分组">
        {INFO_GROUPS.map(([key, label]) => (
          <button
            key={key}
            type="button"
            data-testid={`info-group-${key}`}
            aria-pressed={group === key}
            onClick={() => {
              setGroup(key);
            }}
          >
            {label}
          </button>
        ))}
      </div>
      {group === 'basic' && (
        <div className="fgrid">
          <p className="fa-identity full" data-testid="identity">
            {identity}
          </p>
          <div className="full">
            <label className="lbl">分类</label>
            <input
              className="input"
              type="text"
              value={draft.category}
              disabled={readOnly}
              aria-label="分类"
              onChange={(event) => {
                onChange({ category: event.target.value });
              }}
            />
          </div>
          <div className="full">
            <label className="lbl">描述</label>
            <textarea
              className="textarea"
              rows={4}
              value={draft.description}
              disabled={readOnly}
              aria-label="描述"
              placeholder="这个表情表达什么、用于何处"
              onChange={(event) => {
                onChange({ description: event.target.value });
              }}
            />
          </div>
        </div>
      )}
      {group === 'performance' && (
        <div className="fgrid" data-testid="performance-coordination">
          <p className="full">
            嘴唇与下颌状态可预览；同一 AU 的手动设置或静音优先。强度留空时使用 50%。
            视线支持前方、左右与上下；注视目标、回避视线及自定义方向仅保存描述。
            眨眼方式与频率仅保存为表演描述；颤抖、下颌偏移及自定义状态暂不驱动预览。
          </p>
          <StateSelect
            label="视线方向"
            value={p.gazeDirection}
            options={GAZE_DIRECTIONS}
            names={GAZE_DIRECTION_ZH}
            disabled={readOnly}
            onChange={(value) => {
              onPerformance({ gazeDirection: value });
            }}
          />
          <IntensityField
            label="视线强度"
            value={p.gazeIntensity}
            disabled={readOnly}
            onChange={(value) => {
              onPerformance({ gazeIntensity: value });
            }}
          />
          <StateSelect
            label="眨眼方式"
            value={p.blinkMode}
            options={BLINK_MODES}
            names={BLINK_MODE_ZH}
            disabled={readOnly}
            onChange={(value) => {
              onPerformance({ blinkMode: value });
            }}
          />
          <div>
            <label className="lbl">眨眼频率</label>
            <input
              className="input"
              type="number"
              min={0}
              step={1}
              value={p.blinkRate ?? ''}
              disabled={readOnly}
              aria-label="眨眼频率"
              onChange={(event) => {
                onPerformance({
                  blinkRate: event.target.value === '' ? null : Number(event.target.value),
                });
              }}
            />
          </div>
          <StateSelect
            label="下颌状态"
            value={p.jawState}
            options={JAW_STATES}
            names={JAW_STATE_ZH}
            disabled={readOnly}
            onChange={(value) => {
              onPerformance({ jawState: value });
            }}
          />
          <IntensityField
            label="下颌强度"
            value={p.jawIntensity}
            disabled={readOnly}
            onChange={(value) => {
              onPerformance({ jawIntensity: value });
            }}
          />
          <StateSelect
            label="嘴唇状态"
            value={p.lipsState}
            options={LIPS_STATES}
            names={LIPS_STATE_ZH}
            disabled={readOnly}
            onChange={(value) => {
              onPerformance({ lipsState: value });
            }}
          />
          <IntensityField
            label="嘴唇强度"
            value={p.lipsIntensity}
            disabled={readOnly}
            onChange={(value) => {
              onPerformance({ lipsIntensity: value });
            }}
          />
          <fieldset
            className="full reserved"
            data-persistence="future"
            disabled
            data-testid="reserved-fields"
          >
            <legend>头部 / 不对称（后续提供）</legend>
            <input type="text" disabled placeholder="暂不保存" aria-label="头部姿态" />
            <input type="text" disabled placeholder="暂不保存" aria-label="不对称" />
          </fieldset>
        </div>
      )}
      {group === 'context' && (
        <div className="fgrid">
          <div className="full">
            <label className="lbl">情绪背景</label>
            <input
              className="input"
              type="text"
              value={draft.emotionContext}
              disabled={readOnly}
              aria-label="情绪背景"
              onChange={(event) => {
                onChange({ emotionContext: event.target.value });
              }}
            />
          </div>
          <div className="full">
            <label className="lbl">叙事背景</label>
            <input
              className="input"
              type="text"
              value={draft.narrativeContext}
              disabled={readOnly}
              aria-label="叙事背景"
              onChange={(event) => {
                onChange({ narrativeContext: event.target.value });
              }}
            />
          </div>
          <div className="full">
            <label className="lbl">表演备注</label>
            <textarea
              className="textarea"
              rows={4}
              value={draft.actingNotes}
              disabled={readOnly}
              aria-label="表演备注"
              data-testid="acting-notes"
              placeholder="触发情境、克制程度等"
              onChange={(event) => {
                onActingNotes(event.target.value);
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
}

// ---- bottom: phase editor ----

export interface PhaseStripProps {
  readonly draft: ExpressionDraft;
  readonly selectedPhase: ExpressionPhaseType;
  readonly readOnly: boolean;
  readonly onMode: (mode: ExpressionMode) => void;
  readonly onSelectPhase: (phase: ExpressionPhaseType) => void;
  readonly onAddPhase: (phase: ExpressionPhaseType) => void;
  readonly onRemovePhase: (phase: ExpressionPhaseType) => void;
  readonly onUpdatePhase: (phase: ExpressionPhaseType, patch: PhasePatch) => void;
}

export function PhaseStrip({
  draft,
  selectedPhase,
  readOnly,
  onMode,
  onSelectPhase,
  onAddPhase,
  onRemovePhase,
  onUpdatePhase,
}: PhaseStripProps): React.ReactElement {
  const dynamic = draft.mode === 'DYNAMIC';
  const defined = (type: ExpressionPhaseType): DraftPhase | undefined =>
    draft.phases.find((item) => item.phaseType === type);
  const total = draft.phases.reduce((sum, phase) => sum + (phase.duration ?? 0), 0);
  const selected = defined(selectedPhase);
  return (
    <section
      className="phase"
      data-testid="phase-editor"
      data-od-id="phase-editor"
      aria-label="阶段编辑"
    >
      <div className="hd">
        <h3>阶段编辑</h3>
        <div className="seg" role="group" aria-label="表情类型" data-testid="expression-mode">
          <button
            type="button"
            data-testid="mode-static"
            aria-pressed={!dynamic}
            disabled={readOnly}
            onClick={() => {
              onMode('STATIC');
            }}
          >
            静态
          </button>
          <button
            type="button"
            data-testid="mode-dynamic"
            aria-pressed={dynamic}
            disabled={readOnly}
            onClick={() => {
              onMode('DYNAMIC');
            }}
          >
            动态
          </button>
        </div>
        <div className="tl" aria-hidden="true">
          {EXPRESSION_PHASE_TYPES.map((type) => (
            <i
              key={type}
              className={
                dynamic ? (selectedPhase === type ? 'cur' : '') : type === 'PEAK' ? 'cur' : 'off'
              }
              style={{ flexGrow: Math.max(0.1, defined(type)?.duration ?? 0.1) }}
            />
          ))}
        </div>
        <span className="tot" data-testid="phase-total">
          {dynamic ? `${Math.round(total * 1000)} ms` : '静态 · 仅 PEAK'}
        </span>
        {dynamic && selected !== undefined && (
          <input
            className="input note"
            type="text"
            value={selected.performanceNote ?? ''}
            disabled={readOnly}
            placeholder="阶段备注"
            aria-label="阶段备注"
            data-testid="phase-note"
            onChange={(event) => {
              onUpdatePhase(selectedPhase, {
                performanceNote: event.target.value === '' ? null : event.target.value,
              });
            }}
          />
        )}
      </div>
      <div className="pcards">
        {EXPRESSION_PHASE_TYPES.map((type) => {
          const phase = defined(type);
          const off = !dynamic && type !== 'PEAK';
          const missing = dynamic && phase === undefined;
          const cur = dynamic ? selectedPhase === type : type === 'PEAK';
          return (
            <div
              key={type}
              role="button"
              tabIndex={0}
              className={`pc${cur ? ' cur' : ''}${off ? ' off' : ''}`}
              data-testid={`phase-tab-${type}`}
              data-od-id={`phase-${type}`}
              aria-pressed={cur}
              onClick={() => {
                if (dynamic) onSelectPhase(type);
              }}
              onKeyDown={(event) => {
                if (dynamic && (event.key === 'Enter' || event.key === ' ')) onSelectPhase(type);
              }}
            >
              <div className="t">
                <b>{type}</b>
                <span>{labelOf(PHASE_NAME_ZH, type)}</span>
                {dynamic && phase !== undefined && (
                  <label
                    className="ms"
                    onClick={(event) => {
                      event.stopPropagation();
                    }}
                  >
                    <input
                      type="number"
                      min={0}
                      step={50}
                      value={phase.duration === null ? '' : Math.round(phase.duration * 1000)}
                      disabled={readOnly}
                      aria-label={`${type} 时长（毫秒）`}
                      data-testid={`phase-duration-${type}`}
                      onChange={(event) => {
                        const raw = event.target.value;
                        onUpdatePhase(type, { duration: raw === '' ? null : Number(raw) / 1000 });
                      }}
                    />
                    ms
                  </label>
                )}
              </div>
              <div className="pbars">
                {off ? (
                  <span className="none">静态表情不使用此阶段</span>
                ) : missing ? (
                  <div
                    className="none"
                    onClick={(event) => {
                      event.stopPropagation();
                    }}
                  >
                    <span>这个表情还没有定义 {type}。</span>
                    <button
                      type="button"
                      className="btn btn-secondary sm"
                      data-testid={`phase-add-${type}`}
                      disabled={readOnly}
                      onClick={() => {
                        onAddPhase(type);
                        onSelectPhase(type);
                      }}
                    >
                      添加 {type}
                    </button>
                  </div>
                ) : draft.aus.length === 0 ? (
                  <span className="none">无激活 AU</span>
                ) : (
                  draft.aus.map((au) => {
                    const percent = toPercent(valueIn(draft, au, dynamic ? type : null).intensity);
                    return (
                      <div className="col" key={au.auNumber} title={`${au.auNumber} ${percent}%`}>
                        <i style={{ height: `${Math.max(2, percent)}%` }} />
                      </div>
                    );
                  })
                )}
              </div>
              <div className="pcodes">
                {!off && !missing
                  ? draft.aus.map((au) => (
                      <span key={au.auNumber}>{au.auNumber.replace('AU', '')}</span>
                    ))
                  : null}
                {dynamic && phase !== undefined && (
                  <button
                    type="button"
                    className="tlink dg"
                    data-testid={`phase-remove-${type}`}
                    disabled={readOnly}
                    onClick={(event) => {
                      event.stopPropagation();
                      onRemovePhase(type);
                    }}
                  >
                    移除
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
