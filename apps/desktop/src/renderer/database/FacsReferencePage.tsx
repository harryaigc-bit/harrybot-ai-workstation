/**
 * 表情库 › 2D 资料: the FACS reference of the Global database as the frozen design shows it (workstation.html,
 * "2D 资料：AU 参考资料"): a header with the AU count, a search box, 全部 AU / 按面部分区, and one card per Action
 * Unit — its picture, Chinese name, face-region tag and a short description. A card opens the detail of that unit.
 * The AU facts come from the Global database; the Chinese text is display text from au-reference-zh.ts. The pictures
 * come from the reference library package: the r79 FACS render of the unit (the CF01 head at 100 %) or, for units the
 * runtime cannot drive, the stored example; a unit without any picture is a text card (no placeholder box). The
 * package's other Action Units (the 86 of its FACS table) follow the 31 of the Global database as cards of their own.
 * Read-only here; the FACS data itself is authored with the sealed FACS services. The extension sets stay below.
 */
import { useEffect, useMemo, useState } from 'react';
import type { FACSExtensionSet, FACSUnit } from '@hairuibo/shared-types';
import type { ReferenceEntryDetail, ReferenceEntrySummary } from '@hairuibo/ipc-contracts';
import { Dialog } from '../shell/Dialog';
import { Icon } from '../shell/Icon';
import { useLoaded } from '../writing-desk/tabs/use-loaded';
import { AU_REGIONS, AU_REGION_LABEL, auTextOf } from './au-reference-zh';
import type { AuRegion } from './au-reference-zh';
import { useReferenceLibrary } from './reference/ReferenceLibraryProvider';
import { EntryDialog, MediaViewer, PictureBox } from './reference/ReferenceViews';
import type { ViewerItem } from './reference/ReferenceViews';
import './au-reference.css';

interface Loaded {
  readonly units: readonly FACSUnit[];
  readonly sets: readonly FACSExtensionSet[];
}

/** A row of the package's FACS table (`expressions`): its picture and where its detail lives. */
interface PackageAu {
  readonly id: number;
  readonly code: string;
  readonly name: string;
  readonly entry: ReferenceEntrySummary;
}

/** The package's Action Units (every row of its FACS table), keyed by AU number; empty without the package. */
function usePackageAus(): readonly PackageAu[] {
  const ref = useReferenceLibrary();
  const ready = ref.status?.state === 'ready';
  const [list, setList] = useState<readonly PackageAu[]>([]);
  useEffect(() => {
    if (!ready) {
      setList([]);
      return;
    }
    let current = true;
    window.hairuiboAPI.referenceLibrary
      .LIST({ table: 'expressions', source: 'builtin', pageSize: 100 })
      .then((answer) => {
        if (!current) return;
        setList(
          answer.entries.map((entry) => {
            const [code = '', ...rest] = entry.title.split(' · ');
            return {
              id: entry.id,
              code: code.replace(/^AU\s*/iu, ''),
              name: rest.join(' · '),
              entry,
            };
          }),
        );
      })
      .catch(() => current && setList([]));
    return () => {
      current = false;
    };
  }, [ready]);
  return list;
}

/** One unit as a card shows it. */
interface AuView {
  readonly pkg: PackageAu | null;
  readonly unit: FACSUnit;
  readonly code: string;
  readonly name: string;
  readonly region: AuRegion;
  readonly brief: string;
}

const STORED_REGION: Readonly<Record<string, AuRegion>> = {
  upper: 'brow',
  midface: 'nose',
  lower: 'mouth',
  neck: 'neck',
};

const CJK = /[㐀-鿿]/u;

function viewOf(unit: FACSUnit, packaged: ReadonlyMap<string, PackageAu>): AuView {
  const text = auTextOf(unit.auNumber);
  const stored = unit.facialRegion === null ? undefined : STORED_REGION[unit.facialRegion];
  const code = unit.auNumber.replace(/^AU\s*/iu, '');
  return {
    pkg: packaged.get(code) ?? null,
    unit,
    code,
    // the stored name wins when it is already Chinese; the table only gives English-named units a Chinese name
    name: CJK.test(unit.name) ? unit.name : (text?.name ?? unit.name),
    region: text?.region ?? stored ?? 'brow',
    brief: text?.brief ?? unit.description ?? '',
  };
}

function matches(view: AuView, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (q === '') return true;
  const compact = q.replace(/\s+/gu, '');
  return (
    view.code === q ||
    `au${view.code}`.includes(compact) ||
    view.name.toLowerCase().includes(q) ||
    view.unit.name.toLowerCase().includes(q) ||
    AU_REGION_LABEL[view.region].includes(q)
  );
}

/** The picture of a card: the package's thumbnail. No picture, no box. */
function CardPicture({
  entry,
  alt,
}: {
  readonly entry: ReferenceEntrySummary;
  readonly alt: string;
}): React.ReactElement | null {
  if (entry.image?.kind !== 'local') return null;
  return (
    <span className="refslot has-img">
      <PictureBox image={entry.image} alt={alt} omitEmpty />
    </span>
  );
}

/** The pictures of a unit's detail (the r79 render, the stored example), labelled; none when there are none. */
function usePackagePictures(id: number | null): ViewerItem[] {
  const [detail, setDetail] = useState<ReferenceEntryDetail | null>(null);
  useEffect(() => {
    if (id === null) return;
    let current = true;
    window.hairuiboAPI.referenceLibrary
      .GET({ table: 'expressions', id })
      .then((answer) => current && setDetail(answer))
      .catch(() => current && setDetail(null));
    return () => {
      current = false;
    };
  }, [id]);
  return (detail?.images ?? [])
    .filter((item) => item.image?.kind === 'local')
    .map((item) => ({
      key: item.label,
      label: item.label,
      image: item.image,
      credit: item.credit,
    }));
}

function AuCard({
  view,
  onOpen,
}: {
  readonly view: AuView;
  readonly onOpen: () => void;
}): React.ReactElement {
  return (
    <button
      type="button"
      className="auc"
      data-od-id={`au-card-${view.code}`}
      aria-haspopup="dialog"
      aria-label={`AU${view.code} ${view.name}，查看详细说明`}
      onClick={onOpen}
    >
      {view.pkg !== null && (
        <CardPicture entry={view.pkg.entry} alt={`AU${view.code} ${view.name}`} />
      )}
      <span className="aub">
        <span className="aut">
          <b>{`AU ${view.code}`}</b>
          <span className="badge dim">{AU_REGION_LABEL[view.region]}</span>
        </span>
        <strong>{view.name}</strong>
        <span className="brief">{view.brief}</span>
      </span>
    </button>
  );
}

function Section({
  title,
  text,
}: {
  readonly title: string;
  readonly text: string | null | undefined;
}): React.ReactElement | null {
  if (text === null || text === undefined || text === '') return null;
  return (
    <div className="aus">
      <h5>{title}</h5>
      <p>{text}</p>
    </div>
  );
}

function AuDetail({
  view,
  onClose,
}: {
  readonly view: AuView;
  readonly onClose: () => void;
}): React.ReactElement {
  const text = auTextOf(view.unit.auNumber);
  const { unit } = view;
  const pictures = usePackagePictures(view.pkg?.id ?? null);
  return (
    <Dialog
      title={`AU${view.code} ${view.name}`}
      wide
      bare
      dismissible
      onClose={onClose}
      dataOdId="au-card-expanded"
      boxClass="au2d-detail detail-dialog"
      footer={
        <button type="button" className="btn btn-primary" onClick={onClose}>
          关闭
        </button>
      }
    >
      <div className={`ref-entry${pictures.length > 0 ? ' two' : ''}`}>
        {pictures.length > 0 && (
          <div className="ref-entry-media" data-od-id="au-pictures">
            <MediaViewer kind="slot" items={pictures} />
          </div>
        )}
        <div className="ref-entry-main">
          <div className="auh">
            <span className="code">{`AU ${view.code}`}</span>
            <b>{view.name}</b>
            <span className="badge dim">{AU_REGION_LABEL[view.region]}</span>
          </div>
          <p className="lead">{view.brief}</p>
          <Section title="动作说明" text={text?.motion} />
          <Section title="面部变化描述" text={text?.change} />
          <Section title="Laterality 说明" text={text?.laterality ?? unit.laterality} />
          <Section title="注意事项" text={text?.note} />
          <Section title="主要肌肉" text={text?.muscle ?? unit.muscleGroup} />
          <Section title="英文名称" text={unit.name} />
          <Section title="英文说明" text={unit.description} />
          <Section title="强度定义" text={unit.intensityDefinition} />
          <Section title="组合规则" text={unit.combinationRule} />
          <Section title="冲突 / 不兼容" text={unit.conflictIncompatibility} />
          <Section title="备注" text={unit.notes} />
        </div>
      </div>
    </Dialog>
  );
}

export function FacsReferencePage(): React.ReactElement {
  const { data, error } = useLoaded<Loaded>(async () => {
    const api = window.hairuiboAPI;
    const [units, sets] = await Promise.all([api.listFacsUnits({}), api.listFacsExtensionSets({})]);
    return { units, sets };
  }, 'facs-2d');
  const [query, setQuery] = useState('');
  const [browse, setBrowse] = useState<'all' | 'region'>('all');
  const [open, setOpen] = useState<string | null>(null);

  const reference = useReferenceLibrary();
  const packageAus = usePackageAus();
  const packaged = useMemo(
    () => new Map(packageAus.map((item) => [item.code, item])),
    [packageAus],
  );
  const all = useMemo(
    () => (data?.units ?? []).map((unit) => viewOf(unit, packaged)),
    [data, packaged],
  );
  const shown = useMemo(() => all.filter((view) => matches(view, query)), [all, query]);
  // the package's other Action Units (its FACS table has 86): cards of their own after the 31 of the Global database
  const known = useMemo(() => new Set(all.map((view) => view.code)), [all]);
  const extras = useMemo(
    () =>
      packageAus.filter((item) => {
        const q = query.trim().toLowerCase();
        return (
          !known.has(item.code) &&
          (q === '' ||
            `au${item.code} ${item.name}`.toLowerCase().includes(q.replace(/\s+/gu, '')) ||
            item.name.toLowerCase().includes(q))
        );
      }),
    [packageAus, known, query],
  );
  const total = all.length + packageAus.filter((item) => !known.has(item.code)).length;
  const opened = open === null ? undefined : all.find((view) => view.unit.id === open);
  const extraCard = (item: PackageAu): React.ReactElement => (
    <button
      key={`pkg-${item.id}`}
      type="button"
      className="auc"
      data-od-id={`au-card-${item.code}`}
      aria-haspopup="dialog"
      aria-label={`AU${item.code} ${item.name}，查看详细说明`}
      onClick={() => reference.openEntry('expressions', item.id)}
    >
      <CardPicture entry={item.entry} alt={`AU${item.code} ${item.name}`} />
      <span className="aub">
        <span className="aut">
          <b>{`AU ${item.code}`}</b>
          <span className="badge dim">资料库</span>
        </span>
        <strong>{item.name}</strong>
        <span className="brief">{item.entry.snippet ?? ''}</span>
      </span>
    </button>
  );
  const card = (view: AuView): React.ReactElement => (
    <AuCard key={view.unit.id} view={view} onOpen={() => setOpen(view.unit.id)} />
  );

  return (
    <div className="au2d" data-od-id="facs-2d-page">
      <div className="auhead" data-od-id="au-title-row">
        <h1>AU 资料</h1>
        <span className="auhint">{`${total} 个动作单元`}</span>
        <span className="grow" />
        <div className="search">
          <span>
            <Icon name="search" size={15} />
          </span>
          <input
            className="input"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜索 AU 编号或名称"
            aria-label="搜索 AU"
          />
        </div>
        <div className="seg lg" role="group" aria-label="AU 浏览方式" data-od-id="au-browse">
          {(
            [
              ['all', '全部 AU'],
              ['region', '按面部分区'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              aria-pressed={browse === key}
              onClick={() => setBrowse(key)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      {error !== null && (
        <div className="pstate bad" role="alert">
          <b>无法读取 FACS 资料</b>
          {error}
        </div>
      )}
      {data !== null && all.length === 0 && packageAus.length === 0 && (
        <div className="pending">
          <b>FACS 资料库为空</b>
          <span>数据库里还没有 FACS 动作单元。</span>
        </div>
      )}
      <div data-od-id="au-cards">
        {data !== null && total > 0 && shown.length === 0 && extras.length === 0 && (
          <div className="empty">没有匹配的 AU</div>
        )}
        {browse === 'all' && shown.length + extras.length > 0 && (
          <div className="aug" data-od-id="au-grid-all">
            {shown.map(card)}
            {extras.map(extraCard)}
          </div>
        )}
        {browse === 'region' &&
          AU_REGIONS.map((region) => {
            const list = shown.filter((view) => view.region === region);
            return list.length === 0 ? null : (
              <div key={region}>
                <div className="sec-h" data-od-id={`au-region-${region}`}>
                  <h2>{AU_REGION_LABEL[region]}</h2>
                  <p>{`${list.length} 个 AU`}</p>
                </div>
                <div className="aug">{list.map(card)}</div>
              </div>
            );
          })}
        {browse === 'region' && extras.length > 0 && (
          <div>
            <div className="sec-h" data-od-id="au-region-more">
              <h2>更多动作单元（资料库）</h2>
              <p>{`${extras.length} 个 AU`}</p>
            </div>
            <div className="aug">{extras.map(extraCard)}</div>
          </div>
        )}
      </div>
      <section className="dsec">
        <h3>扩展集</h3>
        <div className="group">
          {data?.sets.length === 0 && <div className="item muted">暂无 FACS 扩展集</div>}
          {data?.sets.map((set) => (
            <div className="item" key={set.id}>
              <span className="t">
                <b>{set.name}</b>
                <small>{set.description ?? '—'}</small>
              </span>
              {set.isDefault === 1 && <span className="tag ok">默认</span>}
              <span className="tag">{set.status}</span>
            </div>
          ))}
        </div>
      </section>
      {opened !== undefined && <AuDetail view={opened} onClose={() => setOpen(null)} />}
      <EntryDialog overlay />
    </div>
  );
}
