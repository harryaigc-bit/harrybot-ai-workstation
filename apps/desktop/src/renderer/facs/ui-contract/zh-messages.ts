import { FACS_AUTHORING_CATALOG } from '@hairuibo/ipc-contracts';
/**
 * Simplified Chinese texts of the FACS authoring workspace that are produced by data, not by markup:
 * validation issues, errors returned by Main, the draft lifecycle and the enumerations of the performance
 * panel. Technical identifiers (AU12, ONSET / PEAK / HOLD / RECOVERY, model names) are kept as they are.
 */
import type { DraftIssue, DraftIssueCode, ExpressionLaterality } from '@hairuibo/ipc-contracts';

type IpcErrorCategoryLike =
  'INVALID_INPUT' | 'NOT_FOUND' | 'FORBIDDEN' | 'UNAVAILABLE' | 'INTERNAL';

export const ISSUE_MESSAGE_ZH: Readonly<Record<DraftIssueCode, string>> = {
  NAME_REQUIRED: '请填写表情名称。',
  FIELD_TOO_LONG: '内容太长。',
  MODE_INVALID: '表情类型无效。',
  AU_CODE_INVALID: 'AU 编号无效，应类似 AU12。',
  AU_DUPLICATE: '这个 AU 已经添加过了。',
  AU_INTENSITY_RANGE: '强度必须在 0% 到 100% 之间。',
  AU_LATERALITY_INVALID: '侧别无效。',
  AU_LIMIT: 'AU 数量已达上限。',
  PHASE_TYPE_INVALID: '时间段类型无效。',
  PHASE_DUPLICATE: '这个时间段已经存在。',
  PHASE_DURATION_INVALID: '时长必须大于 0 秒。',
  VALUE_INVALID: '数值无效。',
  SHAPE_INVALID: '内容格式无效。',
};

const FIELD_ZH: Readonly<Record<string, string>> = {
  name: '名称',
  description: '描述',
  category: '分类',
  mode: '类型',
  emotionContext: '情绪背景',
  narrativeContext: '叙事背景',
  actingNotes: '表演备注',
  aus: 'AU 列表',
  auNumber: 'AU 编号',
  intensity: '强度',
  laterality: '侧别',
  phases: '动态时间段',
  phaseType: '时间段',
  duration: '时长',
  performanceNote: '时间段备注',
  performance: '表演协调',
  gazeDirection: '视线方向',
  gazeIntensity: '视线强度',
  blinkMode: '眨眼方式',
  blinkRate: '眨眼频率',
  jawState: '下颌状态',
  jawIntensity: '下颌强度',
  lipsState: '嘴唇状态',
  lipsIntensity: '嘴唇强度',
};

/** `aus[1].intensity` → `AU 列表 #2 · 强度`; unknown segments are kept as they are. */
export function describeIssuePath(path: string): string {
  if (path === '') return '';
  return path
    .split('.')
    .map((segment) => {
      const match = /^([A-Za-z]+)(?:\[(\d+)\])?$/.exec(segment);
      if (!match) return segment;
      const label = FIELD_ZH[match[1] ?? ''] ?? match[1] ?? segment;
      return match[2] === undefined ? label : `${label} #${Number(match[2]) + 1}`;
    })
    .join(' · ');
}

export function describeIssue(issue: DraftIssue): string {
  const field = describeIssuePath(issue.path);
  const message = ISSUE_MESSAGE_ZH[issue.code];
  return field === '' ? message : `${field}：${message}`;
}

const CJK = /[一-鿿]/u;

/**
 * A readable Chinese message for an error answered by Main. Messages that already contain Chinese are
 * kept; English technical text is never shown to the user as it is.
 */
export function errorMessageZh(
  error: { readonly category?: IpcErrorCategoryLike; readonly message: string },
  fallback: string,
): string {
  if (CJK.test(error.message)) return error.message;
  switch (error.category) {
    case 'NOT_FOUND':
      return '找不到这个表情，它可能已被删除。';
    case 'INVALID_INPUT':
      return '提交的内容无效，请检查后重试。';
    case 'FORBIDDEN':
      return '当前没有权限执行这个操作。';
    case 'UNAVAILABLE':
      return '这个功能暂时不可用。';
    default:
      return fallback;
  }
}

const RUNTIME_ERROR_ZH: Readonly<Record<string, string>> = {
  FACS_MAPPING_INVALID: '正式 FACS 头部的映射数据无效，无法驱动表情预览。',
  FACS_INVALID_VALUE: '强度必须在 0 到 1 之间。',
  FACS_SIDE_UNSUPPORTED: '这个 AU 不支持所选的侧别。',
  FACS_MORPH_NOT_WRITABLE: '这个形态键不能直接设置。',
  FACS_NOT_LOADED: '请先加载头部模型。',
  FACS_UNKNOWN_AU: '头部模型不支持这个 AU。',
  FACS_CAMERA_INVALID: '相机状态无效，已使用默认视角。',
};

/** A Chinese message for a FACS runtime failure (the English diagnostic text is never shown). */
export function runtimeErrorZh(error: unknown): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error ? String(error.code) : '';
  return RUNTIME_ERROR_ZH[code] ?? '头部预览出现问题，请重试。';
}

export const LATERALITY_LABEL_ZH: Readonly<Record<ExpressionLaterality, string>> = {
  left: '左侧',
  right: '右侧',
  bilateral: '双侧',
  unilateral: '单侧',
};

export const PHASE_LABEL_ZH: Readonly<Record<string, string>> = {
  ONSET: 'ONSET（起始）',
  PEAK: 'PEAK（峰值）',
  HOLD: 'HOLD（保持）',
  RECOVERY: 'RECOVERY（恢复）',
};

export const PHASE_NAME_ZH: Readonly<Record<string, string>> = {
  ONSET: '起始',
  PEAK: '峰值',
  HOLD: '保持',
  RECOVERY: '恢复',
};

export const GAZE_DIRECTION_ZH: Readonly<Record<string, string>> = {
  FORWARD: '正前方',
  LEFT: '向左',
  RIGHT: '向右',
  UP: '向上',
  DOWN: '向下',
  TARGET: '注视目标',
  AVERTED: '回避视线',
  CUSTOM: '自定义',
};
export const BLINK_MODE_ZH: Readonly<Record<string, string>> = {
  NONE: '不眨眼',
  NORMAL: '正常',
  INCREASED: '增多',
  SUPPRESSED: '抑制',
  CUSTOM: '自定义',
};
export const LIPS_STATE_ZH: Readonly<Record<string, string>> = {
  NEUTRAL: '中性',
  PRESSED: '抿紧',
  PARTED: '微张',
  PURSED: '撅起',
  TREMBLING: '颤抖',
  SMILING: '含笑',
  CUSTOM: '自定义',
};
export const JAW_STATE_ZH: Readonly<Record<string, string>> = {
  RELAXED: '放松',
  TIGHT: '紧绷',
  DROPPED: '下垂',
  SHIFTED: '偏移',
  CUSTOM: '自定义',
};

/** Short Chinese names of the knowledge pack's AUs (list rows, headers); the long description stays as the tooltip. */
const AU_NAME_ZH: Readonly<Record<string, string>> = {
  AU1: '内眉上扬',
  AU2: '外眉上扬',
  AU4: '皱眉',
  AU5: '上睑提升',
  AU6: '脸颊提升',
  AU7: '眼睑收紧',
  AU8: '双唇相向',
  AU9: '皱鼻',
  AU10: '上唇上提',
  AU11: '鼻唇沟加深',
  AU12: '嘴角上扬',
  AU13: '嘴角尖锐上提',
  AU14: '嘴角收紧',
  AU15: '嘴角下压',
  AU16: '下唇下压',
  AU17: '下巴上抬',
  AU18: '噘嘴',
  AU20: '嘴角横拉',
  AU21: '颈部绷紧',
  AU22: '双唇外翻',
  AU23: '双唇收紧',
  AU24: '双唇压紧',
  AU25: '双唇分开',
  AU26: '下颌下落',
  AU27: '张嘴拉伸',
  AU28: '吸入双唇',
  AU31: '咬紧下颌',
  AU38: '鼻孔张大',
  AU39: '鼻孔收窄',
  AU43: '闭眼',
  AU45: '眨眼',
  AU46: '单眼眨眼',
};

export const auNameZh = (code: string): string | null =>
  AU_NAME_ZH[code] ?? FACS_AUTHORING_CATALOG.find((action) => action.code === code)?.name ?? null;

/**
 * Chinese display text for the AU descriptions of the sealed knowledge pack (its own authored summaries). A
 * translation is used only while the pack still says exactly the English text it was written for; a changed
 * or new pack text is shown as the pack says it (never a stale translation).
 */
const AU_SUMMARY_ZH: Readonly<Record<string, { readonly en: string; readonly zh: string }>> = {
  AU1: { en: 'The inner ends of the eyebrows lift.', zh: '眉毛内侧端上提。' },
  AU2: { en: 'The outer ends of the eyebrows lift.', zh: '眉毛外侧端上提。' },
  AU4: { en: 'The eyebrows move down and draw together.', zh: '眉毛下压并向中间靠拢。' },
  AU5: { en: 'The upper eyelid lifts, widening the eye opening.', zh: '上眼睑上提，眼裂变宽。' },
  AU6: {
    en: 'The cheeks lift and skin around the outer eye gathers toward the eye.',
    zh: '脸颊上提，外眼角周围的皮肤向眼睛聚拢。',
  },
  AU7: { en: 'The eyelids tighten, narrowing the eye opening.', zh: '眼睑收紧，眼裂变窄。' },
  AU8: {
    en: 'The lips move toward each other, typically while parted.',
    zh: '双唇相互靠近，通常在唇部微张时出现。',
  },
  AU9: { en: 'The skin along the nose wrinkles upward.', zh: '鼻梁一带的皮肤向上皱起。' },
  AU10: { en: 'The upper lip lifts.', zh: '上唇上提。' },
  AU11: {
    en: 'The furrow running from the nose to the mouth corner deepens.',
    zh: '从鼻翼延伸到嘴角的沟纹加深。',
  },
  AU12: { en: 'The lip corners pull up and outward at an angle.', zh: '嘴角斜向上、向外拉动。' },
  AU13: {
    en: 'The lip corners pull up at a sharper, narrower angle.',
    zh: '嘴角以更尖锐、更窄的角度向上提起。',
  },
  AU14: {
    en: 'The lip corners tighten and draw inward; dimples may appear.',
    zh: '嘴角收紧并向内拉，可能出现酒窝。',
  },
  AU15: { en: 'The lip corners pull down.', zh: '嘴角向下拉。' },
  AU16: { en: 'The lower lip pulls down.', zh: '下唇向下拉。' },
  AU17: {
    en: 'The chin boss pushes up, raising the lower lip.',
    zh: '下巴隆起上推，带动下唇上抬。',
  },
  AU18: { en: 'The lips push forward into a pucker.', zh: '双唇向前撅起。' },
  AU20: { en: 'The lips stretch horizontally.', zh: '双唇向两侧水平拉伸。' },
  AU21: { en: 'The skin and cords of the neck tighten.', zh: '颈部的皮肤和肌腱绷紧。' },
  AU22: { en: 'The lips flare outward into a funnel shape.', zh: '双唇向外翻出，呈漏斗形。' },
  AU23: { en: 'The lips tighten and narrow.', zh: '双唇收紧变窄。' },
  AU24: { en: 'The lips press together.', zh: '双唇相互压紧。' },
  AU25: { en: 'The lips separate.', zh: '双唇分开。' },
  AU26: { en: 'The jaw lowers in a relaxed drop.', zh: '下颌放松地下落。' },
  AU27: {
    en: 'The jaw is pulled down, stretching the mouth wide open.',
    zh: '下颌被拉低，嘴巴大幅张开。',
  },
  AU28: { en: 'The lips are sucked in over the teeth.', zh: '双唇向内吸入，包住牙齿。' },
  AU31: { en: 'The jaw clenches shut.', zh: '下颌咬紧闭合。' },
  AU38: { en: 'The nostrils widen.', zh: '鼻孔张大。' },
  AU39: { en: 'The nostrils narrow.', zh: '鼻孔收窄。' },
  AU43: {
    en: 'The upper eyelid lowers, from slight droop to fully closed.',
    zh: '上眼睑下降，从轻微下垂到完全闭合。',
  },
  AU45: { en: 'A quick close-and-reopen of the eyes.', zh: '双眼快速闭上再睁开。' },
  AU46: {
    en: 'One eye closes briefly with a deliberate pause, then reopens.',
    zh: '单眼有意地短暂闭上，停顿后再睁开。',
  },
};

export function localizeAuSummary(code: string, summary: string): string {
  const entry = AU_SUMMARY_ZH[code];
  return entry !== undefined && entry.en === summary ? entry.zh : summary;
}

/** Codes that have a Chinese description (used by the test that compares them with the shipped pack). */
export const AU_SUMMARY_ZH_CODES: readonly string[] = Object.keys(AU_SUMMARY_ZH);
