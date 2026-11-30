import type { ReferenceWorkScope } from '@hairuibo/ipc-contracts';

export function writingTrackGuidance(category: ReferenceWorkScope['creativeProfile'] | null): string | undefined {
  if (category === 'MOVIE') {
    return '电影台（MOVIE）：用幕、场、节拍推进人物选择和内外冲突，保留有叙事作用的停顿、余韵和潜台词。资料检索传当前 storyId，使用电影和通用资料。';
  }
  if (category === 'SHORT_DRAMA') {
    return [
      '抖音短剧台（SHORT_DRAMA）：按集、场、节拍写作。开篇尽快交代人物处境或冲突，集尾停在明确的未完成动作、危险、误会、身份揭示或关系推进。资料检索传当前 storyId，使用短剧和通用资料。',
      '剧本正文按集号排序。中文数字集标题单独成行；场标题用集号-场号、地点、时间、内外景，例如 1-1茶馆夜内；紧接出场人物行，用中文逗号分隔，并列入实际发声的 OS/VO 人物。',
      '动作以 △ 开头，每行一个可表演的动作。重要角色首次亮相给出可见特征并加 〖字幕：姓名/身份〗。对白顶格写 人物名（语气或动作）：台词；OS 依附具体人物；画外对白和拟音用 〖VO〗，同一行只用一种声音标记。',
      '集尾另起一行写（本集完）。保留真实场次 sceneId 与场景、道具绑定，制作需求单独写成笔记或 NOTE。只在用户要求提交正文时用 exportScript 的 douyin_submission 格式。',
      '长篇投稿另外准备项目基础资料、简介、覆盖全剧的分阶段大纲、主要人设及具体卡点说明，按用户选定的投递类型核对要求。',
    ].join('\n');
  }
  return undefined;
}
