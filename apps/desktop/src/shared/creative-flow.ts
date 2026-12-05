export const CREATIVE_CORE_VERSION = '1.0';
export const CREATIVE_KNOWLEDGE_VERSION = 'batch1-0.1.2+batch2a-0.1.0+batch2b-0.1.0';
export const CREATIVE_PACK_VERSION = 'harrybot-creative/1';

export const CREATIVE_STAGES = [
  ['C01', '意图', [], ['K01'], '目标、范围和硬约束'],
  ['C02', '概念', ['C01'], ['K01', 'K02'], '创作方向与选择代价'],
  ['C03', '主题情绪', ['C02'], ['K02', 'K03'], '主题问句与情绪转折'],
  ['C04', '初始角色', ['C02'], ['K03', 'K04'], '核心人物的冲突职责'],
  ['C05', '初始世界', ['C02'], ['K06', 'K07'], '因果所需的世界规则'],
  ['C06', '推演', ['C03', 'C04', 'C05'], ['K02', 'K05'], '选项、代价与后续影响'],
  ['C07', '梗概', ['C06'], ['K02'], '因果梗概'],
  ['C08', '大纲', ['C07'], ['K01', 'K02'], '幕／集、大纲与伏笔'],
  ['C09', '角色深化', ['C04', 'C08'], ['K03', 'K04', 'K09'], '角色关系、认知和状态'],
  ['C10', '空间', ['C05', 'C08'], ['K06', 'K07', 'K11'], '地图、通行路径与锚点'],
  ['C11', '分场', ['C08', 'C09', 'C10'], ['K02', 'K05'], '场卡、目的、转折与状态差'],
  ['C12', '文学剧本', ['C11'], ['K03', 'K05'], '场次绑定的正文'],
  ['C13', '重写验收', ['C12'], ['K02', 'K05', 'K16'], '修订意见与需复核场次'],
  ['C14', '视听风格', ['C08', 'C10'], ['K08', 'K14'], '色材光、机位与声音动机'],
  ['C15', '制作资产', ['C09', 'C10', 'C14'], ['K09', 'K10', 'K11'], '角色、场景和道具资产计划'],
  ['C16', '导演', ['C13', 'C15'], ['K12', 'K13'], 'Director Core 接入与导演计划'],
  ['C17', '生成', ['C16'], ['K10', 'K13', 'K15'], '生成小段与输入预检'],
  ['C18', '制作验收', ['C17'], ['K14', 'K15', 'K16'], '真实媒体与证据复核'],
] as const;

export type CreativeStageId = typeof CREATIVE_STAGES[number][0];
export type StageStatus = 'SIMULATED' | 'PENDING' | 'FAILED' | 'CANCELLED';

export interface CreativeStageResult {
  readonly id: CreativeStageId;
  readonly status: StageStatus;
  readonly inputs: readonly string[];
  readonly knowledgeIds: readonly string[];
  readonly artifact: string | null;
  readonly gaps: readonly string[];
}

export interface CreativeFlowStatus {
  readonly baseRevision: number;
  readonly platform: 'MOVIE' | 'SHORT_DRAMA';
  readonly coreVersion: string;
  readonly knowledgeVersion: string;
  readonly stages: readonly CreativeStageResult[];
  readonly stale: boolean;
  readonly running: boolean;
}

export interface CreativeCliProbe {
  readonly version: string;
  readonly mode: 'probe-only';
}
