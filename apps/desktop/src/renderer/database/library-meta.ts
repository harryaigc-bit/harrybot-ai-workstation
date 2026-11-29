/**
 * The ten professional libraries of the frozen 数据库 design (fixed order) and, for the six generic
 * ones, the validated professional fields an entry carries. The field list mirrors the registry of
 * the Library Catalog service (`library-definitions.ts`); a test keeps the two in step.
 */
import type { LibraryKeyDto } from '@hairuibo/ipc-contracts';
import type { IconName } from '../shell/icons.data';

export type LibraryFieldKind = 'text' | 'textList' | 'parts' | 'expressionRefs' | 'actionRefs';

export interface LibraryFieldMeta {
  readonly key: string;
  readonly label: string;
  readonly kind: LibraryFieldKind;
}

export interface LibraryMeta {
  readonly key: LibraryKeyDto;
  readonly name: string;
  readonly icon: IconName;
  readonly dotColor: string;
  readonly description: string;
  /** 通用库 + 作品事实: entries are used by a project through a project-local snapshot. */
  readonly hasWorkGroups: boolean;
  /** Name of the 通用库 group of a library that has work groups. */
  readonly globalName: string | null;
  /**
   * The page shows a peer 作品集 part (the project's own content) next to the general categories. Not the same as
   * `hasWorkGroups` (the Library Catalog's registry): 表情库 has one without project facts of the catalog, 对话库 has none.
   */
  readonly projectPart: boolean;
  /** Generic libraries only. */
  readonly fields: readonly LibraryFieldMeta[];
}

const text = (key: string, label: string): LibraryFieldMeta => ({ key, label, kind: 'text' });
const list = (key: string, label: string): LibraryFieldMeta => ({ key, label, kind: 'textList' });

export const LIBRARIES: readonly LibraryMeta[] = [
  {
    key: 'ACTION',
    name: '动作库',
    icon: 'play',
    dotColor: '#6366f1',
    description: '沿用 Action / ActionSequence：动作大类 → 子分类 → 最终动作。',
    hasWorkGroups: false,
    globalName: null,
    projectPart: true,
    fields: [],
  },
  {
    key: 'EXPRESSION',
    name: '表情库',
    icon: 'smile',
    dotColor: '#ec4899',
    description: 'FACS 系统（2D 资料、3D 编辑）、静态 / 动态表情分类与作品集表情。',
    hasWorkGroups: false,
    globalName: '通用表情库',
    projectPart: true,
    fields: [],
  },
  {
    key: 'SCENE',
    name: '场景库',
    icon: 'scene',
    dotColor: '#0ea5e9',
    description: '通用场景库，以及各作品的地图与场景。',
    hasWorkGroups: true,
    globalName: '通用场景库',
    projectPart: true,
    fields: [],
  },
  {
    key: 'SHOT',
    name: '镜头库',
    icon: 'video',
    dotColor: '#3b82f6',
    description: '导演专业镜头知识：景别、焦段、运镜、构图、镜头目的。',
    hasWorkGroups: false,
    globalName: null,
    projectPart: true,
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
    name: '光影库',
    icon: 'star',
    dotColor: '#f59e0b',
    description: '影视布光与光影语言知识库。',
    hasWorkGroups: false,
    globalName: null,
    projectPart: true,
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
    name: '服装库',
    icon: 'layers',
    dotColor: '#8b5cf6',
    description: '通用服装库（按服装类型）与各作品服装。',
    hasWorkGroups: true,
    globalName: '通用服装库',
    projectPart: true,
    fields: [
      { key: 'parts', label: '成套组成', kind: 'parts' },
      text('promptDescription', 'Prompt 描述'),
    ],
  },
  {
    key: 'PROP',
    name: '道具库',
    icon: 'cube',
    dotColor: '#14b8a6',
    description: '通用道具库（按道具类型）与各作品道具。',
    hasWorkGroups: true,
    globalName: '通用道具库',
    projectPart: true,
    fields: [text('usageNotes', '使用说明'), text('promptDescription', 'Prompt 描述')],
  },
  {
    key: 'SOUND',
    name: '声音库',
    icon: 'audio',
    dotColor: '#10b981',
    description: '通用声音库（按声音类型）与各作品声音。',
    hasWorkGroups: true,
    globalName: '通用声音库',
    projectPart: true,
    fields: [text('usageNotes', '使用说明'), text('promptDescription', 'Prompt 描述')],
  },
  {
    key: 'IDIOM',
    name: '俗语库',
    icon: 'chat',
    dotColor: '#f97316',
    description: '自然语言表达 → 专业表演语义的解释 / 路由层。',
    hasWorkGroups: false,
    globalName: null,
    projectPart: false,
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
    name: '对话库',
    icon: 'comment',
    dotColor: '#06b6d4',
    description: '通用对话与经典片段案例，按对话类型分类。',
    hasWorkGroups: true,
    globalName: '通用对话库',
    projectPart: false,
    fields: [],
  },
];

export const LIBRARY_BY_KEY: ReadonlyMap<LibraryKeyDto, LibraryMeta> = new Map(
  LIBRARIES.map((library) => [library.key, library]),
);

/** The library an entry type belongs to (undefined = not one of the ten). */
const ENTRY_TYPE_LIBRARY: Readonly<Record<string, LibraryKeyDto>> = {
  ACTION: 'ACTION',
  EXPRESSION: 'EXPRESSION',
  SCENE_TEMPLATE: 'SCENE',
  LOCATION_TEMPLATE: 'SCENE',
  SHOT: 'SHOT',
  LIGHTING: 'LIGHTING',
  COSTUME: 'COSTUME',
  PROP: 'PROP',
  SOUND: 'SOUND',
  IDIOM: 'IDIOM',
  DIALOGUE: 'DIALOGUE',
};

export function libraryOfEntryType(entryType: string): LibraryKeyDto | undefined {
  return ENTRY_TYPE_LIBRARY[entryType];
}
