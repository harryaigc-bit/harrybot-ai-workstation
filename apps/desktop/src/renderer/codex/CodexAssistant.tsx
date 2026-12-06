import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { ShellProject } from '../shell/shell-types';
import type { AssistantProvider, CodexView, HairuiboCodexApi } from '../../shared/codex';
import type { ExchangeApplyResult, ExchangeExportResult, ExchangeSopStageEvidence } from '../../shared/gemini-exchange';
import './codex-assistant.css';
import { readAssistantPage, flushAssistantWriting } from './page-context';
import { emitStructureChanged } from '../shell/structure-events';
import { emitIntroChanged } from '../work-intro/events';
import { AntigravityModelPicker } from './AntigravityModelPicker';
import { OllamaModelRecommendations } from './OllamaModelRecommendations';
import { ASSISTANT_COMPOSE_EVENT, type AssistantComposeDetail } from './assistant-compose';
import {
  type AvoidZone,
  useAssistantAvoidZones,
  useAssistantDockTarget,
  useHasOpenModalDialog,
} from './assistant-dock';
import { groupMessages } from './message-groups';
import { CreativeBriefCard } from './CreativeBriefCard';
import { bareCreativeRequest, followCreativeBrief, shouldOpenCreativeBrief, syncCreativeBrief } from './creative-brief-flow';
import { AssistantMessageBody } from './AssistantMessageBody';
import { formatActivityText, formatFriendlyError } from './assistant-message-format';
import { downloadTextFile, formatConversationMarkdown } from './conversation-export';
import { ExchangeDialog } from '../writing-desk/creative-pack/ExchangeDialog';
import { describeIpcError } from '../shell/ipc-error';
import {
  ASSISTANT_PROVIDER_EVENT,
  readDefaultAssistantProvider,
  writeDefaultAssistantProvider,
  FLOATING_ORB_EVENT,
  readFloatingOrbVisible,
} from '../shell/shell-preferences';


const GENERAL = 'general-character-library';
const ORB_SIZE = 44;
const ORB_MARGIN_Y_TOP = 50;
const ORB_MARGIN_Y_BOTTOM = 18;
const DRAWER_WIDTH_KEY = 'hairuibo.assistant.drawerWidth';
const DRAWER_PINNED_KEY = 'hairuibo.assistant.drawerPinned';
const ORB_POS_V2_KEY = 'hairuibo.codex.ball.v2';

type OrbSide = 'left' | 'right';
type OrbPlacement = { readonly side: OrbSide; readonly y: number };

const EMPTY: CodexView = {
  revision: -1,
  projectId: null,
  status: 'disconnected',
  account: null,
  threadId: null,
  model: null,
  models: [],
  messages: [],
  error: null,
};

const STATUS: Record<CodexView['status'], string> = {
  disconnected: '未连接',
  connecting: '连接中',
  ready: '已连接',
  running: '执行中',
  stopping: '正在停止',
  error: '连接需检查',
};

type StarterCard = {
  readonly title: string;
  readonly description: string;
  readonly tag: string;
  readonly prompt: string;
};

type EmptyModuleMeta = {
  readonly badge: string;
  readonly subtitle: string;
};

const DEFAULT_EMPTY_META: EmptyModuleMeta = {
  badge: '工作流 · 全片总控',
  subtitle: '总览四阶段进度、资产补齐、分段规划与导出检查',
};

const MODULE_EMPTY_META: Readonly<Record<string, EmptyModuleMeta>> = {
  portfolio: {
    badge: '作品集 · 分场制作',
    subtitle: '围绕时间线分段、素材绑定与生视频前核验快速发起',
  },
  writing: {
    badge: '写作台 · 故事创作',
    subtitle: '围绕双轨大纲、分场剧本与世界观连续性快速推进',
  },
  characters: {
    badge: '角色库 · 人物资产',
    subtitle: '覆盖四视图、声纹、换装时间线与特征行为档案',
  },
  prompts: {
    badge: '提示词 · 导演内核',
    subtitle: '适配电影台/短剧台双轨、6 种模式与视频模型规范',
  },
  database: {
    badge: '数据库 · v9 专业库',
    subtitle: '涵盖十大专业库检索、作品复制与 FACS 表情参考',
  },
  comfyui: {
    badge: 'ComfyUI · 本地与云端',
    subtitle: '排查连接与 Colab 算力、工作流槽位及任务恢复',
  },
  workflow: DEFAULT_EMPTY_META,
};

const WORKFLOW_STARTERS: readonly StarterCard[] = [
  {
    title: '盘点全片制作缺口',
    tag: '进度总览',
    description: '按写作、角色、提示词与作品集列优先待办',
    prompt:
      '帮我按工作站四阶段（写作台、角色与视觉资产、分场提示词、作品集时间线）盘点当前作品缺项，用清晰清单列出下一步优先做什么。',
  },
  {
    title: '核对角色资产与声纹',
    tag: '角色资产',
    description: '清点缺四视图、声纹或场景道具图的对象',
    prompt:
      '核对当前作品主要出场角色与核心场景/道具的视觉与声纹缺口，先列出待生成清单供我确认，再按确认范围补齐。',
  },
  {
    title: '按剧本规划分场分段',
    tag: '分场分段',
    description: '梳理已保存场次并规划合理段落与时长',
    prompt:
      '梳理当前作品已保存的剧本场次，列出尚未分段的场次与建议分段时长方案；开始写入分段前先向我确认选择智能分段还是手动分段。',
  },
  {
    title: '核验绑定与导出阻断项',
    tag: '就绪核验',
    description: '检查素材绑定、提示词采用与导出前置条件',
    prompt:
      '核对各分场制作段的角色造型、场景道具绑定与提示词采用状态，并检查工作流导出或视频生成前是否还有阻断项。',
  },
];

const MODULE_STARTERS: Readonly<Record<string, readonly StarterCard[]>> = {
  prompts: [
    {
      title: '扩写当前分镜提示词',
      tag: '导演润色',
      description: '补足景别、运镜、光线与表演细节',
      prompt:
        '根据当前场次剧本、所选平台（电影台/短剧台）与生成模式（t2v/i2v/fl2v/r2v/v2v/rv2v），帮我润色成兼具景别、运镜、光线与表演细节的视频提示词。',
    },
    {
      title: '检查景别与情绪弧线',
      tag: '连贯性',
      description: '复核连续镜头景别运镜衔接与情绪递进',
      prompt:
        '检查当前连续镜头的景别变化、运镜方向衔接与角色情绪弧线是否连贯，给出导演级修正建议。',
    },
    {
      title: '按目标视频模型适配',
      tag: '模型适配',
      description: '针对 H3 / Seedance / Kling / Veo / Omni 调优',
      prompt:
        '结合当前选用的视频模型与平台画幅要求，优化提示词结构、语言表达与单段时长控制，避免超出模型参考素材与时长上限。',
    },
    {
      title: '检索 v9 参考库配镜',
      tag: '资料检索',
      description: '按当前作品赛道匹配镜头、光影与动作写法',
      prompt:
        '按当前作品赛道（电影台/短剧台）检索 v9 参考资料库中的镜头、光影、动作与表情参考，为当前画面推荐最贴近的组合写法。',
    },
  ],
  writing: [
    {
      title: '补全大纲目的与节拍',
      tag: '大纲',
      description: '按电影/短剧节奏补齐下一场目的与 3–5 节拍',
      prompt:
        '结合当前作品赛道（电影台/短剧台）、世界观与人物设定，帮我把下一场的场景目的（purpose）、核心冲突与 3–5 个剧情节拍补全到大纲中。',
    },
    {
      title: '排查剧本连续性与格式',
      tag: '剧本校验',
      description: '检查时间线道具矛盾及短剧送审稿规范',
      prompt:
        '梳理已保存的剧本场次，排查时间线、道具、人物动机是否存在前后矛盾；若为短剧作品，顺带对照抖音送审稿规范检查场号、地点、时间与内外景标记。',
    },
    {
      title: '深化对白与戏剧冲突',
      tag: '润色',
      description: '强化当前场次潜台词、动作描写与情绪张力',
      prompt:
        '针对当前正在编辑的剧本场次，强化人物潜台词、对白节奏与动作描写，在不偏离大纲节拍的前提下提升戏剧冲突。',
    },
    {
      title: '完善世界观与阵营档案',
      tag: '世界观',
      description: '沉淀 7 张世界观卡片、阵营成员与时间线',
      prompt:
        '把当前剧本里出现的地点、时代规则、特殊机制与关键阵营整理进世界观设定与阵营档案，便于同步到角色关系图与世界地图。',
    },
  ],
  characters: [
    {
      title: '核对四视图与声纹缺口',
      tag: '视觉声纹',
      description: '盘点缺四视图、Nano 精修或 Kokoro 声纹角色',
      prompt:
        '检查当前作品主要出场角色是否缺四视图、Nano 真人精修或 Kokoro 声纹档案，先列出缺口清单与建议方案，经我确认后再执行生图或精修。',
    },
    {
      title: '规划多造型与成长线',
      tag: '造型换装',
      description: '核对外貌服装一致、跨场换装与 6 阶段成长线',
      prompt:
        '核对当前角色各阶段形象的外貌特征、服装与随身物描写是否前后统一，并梳理跨场换装节点与成长时间线（0–60 岁+）缺项。',
    },
    {
      title: '提取招牌动作与微表情',
      tag: '特征行为',
      description: '从剧本梳理分拍招牌序列、习惯动作与 FACS',
      prompt:
        '结合当前角色性格与出场剧本，整理招牌动作序列（含剧本触发词与分拍描述）、常驻习惯小动作和典型 FACS 微表情，便于存入特征行为库。',
    },
    {
      title: '梳理人物关系与阵营网',
      tag: '关系图谱',
      description: '整理正向/对立/中性双向边并同步关系图',
      prompt:
        '按剧情发展整理核心角色与配角之间的双向人物关系（区分正向/对立/中性及阵营归属），列出可同步写入关系图谱的边清单。',
    },
  ],
  portfolio: [
    {
      title: '补齐分场与提示词',
      tag: '时间线',
      description: '排查缺失分段、未采用提示词及双轨缺口',
      prompt:
        '排查当前分场的时间线分段、提示词采用状态与镜头时长分配，按作品所属轨道（电影台/短剧台）列出需要补齐的段落清单；如尚未分段，先询问我选择智能分段还是手动分段。',
    },
    {
      title: '核对人景物与换装绑定',
      tag: '资产绑定',
      description: '检查各段角色造型、场景与道具参考图挂载',
      prompt:
        '核对当前分场各制作段引用的角色形象（含跨场换装）、场景与道具参考图是否已完整绑定，标出仍为待生图或漏绑的条目清单。',
    },
    {
      title: '优化首尾帧与节奏衔接',
      tag: '视觉节奏',
      description: '复核各段时长、首尾帧过渡与生成模式适配',
      prompt:
        '检查当前时间线各段时长分布、首尾帧衔接与所选视频生成模式（t2v/i2v/fl2v/r2v/v2v/rv2v）是否合理，给出导演级节奏与过渡优化建议。',
    },
    {
      title: '生视频前就绪核验',
      tag: '出片前检',
      description: '校验模型上限与素材完备度，确认后再入队',
      prompt:
        '按当前分场检查是否满足视频生成前置条件（分段提示词、首尾帧/参考图数量上限、单段时长与素材完备度），输出就绪清单与阻断项；仅做核验，未经我明确确认不要自动提交视频生成队列。',
    },
  ],
  database: [
    {
      title: '按赛道检索镜头与光影',
      tag: '镜头光影',
      description: '从 v9 库匹配贴合作品氛围的镜头与布光',
      prompt:
        '按当前作品所属赛道（电影台/短剧台）与目标情绪，在 v9 镜头库和光影库中推荐最贴合的参考组合与 @ 引用建议。',
    },
    {
      title: '匹配动作与 FACS 微表情',
      tag: '表演参考',
      description: '根据剧情反应推荐动作序列与 AU 肌肉组合',
      prompt:
        '根据当前剧情表演需求，在动作库、表情库（含 FACS AU 动作单元）与俗语库中推荐精准的肢体与微表情组合。',
    },
    {
      title: '筛选场景与服装道具',
      tag: '美术参考',
      description: '筛选相近通用条目，便于复制到目标作品库',
      prompt:
        '结合当前作品的时代背景与美术风格，筛选相近的场景、服装与道具参考条目，列出建议复制到本作品专属库的清单。',
    },
    {
      title: '整理可复用通用库条目',
      tag: '沉淀总库',
      description: '将常用模板规范化并准备同步通用总库',
      prompt:
        '把我常用的镜头、光影或场景道具模板整理为结构化标准条目，方便写入自建库或同步到通用总库跨项目复用。',
    },
  ],
  comfyui: [
    {
      title: '排查连接与 Colab 算力',
      tag: '环境诊断',
      description: '核对 ComfyUI 地址、GPU 实例与映射状态',
      prompt:
        '帮我排查当前 ComfyUI 连接状态与 Colab 云端 GPU 环境配置，列出需要检查的端口映射、实例状态或启动步骤。',
    },
    {
      title: '检查导出工作流与槽位',
      tag: '模板校验',
      description: '核对工作流 JSON / 完整包的输入参数映射',
      prompt:
        '帮我检查即将导入 ComfyUI 的工作流模板与参数槽位（Prompt、参考图、分辨率、帧数与步数）是否存在缺失或映射风险。',
    },
    {
      title: '核对生视频模型与超分',
      tag: '模型预设',
      description: '对照 H3 / Wan 2.2 核对显存、时长与超分',
      prompt:
        '结合当前任务使用的视频模型预设（如 MiniMax H3、Wan 2.2 等），帮我核对显存要求、单段时长限制与超分配置建议。',
    },
    {
      title: '梳理失败任务与重试',
      tag: '任务恢复',
      description: '定位中断队列项并给出最小化补跑方案',
      prompt:
        '帮我梳理当前 ComfyUI 生成任务队列中的异常、超时或待补跑项，给出最小化重试与结果回流建议；未经我确认不自动重新提交任务。',
    },
  ],
};

function GeneratedImage({ id, api, label }: { id: string; api: HairuiboCodexApi; label: string }): React.ReactElement {
  const [source, setSource] = useState('');
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    void api.image(id)
      .then((value) => {
        if (live) setSource(value);
      })
      .catch(() => {
        if (live) setFailed(true);
      });
    return () => {
      live = false;
    };
  }, [id, api]);
  if (failed) return <p>图片暂时无法读取。</p>;
  if (!source) return <p>正在载入图片…</p>;
  const extension = source.startsWith('data:image/jpeg')
    ? 'jpg'
    : source.startsWith('data:image/webp')
      ? 'webp'
      : 'png';
  return (
    <figure className="hrb-codex-image">
      <img src={source} alt={`${label} 生成的图片`} />
      <a href={source} download={`hairuibo-${id}.${extension}`}>
        下载图片
      </a>
    </figure>
  );
}

function clampOrbY(y: number): number {
  const maxY = Math.max(ORB_MARGIN_Y_TOP, window.innerHeight - ORB_SIZE - ORB_MARGIN_Y_BOTTOM);
  return Math.round(Math.max(ORB_MARGIN_Y_TOP, Math.min(maxY, y)));
}

function defaultOrbY(activeModule: string): number {
  if (activeModule === 'prompts') return clampOrbY(112);
  if (activeModule === 'database') return clampOrbY(window.innerHeight * 0.48);
  return clampOrbY(window.innerHeight * 0.52);
}

function readOrbPlacement(activeModule: string): OrbPlacement {
  const fallback: OrbPlacement = { side: 'right', y: defaultOrbY(activeModule) };
  try {
    const raw = JSON.parse(localStorage.getItem(ORB_POS_V2_KEY) ?? 'null') as unknown;
    if (raw && typeof raw === 'object') {
      const modEntry = (raw as Record<string, unknown>)[activeModule];
      if (modEntry && typeof modEntry === 'object') {
        const side = (modEntry as { side?: unknown }).side === 'left' ? 'left' : 'right';
        const y = (modEntry as { y?: unknown }).y;
        if (typeof y === 'number') return { side, y: clampOrbY(y) };
      }
    }
    const legacy: unknown = JSON.parse(localStorage.getItem('hairuibo.codex.ball') ?? 'null');
    if (legacy && typeof legacy === 'object' && 'y' in legacy && typeof legacy.y === 'number') {
      return { side: 'right', y: clampOrbY(legacy.y) };
    }
  } catch {
    /* Position is optional device-local UI state. */
  }
  return fallback;
}

function writeOrbPlacement(activeModule: string, placement: OrbPlacement): void {
  try {
    const current = JSON.parse(localStorage.getItem(ORB_POS_V2_KEY) ?? '{}') as Record<
      string,
      OrbPlacement
    >;
    current[activeModule] = placement;
    localStorage.setItem(ORB_POS_V2_KEY, JSON.stringify(current));
  } catch {
    /* Optional device preference */
  }
}

function readDrawerWidth(): number {
  try {
    const n = Number(localStorage.getItem(DRAWER_WIDTH_KEY));
    if (Number.isFinite(n) && n >= 360 && n <= 560) return Math.round(n);
  } catch {
    /* Optional */
  }
  return 420;
}

function readDrawerPinned(): boolean {
  try {
    return localStorage.getItem(DRAWER_PINNED_KEY) === 'true';
  } catch {
    return false;
  }
}

/** Shifts the edge orb vertically if it intersects any registered avoid zone on the same edge. */
function resolveAvoidedOrbY(rawY: number, side: OrbSide, zones: readonly AvoidZone[]): number {
  const y = clampOrbY(rawY);
  const orbX = side === 'right' ? window.innerWidth - ORB_SIZE - 4 : 4;
  const pad = 10;
  const relevant = zones.filter((z) => {
    const horizHit = orbX < z.rect.right + 18 && orbX + ORB_SIZE > z.rect.left - 18;
    return horizHit;
  });
  if (relevant.length === 0) return y;

  const overlaps = (testY: number): boolean =>
    relevant.some(
      (z) => testY < z.rect.bottom + pad && testY + ORB_SIZE > z.rect.top - pad,
    );

  if (!overlaps(y)) return y;

  const candidates: number[] = [];
  for (const z of relevant) {
    candidates.push(clampOrbY(z.rect.top - ORB_SIZE - pad - 4));
    candidates.push(clampOrbY(z.rect.bottom + pad + 4));
  }
  candidates.push(ORB_MARGIN_Y_TOP);
  candidates.push(clampOrbY(window.innerHeight - ORB_SIZE - ORB_MARGIN_Y_BOTTOM));

  const valid = candidates.filter((cy) => !overlaps(cy));
  if (valid.length === 0) return y;
  return valid.reduce((best, cur) =>
    Math.abs(cur - y) < Math.abs(best - y) ? cur : best,
  );
}

type AssistantProps = {
  project: ShellProject | null;
  activeModule?: string;
  onOpenWorkflow?: () => void;
};
type Provider = AssistantProvider;

type ComposedRequest = {
  id: number;
  projectId: string;
  text: string;
  autoSend: boolean;
};

type ExchangeIntent = 'resume' | 'template' | 'import';

function exchangeIntent(value: string): ExchangeIntent | null {
  const text = value.trim().normalize('NFKC');
  if (/(?:不要|不用|别|无需).{0,8}(?:导出|打包|导入)|怎么(?:导出|导入|打包)|是什么|如何|^what is\b|(?:说明|介绍|宣传|文案|教程|解释)/iu.test(text)) {
    return null;
  }
  if (/^(?:续写包|续写创作包)$/u.test(text)) return 'resume';
  if (/^(?:空白创作包|新作模板|新作包)$/u.test(text)) return 'template';
  if (/^(?:请|帮我)?(?:导入|打开|预览|审阅|import).{0,28}(?:回执|hbreply)/iu.test(text)) return 'import';
  if (!/^(?:请|帮我|给我|麻烦|立刻|现在)?(?:(?:把|给|为)[^，。！？\n]{1,40})?(?:导出|打包|生成|下载|保存|创建|\bexport\b)/iu.test(text)) return null;
  if (/(?:新作包|(?:新作|新作品|新立项|空白).{0,20}(?:模板|创作包|hbpack))|(?:new.work|blank).{0,20}template/iu.test(text)) {
    return 'template';
  }
  if (/(?:续写包|续写创作包|创作包|\.hbpack(?:\.zip)?|Gemini.{0,18}续写)/iu.test(text)) {
    return 'resume';
  }
  return null;
}

const exchangeStageLabels: Record<ExchangeSopStageEvidence['id'], string> = {
  'SOP-01': '立项与断点',
  'SOP-02': '作品简介',
  'SOP-03': '世界观',
  'SOP-04': '人物草稿与正式角色',
  'SOP-05': '大纲与分场',
  'SOP-06': '剧本正文',
  'SOP-07': '场景与道具设计',
  'SOP-08': '图片与声纹',
  'SOP-09': '分段、绑定与提示词',
  'SOP-10': '视频任务',
};

const exchangeStageStatus: Record<ExchangeSopStageEvidence['status'], string> = {
  complete: '已验收', incomplete: '缺项', pending: '待处理', blocked: '待确认',
};

function ExchangeReadback({ result }: { result: ExchangeApplyResult }): React.ReactElement | null {
  const report = result.sopEvidence;
  if (!report) return null;
  return (
    <details className="exchange-readback">
      <summary>十阶段验收 · {report.completedSopStages.length}/{report.stages.length} 已通过</summary>
      <ul>
        {report.stages.map((stage) => (
          <li key={stage.id}>
            {exchangeStageLabels[stage.id]} · {exchangeStageStatus[stage.status]}
            {stage.missingSlots.length > 0 && <ul>
              {stage.missingSlots.map((slot, index) => <li key={index}>{slot}</li>)}
            </ul>}
          </li>
        ))}
      </ul>
      {result.scenes && Object.keys(result.scenes).length > 0 &&
        <p>已核对 {Object.keys(result.scenes).length} 个场次绑定</p>}
      {!!result.downstreamImpacts?.length && <ul aria-label="回执建议">
        {result.downstreamImpacts.map((item, index) => <li key={index}>{item}</li>)}
      </ul>}
    </details>
  );
}

export function CodexAssistant(props: AssistantProps): React.ReactElement | null {
  const [composed, setComposed] = useState<ComposedRequest | null>(null);
  const composeIdRef = useRef(0);
  const consume = useCallback((id: number) => {
    setComposed((current) => current?.id === id ? null : current);
  }, []);
  useEffect(() => {
    const prepare = (event: Event): void => {
      const detail = (event as CustomEvent<{ waitUntil(promise: Promise<void>): void }>).detail;
      detail.waitUntil(flushAssistantWriting());
    };
    window.addEventListener('hairuibo:agent:prepare-creative', prepare);
    return () => window.removeEventListener('hairuibo:agent:prepare-creative', prepare);
  }, []);
  useEffect(
    () =>
      window.hairuiboAgent?.onCreativeChanged?.((change) => {
        emitStructureChanged({ projectId: change.projectId, scope: 'work' });
      }),
    [],
  );
  useEffect(
    () =>
      window.hairuiboAgent?.onWritingChanged?.((change) => {
        emitStructureChanged({ ...change, scope: 'work' });
        if (change.storyId)
          emitIntroChanged({
            kind: 'fields',
            projectId: change.projectId,
            storyId: change.storyId,
          });
      }),
    [],
  );
  const [initiallyOpen, setInitiallyOpen] = useState(false);
  const scope = props.project?.projectId ?? GENERAL;
  const [provider, setProvider] = useState<Provider>(readDefaultAssistantProvider);
  useEffect(() => {
    const syncProvider = (): void => setProvider(readDefaultAssistantProvider());
    window.addEventListener(ASSISTANT_PROVIDER_EVENT, syncProvider);
    return () => window.removeEventListener(ASSISTANT_PROVIDER_EVENT, syncProvider);
  }, []);
  useEffect(() => {
    const compose = (event: Event): void => {
      const detail = (event as CustomEvent<Partial<AssistantComposeDetail>>).detail;
      if (detail?.projectId !== scope || !detail.text) return;
      if (detail.provider === 'codex' || detail.provider === 'gemini' || detail.provider === 'ollama') {
        writeDefaultAssistantProvider(detail.provider);
        setProvider(detail.provider);
      }
      setInitiallyOpen(true);
      composeIdRef.current += 1;
      setComposed({
        id: composeIdRef.current,
        projectId: detail.projectId,
        text: detail.text,
        autoSend: detail.autoSend === true,
      });
    };
    window.addEventListener(ASSISTANT_COMPOSE_EVENT, compose);
    return () => window.removeEventListener(ASSISTANT_COMPOSE_EVENT, compose);
  }, [scope]);
  const changeProvider = (next: Provider): void => {
    writeDefaultAssistantProvider(next);
    setProvider(next);
    setInitiallyOpen(true);
  };
  return (
    <AssistantPanel
      key={JSON.stringify([provider, scope, props.project?.sessionId])}
      {...props}
      provider={provider}
      open={initiallyOpen}
      setOpen={setInitiallyOpen}
      changeProvider={changeProvider}
      scope={scope}
      composed={composed}
      onConsumed={consume}
    />
  );
}

function AssistantPanel({
  project,
  activeModule = 'prompts',
  onOpenWorkflow,
  provider,
  open,
  setOpen,
  changeProvider,
  scope,
  composed,
  onConsumed,
}: {
  project: ShellProject | null;
  activeModule?: string;
  onOpenWorkflow?: () => void;
  provider: Provider;
  open: boolean;
  setOpen: React.Dispatch<React.SetStateAction<boolean>>;
  changeProvider(next: Provider): void;
  scope: string;
  composed: ComposedRequest | null;
  onConsumed(id: number): void;
}): React.ReactElement | null {
  const api = provider === 'ollama' ? window.hairuiboOllama
    : provider === 'gemini' ? window.hairuiboGemini : window.hairuiboCodex;
  const exchange = window.hairuiboExchange;
  const label = provider === 'ollama' ? 'Ollama' : provider === 'gemini' ? 'Antigravity' : 'Codex';
  const mark = label[0];
  const dockTarget = useAssistantDockTarget();
  const docked = activeModule === 'workflow' && dockTarget !== null;
  const avoidZones = useAssistantAvoidZones();
  const hasModal = useHasOpenModalDialog();
  const [otherTask, setOtherTask] = useState<{
    projectId: string;
    status: 'running' | 'stopping' | 'connecting';
  } | null>(null);
  const [pinned, setPinned] = useState<boolean>(readDrawerPinned);
  const [drawerWidth, setDrawerWidth] = useState<number>(readDrawerWidth);
  const [moreOpen, setMoreOpen] = useState(false);
  const [unread, setUnread] = useState(false);
  const panelVisible = docked || open;
  const [view, setView] = useState<CodexView>(EMPTY);
  const viewRef = useRef(view);
  const prevMsgCount = useRef(0);
  const [model, setModel] = useState('');
  const [input, setInput] = useState('');
  const [briefScope, setBriefScope] = useState<string | null>(null);
  const projectSessionId = project?.sessionId;
  const currentScope = useRef({ projectId: scope, sessionId: projectSessionId });
  currentScope.current = { projectId: scope, sessionId: projectSessionId };
  const submission = useRef(false);
  const composedAppliedIdRef = useRef<number | null>(null);
  const handledAutoSendIdRef = useRef<number | null>(null);
  const panelRef = useRef<HTMLElement>(null);
  const orbRef = useRef<HTMLButtonElement>(null);
  const moreRef = useRef<HTMLDivElement>(null);
  const composerInputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (composed && composed.projectId === scope && composedAppliedIdRef.current !== composed.id) {
      composedAppliedIdRef.current = composed.id;
      setInput(composed.text);
      if (!composed.autoSend) onConsumed(composed.id);
      if (!docked) setOpen(true);
    }
  }, [composed, scope, docked, onConsumed, setOpen]);

  const [problem, setProblem] = useState('');
  const [pending, setPending] = useState(false);
  const [renamingConv, setRenamingConv] = useState(false);
  const [renameValue, setRenameValue] = useState('');
  const [confirmDeleteConv, setConfirmDeleteConv] = useState(false);
  const [exportNotice, setExportNotice] = useState('');
  const [replyDrop, setReplyDrop] = useState<{ id: number; path?: string } | null>(null);
  const replyDropId = useRef(0);
  const [packResult, setPackResult] = useState<{
    request: string;
    conversationId?: CodexView['conversationId'];
    title: string;
    checkpoint?: string;
    output?: ExchangeExportResult;
    applied?: ExchangeApplyResult;
  } | null>(null);
  const [orbVisible, setOrbVisible] = useState<boolean>(() => readFloatingOrbVisible());
  const [placement, setPlacement] = useState<OrbPlacement>(() => readOrbPlacement(activeModule));
  const [isDragging, setIsDragging] = useState(false);
  const [dragLivePos, setDragLivePos] = useState<{ left: number; top: number } | null>(null);

  useEffect(() => {
    setPlacement(readOrbPlacement(activeModule));
    setMoreOpen(false);
  }, [activeModule]);

  useEffect(() => {
    const syncOrb = (): void => {
      setOrbVisible(readFloatingOrbVisible());
      setPlacement(readOrbPlacement(activeModule));
    };
    window.addEventListener(FLOATING_ORB_EVENT, syncOrb);
    return () => window.removeEventListener(FLOATING_ORB_EVENT, syncOrb);
  }, [activeModule]);

  const drag = useRef<{ x: number; y: number; left: number; top: number; moved: boolean } | null>(
    null,
  );
  const resizeDrag = useRef<{ startX: number; startW: number } | null>(null);
  const suppressClick = useRef(false);
  const messages = useRef<HTMLDivElement>(null);

  const accept = useCallback((next: CodexView): void => {
    const foreign = next.projectId && next.projectId !== currentScope.current.projectId;
    const { projectId, status } = next;
    if (foreign && projectId && (status === 'running' || status === 'stopping' || status === 'connecting')) {
      setOtherTask((previous) => previous?.projectId === projectId && previous.status === status
        ? previous : { projectId, status });
    } else {
      setOtherTask(null);
    }
    if (foreign) return;
    setView((current) => {
      if (next.revision < current.revision) return current;
      viewRef.current = next;
      return next;
    });
  }, []);

  useEffect(() => {
    if (panelVisible) {
      setUnread(false);
      prevMsgCount.current = view.messages.length;
    } else if (view.messages.length > prevMsgCount.current) {
      const added = view.messages.slice(prevMsgCount.current);
      if (added.some((m) => m.role === 'assistant')) setUnread(true);
      prevMsgCount.current = view.messages.length;
    }
  }, [panelVisible, view.messages]);

  useEffect(() => {
    if (!api) return;
    let live = true;
    const unsubscribe = api.onChanged((next) => {
      if (live) accept(next);
    });
    void api
      .read()
      .then((next) => {
        if (live) accept(next);
      })
      .catch(() => {
        if (live) setProblem(`无法读取 ${label} 状态。`);
      });
    return () => {
      live = false;
      unsubscribe();
    };
  }, [api, label, accept]);

  useEffect(() => {
    syncCreativeBrief(scope, provider, view);
  }, [provider, scope, view]);

  useEffect(() => {
    if (!api || !panelVisible) return;
    let live = true;
    const acceptWhileLive = (next: CodexView): void => {
      if (live) accept(next);
    };
    void api
      .read()
      .then(async (current) => {
        if (!live) return;
        accept(current);
        if (current.projectId !== scope && ['connecting', 'running', 'stopping'].includes(current.status)) return;
        if (
          current.status === 'disconnected' ||
          (current.projectId !== null && current.projectId !== scope)
        ) {
          await api.connect(scope).then(acceptWhileLive);
        }
      })
      .catch((error) => {
        if (live) setProblem(error instanceof Error ? error.message : '连接未完成。');
      });
    return () => {
      live = false;
    };
  }, [api, panelVisible, scope, accept, otherTask]);

  // Apply --assistant-inset when drawer is open & pinned on a non-workflow module
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    if (!docked && open && pinned && activeModule !== 'settings') {
      root.style.setProperty('--assistant-inset', `${drawerWidth + 12}px`);
      root.dataset['assistantPinned'] = 'true';
    } else {
      root.style.removeProperty('--assistant-inset');
      delete root.dataset['assistantPinned'];
    }
    return () => {
      root.style.removeProperty('--assistant-inset');
      delete root.dataset['assistantPinned'];
    };
  }, [docked, open, pinned, drawerWidth, activeModule]);

  // Close unpinned drawer on Escape or outside click; close overflow menu on outside click
  useEffect(() => {
    if (!open || docked) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      if (moreOpen) {
        setMoreOpen(false);
        return;
      }
      if (briefScope === scope) {
        setBriefScope(null);
        return;
      }
      if (!pinned && !hasModal) {
        setOpen(false);
      }
    };
    const onMouseDown = (event: MouseEvent): void => {
      const target = event.target as HTMLElement | null;
      if (!target) return;
      if (moreOpen && moreRef.current && !moreRef.current.contains(target)) {
        setMoreOpen(false);
      }
      if (pinned || hasModal) return;
      if (panelRef.current?.contains(target)) return;
      if (orbRef.current?.contains(target)) return;
      if (target.closest('.app-select-menu, .backdrop, [role="listbox"], .menu')) return;
      setOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onMouseDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onMouseDown);
    };
  }, [open, docked, pinned, moreOpen, briefScope, scope, hasModal]);

  const submit = useCallback(
    (value: string, newBrief = false): void => {
      if (
        !api ||
        !value ||
        otherTask !== null ||
        submission.current ||
        pending ||
        viewRef.current.status !== 'ready' ||
        viewRef.current.projectId !== scope
      )
        return;
      const selectedModel = viewRef.current.models.find((item) => item.id === model)?.id;
      const page = readAssistantPage(activeModule, scope);
      const requestId = crypto.randomUUID();
      submission.current = true;
      setInput('');
      setPending(true);
      setProblem('');
      void flushAssistantWriting()
        .then(() => {
          if (
            currentScope.current.projectId !== scope ||
            currentScope.current.sessionId !== projectSessionId ||
            viewRef.current.projectId !== scope
          )
            throw new Error('当前项目已切换，本次需求尚未发送。');
          followCreativeBrief(scope, provider, viewRef.current, page.storyId, newBrief);
          return api.send(requestId, value, selectedModel, page);
        })
        .then(accept)
        .catch((error: unknown) => {
          if (
            currentScope.current.projectId === scope &&
            currentScope.current.sessionId === projectSessionId
          )
            setInput((current) => current || value);
          setProblem(error instanceof Error ? error.message : '操作未完成。');
        })
        .finally(() => {
          submission.current = false;
          setPending(false);
        });
    },
    [accept, activeModule, api, model, pending, otherTask, projectSessionId, provider, scope],
  );

  useEffect(() => {
    if (
      !api ||
      !panelVisible ||
      otherTask !== null ||
      !composed?.autoSend ||
      composed.projectId !== scope ||
      handledAutoSendIdRef.current === composed.id ||
      pending ||
      view.status !== 'ready' ||
      view.projectId !== scope
    ) {
      return;
    }
    handledAutoSendIdRef.current = composed.id;
    onConsumed(composed.id);
    submit(composed.text);
  }, [api, panelVisible, composed, scope, pending, otherTask, view.status, view.projectId, submit, onConsumed]);

  useEffect(() => {
    const resize = (): void => {
      setPlacement((current) => ({ ...current, y: clampOrbY(current.y) }));
    };
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, []);

  useEffect(() => {
    if (panelVisible && messages.current) messages.current.scrollTop = messages.current.scrollHeight;
  }, [panelVisible, view.revision, briefScope, packResult]);

  useEffect(() => {
    setRenamingConv(false);
    setConfirmDeleteConv(false);
  }, [view.conversationId]);

  useEffect(() => {
    if (!exportNotice) return undefined;
    const timer = window.setTimeout(() => setExportNotice(''), 2000);
    return () => window.clearTimeout(timer);
  }, [exportNotice]);

  const starters = useMemo(
    () => (docked ? WORKFLOW_STARTERS : (MODULE_STARTERS[activeModule] ?? WORKFLOW_STARTERS)),
    [docked, activeModule],
  );
  const emptyMeta = useMemo(
    () =>
      docked ? DEFAULT_EMPTY_META : (MODULE_EMPTY_META[activeModule] ?? DEFAULT_EMPTY_META),
    [docked, activeModule],
  );

  if (!api) return null;

  const busy = otherTask !== null ||
    view.status === 'running' || view.status === 'stopping' || view.status === 'connecting';
  const connected =
    view.status === 'ready' || view.status === 'running' || view.status === 'stopping';

  const work = async (action: () => Promise<CodexView>): Promise<void> => {
    if (pending) return;
    setPending(true);
    setProblem('');
    try {
      accept(await action());
    } catch (error) {
      setProblem(error instanceof Error ? error.message : '操作未完成。');
    } finally {
      setPending(false);
    }
  };

  const canSend = !otherTask && !pending && view.status === 'ready' && view.projectId === scope;
  const canUseBrief = Boolean(project && project.projectId === scope);
  const canOpenCreativePack = exchange !== undefined && project !== null;
  const draftIntent = canOpenCreativePack ? exchangeIntent(input) : null;
  const shownPack = packResult?.conversationId === view.conversationId ? packResult : null;
  const activePageStoryId = readAssistantPage(activeModule, scope).storyId;
  const openReply = (path?: string): void => {
    setMoreOpen(false);
    setReplyDrop({ id: ++replyDropId.current, path });
  };
  const runExchange = (intent: ExchangeIntent, request: string, useInput: boolean): void => {
    if (!exchange || !project || pending || submission.current) return;
    if (intent === 'import') {
      if (useInput) setInput('');
      openReply();
      return;
    }
    const conversationId = view.conversationId;
    const expectedScope = scope;
    const expectedSession = projectSessionId;
    const storyId = readAssistantPage(activeModule, scope).storyId;
    if (useInput) setInput('');
    setMoreOpen(false);
    submission.current = true;
    setPending(true);
    setProblem('');
    const stillActive = () =>
      currentScope.current.projectId === expectedScope &&
      currentScope.current.sessionId === expectedSession;
    void (async () => {
      try {
        await flushAssistantWriting();
        if (!stillActive()) throw new Error('当前项目已切换，本次导出已取消。');
        if (intent === 'template') {
          const title = /《([^《》]+)》/u.exec(request)?.[1]?.trim() || undefined;
          const formatTrack = /电影|\bfilm\b|\bmovie\b/iu.test(request) ? 'MOVIE' : 'SHORT_DRAMA';
          const output = await exchange.exportTemplate({ title, formatTrack, ...(request ? { taskBrief: request } : {}) });
          if (!stillActive()) return;
          if (output) setPackResult({ request, conversationId, title: title || '新作模板', output });
          else if (useInput) setInput((current) => current || request);
          return;
        }
        const resolved = await exchange.resolveResume({
          projectId: expectedScope, request, currentStoryId: storyId,
        });
        if (!stillActive()) throw new Error('当前项目已切换，本次导出已取消。');
        const output = await exchange.exportRequest({
          storyId: resolved.storyId, task: resolved.task, resumeContext: resolved.resumeContext,
          creativeProtocol: true,
        });
        if (!stillActive()) return;
        if (output) {
          setPackResult({
            request, conversationId, title: resolved.title,
            checkpoint: resolved.resumeContext.checkpointLabel, output,
          });
        } else if (useInput) setInput((current) => current || request);
      } catch (error) {
        if (stillActive()) {
          setProblem(describeIpcError(error));
          if (useInput) setInput((current) => current || request);
        }
      } finally {
        submission.current = false;
        if (stillActive()) setPending(false);
      }
    })();
  };
  const send = (): void => {
    const value = input.trim();
    if (draftIntent && !pending) {
      runExchange(draftIntent, value, true);
      return;
    }
    if (!value || !canSend) return;
    if (canUseBrief && shouldOpenCreativeBrief(value)) setBriefScope(scope);
    else submit(value);
  };

  const showingBrief = briefScope === scope && canUseBrief;
  const activeConv = view.conversations?.find((c) => c.id === view.conversationId) ?? null;
  const hasConvSwitcher = Boolean(
    api.selectConversation && ((view.conversations?.length ?? 0) > 0 || view.projectId !== null),
  );
  const handleNewConversation = (): void => {
    const createFn = api.newConversation;
    if (!createFn) return;
    void work(async () => {
      const next = await createFn(scope);
      setInput('');
      setBriefScope(null);
      setPackResult(null);
      return next;
    });
  };
  const handleExportConversation = (): void => {
    const md = formatConversationMarkdown(view.messages, {
      title: activeConv?.title,
      providerLabel: label,
      projectName: project?.name ?? undefined,
    });
    downloadTextFile(`${activeConv?.title || label}-对话记录.md`, md);
    setExportNotice('已导出对话');
  };

  const togglePinned = (): void => {
    const next = !pinned;
    setPinned(next);
    try {
      localStorage.setItem(DRAWER_PINNED_KEY, String(next));
    } catch {
      /* Optional */
    }
  };

  const handleDrawerResizeStart = (event: React.PointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0 || docked) return;
    resizeDrag.current = { startX: event.clientX, startW: drawerWidth };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const handleDrawerResizeMove = (event: React.PointerEvent<HTMLDivElement>): void => {
    const cur = resizeDrag.current;
    if (!cur) return;
    const dx = cur.startX - event.clientX;
    const nextW = Math.max(360, Math.min(560, Math.min(window.innerWidth - 80, cur.startW + dx)));
    setDrawerWidth(nextW);
  };

  const handleDrawerResizeEnd = (): void => {
    if (!resizeDrag.current) return;
    resizeDrag.current = null;
    try {
      localStorage.setItem(DRAWER_WIDTH_KEY, String(drawerWidth));
    } catch {
      /* Optional */
    }
  };

  const panelBody = showingBrief ? (
    <CreativeBriefCard
      key={scope}
      initialBrief={bareCreativeRequest.test(input.trim()) ? '' : input}
      onClose={() => setBriefScope(null)}
      canSend={canSend}
      onStart={(brief) => {
        setBriefScope(null);
        if (canSend) submit(brief, true);
        else setInput(brief);
      }}
    />
  ) : (
    <>
      <div
        className="hrb-codex-messages"
        ref={messages}
        aria-label={`${label} 对话记录`}
        aria-live="polite"
      >
        {view.messages.length === 0 && !shownPack && (
          <div className="hrb-codex-empty" data-od-id="assistant-starters">
            <div className="hrb-codex-empty-head">
              <span className="hrb-codex-empty-badge">{emptyMeta.badge}</span>
              <p className="hrb-codex-empty-sub">{emptyMeta.subtitle}</p>
            </div>
            <div className="hrb-codex-starters">
              {starters.map((starter) => (
                <button
                  key={starter.title}
                  type="button"
                  className="hrb-codex-starter-card"
                  disabled={busy || pending}
                  onClick={() => {
                    setInput(starter.prompt);
                    composerInputRef.current?.focus();
                  }}
                >
                  <span className="hrb-codex-starter-top">
                    <span className="hrb-codex-starter-tag">{starter.tag}</span>
                    <span className="hrb-codex-starter-arrow" aria-hidden="true">
                      ↗
                    </span>
                  </span>
                  <b>{starter.title}</b>
                  <span className="hrb-codex-starter-desc">{starter.description}</span>
                </button>
              ))}
            </div>
            {canUseBrief && (
              <button
                type="button"
                className="hrb-codex-brief-banner"
                disabled={busy || pending}
                onClick={() => setBriefScope(scope)}
              >
                <span className="hrb-codex-brief-banner-icon" aria-hidden="true">
                  ✦
                </span>
                <span className="hrb-codex-brief-banner-copy">
                  <b>发起全流程创作需求</b>
                  <small>选定电影台或抖音短剧台、题材篇幅与交付范围，一次拆解落盘</small>
                </span>
                <span className="hrb-codex-brief-banner-go" aria-hidden="true">
                  ›
                </span>
              </button>
            )}
          </div>
        )}
        {groupMessages(view.messages).map((group) =>
          group.collapsed ? (
            <details className="hrb-codex-tool-history" key={group.id}>
              <summary>操作记录（{group.messages.length}项）</summary>
              {group.messages.map((message) => (
                <div className="hrb-codex-activity" key={message.id}>
                  {formatActivityText(message.text)}
                </div>
              ))}
            </details>
          ) : (
            group.messages.map((message) => (
              <div className={`hrb-codex-message hrb-codex-${message.role}`} key={message.id}>
                {message.role !== 'activity' && (
                  <small>{message.role === 'user' ? '你' : label}</small>
                )}
                {message.role === 'assistant' && message.imageId && message.text === 'GPT Image' ? (
                  <div className="hrb-codex-img-caption">已生成图片</div>
                ) : message.role === 'activity' ? (
                  <div className="hrb-msg-plain">{formatActivityText(message.text)}</div>
                ) : (
                  <AssistantMessageBody role={message.role} text={message.text} />
                )}
                {message.imageId && <GeneratedImage key={message.imageId} id={message.imageId} api={api} label={label} />}
              </div>
            ))
          ),
        )}
        {shownPack && (
          <>
            <div className="hrb-codex-message hrb-codex-user">
              <small>你</small>
              <AssistantMessageBody role="user" text={shownPack.request} />
            </div>
            <div className="hrb-codex-message hrb-codex-assistant">
              <small>创作包</small>
              <AssistantMessageBody role="assistant" text={
                shownPack.output
                  ? ['已导出《' + shownPack.title + '》', shownPack.checkpoint, shownPack.output.fileName]
                    .filter(Boolean).join('\n')
                  : shownPack.title
              } />
              {shownPack.applied?.sopEvidence && <ExchangeReadback result={shownPack.applied} />}
              {shownPack.output && (
                <div className="exchange-export-result">
                  <button type="button" className="hrb-conv-btn" onClick={() => {
                    const requestId = shownPack.output?.requestId;
                    if (requestId) void exchange?.showExport(requestId).catch((error) => setProblem(describeIpcError(error)));
                  }}>打开所在文件夹</button>
                  <button type="button" className="hrb-conv-btn"
                    onClick={() => window.open('https://gemini.google.com/app', '_blank', 'noopener,noreferrer')}>
                    打开 Gemini
                  </button>
                  {shownPack.output.breakpoint?.earliestIncompleteSopStage && (
                    <small>最早缺项 · {exchangeStageLabels[shownPack.output.breakpoint.earliestIncompleteSopStage]}</small>
                  )}
                </div>
              )}
            </div>
          </>
        )}
        {(problem || view.error) && (
          <div className="hrb-codex-error" role="alert">
            {formatFriendlyError(problem || view.error || '')}
          </div>
        )}
        {view.status === 'running' && (
          <div className="hrb-codex-working" role="status">
            <span className="hrb-codex-working-dot" aria-hidden="true" />
            <span>
              {(() => {
                const activeStep = [...view.messages]
                  .reverse()
                  .find((m) => m.role === 'activity' && m.text.startsWith('正在'))?.text;
                return activeStep
                  ? `${label} 正在处理：${activeStep.replace(/^正在/, '')}…`
                  : `${label} 正在处理…`;
              })()}
            </span>
          </div>
        )}
      </div>
      <form
        className="hrb-codex-composer"
        onSubmit={(event) => {
          event.preventDefault();
          send();
        }}
      >
        <textarea
          ref={composerInputRef}
          aria-label={`发送给 ${label} 的${provider === 'gemini' ? '消息' : '指令'}`}
          placeholder={
            provider === 'gemini' ? '和 Antigravity 聊聊剧本…' : `给 ${label} 一个任务…`
          }
          maxLength={12_000}
          value={input}
          onChange={(event) => setInput(event.target.value)}
          disabled={busy || pending || (!connected && !canOpenCreativePack)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              send();
            }
          }}
        />
        {provider === 'ollama' && (
          <OllamaModelRecommendations
            installed={view.models}
            disabled={!canSend}
            onSelect={setModel}
          />
        )}
        <div className="hrb-codex-compose-actions">
          {canUseBrief && (
            <button
              className="hrb-creative-brief-trigger"
              type="button"
              disabled={busy || pending}
              onClick={() => setBriefScope(scope)}
            >
              ✦ 创作需求
            </button>
          )}
          {provider === 'gemini' ? (
            <AntigravityModelPicker
              models={view.models}
              selectedId={model}
              currentId={view.model}
              disabled={busy || pending || !connected}
              onChange={setModel}
            />
          ) : (
            <select
              aria-label={`${label} 执行模型`}
              value={model}
              disabled={busy || pending}
              onChange={(event) => setModel(event.target.value)}
            >
              <option value="">
                {view.model
                  ? `默认 · ${view.models.find((item) => item.id === view.model)?.label ?? view.model}`
                  : `${label} 默认模型`}
              </option>
              {view.models.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </select>
          )}
          {otherTask ? (
            <button type="button" className="hrb-codex-send" disabled={otherTask.status !== 'running'} onClick={() => void work(async () => {
              const current = await api.read();
              if (current.projectId === otherTask.projectId && current.status === 'running') return api.cancel();
              return current;
            })}>
              {otherTask.status === 'running' ? '停止上一项目的任务' :
                otherTask.status === 'stopping' ? '上一项目正在停止' : '上一项目正在连接'}
            </button>
          ) : view.status === 'running' || view.status === 'stopping' ? (
            <button
              type="button"
              className="hrb-codex-send"
              aria-label={`停止 ${label} 任务`}
              disabled={view.status === 'stopping'}
              onClick={() =>
                void api
                  .cancel()
                  .then(accept)
                  .catch(() => setProblem('停止请求未完成。'))
              }
            >
              ■
            </button>
          ) : (
            <button
              type="submit"
              className="hrb-codex-send"
              aria-label={`发送 ${label} ${provider === 'gemini' ? '消息' : '指令'}`}
              disabled={!input.trim() || (draftIntent ? pending : !canSend)}
            >
              ↑
            </button>
          )}
        </div>
      </form>
    </>
  );

  const panel = panelVisible && (
    <section
      ref={panelRef}
      className={`hrb-codex-panel${docked ? ' is-docked' : ' is-drawer'}${!docked && pinned ? ' is-pinned' : ''}`}
      data-od-id={docked ? 'assistant-docked' : 'assistant-drawer'}
      role={docked ? 'region' : 'dialog'}
      aria-label={`${label} 助手`}
      aria-modal={docked ? undefined : 'false'}
      style={docked ? undefined : { width: Math.min(drawerWidth, window.innerWidth - 24) }}
      onDragOver={(event) => {
        if (canOpenCreativePack && event.dataTransfer.types.includes('Files')) event.preventDefault();
      }}
      onDrop={(event) => {
        if (!exchange || !project) return;
        const file = Array.from(event.dataTransfer.files).find((item) => /\.hbreply\.(?:zip|json)$/iu.test(item.name));
        if (!file) return;
        event.preventDefault();
        event.stopPropagation();
        const path = exchange.pathForFile(file);
        if (!path) {
          setProblem('无法读取拖入的回执，请使用「导入回执」选择文件。');
          return;
        }
        openReply(path);
      }}
    >
      {!docked && (
        <div
          className="hrb-drawer-resize"
          role="separator"
          aria-orientation="vertical"
          aria-label="调整助手抽屉宽度"
          onPointerDown={handleDrawerResizeStart}
          onPointerMove={handleDrawerResizeMove}
          onPointerUp={handleDrawerResizeEnd}
          onPointerCancel={handleDrawerResizeEnd}
        />
      )}
      {docked ? (
        <header className="hrb-codex-header hrb-codex-docked-bar">
          <span className="hrb-codex-mark">{mark}</span>
          <div className="hrb-codex-title is-inline">
            <select
              aria-label="智能体"
              value={provider}
              disabled={busy || pending}
              onChange={(event) => {
                const next = event.target.value as Provider;
                void work(async () => {
                  const disconnected = await api.disconnect();
                  changeProvider(next);
                  return disconnected;
                });
              }}
            >
              <option value="codex" disabled={!window.hairuiboCodex}>
                Codex
              </option>
              <option value="gemini" disabled={!window.hairuiboGemini}>
                Antigravity
              </option>
              <option value="ollama" disabled={!window.hairuiboOllama}>Ollama 本机</option>
            </select>
            <small title={STATUS[view.status]}>
              <i data-status={view.status} />
              <span>{STATUS[view.status]}</span>
            </small>
          </div>
          <span className="hrb-sr-only" aria-label="当前项目">
            {project?.name || (project ? '当前项目' : '未打开项目')}
          </span>
          <div className="hrb-codex-docked-acts">
            {provider === 'codex' && api.newThread && view.threadId && (
              <button
                type="button"
                className="hrb-docked-chip"
                title="保留对话记录与已生成图片，开启轻量新线程继续任务"
                disabled={busy || pending}
                onClick={() => {
                  const detach = api.newThread;
                  if (detach) void work(detach);
                }}
              >
                新线程续做
              </button>
            )}
            {api.setup && (!connected || (provider === 'codex' && Boolean(view.error))) && (
              <button
                type="button"
                className="hrb-docked-chip"
                disabled={busy || pending}
                onClick={() => {
                  const setup = api.setup;
                  if (setup) void work(setup);
                }}
              >
                {provider === 'codex' ? '登录／切换账号' : '安装／登录'}
              </button>
            )}
            {connected ? (
              <button
                type="button"
                className="hrb-docked-chip"
                disabled={busy || pending}
                onClick={() => void work(() => api.disconnect())}
              >
                断开
              </button>
            ) : (
              <button
                type="button"
                className="hrb-docked-chip is-primary"
                disabled={busy || pending}
                onClick={() => void work(() => api.connect(scope))}
              >
                连接
              </button>
            )}
          </div>
        </header>
      ) : (
        <header className="hrb-codex-header hrb-drawer-header">
          <span className="hrb-codex-mark">{mark}</span>
          <div className="hrb-codex-title">
            <div className="hrb-drawer-title-row">
              <select
                aria-label="智能体"
                value={provider}
                disabled={busy || pending}
                onChange={(event) => {
                  const next = event.target.value as Provider;
                  void work(async () => {
                    const disconnected = await api.disconnect();
                    changeProvider(next);
                    return disconnected;
                  });
                }}
              >
                <option value="codex" disabled={!window.hairuiboCodex}>
                  Codex
                </option>
                <option value="gemini" disabled={!window.hairuiboGemini}>
                  Antigravity
                </option>
                <option value="ollama" disabled={!window.hairuiboOllama}>Ollama 本机</option>
              </select>
              <span className="hrb-drawer-status" data-status={view.status}>
                <i />
                {STATUS[view.status]}
              </span>
            </div>
            <span className="hrb-sr-only" aria-label="当前项目">
              {project?.name || (project ? '当前项目' : '未打开项目')}
            </span>
          </div>
          <div className="hrb-drawer-actions" ref={moreRef}>
            <button
              type="button"
              className={`hrb-drawer-icon${moreOpen ? ' is-active' : ''}`}
              title="更多操作"
              aria-label="更多操作"
              aria-expanded={moreOpen}
              onClick={() => setMoreOpen((v) => !v)}
            >
              ⋯
            </button>
            <button
              type="button"
              className={`hrb-drawer-icon${pinned ? ' is-active' : ''}`}
              data-od-id="assistant-pin"
              aria-pressed={pinned}
              title={pinned ? '取消固定（恢复浮层模式）' : '固定在右侧（页面自动避让）'}
              aria-label={pinned ? '取消固定右侧抽屉' : '固定在右侧'}
              onClick={togglePinned}
            >
              📌
            </button>
            {onOpenWorkflow && (
              <button
                type="button"
                className="hrb-drawer-icon"
                title="前往工作流全屏工作台"
                aria-label="前往工作流完整工作台"
                onClick={() => {
                  setOpen(false);
                  onOpenWorkflow();
                }}
              >
                ⤢
              </button>
            )}
            <button
              type="button"
              className="hrb-drawer-icon"
              title="收起对话"
              aria-label={`收起 ${label} 对话`}
              onClick={() => setOpen(false)}
            >
              ✕
            </button>
            {moreOpen && (
              <div className="hrb-drawer-menu" role="menu" aria-label="助手操作">
                <button
                  type="button"
                  role="menuitem"
                  disabled={pending || view.messages.length === 0}
                  onClick={() => {
                    setMoreOpen(false);
                    handleExportConversation();
                  }}
                >
                  导出当前对话 (.md)
                </button>
                {canOpenCreativePack && (
                  <>
                    <button type="button" role="menuitem" disabled={pending}
                      onClick={() => runExchange('resume', '导出续写包', false)}>
                      导出续写包
                    </button>
                    <button type="button" role="menuitem" disabled={pending}
                      onClick={() => runExchange('template', '导出新作模板', false)}>
                      导出新作模板
                    </button>
                    <button type="button" role="menuitem" disabled={pending} onClick={() => openReply()}>
                      导入 Gemini 回执
                    </button>
                  </>
                )}
                {provider === 'codex' && api.newThread && view.threadId && (
                  <button
                    type="button"
                    role="menuitem"
                    disabled={busy || pending}
                    onClick={() => {
                      setMoreOpen(false);
                      const detach = api.newThread;
                      if (detach) void work(detach);
                    }}
                  >
                    新线程续做
                  </button>
                )}
                {api.setup && (
                  <button
                    type="button"
                    role="menuitem"
                    disabled={busy || pending}
                    onClick={() => {
                      setMoreOpen(false);
                      const setup = api.setup;
                      if (setup) void work(setup);
                    }}
                  >
                    {provider === 'codex' ? '登录／切换账号' : '安装／登录'}
                  </button>
                )}
                {connected ? (
                  <button
                    type="button"
                    role="menuitem"
                    disabled={busy || pending}
                    onClick={() => {
                      setMoreOpen(false);
                      void work(() => api.disconnect());
                    }}
                  >
                    断开连接
                  </button>
                ) : (
                  <button
                    type="button"
                    role="menuitem"
                    disabled={busy || pending}
                    onClick={() => {
                      setMoreOpen(false);
                      void work(() => api.connect(scope));
                    }}
                  >
                    连接助手
                  </button>
                )}
              </div>
            )}
          </div>
        </header>
      )}
      {(api.newConversation || hasConvSwitcher || canOpenCreativePack) && (
        <div className="hrb-conv-bar" data-od-id="assistant-conv-bar">
          {renamingConv && activeConv && api.renameConversation ? (
            <div className="hrb-conv-rename">
              <input
                type="text"
                className="hrb-conv-input"
                aria-label="新对话名称"
                maxLength={80}
                value={renameValue}
                onChange={(e) => setRenameValue(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') setRenamingConv(false);
                  if (e.key === 'Enter' && renameValue.trim()) {
                    const renameFn = api.renameConversation!;
                    setRenamingConv(false);
                    void work(() => renameFn(activeConv.id, renameValue.trim(), scope));
                  }
                }}
              />
              <button
                type="button"
                className="hrb-conv-btn is-primary"
                disabled={busy || pending || !renameValue.trim()}
                onClick={() => {
                  const renameFn = api.renameConversation!;
                  setRenamingConv(false);
                  void work(() => renameFn(activeConv.id, renameValue.trim(), scope));
                }}
              >
                保存
              </button>
              <button
                type="button"
                className="hrb-conv-btn"
                onClick={() => setRenamingConv(false)}
              >
                取消
              </button>
            </div>
          ) : (
            <>
              {hasConvSwitcher && (
                <select
                  className="hrb-conv-select"
                  aria-label="切换对话"
                  disabled={busy || pending}
                  value={view.conversationId ?? ''}
                  onChange={(e) => {
                    const targetId = e.target.value;
                    if (!targetId || !api.selectConversation) return;
                    const selectFn = api.selectConversation;
                    void work(() => selectFn(targetId, scope));
                  }}
                >
                  {(view.conversations ?? []).map((conv) => (
                    <option key={conv.id} value={conv.id}>
                      {conv.title}
                      {conv.messageCount > 0 ? ` (${conv.messageCount})` : ''}
                    </option>
                  ))}
                </select>
              )}
              {api.newConversation && (
                <button
                  type="button"
                  className="hrb-conv-btn"
                  title="新建对话（保留当前对话）"
                  aria-label="新建对话"
                  disabled={busy || pending}
                  onClick={handleNewConversation}
                >
                  + 新对话
                </button>
              )}
              {activeConv && api.renameConversation && (
                <button
                  type="button"
                  className="hrb-conv-btn"
                  title="重命名当前对话"
                  aria-label="重命名对话"
                  disabled={busy || pending}
                  onClick={() => {
                    setRenameValue(activeConv.title);
                    setRenamingConv(true);
                  }}
                >
                  重命名
                </button>
              )}
              {activeConv && api.deleteConversation && (
                <button
                  type="button"
                  className={`hrb-conv-btn${confirmDeleteConv ? ' is-danger' : ''}`}
                  title={confirmDeleteConv ? '再次点击确认删除当前对话' : '删除当前对话'}
                  aria-label="删除当前对话"
                  disabled={busy || pending}
                  onClick={() => {
                    if (!confirmDeleteConv) {
                      setConfirmDeleteConv(true);
                      return;
                    }
                    const delFn = api.deleteConversation!;
                    setConfirmDeleteConv(false);
                    void work(() => delFn(activeConv.id, scope));
                  }}
                >
                  {confirmDeleteConv ? '确认删除' : '删除'}
                </button>
              )}
              <button
                type="button"
                className="hrb-conv-btn"
                title="导出当前对话为 Markdown"
                aria-label="导出对话"
                disabled={pending || view.messages.length === 0}
                onClick={handleExportConversation}
              >
                {exportNotice || '导出'}
              </button>
              {canOpenCreativePack && (
                <>
                  {docked && (
                    <>
                      <button type="button" className="hrb-conv-btn" disabled={pending}
                        onClick={() => runExchange('resume', '导出续写包', false)}>
                        续写包
                      </button>
                      <button type="button" className="hrb-conv-btn" disabled={pending}
                        onClick={() => runExchange('template', '导出空白创作包', false)}>
                        新作模板
                      </button>
                    </>
                  )}
                  <button type="button" className="hrb-conv-btn is-accent" disabled={pending} onClick={() => openReply()}>
                    导入回执
                  </button>
                </>
              )}
            </>
          )}
        </div>
      )}
      {panelBody}
      {replyDrop && project && (
        <ExchangeDialog
          key={replyDrop.id}
          projectId={project.projectId}
          work={activePageStoryId ? ({ storyId: activePageStoryId } as never) : undefined}
          readOnly={project.readOnly}
          mode="import"
          droppedPath={replyDrop.path}
          onSaved={(title, applied) => {
            setReplyDrop(null);
            setPackResult({ request: '导入 Gemini 回执', conversationId: view.conversationId, title, applied });
          }}
          onClose={() => setReplyDrop(null)}
        />
      )}
    </section>
  );

  if (docked && dockTarget) {
    return createPortal(<div className="hrb-codex-root is-docked">{panel}</div>, dockTarget);
  }

  if ((!orbVisible || activeModule === 'settings') && !open) return null;

  const resolvedY = resolveAvoidedOrbY(placement.y, placement.side, avoidZones);
  const orbStyle = dragLivePos
    ? { left: dragLivePos.left, top: dragLivePos.top }
    : placement.side === 'left'
      ? { left: 4, top: resolvedY }
      : { right: 4, top: resolvedY };

  return createPortal(
    <div className="hrb-codex-root">
      {panel}
      <button
        ref={orbRef}
        type="button"
        className={[
          'hrb-codex-orb',
          placement.side === 'left' ? 'is-left' : 'is-right',
          busy ? 'is-busy' : '',
          isDragging ? 'is-dragging' : '',
          open ? 'is-drawer-open' : '',
          hasModal ? 'is-hidden-modal' : '',
        ]
          .filter(Boolean)
          .join(' ')}
        data-od-id="assistant-orb"
        data-status={view.status}
        aria-label={open ? `收起 ${label} 助手` : `打开 ${label} 助手`}
        title={`${label} 助手 · 沿左右边缘拖动`}
        aria-expanded={open}
        style={orbStyle}
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          const rect = event.currentTarget.getBoundingClientRect();
          drag.current = {
            x: event.clientX,
            y: event.clientY,
            left: rect.left,
            top: rect.top,
            moved: false,
          };
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => {
          const start = drag.current;
          if (!start) return;
          const dx = event.clientX - start.x;
          const dy = event.clientY - start.y;
          if (Math.abs(dx) + Math.abs(dy) > 5) {
            if (!start.moved) {
              start.moved = true;
              setIsDragging(true);
            }
          }
          if (start.moved) {
            setDragLivePos({
              left: Math.max(4, Math.min(window.innerWidth - ORB_SIZE - 4, start.left + dx)),
              top: clampOrbY(start.top + dy),
            });
          }
        }}
        onPointerUp={() => {
          const start = drag.current;
          const moved = start?.moved ?? false;
          suppressClick.current = moved;
          drag.current = null;
          setIsDragging(false);
          if (moved && dragLivePos) {
            const side: OrbSide =
              dragLivePos.left + ORB_SIZE / 2 < window.innerWidth / 2 ? 'left' : 'right';
            const nextPlacement: OrbPlacement = {
              side,
              y: resolveAvoidedOrbY(dragLivePos.top, side, avoidZones),
            };
            setPlacement(nextPlacement);
            writeOrbPlacement(activeModule, nextPlacement);
          }
          setDragLivePos(null);
        }}
        onPointerCancel={() => {
          drag.current = null;
          suppressClick.current = false;
          setIsDragging(false);
          setDragLivePos(null);
        }}
        onClick={() => {
          if (suppressClick.current) {
            suppressClick.current = false;
            return;
          }
          setOpen((v) => !v);
        }}
      >
        <span>{mark}</span>
        {unread && <em className="hrb-orb-unread" aria-label="有未读回复" />}
      </button>
    </div>,
    document.body,
  );
}
