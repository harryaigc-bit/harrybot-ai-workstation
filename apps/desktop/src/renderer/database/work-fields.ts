import { LIBRARY_BY_KEY } from './library-meta';
export interface WorkFieldMeta {
  readonly key: string;
  readonly label: string;
}
const DEDICATED: Readonly<Record<string, readonly WorkFieldMeta[]>> = {
  EXPRESSION: [
    { key: 'triggers', label: '触发词（剧本自动命中，逗号分隔）' },
    { key: 'facsComposition', label: 'AU 组合（如 AU6 + AU12）' },
    { key: 'emotionContext', label: '情绪与剧情场合' },
    { key: 'promptDescription', label: 'Prompt 描述' },
  ],
  ACTION: [
    { key: 'triggers', label: '触发词（剧本自动命中，逗号分隔）' },
    { key: 'actionDescription', label: '动作说明' },
    { key: 'bodyRegion', label: '身体部位 / 参与者' },
    { key: 'promptDescription', label: 'Prompt 描述' },
  ],
  SCENE: [
    { key: 'sceneDescription', label: '场景说明' },
    { key: 'lightingNote', label: '时间与光线' },
    { key: 'promptDescription', label: 'Prompt 描述' },
  ],
};
export function workFieldsOf(libraryKey: string): readonly WorkFieldMeta[] {
  const dedicated = DEDICATED[libraryKey];
  if (dedicated !== undefined) return dedicated;
  return (LIBRARY_BY_KEY.get(libraryKey as never)?.fields ?? []).map((field) => ({
    key: field.key,
    label: field.label,
  }));
}
