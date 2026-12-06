/**
 * 数据库 › 作品集: the entries one 作品 owns in the open library, in the standard 数据库 page — heading, quick category
 * pills, search, 新增条目, card grid, pager — plus the entry page, and the dialogs for a new work folder and a new
 * entry. The 作品 is the work the 写作台, 作品集 and 角色库 share; a folder made here with the name of an existing one
 * binds that work (never a duplicate).
 */
import { DraftSave } from '../shell/draft-save';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  LibraryCategoryDto,
  ReferenceCategoryNode,
  WorkEntryDto,
} from '@hairuibo/ipc-contracts';
import { AssetMedia } from '../characters/AssetMedia';
import type { DuplicateChoice, DuplicateQuestion } from '../characters/use-state-assets';
import { dispatchAssistantPrompt } from '../characters/wardrobe-prompts';
import { DuplicateDialog } from '../writing-desk/tabs/AssetsTab';
import { Dialog } from '../shell/Dialog';
import { ConfirmDialog, FormDialog } from '../shell/DialogKit';
import { useFeedback } from '../shell/FeedbackProvider';
import { Icon } from '../shell/Icon';
import { describeIpcError } from '../shell/ipc-error';
import { useDatabase } from './DatabaseProvider';
import { WORLD_MAP_NODE } from './facs-reference';
import { LIBRARY_BY_KEY } from './library-meta';
import { promoteWorkEntryToGlobal } from './promote-work-entry';
import { useReferenceLibrary } from './reference/ReferenceLibraryProvider';
import {
  attachExistingAssetToWorkEntry,
  composeWorkEntryImagePrompt,
  detachWorkEntryImage,
  formatWorkEntryScenes,
  importAndAttachWorkEntryAudio,
  importAndAttachWorkEntryImage,
  isVisualWorkLibrary,
  parseSceneNumberList,
  setWorkEntryCoverImage,
  updateWorkEntryImageState,
  useWorkEntryAudio,
  useWorkEntryImages,
  type WorkEntryImageItem,
} from './work-entry-images';
import { workFieldsOf } from './work-fields';

const PAGE = 48;

const EXTRA_FIELD_LABELS: Readonly<Record<string, string>> = {
  architecture: '建筑与空间特征',
  atmosphere: '时代与光影氛围',
  indoorOutdoor: '内 / 外景',
  keyProps: '核心陈设与道具',
  appearance: '外观与形态描述',
  material: '材质与工艺细节',
  ownerOrLocation: '归属角色 / 所在位置',
  scenes: '出场场次提示',
  storyFunction: '剧情作用与状态变化',
  states: '状态演变说明',
  planStatus: '素材规划状态',
  doorWindowOrientation: '门窗朝向',
  keyLightPosition: '主光位置',
  landmarkProps: '地标与陈设',
  colorAndMaterial: '颜色与材质',
  sceneDbId: '参考库场景编号',
  referenceTitle: '参考词条',
  holderCharacterName: '持有人',
  styleAndEra: '风格与年代',
  scaleProportion: '比例与尺寸',
  physicalState: '物理状态',
  linkedSceneCount: '绑定场次数',
  boundSceneRefs: '绑定场次标识',
  existingAssetId: '复用素材标识',
  geminiAssetKey: '导入设计标识',
  characterId: '关联角色 ID',
  stateId: '关联状态 ID',
  voiceprintAssetId: '声纹图资产 ID',
  audioAssetId: '语音样本资产 ID',
  baseFreqHz: '基频 F0 (Hz)',
  timbreLabel: '音色特征',
  audioSource: '语音来源',
  voiceGender: '声线性别',
  speakerId: '声线编号',
  speakerLabel: '使用声线',
};

/** The category tree of the open library (package + the user's own), as the choices of a work entry. */
function useCategoryChoices(): readonly ReferenceCategoryNode[] {
  const ref = useReferenceLibrary();
  const db = useDatabase();
  return useMemo(
    () => ref.trees.find((tree) => tree.id === db.nav.key)?.categories ?? [],
    [ref.trees, db.nav.key],
  );
}

// ------------------------------------------------------------------ dialogs

/**
 * 新建作品: the same name (trimmed, NFKC, no case) as an existing work binds that work. A new name creates the work
 * the way the other modules do — empty like the 写作台's, or complete (locked category, bound 角色库 collection, 作品集
 * work) when a category is chosen.
 */
export function NewWorkDialog({ onClose }: { readonly onClose: () => void }): React.ReactElement {
  const db = useDatabase();
  const { toast } = useFeedback();
  return (
    <FormDialog
      title="新建作品"
      lead="与写作台、作品集、角色库里的作品同名，就关联同一个作品，不会重复创建。"
      okLabel="新建 / 关联"
      fields={[
        { id: 'title', label: '作品名称', type: 'text', placeholder: '最多 200 个字' },
        {
          id: 'category',
          label: '作品类别（仅新建时生效，选定后不可更改）',
          type: 'select',
          options: [
            { value: '', label: '暂不选择（和写作台新建的作品一样）' },
            { value: 'MOVIE', label: '电影：同时建好角色库合集与作品集作品' },
            { value: 'SHORT_DRAMA', label: '短剧：同时建好角色库合集与作品集作品' },
          ],
        },
      ]}
      check={(values) => ((values['title'] ?? '').trim() === '' ? '请填写作品名称。' : null)}
      onSubmit={async (values) => {
        const category =
          values['category'] === 'MOVIE' || values['category'] === 'SHORT_DRAMA'
            ? values['category']
            : undefined;
        const bound = await db
          .bindWork((values['title'] ?? '').trim(), category)
          .catch((error: unknown) => {
            throw new Error(describeIpcError(error), { cause: error });
          });
        toast(
          bound.created
            ? `已新建作品《${bound.work.title}》，写作台${bound.work.locked ? '、作品集和角色库' : ''}里也有它`
            : `已关联到已有作品《${bound.work.title}》（同名，没有重复创建）`,
        );
        if (db.nav.key !== null)
          db.go({
            key: db.nav.key,
            group: 'project',
            categoryPath: [],
            selected: null,
            workId: bound.work.storyId,
          });
      }}
      onClose={onClose}
    />
  );
}

/** 新增条目 inside a work: a name, the category in the library's tree, and a short description. */
export function NewWorkEntryDialog({
  onClose,
  onCreated,
}: {
  readonly onClose: () => void;
  readonly onCreated: (entry: WorkEntryDto) => void;
}): React.ReactElement | null {
  const db = useDatabase();
  const choices = useCategoryChoices();
  const key = db.nav.key;
  const workId = db.nav.workId ?? null;
  if (key === null || workId === null || db.projectId === null) return null;
  const projectId = db.projectId;
  const second = (values: Readonly<Record<string, string>>): { value: string; label: string }[] => [
    { value: '', label: '（不再细分）' },
    ...(choices.find((node) => node.name === values['first'])?.children ?? []).map((node) => ({
      value: node.name,
      label: node.name,
    })),
  ];
  return (
    <FormDialog
      title="新增条目"
      okLabel="添加"
      fields={[
        { id: 'name', label: '条目名称', type: 'text', placeholder: '最多 100 个字' },
        {
          id: 'first',
          label: '分类',
          type: 'select',
          options: [
            { value: '', label: '（不分类）' },
            ...choices.map((node) => ({ value: node.name, label: node.name })),
          ],
        },
        { id: 'second', label: '子分类', type: 'select', options: second },
        { id: 'description', label: '简介', type: 'textarea' },
      ]}
      check={(values) =>
        (values['name'] ?? '').trim() === ''
          ? '请填写条目名称。'
          : [...(values['name'] ?? '')].length > 100
            ? '条目名称最多 100 个字符。'
            : null
      }
      onSubmit={async (values) => {
        const entry = await window.hairuiboAPI
          .createWorkEntry({
            projectId,
            workId,
            libraryKey: key,
            entry: {
              name: (values['name'] ?? '').trim(),
              categoryPath: [values['first'], values['second']].filter(
                (part): part is string => part !== undefined && part !== '',
              ),
              ...((values['description'] ?? '').trim() !== ''
                ? { description: (values['description'] ?? '').trim() }
                : {}),
            },
          })
          .catch((error: unknown) => {
            throw new Error(describeIpcError(error), { cause: error });
          });
        onCreated(entry);
      }}
      onClose={onClose}
    />
  );
}

// ------------------------------------------------------------------ the page of one work in one library

const VISUAL_SUMMARY_KEYS = [
  'sceneDescription',
  'lightingNote',
  'promptDescription',
  'appearance',
  'definition',
  'material',
  'designNotes',
  'colorScheme',
] as const;

function entryVisualSummary(entry: WorkEntryDto): string | null {
  if (entry.description && entry.description.trim() !== '') return entry.description.trim();
  for (const key of VISUAL_SUMMARY_KEYS) {
    const val = entry.fields[key];
    if (typeof val === 'string' && val.trim() !== '') return val.trim();
  }
  for (const [key, val] of Object.entries(entry.fields)) {
    if (
      key.startsWith('syncedGlobal') ||
      typeof val !== 'string' ||
      val.trim() === ''
    ) {
      continue;
    }
    return val.trim();
  }
  return null;
}

interface PickerAssetOption {
  readonly assetId: string;
  readonly name: string;
  readonly versionId: string | null;
  readonly mimeType: string | null;
}

function ProjectImagePickerDialog({
  projectId,
  title,
  onPick,
  onClose,
}: {
  readonly projectId: string;
  readonly title: string;
  readonly onPick: (assetId: string) => Promise<void>;
  readonly onClose: () => void;
}): React.ReactElement {
  const [options, setOptions] = useState<readonly PickerAssetOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [picking, setPicking] = useState(false);
  const [search, setSearch] = useState('');
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    void (async () => {
      try {
        const listed = await window.hairuiboAPI.listAssets({
          projectId,
          filter: { type: 'IMAGE', lifecycleState: 'ACTIVE' },
          limit: 120,
        });
        const details = await Promise.all(
          listed.assets.map(async (item): Promise<PickerAssetOption | null> => {
            try {
              const full = await window.hairuiboAPI.getAsset({
                projectId,
                assetId: item.assetId,
              });
              if (full.deletedAt !== null) return null;
              return {
                assetId: full.assetId,
                name: full.name,
                versionId: full.currentVersionId,
                mimeType: full.mimeType,
              };
            } catch {
              return {
                assetId: item.assetId,
                name: item.name,
                versionId: null,
                mimeType: 'image/png',
              };
            }
          }),
        );
        if (!alive) return;
        setOptions(details.filter((item): item is PickerAssetOption => item !== null));
        setErr(null);
      } catch (reason: unknown) {
        if (alive) setErr(describeIpcError(reason));
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [projectId]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q === '' ? options : options.filter((opt) => opt.name.toLowerCase().includes(q));
  }, [options, search]);

  return (
    <Dialog
      title={title}
      wide
      busy={picking}
      dataOdId="work-entry-asset-picker"
      onClose={onClose}
      footer={
        <button type="button" className="btn btn-secondary" disabled={picking} onClick={onClose}>
          关闭
        </button>
      }
    >
      <input
        type="search"
        className="input"
        placeholder="搜索项目中的图片素材名称…"
        aria-label="搜索项目中的图片素材"
        value={search}
        onChange={(event) => setSearch(event.target.value)}
      />
      {err && (
        <div className="pstate bad" role="alert" style={{ marginTop: 10 }}>
          {err}
        </div>
      )}
      {loading ? (
        <p className="muted" style={{ marginTop: 12 }}>
          正在读取项目图片素材…
        </p>
      ) : filtered.length === 0 ? (
        <p className="muted" style={{ marginTop: 12 }}>
          {options.length === 0
            ? '当前项目还没有可用的图片素材，可直接点击「上传图」或使用「Codex 生图」。'
            : '没有匹配的图片素材。'}
        </p>
      ) : (
        <div className="wl-asset-picker-grid">
          {filtered.map((opt) => (
            <button
              key={opt.assetId}
              type="button"
              className="wl-asset-picker-item"
              disabled={picking}
              onClick={() => {
                setPicking(true);
                void onPick(opt.assetId)
                  .then(() => onClose())
                  .catch((reason: unknown) => {
                    setErr(describeIpcError(reason));
                    setPicking(false);
                  });
              }}
            >
              <span className="wl-asset-picker-thumb">
                <AssetMedia projectId={projectId} asset={opt} label={opt.name} />
              </span>
              <span className="wl-asset-picker-name" title={opt.name}>
                {opt.name}
              </span>
            </button>
          ))}
        </div>
      )}
    </Dialog>
  );
}

export function WorkLibraryPage(): React.ReactElement {
  const db = useDatabase();
  const { toast } = useFeedback();
  const { work, nav, projectId } = db;
  const library = nav.key === null ? undefined : LIBRARY_BY_KEY.get(nav.key);
  const [category, setCategory] = useState<readonly string[]>([]);
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  const [page, setPage] = useState(0);
  const [creating, setCreating] = useState(false);
  const [pickingFor, setPickingFor] = useState<WorkEntryDto | null>(null);
  const [duplicate, setDuplicate] = useState<{
    readonly question: DuplicateQuestion;
    readonly answer: (choice: DuplicateChoice | null) => void;
  } | null>(null);
  const [list, setList] = useState<{
    entries: readonly WorkEntryDto[];
    total: number;
    categories: readonly { name: string; count: number }[];
    uncategorized: number;
  } | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const workId = nav.workId ?? null;
  const visual = nav.key !== null && isVisualWorkLibrary(nav.key);
  const entryIds = useMemo(
    () => (visual ? (list?.entries.map((item) => item.id) ?? []) : []),
    [visual, list],
  );
  const entryNamesById = useMemo(
    () =>
      visual && list
        ? Object.fromEntries(list.entries.map((item) => [item.id, item.name]))
        : undefined,
    [visual, list],
  );
  const { imagesByEntry } = useWorkEntryImages(projectId, entryIds, entryNamesById);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(query), 250);
    return () => window.clearTimeout(timer);
  }, [query]);
  // another work or library starts over
  useEffect(() => {
    setCategory([]);
    setQuery('');
    setDebounced('');
    setPage(0);
  }, [workId, nav.key]);

  const reload = useCallback(async (): Promise<void> => {
    if (projectId === null || workId === null || nav.key === null) return;
    try {
      const answer = await window.hairuiboAPI.listWorkEntries({
        projectId,
        workId,
        libraryKey: nav.key,
        ...(category.length > 0 ? { categoryPath: [...category] } : {}),
        ...(debounced.trim() !== '' ? { query: debounced.trim() } : {}),
        limit: PAGE,
        offset: page * PAGE,
      });
      setList(answer);
      setMessage(null);
    } catch (error) {
      setMessage(describeIpcError(error));
    }
  }, [projectId, workId, nav.key, category, debounced, page]);
  useEffect(() => {
    void reload();
  }, [reload]);
  useEffect(
    () =>
      window.hairuiboAgent?.onCreativeChanged?.((change) => {
        if (
          change.projectId === projectId &&
          (change.module === 'database' ||
            [
              'saveCreativeWork',
              'importGeminiReply',
              'generateCharacterVoiceprint',
              'generateWorkReference',
              'refineProductionImage',
            ].includes(change.action))
        ) {
          void reload();
        }
      }),
    [projectId, reload],
  );

  if (library === undefined || work === null)
    return (
      <div className="pending">
        <Icon name="folder" size={28} />
        <b>作品不存在</b>
        <span>这个作品已不在当前项目里。从左侧「作品集」选择一个作品，或新建作品。</span>
      </div>
    );
  const pages = list === null ? 0 : Math.max(1, Math.ceil(list.total / PAGE));
  const total = list?.categories.reduce((sum, item) => sum + item.count, 0) ?? 0;
  const all = total + (list?.uncategorized ?? 0);
  const narrowed = category.length > 0 || debounced.trim() !== '';
  const imagedCount = visual
    ? (list?.entries.filter((item) => (imagesByEntry[item.id]?.length ?? 0) > 0).length ?? 0)
    : 0;

  const uploadEntryImage = (targetEntry: WorkEntryDto): void => {
    if (!projectId || db.readOnly) return;
    void importAndAttachWorkEntryImage(
      projectId,
      targetEntry.id,
      (question) =>
        new Promise<DuplicateChoice | null>((resolve) =>
          setDuplicate({ question, answer: resolve }),
        ),
      'COVER',
    )
      .then((res) => {
        if (res.imported) toast(`已为「${targetEntry.name}」绑定参考图`);
      })
      .catch((reason: unknown) => toast(describeIpcError(reason)));
  };

  const askCodexForEntryImage = (targetEntry: WorkEntryDto): void => {
    if (!projectId || db.readOnly) return;
    dispatchAssistantPrompt(
      projectId,
      composeWorkEntryImagePrompt(targetEntry, work.title),
      'codex',
    );
    toast(`已将「${targetEntry.name}」参考图生成任务填入 Codex 对话框`);
  };

  return (
    <div data-od-id="work-library-page">
      <div className="row-flex" style={{ alignItems: 'flex-start', gap: 12 }}>
        <div className="grow">
          <h1 className="h-page" style={{ margin: 0 }}>
            {`《${work.title}》`}
          </h1>
          <p className="lead" style={{ marginTop: 6 }}>
            {`${library.name} › 作品集 › 《${work.title}》`}
          </p>
        </div>
        <button
          type="button"
          className="btn btn-primary"
          data-od-id="work-entry-add"
          disabled={db.readOnly}
          title={db.readOnly ? '当前项目以只读方式打开，不能修改。' : undefined}
          onClick={() => setCreating(true)}
        >
          <Icon name="plus" size={15} />
          新增条目
        </button>
      </div>
      {message !== null && (
        <div className="pstate bad" role="alert">
          {message}
        </div>
      )}
      <div style={{ marginTop: 22 }}>
        {(list?.categories.length ?? 0) > 0 && (
          <div
            className="ref-subpills"
            role="tablist"
            aria-label="子分类"
            data-od-id="work-subpills"
          >
            <button
              type="button"
              role="tab"
              className="chip"
              aria-selected={category.length === 0}
              onClick={() => {
                setCategory([]);
                setPage(0);
              }}
            >
              全部<span className="sub"> {all}</span>
            </button>
            {list?.categories.map((item) => (
              <button
                key={item.name}
                type="button"
                role="tab"
                className="chip"
                data-od-id={`workpill-${item.name}`}
                aria-selected={category[0] === item.name}
                onClick={() => {
                  setCategory([item.name]);
                  setPage(0);
                }}
              >
                {item.name}
                <span className="sub"> {item.count}</span>
              </button>
            ))}
          </div>
        )}
        <div className="ref-toolbar" data-od-id="reference-toolbar">
          <div className="ref-toolbar-main">
            <span className="ref-searchbox">
              <Icon name="search" size={14} />
              <input
                className="input"
                type="search"
                placeholder="搜索本作品的条目"
                aria-label="搜索本作品的条目"
                data-od-id="work-entry-query"
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setPage(0);
                }}
              />
            </span>
            {narrowed && (
              <button
                type="button"
                className="btn btn-ghost sm"
                onClick={() => {
                  setCategory([]);
                  setQuery('');
                  setPage(0);
                }}
              >
                清除筛选
              </button>
            )}
          </div>
        </div>
        {list !== null && (
          <div className="muted ref-count" data-od-id="work-entry-count" aria-live="polite">
            {`共 ${list.total.toLocaleString('zh-CN')} 条`}
            {list.total > 0 && `，第 ${page + 1} / ${pages} 页`}
            {visual && list.entries.length > 0 && ` · 本页已配图 ${imagedCount} / ${list.entries.length}`}
          </div>
        )}
        {list !== null && list.entries.length === 0 && nav.key !== 'SCENE' && (
          <div className="ref-empty" data-od-id="work-entry-empty">
            <Icon name="folder" size={26} />
            <span>
              {narrowed
                ? '没有符合条件的条目。'
                : `《${work.title}》在${library.name}里还没有自己的条目。点右上角的「新增条目」创建。`}
            </span>
          </div>
        )}
        {(nav.key === 'SCENE' || (list?.entries.length ?? 0) > 0) && (
          <div
            className={visual ? 'ref-grid wl-visual-grid' : 'ref-grid'}
            data-od-id="work-entry-grid"
          >
            {nav.key === 'SCENE' && page === 0 && !narrowed && (
              <button
                type="button"
                className="ref-card-btn mine"
                data-od-id="work-map-card"
                onClick={() => db.go({ ...nav, selected: WORLD_MAP_NODE })}
              >
                <span className="t">作品地图 · 3D 空间</span>
                <span className="s">{`《${work.title}》的 3D 作品地图`}</span>
                <span className="tags">
                  <span className="tag solid">作品地图</span>
                </span>
                <span className="x">
                  在 3D 空间里查看这个项目的地图，与下面的场景条目放在一起使用。
                </span>
              </button>
            )}
            {list?.entries.map((entry) => {
              if (!visual) {
                return (
                  <button
                    key={entry.id}
                    type="button"
                    className="ref-card-btn mine"
                    data-od-id={`work-entry-${entry.id}`}
                    data-source="work"
                    onClick={() => db.go({ ...nav, selected: entry.id })}
                  >
                    <span className="t">{entry.name}</span>
                    {entry.categoryPath.length > 0 && (
                      <span className="s">{entry.categoryPath.join(' › ')}</span>
                    )}
                    <span className="tags">
                      <span className="tag solid">作品条目</span>
                    </span>
                    {entry.description !== null && <span className="x">{entry.description}</span>}
                  </button>
                );
              }
              const entryImgs = imagesByEntry[entry.id] ?? [];
              const cover = entryImgs[0] ?? null;
              const summary = entryVisualSummary(entry);
              return (
                <article key={entry.id} className="wl-card">
                  <button
                    type="button"
                    className="wl-card-main ref-card-btn"
                    data-od-id={`work-entry-${entry.id}`}
                    data-source="work"
                    onClick={() => db.go({ ...nav, selected: entry.id })}
                  >
                    <span className={`wl-card-media${nav.key === 'SCENE' ? ' is-scene' : ''}`}>
                      {cover && projectId ? (
                        <>
                          <AssetMedia projectId={projectId} asset={cover} label={entry.name} />
                          {entryImgs.length > 1 && (
                            <span className="wl-media-badge">{entryImgs.length} 个状态</span>
                          )}
                        </>
                      ) : (
                        <span className="wl-card-empty">
                          <Icon name={library.icon} size={22} />
                          <span>待生成参考图</span>
                        </span>
                      )}
                    </span>
                    <span className="wl-card-body">
                      <span className="wl-card-head">
                        <span className="t">{entry.name}</span>
                        <span className={`tag${cover ? ' ok' : ''}`}>
                          {cover
                            ? entryImgs.length > 1
                              ? `${entryImgs.length} 个状态`
                              : '已配图'
                            : '待生图'}
                        </span>
                      </span>
                      {entry.categoryPath.length > 0 && (
                        <span className="s">{entry.categoryPath.join(' › ')}</span>
                      )}
                      {entryImgs.length > 1 && (
                        <span className="wl-card-states">
                          {entryImgs.slice(0, 3).map((img) => (
                            <span key={img.referenceId} className="tag" title={img.displayStateLabel}>
                              {img.displayStateLabel}
                              {img.scenes.length > 0 ? ` · 第${img.scenes.join('、')}场` : ''}
                            </span>
                          ))}
                          {entryImgs.length > 3 && (
                            <span className="tag">+{entryImgs.length - 3}</span>
                          )}
                        </span>
                      )}
                      {summary && <span className="x">{summary}</span>}
                    </span>
                  </button>
                  <div className="wl-card-actions">
                    <button
                      type="button"
                      className="btn btn-secondary sm"
                      data-od-id={`work-entry-upload-${entry.id}`}
                      disabled={db.readOnly}
                      onClick={() => uploadEntryImage(entry)}
                    >
                      上传图
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost sm"
                      data-od-id={`work-entry-pick-${entry.id}`}
                      disabled={db.readOnly}
                      onClick={() => setPickingFor(entry)}
                    >
                      选图
                    </button>
                    <span className="wl-spacer" />
                    <button
                      type="button"
                      className={`btn sm ${cover ? 'btn-secondary' : 'btn-primary'}`}
                      data-od-id={`work-entry-codex-${entry.id}`}
                      disabled={db.readOnly}
                      onClick={() => askCodexForEntryImage(entry)}
                    >
                      {cover ? '重绘' : 'Codex 生图'}
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
        {list !== null && pages > 1 && (
          <div className="row-flex ref-pager" style={{ gap: 8, justifyContent: 'center' }}>
            <button
              type="button"
              className="btn btn-secondary sm"
              disabled={page === 0}
              onClick={() => setPage(page - 1)}
            >
              上一页
            </button>
            <span className="muted">
              {page + 1} / {pages}
            </span>
            <button
              type="button"
              className="btn btn-secondary sm"
              disabled={page + 1 >= pages}
              onClick={() => setPage(page + 1)}
            >
              下一页
            </button>
          </div>
        )}
      </div>
      {creating && (
        <NewWorkEntryDialog
          onClose={() => setCreating(false)}
          onCreated={(entry) => {
            void db.reloadWorks();
            db.go({ ...nav, selected: entry.id });
          }}
        />
      )}
      {pickingFor && projectId !== null && (
        <ProjectImagePickerDialog
          projectId={projectId}
          title={`为「${pickingFor.name}」选择项目图片`}
          onPick={async (assetId) => {
            await attachExistingAssetToWorkEntry(projectId, pickingFor.id, assetId, 'COVER');
            toast(`已为「${pickingFor.name}」绑定主参考图`);
          }}
          onClose={() => setPickingFor(null)}
        />
      )}
      {duplicate && (
        <DuplicateDialog
          question={duplicate.question}
          onAnswer={(choice) => {
            duplicate.answer(choice);
            setDuplicate(null);
          }}
        />
      )}
    </div>
  );
}

// ------------------------------------------------------------------ one entry of a work

function flattenCategoryTree(
  nodes: readonly LibraryCategoryDto[],
  prefix = '',
): { readonly id: string; readonly label: string }[] {
  const out: { id: string; label: string }[] = [];
  for (const node of nodes) {
    const label = prefix ? `${prefix} › ${node.name}` : node.name;
    out.push({ id: node.id, label });
    out.push(...flattenCategoryTree(node.children, label));
  }
  return out;
}

function PromoteToGlobalDialog({
  entry,
  libraryName,
  categories,
  alreadySynced,
  onPromoted,
  onClose,
}: {
  readonly entry: WorkEntryDto;
  readonly libraryName: string;
  readonly categories: readonly LibraryCategoryDto[];
  readonly alreadySynced: boolean;
  readonly onPromoted: (result: {
    readonly globalEntryId: string;
    readonly globalRecordId: string | null;
    readonly updated: boolean;
  }) => Promise<void>;
  readonly onClose: () => void;
}): React.ReactElement {
  const flatCategories = useMemo(() => flattenCategoryTree(categories), [categories]);
  const [categoryId, setCategoryId] = useState<string>('');
  const [mode, setMode] = useState<'create' | 'update'>(alreadySynced ? 'update' : 'create');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = (): void => {
    if (busy) return;
    setBusy(true);
    setError(null);
    void promoteWorkEntryToGlobal({
      entry,
      categoryId: categoryId || null,
      mode,
    })
      .then((result) => onPromoted(result))
      .then(() => onClose())
      .catch((reason: unknown) => {
        setError(describeIpcError(reason));
        setBusy(false);
      });
  };

  return (
    <Dialog
      title={`同步到通用总库 · ${libraryName}`}
      busy={busy}
      dataOdId="promote-work-entry-dialog"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={onClose}>
            取消
          </button>
          <button type="button" className="btn btn-primary" disabled={busy} onClick={submit}>
            {busy ? '同步中…' : mode === 'update' ? '更新总库条目' : '存入通用总库'}
          </button>
        </>
      }
    >
      <div className="stack" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {error && (
          <div className="pstate bad" role="alert">
            {error}
          </div>
        )}
        <p className="lead" style={{ margin: 0 }}>
          把本作品中的「{entry.name}」同步到「{libraryName}」通用总库，后续新建其他作品也可直接复用并参与提示词命中。
        </p>
        {alreadySynced && (
          <div className="field">
            <label htmlFor="promote-mode">同步方式</label>
            <select
              id="promote-mode"
              className="select"
              value={mode}
              onChange={(event) => setMode(event.target.value as 'create' | 'update')}
            >
              <option value="update">更新已同步的总库条目</option>
              <option value="create">另存为新的总库条目</option>
            </select>
          </div>
        )}
        <div className="field">
          <label htmlFor="promote-category">目标总库分类</label>
          <select
            id="promote-category"
            className="select"
            value={categoryId}
            onChange={(event) => setCategoryId(event.target.value)}
          >
            <option value="">（未分类 / 总库根目录）</option>
            {flatCategories.map((cat) => (
              <option key={cat.id} value={cat.id}>
                {cat.label}
              </option>
            ))}
          </select>
        </div>
      </div>
    </Dialog>
  );
}

function WorkEntryImagePreviewDialog({
  projectId,
  entryId,
  entryName,
  images,
  activeAssetId,
  readOnly,
  onSelectAsset,
  onSaved,
  onClose,
}: {
  readonly projectId: string;
  readonly entryId: string;
  readonly entryName: string;
  readonly images: readonly WorkEntryImageItem[];
  readonly activeAssetId: string;
  readonly readOnly: boolean;
  readonly onSelectAsset: (assetId: string) => void;
  readonly onSaved: (assetId: string) => void;
  readonly onClose: () => void;
}): React.ReactElement | null {
  const activeIdx = Math.max(
    0,
    images.findIndex((item) => item.assetId === activeAssetId),
  );
  const current = images[activeIdx] ?? null;

  const initialStage = current
    ? (current.stage ?? (current.displayStateLabel !== '默认主图' ? current.displayStateLabel : ''))
    : '';
  const [stage, setStage] = useState(initialStage);
  const [scenesInput, setScenesInput] = useState(current ? current.scenes.join(', ') : '');
  const [note, setNote] = useState(
    current ? (current.note ?? current.assetDescription ?? '') : '',
  );
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    if (!current) return;
    setStage(current.stage ?? (current.displayStateLabel !== '默认主图' ? current.displayStateLabel : ''));
    setScenesInput(current.scenes.join(', '));
    setNote(current.note ?? current.assetDescription ?? '');
    setSaveError(null);
  }, [current?.referenceId, current?.assetId, current?.rawContext, current?.assetDescription]);

  useEffect(() => {
    if (images.length <= 1) return;
    const onKey = (event: KeyboardEvent): void => {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        const prev = images[(activeIdx - 1 + images.length) % images.length];
        if (prev) onSelectAsset(prev.assetId);
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        const next = images[(activeIdx + 1) % images.length];
        if (next) onSelectAsset(next.assetId);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeIdx, images, onSelectAsset]);

  if (!current) return null;

  const saveState = (): void => {
    if (saving || readOnly) return;
    setSaving(true);
    setSaveError(null);
    const parsedScenes = parseSceneNumberList(scenesInput);
    void updateWorkEntryImageState(projectId, entryId, current, {
      stage,
      scenes: parsedScenes,
      note,
    })
      .then(() => {
        onSaved(current.assetId);
      })
      .catch((reason: unknown) => {
        setSaveError(describeIpcError(reason));
      })
      .finally(() => setSaving(false));
  };

  return (
    <Dialog
      title={`${entryName} · ${current.displayStateLabel}（${activeIdx + 1} / ${images.length}）`}
      wide
      busy={saving}
      boxClass="wl-preview-dialog"
      dataOdId="work-entry-image-preview"
      onClose={onClose}
      footer={
        <>
          {images.length > 1 && (
            <div className="wl-preview-nav-group">
              <button
                type="button"
                className="btn btn-secondary"
                disabled={saving}
                onClick={() => {
                  const prev = images[(activeIdx - 1 + images.length) % images.length];
                  if (prev) onSelectAsset(prev.assetId);
                }}
              >
                上一状态
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={saving}
                onClick={() => {
                  const next = images[(activeIdx + 1) % images.length];
                  if (next) onSelectAsset(next.assetId);
                }}
              >
                下一状态
              </button>
            </div>
          )}
          <span className="wl-spacer" />
          <button type="button" className="btn btn-secondary" disabled={saving} onClick={onClose}>
            关闭
          </button>
          <button
            type="button"
            className="btn btn-primary"
            data-od-id="wl-state-save"
            disabled={readOnly || saving}
            onClick={saveState}
          >
            {saving ? '保存中…' : '保存状态信息'}
          </button>
        </>
      }
    >
      <div className="wl-preview-layout">
        <div className="wl-preview-stage">
          <AssetMedia projectId={projectId} asset={current} label={current.displayStateLabel} />
        </div>
        <div className="wl-preview-meta">
          <div className="wl-preview-pills">
            {current.role === 'COVER' ? <span className="tag ok">主图</span> : <span className="tag">状态参考</span>}
            {current.scenes.length > 0 && (
              <span className="tag">{formatWorkEntryScenes(current.scenes)}</span>
            )}
            <span className="muted" style={{ fontSize: 12 }}>
              原图名：{current.name}
            </span>
          </div>
          {saveError && (
            <div className="pstate bad" role="alert">
              {saveError}
            </div>
          )}
          <div className="field">
            <label htmlFor="wl-state-stage">状态名称</label>
            <input
              id="wl-state-stage"
              className="input"
              readOnly={readOnly}
              placeholder="例如：除夕夜·红灯笼壁画 / 六月梅雨初晴"
              value={stage}
              onChange={(event) => setStage(event.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="wl-state-scenes">适用场次编号（逗号或顿号分隔，作品集自动按场次选用）</label>
            <input
              id="wl-state-scenes"
              className="input"
              readOnly={readOnly}
              placeholder="例如：21, 22, 23"
              value={scenesInput}
              onChange={(event) => setScenesInput(event.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="wl-state-note">状态专属说明（区分天气、陈设、时间或破损变化）</label>
            <textarea
              id="wl-state-note"
              className="textarea"
              rows={4}
              readOnly={readOnly}
              placeholder="写清该状态区别于其他状态的光影、天气、磨损或道具变化…"
              value={note}
              onChange={(event) => setNote(event.target.value)}
            />
          </div>
        </div>
      </div>
    </Dialog>
  );
}

export function WorkEntryPage(): React.ReactElement {
  const db = useDatabase();
  const { toast } = useFeedback();
  const { nav, projectId } = db;
  const choices = useCategoryChoices();
  const entryId = nav.selected;
  const library = nav.key === null ? undefined : LIBRARY_BY_KEY.get(nav.key);
  const [entry, setEntry] = useState<WorkEntryDto | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [fields, setFields] = useState<Readonly<Record<string, string>>>({});
  const [path, setPath] = useState<readonly string[]>([]);
  const [status, setStatus] = useState<'saved' | 'saving' | 'error'>('saved');
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [promoting, setPromoting] = useState(false);
  const [pickingAsset, setPickingAsset] = useState(false);
  const [previewAssetId, setPreviewAssetId] = useState<string | null>(null);
  const [duplicate, setDuplicate] = useState<{
    readonly question: DuplicateQuestion;
    readonly answer: (choice: DuplicateChoice | null) => void;
  } | null>(null);
  const loaded = useRef<string | null>(null);
  const visual = library !== undefined && isVisualWorkLibrary(library.key);
  const isSound = library?.key === 'SOUND';
  const [voiceBusy, setVoiceBusy] = useState(false);
  const entryNamesMap = useMemo(
    () => (entryId && entry?.name ? { [entryId]: entry.name } : undefined),
    [entryId, entry?.name],
  );
  const { imagesByEntry, reload: reloadEntryImages } = useWorkEntryImages(
    projectId,
    visual && entryId ? [entryId] : [],
    entryNamesMap,
  );
  const { audioItems: entryAudio, reload: reloadEntryAudio } = useWorkEntryAudio(
    projectId,
    isSound && entryId ? entryId : null,
  );
  const entryImages = entryId ? (imagesByEntry[entryId] ?? []) : [];

  useEffect(() => {
    if (projectId === null || entryId === null) return;
    let current = true;
    setEntry(null);
    setPreviewAssetId(null);
    loaded.current = null;
    window.hairuiboAPI
      .getWorkEntry({ projectId, entryId })
      .then((answer) => {
        if (!current) return;
        setEntry(answer);
        setName(answer.name);
        setDescription(answer.description ?? '');
        setFields(answer.fields);
        setPath(answer.categoryPath);
        loaded.current = answer.id;
        setStatus('saved');
        setError(null);
      })
      .catch((reason: unknown) => current && setError(describeIpcError(reason)));
    const offAssets = window.hairuiboAgent?.onAssetsChanged?.(() => {
      if (visual) reloadEntryImages();
      if (isSound) reloadEntryAudio();
    });
    const offCreative = window.hairuiboAgent?.onCreativeChanged?.((change) => {
      if (
        change.projectId === projectId &&
        [
          'saveCreativeWork',
          'importGeminiReply',
          'generateCharacterVoiceprint',
          'generateWorkReference',
          'refineProductionImage',
        ].includes(change.action)
      ) {
        if (visual) reloadEntryImages();
        if (isSound) reloadEntryAudio();
        if (confirmed.current === null || latest.current === confirmed.current) {
          void window.hairuiboAPI.getWorkEntry({ projectId, entryId }).then((answer) => {
            if (!current) return;
            confirmed.current = JSON.stringify([answer.name, answer.description ?? '', answer.fields, answer.categoryPath]);
            latest.current = confirmed.current;
            setEntry(answer);
            setName(answer.name);
            setDescription(answer.description ?? '');
            setFields(answer.fields);
            setPath(answer.categoryPath);
            setStatus('saved');
            setError(null);
          }).catch(() => undefined);
        }
      }
    });
    return () => {
      current = false;
      offAssets?.();
      offCreative?.();
    };
  }, [projectId, entryId, visual, isSound, reloadEntryImages, reloadEntryAudio]);

  const queue = useMemo(() => new DraftSave(), []);
  useEffect(() => queue.mount(), [queue]);
  useEffect(() => db.registerNavigationGuard(queue.tryFlush), [db.registerNavigationGuard, queue]);
  const snapshot = JSON.stringify([name, description, fields, path]);
  const confirmed = useRef<string | null>(null);
  const latest = useRef(snapshot);
  latest.current = snapshot;
  useEffect(() => {
    if (!entry || !projectId || loaded.current !== entry.id) return;
    confirmed.current ??= JSON.stringify([entry.name, entry.description ?? '', entry.fields, entry.categoryPath]);
    if (snapshot === confirmed.current && status === 'saved') return;
    setStatus('saving');
    queue.queue(async () => {
      try {
        if (!name.trim()) throw new Error('名称不能为空。');
        const answer = await window.hairuiboAPI.updateWorkEntry({
          projectId,
          entryId: entry.id,
          entry: { name: name.trim(), categoryPath: [...path], description: description.trim() || null, fields },
        });
        confirmed.current = snapshot;
        if (latest.current === snapshot) {
          setEntry(answer);
          setStatus('saved');
          setError(null);
        }
        void db.reloadWorks();
      } catch (reason) {
        setStatus('error');
        setError(describeIpcError(reason));
        throw reason;
      }
    }, 700);
  }, [snapshot, entry?.id, projectId, queue]);

  const remove = useCallback(async (): Promise<void> => {
    if (projectId === null || entryId === null) return;
    queue.reset();
    await window.hairuiboAPI.deleteWorkEntry({ projectId, entryId }).catch((reason: unknown) => {
      throw new Error(describeIpcError(reason), { cause: reason });
    });
    toast('已删除条目');
    db.go({ ...nav, selected: null }, true);
  }, [projectId, entryId, db, nav, toast, queue]);

  if (library === undefined) return <p className="lead">正在读取条目……</p>;
  if (entry === null)
    return error !== null ? (
      <div className="pstate bad" role="alert">
        <b>无法读取条目</b>
        {error}
      </div>
    ) : (
      <p className="lead">正在读取条目……</p>
    );
  const first = choices.find((node) => node.name === path[0]);
  const syncedGlobalEntryId = fields['syncedGlobalEntryId']?.trim() || null;
  const draftEntry: WorkEntryDto = {
    ...entry,
    name: name.trim() || entry.name,
    categoryPath: [...path],
    description: description.trim() === '' ? null : description.trim(),
    fields,
  };
  return (
    <div data-od-id="work-entry-editor">
      <div className="row-flex" style={{ alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
        <div className="grow">
          <h1 className="h-page" style={{ margin: 0 }}>
            {entry.name}
          </h1>
          <div className="row-flex" style={{ gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
            <span className="tag solid">作品条目</span>
            {db.work !== null && <span className="tag">{`《${db.work.title}》`}</span>}
            {entry.categoryPath.length > 0 && (
              <span className="tag">{entry.categoryPath.join(' › ')}</span>
            )}
            {syncedGlobalEntryId && (
              <button
                type="button"
                className="tag ok"
                data-od-id="work-entry-global-link"
                style={{ cursor: 'pointer', border: '1px solid var(--hairline)' }}
                onClick={() =>
                  db.go({
                    key: library.key,
                    group: 'global',
                    categoryPath: [],
                    selected: syncedGlobalEntryId,
                    workId: null,
                  })
                }
              >
                已同步到通用总库 · 前往查看
              </button>
            )}
          </div>
        </div>
        <span className="muted" data-od-id="work-entry-status">
          {status === 'saving' ? '保存中…' : status === 'error' ? '未保存' : '已保存'}
        </span>
        <button
          type="button"
          className="btn btn-secondary"
          data-od-id="work-entry-promote"
          disabled={db.readOnly || name.trim() === ''}
          onClick={() => setPromoting(true)}
        >
          <Icon name="sync" size={15} />
          {syncedGlobalEntryId ? '更新 / 再同步总库' : '同步到通用总库'}
        </button>
        <button
          type="button"
          className="btn btn-secondary"
          data-act="delete"
          disabled={db.readOnly}
          onClick={() => setConfirming(true)}
        >
          <Icon name="trash" size={15} />
          删除
        </button>
      </div>
      {error !== null && (
        <div className="pstate bad" role="alert" style={{ marginTop: 12 }}>
          {error}
        </div>
      )}
      {visual && projectId !== null && (
        <section className="wl-entry-media" data-od-id="work-entry-media-section">
          <div className="wl-entry-media-head">
            <div className="row-flex" style={{ gap: 8, alignItems: 'center' }}>
              <h2>{isSound ? '声纹图与声音资产' : '状态与参考图片'}</h2>
              <span className={`tag${entryImages.length > 0 || entryAudio.length > 0 ? ' ok' : ''}`}>
                {isSound
                  ? entryImages.length > 0 || entryAudio.length > 0
                    ? `声纹图 ${entryImages.length} 张 · 音频 ${entryAudio.length} 段`
                    : '待生成声纹'
                  : entryImages.length > 1
                    ? `已配 ${entryImages.length} 个状态`
                    : entryImages.length === 1
                      ? '已配 1 张'
                      : '待配图'}
              </span>
            </div>
            <div className="row-flex" style={{ gap: 8, flexWrap: 'wrap' }}>
              {isSound &&
                Boolean(fields['characterId']?.trim()) &&
                Boolean(window.hairuiboAgent?.generateVoiceprint) && (
                  <button
                    type="button"
                    className="btn btn-primary sm"
                    data-od-id="work-entry-regen-voiceprint"
                    disabled={db.readOnly || voiceBusy}
                    onClick={() => {
                      const charId = fields['characterId']?.trim();
                      if (!charId || voiceBusy) return;
                      setVoiceBusy(true);
                      void window.hairuiboAgent
                        ?.generateVoiceprint?.({
                          projectId,
                          characterId: charId,
                          ...(fields['stateId']?.trim() ? { stateId: fields['stateId'].trim() } : {}),
                          workId: db.work?.storyId,
                        })
                        .then(async (res) => {
                          if (!res) return;
                          const refreshed = await window.hairuiboAPI.getWorkEntry({
                            projectId,
                            entryId: entry.id,
                          });
                          setEntry(refreshed);
                          setFields(refreshed.fields);
                          await Promise.all([reloadEntryImages(), reloadEntryAudio(), db.reload()]);
                          toast(
                            res.warning
                              ? `已使用「${res.speakerLabel}」重新生成声纹图与试听音频（${res.warning}）`
                              : `已使用「${res.speakerLabel}」重新生成声纹图与试听音频并同步到声音库`,
                          );
                        })
                        .catch((reason: unknown) => toast(describeIpcError(reason)))
                        .finally(() => setVoiceBusy(false));
                    }}
                  >
                    {voiceBusy ? '正在生成声纹…' : '重新生成角色声纹'}
                  </button>
                )}
              {isSound && (
                <button
                  type="button"
                  className="btn btn-secondary sm"
                  data-od-id="work-entry-upload-audio"
                  disabled={db.readOnly}
                  onClick={() => {
                    void importAndAttachWorkEntryAudio(
                      projectId,
                      entry.id,
                      (question) =>
                        new Promise<DuplicateChoice | null>((resolve) =>
                          setDuplicate({ question, answer: resolve }),
                        ),
                    )
                      .then(async (res) => {
                        if (!res.imported) return;
                        const charId = fields['characterId']?.trim();
                        if (charId && res.assetId && window.hairuiboAgent?.generateVoiceprint) {
                          try {
                            await window.hairuiboAgent.generateVoiceprint({
                              projectId,
                              characterId: charId,
                              ...(fields['stateId']?.trim()
                                ? { stateId: fields['stateId'].trim() }
                                : {}),
                              workId: db.work?.storyId,
                              audioAssetId: res.assetId,
                            });
                            const refreshed = await window.hairuiboAPI.getWorkEntry({
                              projectId,
                              entryId: entry.id,
                            });
                            setEntry(refreshed);
                            setFields(refreshed.fields);
                            await Promise.all([
                              reloadEntryImages(),
                              reloadEntryAudio(),
                              db.reload(),
                            ]);
                            toast('音频已上传并自动刷新声纹频谱图与角色绑定');
                            return;
                          } catch {
                            // Fall through to standard audio upload toast
                          }
                        }
                        await Promise.all([reloadEntryAudio(), db.reload()]);
                        toast('音频已上传并关联到此声音条目');
                      })
                      .catch((reason: unknown) => toast(describeIpcError(reason)));
                  }}
                >
                  <Icon name="plus" size={14} />
                  上传音频
                </button>
              )}
              <button
                type="button"
                className="btn btn-secondary sm"
                disabled={db.readOnly}
                onClick={() => {
                  void importAndAttachWorkEntryImage(
                    projectId,
                    entry.id,
                    (question) =>
                      new Promise<DuplicateChoice | null>((resolve) =>
                        setDuplicate({ question, answer: resolve }),
                      ),
                    entryImages.length === 0 ? 'COVER' : 'REFERENCE',
                  )
                    .then((res) => {
                      if (res.imported) toast('参考图已上传并关联到此条目');
                    })
                    .catch((reason: unknown) => toast(describeIpcError(reason)));
                }}
              >
                <Icon name="plus" size={14} />
                上传图片
              </button>
              <button
                type="button"
                className="btn btn-secondary sm"
                disabled={db.readOnly}
                onClick={() => setPickingAsset(true)}
              >
                从项目素材选择
              </button>
              {!isSound && (
                <button
                  type="button"
                  className="btn btn-primary sm"
                  data-od-id="work-entry-codex-gen"
                  disabled={db.readOnly}
                  onClick={() => {
                    dispatchAssistantPrompt(
                      projectId,
                      composeWorkEntryImagePrompt(draftEntry, db.work?.title ?? '当前作品'),
                      'codex',
                    );
                    toast(`已将「${draftEntry.name}」参考图生成任务填入 Codex 对话框`);
                  }}
                >
                  Codex 生成参考图
                </button>
              )}
            </div>
          </div>
          {entryImages.length === 0 ? (
            <div className="wl-entry-empty">
              <Icon name={library.icon} size={22} />
              <span>
                {isSound
                  ? '还没有绑定声纹频谱图。你可以在角色库点击「生成声纹」，或点击上方按钮直接上传/重新生成声纹图与试听音频。'
                  : '还没有绑定参考图片。你可以直接上传图片、从项目已有素材选取，或点击右上角「Codex 生成参考图」让助手生成并自动关联到这里（同时作品集也会按本条目自动命中该图）。'}
              </span>
            </div>
          ) : (
            <div className="wl-entry-gallery">
              {entryImages.map((img, idx) => {
                const isCover = img.role === 'COVER' || idx === 0;
                const sceneText = formatWorkEntryScenes(img.scenes);
                const stateNote = img.note ?? img.assetDescription;
                return (
                  <article className="wl-entry-thumb" key={img.referenceId}>
                    <button
                      type="button"
                      className="wl-entry-thumb-box"
                      data-od-id={`work-entry-img-preview-${img.assetId}`}
                      aria-label={`查看大图：${img.displayStateLabel}`}
                      onClick={() => setPreviewAssetId(img.assetId)}
                    >
                      <AssetMedia projectId={projectId} asset={img} label={img.displayStateLabel} />
                      <span className="wl-entry-zoom-hint">查看大图</span>
                    </button>
                    <div className="wl-entry-thumb-meta">
                      <strong className="wl-entry-thumb-stage" title={img.displayStateLabel}>
                        {img.displayStateLabel}
                      </strong>
                      <div className="wl-entry-thumb-badges">
                        {isCover && <span className="tag ok">主图</span>}
                        {sceneText && <span className="tag">{sceneText}</span>}
                      </div>
                    </div>
                    <p
                      className={`wl-entry-thumb-note${stateNote ? '' : ' is-empty'}`}
                      title={stateNote ?? undefined}
                    >
                      {stateNote || '点击查看大图并补充状态说明与适用场次'}
                    </p>
                    <div className="wl-entry-thumb-actions">
                      <button
                        type="button"
                        className="btn btn-secondary sm"
                        data-od-id={`work-entry-img-edit-${img.assetId}`}
                        onClick={() => setPreviewAssetId(img.assetId)}
                      >
                        查看 / 编辑
                      </button>
                      {!isCover && (
                        <button
                          type="button"
                          className="btn btn-ghost sm"
                          disabled={db.readOnly}
                          onClick={() => {
                            void setWorkEntryCoverImage(projectId, entry.id, img.assetId).catch(
                              (reason: unknown) => toast(describeIpcError(reason)),
                            );
                          }}
                        >
                          设为主图
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn-ghost sm"
                        disabled={db.readOnly}
                        onClick={() => {
                          void detachWorkEntryImage(projectId, img.referenceId)
                            .then(() => toast('已移除该参考图关联'))
                            .catch((reason: unknown) => toast(describeIpcError(reason)));
                        }}
                      >
                        移除
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
          {isSound && entryAudio.length > 0 && (
            <div
              className="wl-entry-audio-list"
              data-od-id="work-entry-audio-list"
              style={{ marginTop: 14, display: 'grid', gap: 10 }}
            >
              {entryAudio.map((audio) => (
                <div
                  key={audio.referenceId}
                  className="wl-entry-thumb"
                  style={{ padding: 12, display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}
                >
                  <div className="grow" style={{ minWidth: 180 }}>
                    <strong>{audio.name}</strong>
                    {audio.note && (
                      <p className="wl-entry-thumb-note" style={{ marginTop: 4 }}>
                        {audio.note}
                      </p>
                    )}
                  </div>
                  <AssetMedia projectId={projectId} asset={audio} label={audio.name} controls />
                  <button
                    type="button"
                    className="btn btn-ghost sm"
                    disabled={db.readOnly}
                    onClick={() => {
                      void detachWorkEntryImage(projectId, audio.referenceId)
                        .then(() => toast('已移除该音频关联'))
                        .catch((reason: unknown) => toast(describeIpcError(reason)));
                    }}
                  >
                    移除
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
      <div className="grid2" style={{ marginTop: 20 }}>
        <div className="field">
          <label htmlFor="we-name">名称</label>
          <input
            id="we-name"
            className="input"
            value={name}
            readOnly={db.readOnly}
            maxLength={100}
            onChange={(event) => setName(event.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="we-first">分类</label>
          <div className="row-flex" style={{ gap: 8 }}>
            <select
              id="we-first"
              className="select"
              disabled={db.readOnly}
              value={path[0] ?? ''}
              onChange={(event) => setPath(event.target.value === '' ? [] : [event.target.value])}
            >
              <option value="">（不分类）</option>
              {path[0] !== undefined && !choices.some((node) => node.name === path[0]) && (
                <option value={path[0]}>{path[0]}</option>
              )}
              {choices.map((node) => (
                <option key={node.name} value={node.name}>
                  {node.name}
                </option>
              ))}
            </select>
            {(first?.children.length ?? 0) > 0 && (
              <select
                className="select"
                aria-label="子分类"
                disabled={db.readOnly}
                value={path[1] ?? ''}
                onChange={(event) =>
                  setPath(
                    event.target.value === ''
                      ? path.slice(0, 1)
                      : [path[0] ?? '', event.target.value],
                  )
                }
              >
                <option value="">（不再细分）</option>
                {first?.children.map((node) => (
                  <option key={node.name} value={node.name}>
                    {node.name}
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>
        <div className="field span2">
          <label htmlFor="we-description">简介</label>
          <textarea
            id="we-description"
            className="textarea"
            rows={3}
            value={description}
            readOnly={db.readOnly}
            onChange={(event) => setDescription(event.target.value)}
          />
        </div>
        {workFieldsOf(library.key).map((field) => (
          <div className="field span2" key={field.key}>
            <label htmlFor={`we-${field.key}`}>{field.label}</label>
            <textarea
              id={`we-${field.key}`}
              className="textarea"
              rows={3}
              value={fields[field.key] ?? ''}
              readOnly={db.readOnly}
              onChange={(event) => setFields({ ...fields, [field.key]: event.target.value })}
            />
          </div>
        ))}
        {Object.entries(fields)
          .filter(
            ([key, val]) =>
              val.trim() !== '' &&
              !key.startsWith('syncedGlobal') &&
              !workFieldsOf(library.key).some((std) => std.key === key),
          )
          .map(([key, val]) => (
            <div className="field span2" key={key}>
              <label htmlFor={`we-extra-${key}`}>{EXTRA_FIELD_LABELS[key] ?? key}</label>
              <textarea
                id={`we-extra-${key}`}
                className="textarea"
                rows={2}
                value={val}
                readOnly={db.readOnly}
                onChange={(event) => setFields({ ...fields, [key]: event.target.value })}
              />
            </div>
          ))}
      </div>
      {promoting && projectId !== null && (
        <PromoteToGlobalDialog
          entry={draftEntry}
          libraryName={library.name}
          categories={db.tree}
          alreadySynced={syncedGlobalEntryId !== null}
          onPromoted={async ({ globalEntryId, globalRecordId, updated }) => {
            const nextFields: Record<string, string> = {
              ...fields,
              syncedGlobalEntryId: globalEntryId,
              ...(globalRecordId ? { syncedGlobalRecordId: globalRecordId } : {}),
              syncedGlobalAt: new Date().toISOString(),
            };
            await queue.flush();
            const saved = await window.hairuiboAPI.updateWorkEntry({
              projectId,
              entryId: entry.id,
              entry: {
                name: draftEntry.name,
                categoryPath: [...path],
                description: draftEntry.description,
                fields: nextFields,
              },
            });
            confirmed.current = JSON.stringify([
              saved.name,
              saved.description ?? '',
              saved.fields,
              saved.categoryPath,
            ]);
            setEntry(saved);
            setFields(saved.fields);
            setStatus('saved');
            await db.reload();
            toast(
              updated
                ? `已更新通用总库中的「${saved.name}」`
                : `已把「${saved.name}」同步到「${library.name}」通用总库`,
            );
          }}
          onClose={() => setPromoting(false)}
        />
      )}
      {confirming && (
        <ConfirmDialog
          title="删除条目"
          body={`删除「${entry.name}」后无法恢复。`}
          okLabel="删除"
          onConfirm={remove}
          onClose={() => setConfirming(false)}
        />
      )}
      {pickingAsset && projectId !== null && (
        <ProjectImagePickerDialog
          projectId={projectId}
          title={`为「${entry.name}」选择项目图片`}
          onPick={async (assetId) => {
            await attachExistingAssetToWorkEntry(
              projectId,
              entry.id,
              assetId,
              entryImages.length === 0 ? 'COVER' : 'REFERENCE',
            );
            toast('已关联项目图片到此条目');
          }}
          onClose={() => setPickingAsset(false)}
        />
      )}
      {previewAssetId !== null && projectId !== null && entryImages.length > 0 && (
        <WorkEntryImagePreviewDialog
          projectId={projectId}
          entryId={entry.id}
          entryName={draftEntry.name}
          images={entryImages}
          activeAssetId={previewAssetId}
          readOnly={db.readOnly}
          onSelectAsset={setPreviewAssetId}
          onSaved={() => {
            toast('已保存状态信息');
          }}
          onClose={() => setPreviewAssetId(null)}
        />
      )}
      {duplicate && (
        <DuplicateDialog
          question={duplicate.question}
          onAnswer={(choice) => {
            duplicate.answer(choice);
            setDuplicate(null);
          }}
        />
      )}
    </div>
  );
}
