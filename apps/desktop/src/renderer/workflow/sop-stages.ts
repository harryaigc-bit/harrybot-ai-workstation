import { counts, type WorkPreparation } from './ProductionPreparation';

export interface SopPhaseMeta {
  readonly phase: 1 | 2 | 3;
  readonly title: string;
  readonly shortTitle: string;
  readonly count: number;
}

export interface SopStageDef {
  readonly id: string;
  readonly shortNo: string;
  readonly shortLabel: string;
  readonly title: string;
  readonly phase: 1 | 2 | 3;
  readonly targetLabel: string;
  readonly moduleName: string;
  readonly secondaryLabel?: string;
}

export const SOP_PHASE_META: readonly SopPhaseMeta[] = [
  { phase: 1, title: '前期立项与设定', shortTitle: '前期立项与设定', count: 4 },
  { phase: 2, title: '剧作与规划', shortTitle: '剧作与规划', count: 3 },
  { phase: 3, title: '资产与成片', shortTitle: '资产与成片', count: 3 },
];

export const SOP_STAGE_DEFS: readonly SopStageDef[] = [
  { id: 'SOP-01', shortNo: '01', shortLabel: '立项', title: '立项与赛道定位', phase: 1, targetLabel: '去写作台 · 故事定位', moduleName: '写作台' },
  { id: 'SOP-02', shortNo: '02', shortLabel: '梗概', title: '简介与故事梗概', phase: 1, targetLabel: '去写作台 · 故事梗概', moduleName: '写作台' },
  { id: 'SOP-03', shortNo: '03', shortLabel: '世界观', title: '世界观与核心规则', phase: 1, targetLabel: '去写作台 · 世界观', moduleName: '写作台' },
  { id: 'SOP-04', shortNo: '04', shortLabel: '人物', title: '人物档案与分场造型', phase: 1, targetLabel: '去角色库精修', moduleName: '角色库' },
  { id: 'SOP-05', shortNo: '05', shortLabel: '分场大纲', title: '分场大纲与戏剧节拍', phase: 2, targetLabel: '去写作台补齐', moduleName: '写作台' },
  { id: 'SOP-06', shortNo: '06', shortLabel: '剧本正文', title: '文学剧本正文与连戏', phase: 2, targetLabel: '去写作台 · 剧本', moduleName: '写作台' },
  { id: 'SOP-07', shortNo: '07', shortLabel: '场景道具', title: '场景与道具设计规划', phase: 2, targetLabel: '去资料库设计', moduleName: '资料库' },
  { id: 'SOP-08', shortNo: '08', shortLabel: '四视图声纹', title: '四视图、参考图与声纹', phase: 3, targetLabel: '去角色库完善资产', moduleName: '角色库', secondaryLabel: '资料库资产' },
  { id: 'SOP-09', shortNo: '09', shortLabel: '分段提示词', title: '作品集分段与导演提示词', phase: 3, targetLabel: '去提示词工作台', moduleName: '提示词' },
  { id: 'SOP-10', shortNo: '10', shortLabel: '视频成片', title: '分场视频渲染与成片', phase: 3, targetLabel: '去作品集成片', moduleName: '作品集', secondaryLabel: '生产执行队列' },
];

export function stageMetric(stageId: string, work: WorkPreparation): string {
  const { profile, scenes } = work;
  const totals = counts(scenes);
  const scripted = scenes.filter((scene) => scene.script === 'saved').length;
  const totalScenes = Math.max(profile.outline.scenes, scenes.length);
  const createdPeople = profile.people.filter((person) => person.created).length;
  const totalLooks = profile.people.reduce((sum, person) => sum + person.looks.length, 0);
  const readyLooks = profile.people.reduce(
    (sum, person) => sum + person.looks.filter((look) => look.missingViews.length === 0).length,
    0,
  );
  const voiceprints = profile.people.filter((person) => person.voiceprintSaved).length;
  const visuals = profile.materials.filter((item) => item.kind !== 'SOUND');
  const savedVisualEntries = visuals.filter((item) => item.entrySaved).length;
  const savedVisualImages = visuals.filter((item) => item.imageSaved).length;

  switch (stageId) {
    case 'SOP-01':
      return `${work.formatTrack === 'SHORT_DRAMA' ? '抖音短剧台' : '电影台'} · 《${work.title}》`;
    case 'SOP-02':
      return profile.introductionSaved ? '作品一句话梗概与故事简介已保存' : '尚未填写作品简介与故事梗概';
    case 'SOP-03':
      return profile.worldEntries > 0 ? `已录入 ${profile.worldEntries} 条世界观设定` : '尚未建立世界观设定条目';
    case 'SOP-04':
      return `已入库角色 ${createdPeople}/${profile.people.length} 名 · 分场造型 ${totalLooks} 套`;
    case 'SOP-05':
      return `${profile.outline.acts} 幕／集 · ${profile.outline.scenes} 场 · 节拍完成 ${profile.outline.scenesWithBeats ?? 0}/${profile.outline.scenes} 场`;
    case 'SOP-06':
      return `剧本已关联 ${scripted}/${totalScenes} 场 · 已写正文 ${work.authoredSceneCount} 场`;
    case 'SOP-07':
      return `场景与道具条目 ${savedVisualEntries}/${visuals.length} 项已建立`;
    case 'SOP-08':
      return `四视图完整 ${readyLooks}/${totalLooks} · 声纹 ${voiceprints}/${createdPeople} · 参考图 ${savedVisualImages}/${visuals.length}`;
    case 'SOP-09':
      return `分场 ${totals.segmented}/${scenes.length} · 提示词就绪 ${totals.prompts}/${totals.segments} 段`;
    case 'SOP-10':
      return `视频就绪 ${totals.ready}/${totals.segments} 段 · 成片与渲染由作品集／ComfyUI 统筹`;
    default:
      return '';
  }
}

export function stageSuggestions(
  stageDef: SopStageDef,
  work: WorkPreparation,
  missing: readonly string[],
): readonly { readonly label: string; readonly prompt: string }[] {
  const title = `《${work.title}》`;
  if (missing.length > 0) {
    const topItem = missing[0]!;
    return [
      {
        label: `补齐 ${stageDef.id} 缺项：${topItem.slice(0, 26)}${topItem.length > 26 ? '…' : ''}`,
        prompt: `请协助推进作品${title}的 ${stageDef.id}（${stageDef.title}），优先补齐以下缺项：${missing.slice(0, 4).join('；')}。`,
      },
      {
        label: `全面核对 ${stageDef.shortLabel} 质量与一致性`,
        prompt: `请检查作品${title}当前在 ${stageDef.id}（${stageDef.title}）的已入库内容是否完整连贯，并列出具体改进方案。`,
      },
    ];
  }
  return [
    {
      label: `复核${title}${stageDef.shortLabel}内容`,
      prompt: `作品${title}的 ${stageDef.id}（${stageDef.title}）已达标，请帮忙复核关键细节与下一阶段衔接。`,
    },
    {
      label: `准备进入下一 SOP 阶段`,
      prompt: `请基于作品${title}已完成的 ${stageDef.id}（${stageDef.title}），规划下一步进入后续 SOP 阶段的重点工作。`,
    },
  ];
}
