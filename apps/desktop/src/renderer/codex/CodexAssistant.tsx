import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { ShellProject } from '../shell/shell-types';
import type { CodexView } from '../../shared/codex';
import './codex-assistant.css';
import { readAssistantPage, flushAssistantWriting } from './page-context';
import { emitStructureChanged } from '../shell/structure-events';
import { emitIntroChanged } from '../work-intro/events';
import { AntigravityModelPicker } from './AntigravityModelPicker';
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
import { formatFriendlyError } from './assistant-message-format';
import {
  ASSISTANT_PROVIDER_EVENT,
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

type StarterCard = { readonly title: string; readonly prompt: string };

const WORKFLOW_STARTERS: readonly StarterCard[] = [
  {
    title: '检查当前作品缺项',
    prompt: '帮我按场次检查当前作品哪些场次还没分段、哪些角色或素材有缺项，用通俗清单列出下一步优先做什么。',
  },
  {
    title: '生成角色四视图与声纹',
    prompt: '为当前作品的主要出场角色补齐角色四视图和声纹档案。',
  },
  {
    title: '按剧本智能分段',
    prompt: '梳理已保存的剧本场次，规划合理的分段与镜头时长。',
  },
  {
    title: '核对角色与道具绑定',
    prompt: '核对各分场正文提到的角色与道具是否已正确绑定到对应制作段。',
  },
];

const MODULE_STARTERS: Readonly<Record<string, readonly StarterCard[]>> = {
  prompts: [
    {
      title: '扩写当前分镜提示词',
      prompt: '根据当前场次的剧本与镜头需求，帮我润色成兼具景别、运镜、光线与表演细节的专业视频提示词。',
    },
    {
      title: '检查景别与运镜衔接',
      prompt: '检查当前连续镜头的景别变化与运镜方向是否连贯，给出导演级调整建议。',
    },
    {
      title: '按导演风格润色',
      prompt: '参考当前作品基调与题材，帮我统一提示词里的画面质感、色彩与光影关键词。',
    },
    {
      title: '匹配参考镜头',
      prompt: '结合镜头库、光影库和动作库，为当前描述推荐最贴近的参考镜头写法。',
    },
  ],
  writing: [
    {
      title: '补全当前分场大纲',
      prompt: '结合当前作品世界观与人物设定，帮我把下一场的故事冲突与转折补全到大纲里。',
    },
    {
      title: '检查剧本连续性',
      prompt: '梳理已保存的剧本场次，排查时间线、道具和人物动机是否存在前后矛盾。',
    },
    {
      title: '深化人物戏剧冲突',
      prompt: '针对当前场次的对白与动作描写，强化人物潜台词与情绪张力。',
    },
    {
      title: '整理世界观档案',
      prompt: '把当前剧本里出现的地点、时代规则与关键物品整理进世界观设定。',
    },
  ],
  characters: [
    {
      title: '补齐四视图与声纹',
      prompt: '检查当前作品主要角色是否缺四视图或 Kokoro 声纹设定，并协助补齐。',
    },
    {
      title: '校验外貌与服装一致',
      prompt: '核对当前角色各阶段形象的外貌特征与标志随身物描写是否前后统一。',
    },
    {
      title: '细化微表情与特征行为',
      prompt: '为当前角色补充符合人物性格的招牌动作序列与典型 FACS 微表情。',
    },
    {
      title: '梳理角色关系图谱',
      prompt: '按剧情发展整理核心角色与配角之间的核心矛盾与关系变化。',
    },
  ],
  portfolio: [
    {
      title: '检查缺少的分段',
      prompt: '排查当前分场的时间线分段、首尾帧和提示词绑定，列出还需要补齐的部分。',
    },
    {
      title: '优化首尾帧与节奏',
      prompt: '检查当前时间线各段时长与首尾帧过渡，给出剪辑节奏优化建议。',
    },
    {
      title: '核对角色与道具绑定',
      prompt: '核对各制作段里引用的角色、场景与道具是否已经完整挂载。',
    },
    {
      title: '准备一键合成检查',
      prompt: '检查当前场次是否已满足视频生成与合成前置条件。',
    },
  ],
  database: [
    {
      title: '帮我找参考镜头',
      prompt: '按我现在想拍的场景氛围与情绪，在镜头库和光影库中推荐最合适的参考组合。',
    },
    {
      title: '查找动作与微表情',
      prompt: '根据剧情表演需要，推荐匹配的动作序列和 FACS AU 肌肉组合。',
    },
    {
      title: '整理场景与服装参考',
      prompt: '对比当前作品需要的时代感，筛选相近的场景、服装和道具资料。',
    },
    {
      title: '生成可复用自定义条目',
      prompt: '把我总结出的常用光影或镜头模板整理成标准条目结构。',
    },
  ],
};

function GeneratedImage({ id }: { id: string }): React.ReactElement {
  const [source, setSource] = useState('');
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    void window.hairuiboCodex
      ?.image(id)
      .then((value) => {
        if (live) setSource(value);
      })
      .catch(() => {
        if (live) setFailed(true);
      });
    return () => {
      live = false;
    };
  }, [id]);
  if (failed) return <p>图片暂时无法读取。</p>;
  if (!source) return <p>正在载入图片…</p>;
  const extension = source.startsWith('data:image/jpeg')
    ? 'jpg'
    : source.startsWith('data:image/webp')
      ? 'webp'
      : 'png';
  return (
    <figure className="hrb-codex-image">
      <img src={source} alt="Codex 生成的图片" />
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
type Provider = 'codex' | 'gemini';

type ComposedRequest = {
  id: number;
  projectId: string;
  text: string;
  autoSend: boolean;
};

export function CodexAssistant(props: AssistantProps): React.ReactElement | null {
  const [composed, setComposed] = useState<ComposedRequest | null>(null);
  const composeIdRef = useRef(0);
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
  const [provider, setProvider] = useState<Provider>(() => {
    try {
      return localStorage.getItem('hairuibo.assistant.provider') === 'gemini' ? 'gemini' : 'codex';
    } catch {
      return 'codex';
    }
  });
  useEffect(() => {
    const syncProvider = (): void => {
      try {
        setProvider(
          localStorage.getItem('hairuibo.assistant.provider') === 'gemini' ? 'gemini' : 'codex',
        );
      } catch {
        setProvider('codex');
      }
    };
    window.addEventListener(ASSISTANT_PROVIDER_EVENT, syncProvider);
    return () => window.removeEventListener(ASSISTANT_PROVIDER_EVENT, syncProvider);
  }, []);
  useEffect(() => {
    const compose = (event: Event): void => {
      const detail = (event as CustomEvent<Partial<AssistantComposeDetail>>).detail;
      if (detail?.projectId !== scope || !detail.text) return;
      if (detail.provider === 'codex' || detail.provider === 'gemini') {
        try {
          localStorage.setItem('hairuibo.assistant.provider', detail.provider);
        } catch {
          /* Device preference is optional. */
        }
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
    try {
      localStorage.setItem('hairuibo.assistant.provider', next);
    } catch {
      /* Device preference is optional. */
    }
    setProvider(next);
    setInitiallyOpen(true);
  };
  return (
    <AssistantPanel
      key={provider}
      {...props}
      provider={provider}
      initiallyOpen={initiallyOpen}
      changeProvider={changeProvider}
      scope={scope}
      composed={composed}
    />
  );
}

function AssistantPanel({
  project,
  activeModule = 'prompts',
  onOpenWorkflow,
  provider,
  initiallyOpen,
  changeProvider,
  scope,
  composed,
}: {
  project: ShellProject | null;
  activeModule?: string;
  onOpenWorkflow?: () => void;
  provider: Provider;
  initiallyOpen: boolean;
  changeProvider(next: Provider): void;
  scope: string;
  composed: ComposedRequest | null;
}): React.ReactElement | null {
  const api = provider === 'gemini' ? window.hairuiboGemini : window.hairuiboCodex;
  const label = provider === 'gemini' ? 'Antigravity' : 'Codex';
  const mark = provider === 'gemini' ? 'A' : 'C';
  const dockTarget = useAssistantDockTarget();
  const docked = activeModule === 'workflow' && dockTarget !== null;
  const avoidZones = useAssistantAvoidZones();
  const hasModal = useHasOpenModalDialog();
  const [open, setOpen] = useState(initiallyOpen);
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

  useEffect(() => {
    if (composed && composed.projectId === scope && composedAppliedIdRef.current !== composed.id) {
      composedAppliedIdRef.current = composed.id;
      setInput(composed.text);
      if (!docked) setOpen(true);
    }
  }, [composed, scope, docked]);

  const [problem, setProblem] = useState('');
  const [pending, setPending] = useState(false);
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
        if (
          current.status === 'disconnected' ||
          (current.status === 'ready' && current.projectId !== scope)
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
  }, [api, panelVisible, scope, accept]);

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
    [accept, activeModule, api, model, pending, projectSessionId, provider, scope],
  );

  useEffect(() => {
    if (
      !api ||
      !panelVisible ||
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
    submit(composed.text);
  }, [api, panelVisible, composed, scope, pending, view.status, view.projectId, submit]);

  useEffect(() => {
    const resize = (): void => {
      setPlacement((current) => ({ ...current, y: clampOrbY(current.y) }));
    };
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, []);

  useEffect(() => {
    if (panelVisible && messages.current) messages.current.scrollTop = messages.current.scrollHeight;
  }, [panelVisible, view.revision, briefScope]);

  const starters = useMemo(
    () => (docked ? WORKFLOW_STARTERS : (MODULE_STARTERS[activeModule] ?? WORKFLOW_STARTERS)),
    [docked, activeModule],
  );

  if (!api) return null;

  const busy =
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

  const canSend = !pending && view.status === 'ready' && view.projectId === scope;
  const canUseBrief = Boolean(project && project.projectId === scope);
  const send = (): void => {
    const value = input.trim();
    if (!value || !canSend) return;
    if (canUseBrief && shouldOpenCreativeBrief(value)) setBriefScope(scope);
    else submit(value);
  };

  const showingBrief = briefScope === scope && canUseBrief;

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
        {view.messages.length === 0 && (
          <div className="hrb-codex-empty">
            <span>从一个创作想法开始</span>
            <p>告诉助手想做什么，或用需求卡记录你已确定的故事、人物和风格。</p>
            <div className="hrb-codex-starters">
              {starters.map((starter) => (
                <button
                  key={starter.title}
                  type="button"
                  className="hrb-codex-starter-card"
                  disabled={busy || pending}
                  onClick={() => setInput(starter.prompt)}
                >
                  <b>{starter.title}</b>
                  <small>{starter.prompt}</small>
                </button>
              ))}
            </div>
          </div>
        )}
        {groupMessages(view.messages).map((group) =>
          group.collapsed ? (
            <details className="hrb-codex-tool-history" key={group.id}>
              <summary>操作记录（{group.messages.length}项）</summary>
              {group.messages.map((message) => (
                <div className="hrb-codex-activity" key={message.id}>
                  {message.text}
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
                  <div className="hrb-msg-plain">{message.text}</div>
                ) : (
                  <AssistantMessageBody role={message.role} text={message.text} />
                )}
                {message.imageId && <GeneratedImage id={message.imageId} />}
              </div>
            ))
          ),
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
          aria-label={`发送给 ${label} 的${provider === 'gemini' ? '消息' : '指令'}`}
          placeholder={
            provider === 'gemini' ? '和 Antigravity 聊聊剧本…' : `给 ${label} 一个任务…`
          }
          maxLength={12_000}
          value={input}
          onChange={(event) => setInput(event.target.value)}
          disabled={busy || pending || !connected}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              send();
            }
          }}
        />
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
          {view.status === 'running' || view.status === 'stopping' ? (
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
              disabled={!input.trim() || !canSend}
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
            </select>
            <small
              title={view.account ? `${STATUS[view.status]} · ${view.account}` : STATUS[view.status]}
            >
              <i data-status={view.status} />
              <span>{STATUS[view.status]}</span>
              {view.account && <span className="hrb-codex-account"> · {view.account}</span>}
            </small>
          </div>
          <span
            className="hrb-codex-project hrb-sr-only"
            aria-label="当前项目"
            title={project?.name ?? undefined}
          >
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
            <button
              type="button"
              className="hrb-docked-icon"
              title="开启新对话"
              aria-label="开启新对话"
              disabled={busy || pending}
              onClick={() => void work(() => api.reset())}
            >
              ↻
            </button>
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
              </select>
              <span className="hrb-drawer-status" data-status={view.status}>
                <i />
                {STATUS[view.status]}
              </span>
            </div>
            <span
              className="hrb-codex-project"
              aria-label="当前项目"
              title={project?.name ?? undefined}
            >
              {project?.name || (project ? '当前项目' : '未打开项目')}
              {view.account ? ` · ${view.account}` : ''}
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
                  disabled={busy || pending}
                  onClick={() => {
                    setMoreOpen(false);
                    void work(() => api.reset());
                  }}
                >
                  开启新对话 ↻
                </button>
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
      {panelBody}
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
