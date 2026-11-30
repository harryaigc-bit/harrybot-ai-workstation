/**
 * The reference library's catalog: which tables the ten libraries are made of, and for each table how a row is titled,
 * filtered, pictured and laid out. It is code, not data: it names columns of the delivered database and never changes
 * the database. Everything is addressed BY COLUMN NAME; columns the delivered package does not have are simply left out
 * (an older package still works), and columns this catalog does not know are shown as plain extra fields.
 */
import type { ReferenceLibraryId, ReferenceTable } from '@hairuibo/ipc-contracts';

/** A text made of columns: the first non-empty one, or all non-empty ones joined. */
export type TextSpec =
  | { readonly first: readonly string[] }
  | { readonly join: readonly string[]; readonly sep: string };

export interface FilterDefinition {
  readonly column: string;
  readonly label: string;
  /** Display names for raw values (e.g. detail_level 2 → 完整五段). */
  readonly valueLabels?: Readonly<Record<string, string>>;
}
export interface ImageSlotDefinition {
  readonly column: string;
  readonly label: string;
  readonly creditColumn?: string;
}
export interface FieldDefinition {
  readonly column: string;
  readonly label: string;
  /** Long text: rendered with its line breaks, left out of lists and fetched with the detail only. */
  readonly long?: boolean;
  /** An http(s) address (opened outside the app). */
  readonly link?: boolean;
}

export const PRODUCTION_RULE_FIELDS: readonly FieldDefinition[] = [
  { column: 'foolproof_prompt_zh', label: '可执行画面提示', long: true },
  { column: 'anti_hallucination_ban', label: '防穿帮禁令', long: true },
  { column: 'recommended_combo', label: '部门搭配建议', long: true },
];

export const SCENE_PACK_SPEC_FIELDS: readonly FieldDefinition[] = [
  { column: 'costume_lock_spec', label: '服装', long: true },
  { column: 'scene_art_spec', label: '场景', long: true },
  { column: 'mandatory_props_spec', label: '道具', long: true },
  { column: 'facs_acting_arc_spec', label: '三拍表演', long: true },
  { column: 'blocking_action_spec', label: '动作调度', long: true },
  { column: 'camera_lens_spec', label: '镜头与焦段', long: true },
  { column: 'lighting_color_spec', label: '光影与色温', long: true },
  { column: 'sound_foley_spec', label: '拟音与声景', long: true },
  { column: 'idiom_dialogue_demo', label: '行话与潜台词示例', long: true },
];

export interface TableDefinition {
  readonly table: ReferenceTable;
  readonly library: ReferenceLibraryId;
  /** The tab inside the library. */
  readonly label: string;
  readonly emptyText: string;
  readonly title: TextSpec;
  readonly subtitle?: TextSpec;
  /** Small categorical columns shown as chips in the list. */
  readonly tagColumns: readonly string[];
  /** A long-text column of which only the first characters are fetched for the list. */
  readonly snippetColumn?: string;
  readonly filters: readonly FilterDefinition[];
  /**
   * The list picture. `thumb` is tried first (fast scrolling), then `full` in order; a remote address is not loaded in
   * the app, and a file that is not in the package is skipped silently.
   */
  readonly listImage?: { readonly thumb?: string; readonly full: readonly string[] };
  /** The list picture of expression_dynamics is the first frame inside its `phases` JSON. */
  readonly listImageFromPhases?: boolean;
  /** The full-size picture slots of the detail page, each with its own label. */
  readonly detailImages: readonly ImageSlotDefinition[];
  /** The detail fields, in order. */
  readonly fields: readonly FieldDefinition[];
  /** Columns searched with LIKE when the table is not in the package's FTS5 index (or for 1–2 character queries). */
  readonly searchColumns: readonly string[];
  /** The `ref_table` values of search_index that belong to this table (empty: not indexed). */
  readonly ftsRefTables: readonly string[];
  readonly order: string;
  /** Provenance columns (names), shown quietly in the detail view. */
  readonly provenance: {
    readonly source?: string;
    readonly sourceUrl?: string;
    readonly credit?: string;
    readonly license?: string;
  };
  /** The table's images may not be exported or shared (the package's distribution notice). */
  readonly restricted?: boolean;
  readonly notice?: string;
}

/** The names the 数据库 module gives its ten libraries (the same as the Library Catalog's). */
export const LIBRARY_NAMES: Readonly<Record<ReferenceLibraryId, string>> = {
  ACTION: '动作库',
  EXPRESSION: '表情库',
  SCENE: '场景库',
  SHOT: '镜头库',
  LIGHTING: '光影库',
  COSTUME: '服装库',
  PROP: '道具库',
  SOUND: '声音库',
  IDIOM: '俗语库',
  DIALOGUE: '对话库',
};

const DETAIL_LEVEL_LABELS: Readonly<Record<string, string>> = {
  '0': '未拆解',
  '1': '简版',
  '2': '完整五段',
  '3': '完整五段＋节拍表',
};

/** Face references: the package asks that the pictures are not distributed further. */
export const FACE_NOTICE =
  '站方请求不二次分发图片数据本身：本库图片仅限自用整合，导出 / 分享时不得带出 images/face_refs/。';

export const TABLES: readonly TableDefinition[] = [
  // ---- 表情库 ----
  {
    table: 'expressions',
    library: 'EXPRESSION',
    label: 'AU 条目',
    emptyText: '没有符合条件的 AU 条目。',
    title: { join: ['au_code', 'name_zh'], sep: ' · ' },
    subtitle: { first: ['au_name_en'] },
    tagColumns: [],
    snippetColumn: 'facial_action',
    filters: [],
    // the list picture: the r79 render's thumbnail, else the (localized) example
    listImage: { thumb: 'thumb_path', full: ['render_path', 'image_url', 'clay_image_path'] },
    detailImages: [
      { column: 'render_path', label: 'FACS 渲染图（CF01 头模）', creditColumn: 'render_credit' },
      { column: 'image_url', label: '示例图（Wikimedia，已存入资料库）' },
      { column: 'clay_image_path', label: 'AU 灰模示意图', creditColumn: 'clay_credit' },
    ],
    fields: [
      { column: 'au_code', label: 'AU 编码' },
      { column: 'facs_2002_canonical_code', label: 'FACS 2002 规范码' },
      { column: 'au_name_en', label: '英文名' },
      { column: 'name_zh', label: '中文译名' },
      { column: 'corrected_name_zh', label: '勘误后中文名' },
      { column: 'errata_note', label: '专业勘误说明', long: true },
      { column: 'facial_action', label: '面部动作 / 肌肉', long: true },
      { column: 'expression', label: '典型表情', long: true },
      { column: 'prompt', label: '提示词', long: true },
    ],
    searchColumns: ['au_code', 'name_zh', 'au_name_en', 'facial_action', 'expression'],
    ftsRefTables: ['expressions'],
    order: 'rowid',
    provenance: { source: 'source', sourceUrl: 'source_url', credit: 'clay_credit' },
  },
  {
    table: 'expression_instances',
    library: 'EXPRESSION',
    label: '表情实例（静态）',
    emptyText: '没有符合条件的表情实例。',
    title: { join: ['instance_index', 'name_zh'], sep: ' · ' },
    subtitle: { first: ['name_en'] },
    tagColumns: [],
    snippetColumn: 'description_zh',
    filters: [],
    listImage: { full: ['image_path'] },
    detailImages: [{ column: 'image_path', label: '表情实例图', creditColumn: 'image_credit' }],
    fields: [
      { column: 'name_zh', label: '实例名' },
      { column: 'name_en', label: '英文名' },
      { column: 'description_zh', label: '外观与面部状态', long: true },
      { column: 'usage_zh', label: '影视使用场景', long: true },
      { column: 'observable_prompt_zh', label: '可观察微表情（中）', long: true },
      { column: 'observable_prompt_en', label: '可观察微表情（英）', long: true },
    ],
    searchColumns: ['name_zh', 'name_en', 'description_zh', 'usage_zh'],
    ftsRefTables: [],
    order: 'instance_index',
    provenance: { source: 'source', sourceUrl: 'source_url', credit: 'image_credit' },
  },
  {
    table: 'expression_dynamics',
    library: 'EXPRESSION',
    label: '表情实例（动态）',
    emptyText: '没有符合条件的动态表情。',
    title: { join: ['dynamic_index', 'name_zh'], sep: ' · ' },
    tagColumns: [],
    snippetColumn: 'description_zh',
    filters: [],
    listImageFromPhases: true,
    detailImages: [],
    fields: [
      { column: 'name_zh', label: '动态名' },
      { column: 'description_zh', label: '动态结构说明', long: true },
      { column: 'observable_arc_zh', label: '三阶段动态表演链', long: true },
    ],
    searchColumns: ['name_zh', 'description_zh'],
    ftsRefTables: [],
    order: 'dynamic_index',
    provenance: { source: 'source', credit: 'image_credit' },
  },
  // ---- 动作库 ----
  {
    table: 'actions',
    library: 'ACTION',
    label: '动作',
    emptyText: '没有符合条件的动作。',
    title: { first: ['action_name'] },
    subtitle: { first: ['action_name_en'] },
    tagColumns: ['category', 'subcategory', 'body_part'],
    snippetColumn: 'prompt',
    filters: [
      { column: 'category', label: '大类' },
      { column: 'subcategory', label: '子类' },
      { column: 'body_part', label: '身体部位' },
      { column: 'detail_level', label: '拆解深度', valueLabels: DETAIL_LEVEL_LABELS },
    ],
    listImage: { full: ['diagram_path'] },
    detailImages: [{ column: 'diagram_path', label: '动作示意图', creditColumn: 'diagram_credit' }],
    fields: [
      { column: 'category', label: '大类' },
      { column: 'subcategory', label: '子类' },
      { column: 'action_name', label: '动作名' },
      { column: 'action_name_en', label: '英文名' },
      { column: 'body_part', label: '身体部位' },
      { column: 'emotion', label: '关联情绪' },
      { column: 'micro_category', label: '微动作类别' },
      { column: 'prompt', label: '提示词', long: true },
      { column: 'video_atomic_prompt_zh', label: '精炼动作提示词（中）', long: true },
      { column: 'video_atomic_prompt_en', label: '精炼动作提示词（英）', long: true },
    ],
    searchColumns: ['action_name', 'action_name_en', 'category', 'subcategory', 'prompt'],
    ftsRefTables: ['actions', 'action_breakdowns'],
    order: 'rowid',
    provenance: { source: 'source', sourceUrl: 'source_url', credit: 'diagram_credit' },
  },
  {
    table: 'action_sequences',
    library: 'ACTION',
    label: '打戏序列',
    emptyText: '没有符合条件的动作序列。',
    title: { first: ['sequence_name'] },
    subtitle: { first: ['film_source_title'] },
    tagColumns: ['sequence_type'],
    snippetColumn: 'sequence_prompt',
    filters: [{ column: 'sequence_type', label: '序列类型' }],
    detailImages: [],
    fields: [
      { column: 'sequence_name', label: '序列名' },
      { column: 'sequence_type', label: '序列类型' },
      { column: 'total_duration_sec', label: '总时长（秒）' },
      { column: 'total_beats', label: '总拍数' },
      { column: 'film_source_title', label: '影片来源' },
      { column: 'film_source_scene', label: '来源场次', long: true },
      { column: 'sequence_prompt', label: '整段提示词', long: true },
    ],
    searchColumns: ['sequence_name', 'sequence_type', 'film_source_title', 'sequence_prompt'],
    ftsRefTables: [],
    order: 'rowid',
    provenance: { source: 'source', sourceUrl: 'source_url' },
  },
  {
    table: 'action_links',
    library: 'ACTION',
    label: '动作衔接',
    emptyText: '动作衔接表在这个版本里还没有内容。',
    title: { join: ['from_action_id', 'to_action_id'], sep: ' → ' },
    subtitle: { first: ['transition_desc'] },
    tagColumns: ['match_type'],
    filters: [{ column: 'match_type', label: '衔接类型' }],
    detailImages: [],
    fields: [
      { column: 'from_action_id', label: '上一动作 id' },
      { column: 'to_action_id', label: '下一动作 id' },
      { column: 'match_type', label: '衔接类型' },
      { column: 'transition_desc', label: '过渡办法', long: true },
      { column: 'transition_beats', label: '过渡时长 / 拍数' },
    ],
    searchColumns: ['match_type', 'transition_desc'],
    ftsRefTables: [],
    order: 'rowid',
    provenance: { source: 'source' },
  },
  {
    table: 'action_sequence_items',
    library: 'ACTION',
    label: '序列明细',
    emptyText: '序列明细表在这个版本里还没有内容。',
    title: { join: ['sequence_id', 'seq_order', 'action_id'], sep: ' · ' },
    tagColumns: [],
    filters: [],
    detailImages: [],
    fields: [
      { column: 'sequence_id', label: '序列 id' },
      { column: 'seq_order', label: '第几个动作' },
      { column: 'action_id', label: '动作 id' },
      { column: 'link_id', label: '衔接边 id' },
    ],
    searchColumns: [],
    ftsRefTables: [],
    order: 'sequence_id, seq_order',
    provenance: {},
  },
  // ---- 对话库 ----
  {
    table: 'dialogues',
    library: 'DIALOGUE',
    label: '对话',
    emptyText: '没有符合条件的对话。',
    title: { first: ['movie_title_zh', 'movie_title'] },
    subtitle: { join: ['character_a', 'character_b'], sep: ' ↔ ' },
    tagColumns: ['genre', 'release_year', 'system_case'],
    snippetColumn: 'dialogue_zh',
    filters: [
      { column: 'genre', label: '类型' },
      { column: 'system_case', label: '系统案例归类' },
      { column: 'release_year', label: '上映年份' },
    ],
    detailImages: [],
    fields: [
      { column: 'movie_title_zh', label: '影片中文名' },
      { column: 'movie_title', label: '影片原名' },
      { column: 'release_year', label: '上映年份' },
      { column: 'genre', label: '类型' },
      { column: 'character_a', label: '说话方' },
      { column: 'character_b', label: '对话方' },
      { column: 'system_case', label: '系统案例归类' },
      { column: 'speech_rate', label: '语速' },
      { column: 'dialogue_text', label: '对话原文', long: true },
      { column: 'dialogue_zh', label: '中文译文', long: true },
      { column: 'video_analysis', label: '视频片段分析', long: true },
      { column: 'micro_expression', label: '微表情', long: true },
      { column: 'corrected_acting_guide', label: '去模板化表演指导', long: true },
      { column: 'action', label: '动作', long: true },
      { column: 'prompt', label: '提示词', long: true },
      { column: 'distilled_prompt_zh', label: '单镜精炼提示词（中）', long: true },
      { column: 'distilled_prompt_en', label: '单镜精炼提示词（英）', long: true },
    ],
    searchColumns: ['movie_title', 'movie_title_zh', 'character_a', 'character_b', 'dialogue_zh'],
    ftsRefTables: ['dialogues'],
    order: 'rowid',
    provenance: { source: 'source', sourceUrl: 'source_url' },
  },
  // ---- 场景库 ----
  {
    table: 'scenes',
    library: 'SCENE',
    label: '场景',
    emptyText: '没有符合条件的场景。',
    title: { first: ['distinct_location_zh', 'location_tag'] },
    subtitle: { first: ['clean_name_en', 'location_tag_en'] },
    tagColumns: ['indoor_outdoor', 'time_of_day', 'lighting'],
    snippetColumn: 'environment',
    filters: [
      { column: 'indoor_outdoor', label: '室内 / 室外' },
      { column: 'lighting', label: '灯光' },
      { column: 'time_of_day', label: '时间' },
      { column: 'weather', label: '天气' },
      { column: 'country', label: '国家' },
    ],
    listImage: { full: ['reference_image'] },
    detailImages: [{ column: 'reference_image', label: '场景参考图' }],
    fields: [
      { column: 'distinct_location_zh', label: '去重地点名' },
      { column: 'location_tag', label: '地点标签' },
      { column: 'clean_name_en', label: '规范英文名' },
      { column: 'location_tag_en', label: '英文类别名' },
      { column: 'indoor_outdoor', label: '室内 / 室外' },
      { column: 'worldview', label: '世界观' },
      { column: 'country', label: '国家' },
      { column: 'city', label: '城市' },
      { column: 'building', label: '建筑' },
      { column: 'lighting', label: '灯光' },
      { column: 'time_of_day', label: '时间' },
      { column: 'weather', label: '天气' },
      { column: 'style', label: '风格' },
      { column: 'environment', label: '环境描述', long: true },
      { column: 'spatial_anchor_prompt_zh', label: '空间锚点提示词（中）', long: true },
      { column: 'spatial_anchor_prompt_en', label: '空间锚点提示词（英）', long: true },
    ],
    searchColumns: ['location_tag', 'location_tag_en', 'environment', 'country', 'city'],
    ftsRefTables: ['scenes'],
    order: 'rowid',
    provenance: { source: 'source', sourceUrl: 'source_url' },
  },
  // ---- 镜头库 ----
  {
    table: 'shots',
    library: 'SHOT',
    label: '镜头',
    emptyText: '没有符合条件的镜头。',
    title: { join: ['shot_size', 'camera_movement'], sep: ' · ' },
    subtitle: { join: ['focal_length', 'composition'], sep: ' · ' },
    tagColumns: ['shot_size', 'camera_movement', 'composition'],
    snippetColumn: 'purpose',
    filters: [
      { column: 'shot_size', label: '景别' },
      { column: 'camera_movement', label: '运镜' },
      { column: 'composition', label: '构图' },
      { column: 'focal_length', label: '焦段' },
    ],
    listImage: { full: ['diagram_path', 'movement_diagram_path'] },
    detailImages: [
      { column: 'diagram_path', label: '景别示意图', creditColumn: 'diagram_credit' },
      { column: 'movement_diagram_path', label: '运镜示意图', creditColumn: 'diagram_credit' },
    ],
    fields: [
      { column: 'shot_size', label: '景别' },
      { column: 'focal_length', label: '焦段' },
      { column: 'camera_movement', label: '运镜' },
      { column: 'composition', label: '构图' },
      { column: 'purpose', label: '镜头目的', long: true },
      { column: 'prompt', label: '提示词', long: true },
    ],
    searchColumns: ['shot_size', 'camera_movement', 'composition', 'purpose'],
    ftsRefTables: [],
    order: 'rowid',
    provenance: { source: 'source', sourceUrl: 'source_url', credit: 'diagram_credit' },
  },
  {
    table: 'shot_techniques',
    library: 'SHOT',
    label: '镜头技法',
    emptyText: '没有符合条件的镜头技法。',
    title: { first: ['name_zh', 'name_en'] },
    subtitle: { first: ['name_en'] },
    tagColumns: ['category', 'difficulty', 'mood'],
    snippetColumn: 'definition_zh',
    filters: [
      { column: 'category', label: '分类' },
      { column: 'difficulty', label: '难度' },
      { column: 'mood', label: '氛围' },
    ],
    listImage: { full: ['diagram_path'] },
    detailImages: [{ column: 'diagram_path', label: '技法示意图', creditColumn: 'diagram_credit' }],
    fields: [
      { column: 'technique_no', label: '站内编号' },
      { column: 'category', label: '分类' },
      { column: 'name_zh', label: '技法名（中）' },
      { column: 'name_en', label: '技法名（英）' },
      { column: 'difficulty', label: '难度' },
      { column: 'mood', label: '氛围' },
      { column: 'definition_zh', label: '定义（中）', long: true },
      { column: 'definition_en', label: '定义（英）', long: true },
      { column: 'prompt_text', label: '提示词', long: true },
      { column: 'video_prompt_zh', label: '动态运镜提示词（中）', long: true },
      { column: 'video_prompt_en', label: '动态运镜提示词（英）', long: true },
      { column: 'example_note', label: '示例说明', long: true },
    ],
    searchColumns: ['name_zh', 'name_en', 'definition_zh', 'definition_en'],
    ftsRefTables: [],
    order: 'rowid',
    provenance: { source: 'source', sourceUrl: 'source_url', credit: 'diagram_credit' },
  },
  // ---- 音效库 ----
  {
    table: 'sounds',
    library: 'SOUND',
    label: '音效',
    emptyText: '没有符合条件的音效。',
    title: { first: ['name'] },
    subtitle: { first: ['name_en'] },
    tagColumns: ['category', 'license'],
    snippetColumn: 'applicable_scene',
    filters: [
      { column: 'category', label: '分类' },
      { column: 'license', label: '授权' },
    ],
    detailImages: [],
    fields: [
      { column: 'name', label: '名称' },
      { column: 'name_en', label: '英文原名' },
      { column: 'category', label: '分类' },
      { column: 'license', label: '授权' },
      { column: 'applicable_scene', label: '适用场景', long: true },
      { column: 'audio_prompt_zh', label: '原生音频提示词（中）', long: true },
      { column: 'audio_prompt_en', label: '原生音频提示词（英）', long: true },
      { column: 'note', label: '备注', long: true },
      { column: 'source_url', label: 'Freesound 原始页面', link: true },
    ],
    searchColumns: ['name', 'name_en', 'category', 'applicable_scene'],
    ftsRefTables: [],
    order: 'rowid',
    provenance: { sourceUrl: 'source_url', license: 'license' },
  },
  // ---- 视觉风格库 ----
  {
    table: 'visual_styles',
    library: 'LIGHTING',
    label: '视觉风格',
    emptyText: '没有符合条件的视觉风格。',
    title: { first: ['style_name'] },
    subtitle: { first: ['style_name_en'] },
    tagColumns: ['applicable_type'],
    snippetColumn: 'definition',
    filters: [{ column: 'applicable_type', label: '适用类型' }],
    listImage: { thumb: 'thumb_path', full: ['reference_image'] },
    detailImages: [{ column: 'reference_image', label: '参考图', creditColumn: 'image_credit' }],
    fields: [
      { column: 'style_name', label: '风格名' },
      { column: 'style_name_en', label: '英文名' },
      { column: 'applicable_type', label: '适用类型' },
      { column: 'definition', label: '定义', long: true },
      { column: 'prompt', label: '提示词', long: true },
    ],
    searchColumns: ['style_name', 'style_name_en', 'definition', 'applicable_type'],
    ftsRefTables: [],
    order: 'rowid',
    provenance: { source: 'source', sourceUrl: 'source_url', credit: 'image_credit' },
  },
  // ---- 道具库 ----
  {
    table: 'props',
    library: 'PROP',
    label: '道具',
    emptyText: '没有符合条件的道具。',
    title: { first: ['distinct_name_zh', 'name'] },
    subtitle: { first: ['clean_name_en', 'name_en'] },
    tagColumns: ['category'],
    snippetColumn: 'applicable_scene',
    filters: [{ column: 'category', label: '分类' }],
    listImage: { thumb: 'thumb_path', full: ['reference_image'] },
    detailImages: [{ column: 'reference_image', label: '道具参考图' }],
    fields: [
      { column: 'distinct_name_zh', label: '去重规范名' },
      { column: 'name', label: '名称' },
      { column: 'clean_name_en', label: '规范英文名' },
      { column: 'name_en', label: '英文原名' },
      { column: 'category', label: '分类' },
      { column: 'material_spec', label: '材质规格' },
      { column: 'scale_spec', label: '比例尺寸' },
      { column: 'default_state', label: '默认物理状态' },
      { column: 'applicable_scene', label: '适用场景', long: true },
      { column: 'prompt_zh', label: '道具提示词（中）', long: true },
      { column: 'prompt_en', label: '道具提示词（英）', long: true },
    ],
    searchColumns: ['distinct_name_zh', 'name', 'clean_name_en', 'name_en', 'category', 'applicable_scene'],
    ftsRefTables: ['props'],
    order: 'rowid',
    provenance: { source: 'source', sourceUrl: 'source_url' },
  },
  // ---- 案例库 ----
  {
    table: 'cases',
    library: 'DIALOGUE',
    label: '案例',
    emptyText: '没有符合条件的案例。',
    title: { first: ['case_name'] },
    subtitle: { first: ['clip_title', 'case_name_en'] },
    tagColumns: ['applicable_scene'],
    snippetColumn: 'key_points',
    filters: [],
    detailImages: [],
    fields: [
      { column: 'case_name', label: '案例名' },
      { column: 'case_name_en', label: '英文原名' },
      { column: 'clip_title', label: '经典片段标题' },
      { column: 'applicable_scene', label: '适用场景', long: true },
      { column: 'key_points', label: '要点', long: true },
      { column: 'scene_breakdown', label: '整场戏拆解', long: true },
      { column: 'replica_prompt', label: '完整复刻提示词', long: true },
      { column: 'distilled_prompt_zh', label: '单镜精炼提示词（中）', long: true },
      { column: 'distilled_prompt_en', label: '单镜精炼提示词（英）', long: true },
      { column: 'clip_basis', label: '拆解依据', long: true },
      { column: 'reference_url', label: '参考链接', link: true },
    ],
    searchColumns: ['case_name', 'case_name_en', 'clip_title', 'key_points'],
    ftsRefTables: ['cases'],
    order: 'rowid',
    provenance: { source: 'source', sourceUrl: 'reference_url' },
  },
  // ---- 俗语库 ----
  {
    table: 'slang',
    library: 'IDIOM',
    label: '俗语',
    emptyText: '没有符合条件的俗语。',
    title: { first: ['term'] },
    subtitle: { first: ['pinyin'] },
    tagColumns: [],
    snippetColumn: 'meaning',
    filters: [],
    detailImages: [],
    fields: [
      { column: 'term', label: '词条' },
      { column: 'pinyin', label: '拼音' },
      { column: 'phonetic_or_gloss_fix', label: '发音 / 释义校正' },
      { column: 'aliases', label: '别名 / 变体' },
      { column: 'literal_meaning', label: '字面义', long: true },
      { column: 'meaning', label: '含义', long: true },
      { column: 'context', label: '适用语境', long: true },
      { column: 'example', label: '示例句', long: true },
      { column: 'era', label: '时效', long: true },
      { column: 'note', label: '备注', long: true },
    ],
    searchColumns: ['term', 'pinyin', 'aliases', 'meaning'],
    ftsRefTables: ['slang'],
    order: 'rowid',
    provenance: { source: 'source', sourceUrl: 'source_url' },
  },
  // ---- 服装库 ----
  {
    table: 'costumes',
    library: 'COSTUME',
    label: '服装',
    emptyText: '没有符合条件的服装。',
    title: { first: ['name_zh'] },
    subtitle: { first: ['name_en'] },
    tagColumns: ['category', 'subcategory', 'tier'],
    snippetColumn: 'description',
    filters: [
      { column: 'category', label: '大类' },
      { column: 'tier', label: '高奢档次' },
      { column: 'subcategory', label: '形制 / 子类' },
    ],
    listImage: { thumb: 'thumb_path', full: ['image_path'] },
    detailImages: [
      { column: 'image_path', label: '穿着图', creditColumn: 'image_credit' },
      {
        column: 'flat_construction_path',
        label: '平面线稿',
        creditColumn: 'flat_construction_credit',
      },
      { column: 'ref_flat_path', label: '平面参考图', creditColumn: 'ref_flat_credit' },
    ],
    fields: [
      { column: 'name_zh', label: '中文名' },
      { column: 'name_en', label: '英文名' },
      { column: 'category', label: '大类' },
      { column: 'subcategory', label: '形制 / 子类' },
      { column: 'tier', label: '高奢档次' },
      { column: 'style_tags', label: '风格标签' },
      { column: 'description', label: '描述', long: true },
      { column: 'incremental_state_prompt_en', label: '增量连戏状态提示词（英）', long: true },
    ],
    searchColumns: ['name_zh', 'name_en', 'category', 'subcategory', 'style_tags', 'description'],
    ftsRefTables: ['costumes'],
    order: 'rowid',
    provenance: { source: 'source', sourceUrl: 'source_url', credit: 'image_credit' },
  },
  // ---- 服装库 → 造型库（人物脸参考） ----
  {
    table: 'face_references',
    library: 'COSTUME',
    label: '造型参考',
    emptyText: '没有符合条件的造型参考。',
    title: { join: ['section_zh', 'hairstyle_zh'], sep: ' · ' },
    subtitle: { first: ['style_zh', 'source_id'] },
    tagColumns: ['section_zh', 'hairstyle_zh'],
    filters: [
      { column: 'section_zh', label: '类别' },
      { column: 'hairstyle_zh', label: '发型' },
      { column: 'style_zh', label: '造型风格' },
    ],
    listImage: { thumb: 'thumb_path', full: ['face_image_path', 'styling_image_path'] },
    detailImages: [
      { column: 'face_image_path', label: '纯脸原图' },
      { column: 'styling_image_path', label: '造型原图' },
    ],
    fields: [
      { column: 'seq', label: '整合序号' },
      { column: 'source_id', label: '站方图片 ID' },
      { column: 'section_zh', label: '类别' },
      { column: 'hairstyle_zh', label: '发型' },
      { column: 'hairstyle_ja', label: '发型（站方日文原词）' },
      { column: 'style_zh', label: '造型风格' },
      { column: 'style_ja', label: '造型风格（站方日文原词）' },
      { column: 'width', label: '原图宽（px）' },
      { column: 'height', label: '原图高（px）' },
      { column: 'bytes', label: '原图字节数' },
    ],
    searchColumns: ['hairstyle_zh', 'style_zh', 'hairstyle_ja', 'style_ja', 'source_id'],
    ftsRefTables: ['face_references'],
    order: 'seq',
    provenance: { sourceUrl: 'source_page', credit: 'credit', license: 'license' },
    restricted: true,
    notice: FACE_NOTICE,
  },
  // ---- 对话库 → 五模型金标范本（v2.1.0） ----
  {
    table: 'gold_prompt_exemplars',
    library: 'DIALOGUE',
    label: '金标范本',
    emptyText: '当前数据包未包含五模型金标范本。',
    title: { first: ['title_zh'] },
    subtitle: { join: ['genre', 'generation_mode'], sep: ' · ' },
    tagColumns: ['genre', 'dramatic_beat', 'generation_mode'],
    snippetColumn: 'scene_brief_zh',
    filters: [
      { column: 'genre', label: '题材' },
      { column: 'generation_mode', label: '生成模式' },
      { column: 'dramatic_beat', label: '戏剧节拍' },
    ],
    detailImages: [],
    fields: [
      { column: 'exemplar_code', label: '范本编号' },
      { column: 'title_zh', label: '范本标题' },
      { column: 'genre', label: '题材' },
      { column: 'dramatic_beat', label: '戏剧节拍' },
      { column: 'generation_mode', label: '生成模式' },
      { column: 'recommended_duration_sec', label: '建议时长（秒）' },
      { column: 'scene_brief_zh', label: '场次简述', long: true },
      { column: 'prompt_minimax_h3', label: 'MiniMax H3 金标提示词', long: true },
      { column: 'prompt_seedance_2', label: 'Seedance 2.0/2.5 金标提示词', long: true },
      { column: 'prompt_kling_3', label: 'Kling 3.0 金标提示词', long: true },
      { column: 'prompt_veo_3_1', label: 'Veo 3.1 金标提示词', long: true },
      { column: 'prompt_google_omni_1_2', label: 'Google Omni 1.2 金标提示词', long: true },
      { column: 'why_it_works', label: '成片要点解析', long: true },
    ],
    searchColumns: ['title_zh', 'genre', 'dramatic_beat', 'generation_mode', 'scene_brief_zh'],
    ftsRefTables: ['gold_prompt_exemplars'],
    order: 'id',
    provenance: { source: 'source' },
  },
  {
    table: 'foolproof_scene_packs',
    library: 'DIALOGUE',
    label: '十库场景母版',
    emptyText: '当前资料包未包含场景母版。',
    title: { first: ['scene_archetype_title'] },
    subtitle: { join: ['era_or_world', 'genre_label'], sep: ' · ' },
    tagColumns: ['era_or_world', 'genre_label'],
    snippetColumn: 'scene_art_spec',
    filters: [{ column: 'era_or_world', label: '时代与世界观' }],
    detailImages: [],
    fields: [
      { column: 'pack_code', label: '母版编号' },
      { column: 'era_or_world', label: '时代与世界观' },
      { column: 'genre_label', label: '题材' },
      ...SCENE_PACK_SPEC_FIELDS,
      { column: 'strict_negative_bans', label: '防穿帮禁令', long: true },
      { column: 'ready_to_use_video_prompt', label: '视频提示词示例', long: true },
      { column: 'prompt_veo_or_omni', label: 'Veo / Omni 提示词示例', long: true },
    ],
    searchColumns: ['pack_code', 'scene_archetype_title', 'era_or_world', 'genre_label', 'strict_negative_bans'],
    ftsRefTables: ['foolproof_scene_packs'],
    order: 'id',
    provenance: { source: 'source' },
  },
  // ---- 光影库 → 视听配方（v2.1.0） ----
  {
    table: 'director_sensory_recipes',
    library: 'LIGHTING',
    label: '视听配方',
    emptyText: '当前数据包未包含视听配方。',
    title: { first: ['name_zh'] },
    subtitle: { first: ['applicable_genre'] },
    tagColumns: ['applicable_genre'],
    snippetColumn: 'lighting_prompt_zh',
    filters: [{ column: 'applicable_genre', label: '适用题材' }],
    detailImages: [],
    fields: [
      { column: 'recipe_code', label: '配方编号' },
      { column: 'name_zh', label: '配方名' },
      { column: 'applicable_genre', label: '适用题材' },
      { column: 'lighting_prompt_zh', label: '光影配方（中）', long: true },
      { column: 'lighting_prompt_en', label: '光影配方（英）', long: true },
      { column: 'soundscape_prompt_zh', label: '声景配方（中）', long: true },
      { column: 'soundscape_prompt_en', label: '声景配方（英）', long: true },
    ],
    searchColumns: ['name_zh', 'applicable_genre', 'lighting_prompt_zh', 'soundscape_prompt_zh'],
    ftsRefTables: ['director_sensory_recipes'],
    order: 'id',
    provenance: { source: 'source' },
  },
];

export const TABLE_BY_KEY: ReadonlyMap<ReferenceTable, TableDefinition> = new Map(
  TABLES.map((table) => [table.table, table]),
);

/** Every `ref_table` of search_index and the list view it belongs to (action_breakdowns hits are shown as actions). */
export const FTS_REF_TO_TABLE: ReadonlyMap<string, ReferenceTable> = new Map(
  TABLES.flatMap((table) => table.ftsRefTables.map((ref) => [ref, table.table] as const)),
);

/** Column names must be plain identifiers: the catalog is the only place they come from, and this guards the SQL built from them. */
export const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;
