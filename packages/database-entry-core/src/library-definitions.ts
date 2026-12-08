export const LIBRARY_KEYS = [
  'ACTION',
  'EXPRESSION',
  'SCENE',
  'SHOT',
  'LIGHTING',
  'COSTUME',
  'PROP',
  'SOUND',
  'IDIOM',
  'DIALOGUE',
] as const;
export type LibraryKey = (typeof LIBRARY_KEYS)[number];
export type LibraryKind = 'DEDICATED' | 'GENERIC';
export type LibraryFieldKind = 'text' | 'textList' | 'parts' | 'expressionRefs' | 'actionRefs';
export interface LibraryFieldDefinition {
  readonly key: string;
  readonly label: string;
  readonly kind: LibraryFieldKind;
}
export interface LibraryDefinition {
  readonly key: LibraryKey;
  readonly nameZh: string;
  readonly kind: LibraryKind;
  readonly entryTypes: readonly string[];
  readonly hasWorkGroups: boolean;
  readonly fields: readonly LibraryFieldDefinition[];
}
const text = (key: string, label: string): LibraryFieldDefinition => ({ key, label, kind: 'text' });
const list = (key: string, label: string): LibraryFieldDefinition => ({
  key,
  label,
  kind: 'textList',
});
export const LIBRARY_DEFINITIONS: readonly LibraryDefinition[] = [
  {
    key: 'ACTION',
    nameZh: '动作库',
    kind: 'DEDICATED',
    entryTypes: ['ACTION'],
    hasWorkGroups: false,
    fields: [],
  },
  {
    key: 'EXPRESSION',
    nameZh: '表情库',
    kind: 'DEDICATED',
    entryTypes: ['EXPRESSION'],
    hasWorkGroups: false,
    fields: [],
  },
  {
    key: 'SCENE',
    nameZh: '场景库',
    kind: 'DEDICATED',
    entryTypes: ['SCENE_TEMPLATE', 'LOCATION_TEMPLATE'],
    hasWorkGroups: true,
    fields: [],
  },
  {
    key: 'SHOT',
    nameZh: '镜头库',
    kind: 'GENERIC',
    entryTypes: ['SHOT'],
    hasWorkGroups: false,
    fields: [
      text('definition', '基础定义'),
      text('applicableScenes', '适用场景'),
      text('narrativeEffect', '叙事作用'),
      text('visualPsychology', '视觉心理效果'),
      list('relatedShotSizes', '景别关联'),
      list('relatedFocalLengths', '焦段关联'),
      text('cameraDirection', '机位 / 运动方向'),
      text('directorNotes', '导演使用说明'),
      text('promptDescription', 'Prompt 描述'),
    ],
  },
  {
    key: 'LIGHTING',
    nameZh: '光影库',
    kind: 'GENERIC',
    entryTypes: ['LIGHTING'],
    hasWorkGroups: false,
    fields: [
      text('definition', '名称 / 定义'),
      text('applicableScenes', '适用场景'),
      text('keyLight', '主光关系'),
      text('fillLight', '辅助光关系'),
      text('rimLight', '轮廓 / 背光关系'),
      text('lightDirection', '光线方向'),
      text('lightQuality', '光质 / 硬度'),
      text('contrast', '明暗关系'),
      text('colorTemperature', '色温 / 色彩关系'),
      text('shadowTraits', '阴影特征'),
      text('characterEffect', '人物表现'),
      text('environmentEffect', '环境表现'),
      text('narrativeEffect', '叙事效果'),
      text('promptDescription', 'Prompt 专业描述'),
    ],
  },
  {
    key: 'COSTUME',
    nameZh: '服装库',
    kind: 'GENERIC',
    entryTypes: ['COSTUME'],
    hasWorkGroups: true,
    fields: [
      { key: 'parts', label: '成套组成', kind: 'parts' },
      text('promptDescription', 'Prompt 描述'),
    ],
  },
  {
    key: 'PROP',
    nameZh: '道具库',
    kind: 'GENERIC',
    entryTypes: ['PROP'],
    hasWorkGroups: true,
    fields: [text('usageNotes', '使用说明'), text('promptDescription', 'Prompt 描述')],
  },
  {
    key: 'SOUND',
    nameZh: '声音库',
    kind: 'GENERIC',
    entryTypes: ['SOUND'],
    hasWorkGroups: true,
    fields: [text('usageNotes', '使用说明'), text('promptDescription', 'Prompt 描述')],
  },
  {
    key: 'IDIOM',
    nameZh: '俗语库',
    kind: 'GENERIC',
    entryTypes: ['IDIOM'],
    hasWorkGroups: false,
    fields: [
      text('meaning', '自然语言释意'),
      text('coreEmotion', '核心情绪 / 心理含义'),
      text('gaze', '眼神'),
      text('breath', '呼吸'),
      text('bodyState', '身体状态'),
      text('promptNote', 'Prompt 语义说明'),
      { key: 'expressionRefs', label: '关联表情', kind: 'expressionRefs' },
      { key: 'actionRefs', label: '关联动作', kind: 'actionRefs' },
    ],
  },
  {
    key: 'DIALOGUE',
    nameZh: '对话库',
    kind: 'DEDICATED',
    entryTypes: ['DIALOGUE'],
    hasWorkGroups: true,
    fields: [],
  },
];
const BY_KEY = new Map<string, LibraryDefinition>(LIBRARY_DEFINITIONS.map((d) => [d.key, d]));
export function getLibraryDefinition(key: string): LibraryDefinition | undefined {
  return BY_KEY.get(key);
}
export function libraryOfEntryType(entryType: string): LibraryDefinition | undefined {
  return LIBRARY_DEFINITIONS.find((d) => d.entryTypes.includes(entryType));
}
export const LIBRARY_LIMITS = {
  CATEGORY_MAX_DEPTH: 3,
  CATEGORY_NAME_MAX: 40,
  ENTRY_NAME_MAX: 100,
  DESCRIPTION_MAX: 2000,
  TEXT_FIELD_MAX: 2000,
  LIST_MAX_ITEMS: 20,
  LIST_ITEM_MAX: 100,
  PARTS_MAX: 20,
  REFS_MAX: 20,
  TAGS_MAX: 30,
  TAG_MAX: 40,
  LIST_PAGE_MAX: 200,
} as const;
