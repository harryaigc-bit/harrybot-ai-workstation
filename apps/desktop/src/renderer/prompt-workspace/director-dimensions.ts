/** Read only saved public Director IR fields; older plans can supply their shot-level decisions. */
import type { PromptOutputLanguage } from '@hairuibo/prompt-domain';
type RecordValue = Record<string, unknown>;
const record = (value: unknown): RecordValue =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as RecordValue)
    : {};
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const strings = (value: unknown): string[] =>
  (Array.isArray(value) ? value : [value]).flatMap((item) =>
    typeof item === 'string' && item.trim() ? [item.trim()] : [],
  );

/** The host may have supplied the authored brief in a JSON envelope, rather than plain prose. */
function authoredText(value: unknown): string[] {
  return strings(value).flatMap((text) => {
    const original = text.split('\n\nSourced Director Asset References:')[0] ?? '';
    if (!original.trim().startsWith('{')) return [original];
    try {
      const context = record(JSON.parse(original));
      return ['userCreationText', 'authoredScript', 'userDirection'].flatMap((key) =>
        strings(context[key]),
      );
    } catch {
      return [];
    }
  });
}

export interface DirectorDimension {
  readonly id: string;
  readonly title: string;
  readonly fields: readonly { readonly label: string; readonly values: readonly string[] }[];
}

const ENGLISH_LABELS: Readonly<Record<string, string>> = {
  叙事: 'Narrative',
  空间: 'Space',
  主体: 'Subjects',
  节奏: 'Rhythm',
  摄影: 'Cinematography',
  光线: 'Lighting',
  表演: 'Performance',
  声音: 'Audio',
  目标: 'Objective',
  冲突: 'Conflict',
  节拍: 'Beats',
  片段意图: 'Segment intent',
  环境: 'Environment',
  位置: 'Positions',
  空间关系: 'Spatial relationships',
  角色: 'Characters',
  物件: 'Objects',
  引用关系: 'Reference relationships',
  节奏变化: 'Tempo changes',
  停顿: 'Pauses',
  片段时长: 'Segment duration',
  景别: 'Shot sizes',
  运镜: 'Camera movements',
  构图: 'Composition',
  镜头质感: 'Lens feeling',
  氛围: 'Atmosphere',
  色彩: 'Color',
  动作: 'Actions',
  表情: 'Facial expressions',
  视线: 'Gaze',
  呼吸: 'Breathing',
  肢体: 'Body',
  台词表演: 'Dialogue performance',
  台词: 'Dialogue',
  环境声: 'Ambience',
  音效: 'Sound effects',
  音乐: 'Music',
};
export function directorDimensions(
  source: unknown,
  options: { language?: PromptOutputLanguage; includeShotFallback?: boolean } = {},
): readonly DirectorDimension[] {
  const root = record(source);
  const ir = root['legacy'] === undefined ? root : record(root['legacy']);
  const direction = record(ir['globalDirection']);
  const scene = record(ir['scene']);
  const narrative = record(direction['narrativePriority']);
  const subjects = record(direction['subjectFocus']);
  const camera = record(direction['cinematographyIntent']);
  const visual = record(direction['visualStyle']);
  const performance = record(direction['performanceStyle']);
  const sound = record(direction['soundStyle']);
  const segments = options.includeShotFallback === false ? [] : list(ir['segments']).map(record);
  const shots = segments.flatMap((segment) => list(segment['shots']).map(record));
  const beats = options.includeShotFallback === false ? [] : list(ir['storyBeats']).map(record);
  const names = new Map(
    list(ir['subjects']).map((item) => {
      const subject = record(item);
      return [subject['id'], strings(record(subject['identity'])['name'])[0]];
    }),
  );
  const shotValues = (group: string, key: string): string[] =>
    shots.flatMap((shot) => strings(record(shot[group])[key]));
  const field = (label: string, ...values: unknown[]): DirectorDimension['fields'][number] => ({
    label,
    values: [...new Set(values.flatMap(strings))],
  });
  const dimensions: DirectorDimension[] = [
    {
      id: 'narrative',
      title: '叙事',
      fields: [
        field('目标', authoredText(narrative['objective'])),
        field('冲突', narrative['conflict']),
        field(
          '节拍',
          narrative['beats'],
          beats.flatMap((beat) => strings(beat['event'])),
        ),
        field(
          '片段意图',
          segments.flatMap((segment) => strings(segment['narrativePurpose'])),
        ),
      ],
    },
    {
      id: 'space',
      title: '空间',
      fields: [
        field(
          '环境',
          scene['environment'],
          shots.flatMap((shot) => strings(shot['setting'])),
        ),
        field('位置', scene['characterPositions']),
        field('空间关系', scene['spatialRelations']),
      ],
    },
    {
      id: 'subject',
      title: '主体',
      fields: [
        field(
          '角色',
          strings(subjects['characters']).map((id) => names.get(id) ?? id),
          [...names.values()],
        ),
        field('物件', subjects['objects']),
        field('引用关系', subjects['referenceRelations']),
      ],
    },
    {
      id: 'rhythm',
      title: '节奏',
      fields: [
        field('节奏', direction['pacing']),
        field('节奏变化', direction['tempoChanges']),
        field('停顿', direction['pausePoints']),
        field(
          '片段时长',
          segments.flatMap((segment, index) =>
            typeof segment['durationSeconds'] === 'number' &&
            Number.isFinite(segment['durationSeconds'])
              ? [`片段 ${index + 1}：${segment['durationSeconds']} 秒`]
              : [],
          ),
        ),
      ],
    },
    {
      id: 'cinematography',
      title: '摄影',
      fields: [
        field('景别', camera['shotSizes'], shotValues('camera', 'shotSize')),
        field('运镜', camera['cameraMovements'], shotValues('camera', 'movement')),
        field('构图', camera['composition'], shotValues('camera', 'composition')),
        field('镜头质感', camera['lensFeeling']),
      ],
    },
    {
      id: 'lighting',
      title: '光线',
      fields: [
        field('光线', visual['lighting'], shotValues('lighting', 'cues')),
        field('氛围', visual['atmosphere'], scene['atmosphere']),
        field('色彩', visual['colorLanguage']),
      ],
    },
    {
      id: 'performance',
      title: '表演',
      fields: [
        field(
          '动作',
          performance['actions'],
          shots.flatMap((shot) =>
            list(record(shot['actions'])['events']).flatMap((event) =>
              strings(record(event)['description']),
            ),
          ),
        ),
        field('表情', performance['facialExpressions'], shotValues('performance', 'expressions')),
        field('视线', performance['gaze'], shotValues('performance', 'gaze')),
        field('呼吸', performance['breathing'], shotValues('performance', 'breathing')),
        field('肢体', shotValues('performance', 'body')),
        field('台词表演', performance['dialoguePerformance']),
      ],
    },
    {
      id: 'audio',
      title: '声音',
      fields: [
        field(
          '台词',
          sound['dialogue'],
          shots.flatMap((shot) =>
            list(record(shot['sound'])['dialogue']).flatMap((line) =>
              strings(record(line)['text']),
            ),
          ),
        ),
        field(
          '环境声',
          sound['ambience'],
          shotValues('sound', 'ambience'),
          segments.flatMap((segment) => strings(record(segment['sound'])['soundscape'])),
        ),
        field(
          '音效',
          sound['soundEffects'],
          shotValues('sound', 'diegeticEffects'),
          shotValues('sound', 'objectSounds'),
        ),
        field(
          '音乐',
          sound['music'],
          segments.flatMap((segment) => strings(record(segment['sound'])['music'])),
        ),
      ],
    },
  ].map((dimension) => ({
    ...dimension,
    title:
      options.language === 'en'
        ? (ENGLISH_LABELS[dimension.title] ?? dimension.title)
        : dimension.title,
    fields: dimension.fields
      .filter((item) => item.values.length > 0)
      .map((item) => ({
        ...item,
        label: options.language === 'en' ? (ENGLISH_LABELS[item.label] ?? item.label) : item.label,
      })),
  }));
  return dimensions.some((dimension) => dimension.fields.length > 0) ? dimensions : [];
}
