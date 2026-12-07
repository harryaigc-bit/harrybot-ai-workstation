import type { WorkflowImageTask } from './workflow-image-task';
import type { CreativeAutoDriver, CreativeRunBrief, GeminiRunControl, GeminiRunStatus } from './gemini-creative-run';

/** The agent entry is additive; existing provider and workspace contracts stay unchanged. */
export const AGENT_TOOLS = [
  'agent_context',
  'query_reference_db',
  'generate_prompt',
  'generate_three_view',
  'generate_character_voiceprint',
  'generate_work_reference',
  'refine_production_image',
  'read_writing',
  'write_work',
  'write_screenplay',
  'list_creative_actions',
  'execute_creative_action',
  'get_creative_work',
  'save_creative_work',
  'export_creative_script',
  'list_work_character_states',
] as const;
export type AgentTool = (typeof AGENT_TOOLS)[number];
export const READONLY_AGENT_TOOLS = [
  'agent_context',
  'query_reference_db',
  'read_writing',
  'list_creative_actions',
  'get_creative_work',
  'export_creative_script',
  'list_work_character_states',
] as const satisfies readonly AgentTool[];
export const AGENT_TOOL_LABELS: Readonly<Record<AgentTool, string>> = {
  agent_context: '读取项目与角色',
  query_reference_db: '查询参考库',
  generate_prompt: '生成提示词',
  generate_three_view: '生成四视图',
  generate_character_voiceprint: '生成角色声纹图',
  generate_work_reference: '生成场景或道具参考',
  refine_production_image: 'Nano 制作图去噪',
  read_writing: '读取作品与剧本',
  write_work: '保存作品资料',
  write_screenplay: '写入剧本',
  list_creative_actions: '查询创作功能',
  execute_creative_action: '执行创作操作',
  get_creative_work: '读取创作内核作品',
  save_creative_work: '保存剧本与制作资料',
  export_creative_script: '读取已保存送审稿／剧本',
  list_work_character_states: '批量读取角色造型',
};
export const GEMINI_CREATIVE_TOOLS = [
  'get_creative_work', 'save_creative_work', 'export_creative_script', 'list_work_character_states', 'query_reference_db',
  'report_creative_progress', 'agent_context', 'list_creative_actions', 'execute_creative_action', 'gemini_creative_run',
] as const satisfies readonly (AgentTool | 'report_creative_progress' | 'gemini_creative_run')[];
export const GEMINI_PRODUCTION_TOOLS = [
  'generate_prompt', 'generate_three_view', 'generate_character_voiceprint',
  'generate_work_reference', 'refine_production_image',
] as const satisfies readonly AgentTool[];
export const AGENT_SETTINGS_CHANGED = 'hairuibo:agent:settings-changed';
export interface TailscaleEnvStatus {
  installed: boolean;
  loggedIn: boolean;
  dnsName?: string;
  funnelReady: boolean;
  funnelUrl?: string;
  funnelEnableUrl?: string;
  detail?: string;
}

export interface TailscaleFunnelResult {
  ok: boolean;
  needsFunnelConsent?: boolean;
  enableUrl?: string;
  funnelUrl?: string;
  message: string;
}

export type AgentSettingsChange = Partial<Pick<AgentStatus, 'assistantApi' | 'image' | 'nanoRefine' | 'geminiMcp' | 'tailscale'>>;
export const AGENT_CHANNEL = 'hairuibo:agent:control';
export const GEMINI_MCP_LOCAL_PORT = 43128;
export interface ThreeViewInput {
  projectId: string;
  stateId: string;
  requestId: string;
  description?: string;
  referenceAssetId?: string;
  useExistingReference?: boolean;
}
export interface ThreeViewResult {
  requestId: string;
  stateId: string;
  sheetAssetId?: string;
  upscale?: { status: 'complete' | 'pending'; model?: string; reason?: string };
  views: { view: 'front' | 'side' | 'back' | 'closeup'; assetId: string; role: string }[];
}
export type NanoRefineMode = 'sheet_and_closeup' | 'all_views';
export interface RefineSheetInput {
  projectId: string;
  stateId: string;
  mode?: NanoRefineMode;
  guidance?: string;
}
export interface RefineSheetResult {
  stateId: string;
  sheetAssetId: string;
  previousSheetAssetId?: string;
  mode: NanoRefineMode;
  model: string;
  views: { view: 'front' | 'side' | 'back' | 'closeup'; assetId: string; role: string }[];
}
export interface RevertSheetResult {
  stateId: string;
  reverted: boolean;
  sheetAssetId?: string;
}
export type CliProviderId =
  | 'codex'
  | 'antigravity'
  | 'claude'
  | 'qwen'
  | 'opencode'
  | 'cursor'
  | 'kimi';
export type AssistantApiProvider = 'openai' | 'deepseek' | 'gemini' | 'anthropic' | 'custom';
export interface AgentCliEntry {
  installed: boolean;
  label: string;
  source?: 'path' | 'desktop' | 'npm' | null;
}
export interface AgentCliStatus {
  codex: AgentCliEntry;
  antigravity: AgentCliEntry;
  claude: AgentCliEntry;
  qwen: AgentCliEntry;
  opencode?: AgentCliEntry;
  cursor?: AgentCliEntry;
  kimi?: AgentCliEntry;
  npmAvailable: boolean;
  wingetAvailable: boolean;
}
export interface AssistantApiStatusView {
  provider: AssistantApiProvider;
  baseUrl: string;
  model: string;
  configured: boolean;
}
export interface AssistantApiTestResult {
  ok: boolean;
  status: number | null;
  message: string;
}
export interface InstallCliResult {
  launched: boolean;
  method: 'npm' | 'winget' | 'powershell' | 'browser';
  message: string;
}
export type VoiceAgeGroup = 'child' | 'teen' | 'young' | 'middle' | 'elder';
export type VoiceprintAudioSource =
  | 'kokoro-onnx'
  | 'windows-onecore'
  | 'windows-sapi'
  | 'uploaded-audio'
  | 'formant-synth';
export interface VoiceprintEngineStatus {
  readonly installed: boolean;
  readonly installing: boolean;
  readonly engineName: 'sherpa-onnx-kokoro-v1.1-zh';
  readonly engineLabel: string;
  readonly modelDir: string | null;
  readonly sizeHintMb: number;
  readonly speakerCounts: { readonly male: number; readonly female: number };
  readonly stage: string | null;
  readonly progressPct: number | null;
  readonly error: string | null;
}
export interface VoiceprintInput {
  projectId: string;
  characterId: string;
  stateId?: string;
  sampleText?: string;
  workId?: string;
  gender?: 'male' | 'female';
  ageGroup?: VoiceAgeGroup;
  speakerId?: string;
  audioAssetId?: string;
}
export interface VoiceprintResult {
  saved: true;
  characterId: string;
  stateId: string;
  voiceprintAssetId: string;
  voiceprintReferenceId: string;
  audioAssetId: string;
  audioReferenceId: string;
  soundWorkEntryId: string | null;
  soundEntryName: string | null;
  timbreLabel: string;
  baseFreqHz: number;
  audioSource: VoiceprintAudioSource;
  voiceGender: 'male' | 'female';
  speakerId?: string;
  speakerLabel: string;
  warning?: string;
}
export interface AgentStatus {
  geminiSuggestedAddress?: string;
  tailscale?: TailscaleEnvStatus;
  geminiMcp?: {
    address: string; projectId: string; production: boolean; running: boolean; startupError?: string;
    linked?: boolean; waitingForToken?: boolean; approvals?: { id: string; expiresAt: number }[];
  };
  address: string | null;
  hosts: string[];
  port: number;
  clients: { id: string; name: string; tools: AgentTool[]; projectId: string }[];
  image: { baseUrl: string; model: string; configured: boolean };
  assistantApi?: AssistantApiStatusView;
  nanoRefine?: { available: boolean; autoAfterSheet: boolean; mode: NanoRefineMode };
  voiceprintEngine?: VoiceprintEngineStatus;
  cli?: AgentCliStatus;
  projectId: string | null;
  codexStdioConfig: string;
  antigravityMcpConfig?: string;
  genericMcpConfig?: string;
}
export type AgentCommand =
  | { action: 'status' }
  | { action: 'geminiActivity'; projectId: string }
  | ({ action: 'startAutoCreativeRun'; projectId: string; driver: CreativeAutoDriver } & CreativeRunBrief)
  | { action: 'resumeAutoCreativeRun'; projectId: string; jobId: string; driver?: CreativeAutoDriver }
  | { action: 'controlGeminiRun'; projectId: string; command: GeminiRunControl }
  | { action: 'imageTasks'; projectId: string }
  | { action: 'start'; host: string; port: number }
  | { action: 'stop' }
  | { action: 'startGeminiMcp'; origin: string; production: boolean; projectId: string }
  | { action: 'approveGeminiMcp'; requestId: string }
  | { action: 'stopGeminiMcp' }
  | { action: 'refreshTailscale' | 'installTailscale' | 'loginTailscale' | 'enableTailscaleFunnel' | 'openTailscaleFunnelConsent' | 'testGeminiMcp' }
  | { action: 'issue'; name: string; tools: AgentTool[]; projectId: string }
  | { action: 'revoke'; id: string }
  | { action: 'image'; baseUrl: string; model: string; apiKey?: string }
  | {
      action: 'saveAssistantApi';
      provider: AssistantApiProvider;
      baseUrl: string;
      model: string;
      apiKey?: string;
    }
  | { action: 'testAssistantApi' }
  | { action: 'generate'; input: ThreeViewInput }
  | { action: 'nanoRefineSettings'; autoAfterSheet: boolean; mode: NanoRefineMode }
  | { action: 'refineSheet'; input: RefineSheetInput }
  | { action: 'cancelRefineSheet' }
  | { action: 'revertRefinedSheet'; projectId: string; stateId: string }
  | { action: 'generateVoiceprint'; input: VoiceprintInput }
  | { action: 'voiceprintEngineStatus' }
  | { action: 'installVoiceprintEngine' }
  | { action: 'installCli'; provider: CliProviderId };
export interface HairuiboAgentApi {
  status(): Promise<AgentStatus>;
  geminiActivity?(projectId: string): Promise<import('./gemini-mcp-activity').GeminiMcpActivity | null>;
  startAutoCreativeRun?(projectId: string, driver: CreativeAutoDriver, brief: CreativeRunBrief): Promise<GeminiRunStatus>;
  resumeAutoCreativeRun?(projectId: string, jobId: string, driver?: CreativeAutoDriver): Promise<GeminiRunStatus>;
  controlGeminiRun?(projectId: string, command: GeminiRunControl): Promise<GeminiRunStatus>;
  onGeminiActivityChanged?(listener: (projectId: string) => void): () => void;
  onSettingsChanged?(listener: (change: AgentSettingsChange) => void): () => void;
  imageTasks?(projectId: string): Promise<WorkflowImageTask[]>;
  onImageTasksChanged?(listener: (projectId: string) => void): () => void;
  start(host: string, port: number): Promise<AgentStatus>;
  stop(): Promise<AgentStatus>;
  startGeminiMcp?(origin: string, projectId: string, production: boolean): Promise<AgentStatus>;
  approveGeminiMcp?(requestId: string): Promise<AgentStatus>;
  stopGeminiMcp?(): Promise<AgentStatus>;
  refreshTailscale?(): Promise<AgentStatus>;
  installTailscale?(): Promise<{ launched: boolean; method: 'winget' | 'browser'; message: string }>;
  loginTailscale?(): Promise<{ launched: boolean; message: string }>;
  enableTailscaleFunnel?(): Promise<TailscaleFunnelResult & { status: AgentStatus }>;
  openTailscaleFunnelConsent?(): Promise<void>;
  testGeminiMcp?(): Promise<{ ok: boolean; message: string }>;
  issue(
    name: string,
    tools: AgentTool[],
    projectId: string,
  ): Promise<{ token: string; status: AgentStatus }>;
  revoke(id: string): Promise<AgentStatus>;
  saveImage(baseUrl: string, model: string, apiKey?: string): Promise<AgentStatus>;
  saveAssistantApi?(input: {
    provider: AssistantApiProvider;
    baseUrl: string;
    model: string;
    apiKey?: string;
  }): Promise<AgentStatus>;
  testAssistantApi?(): Promise<AssistantApiTestResult>;
  generate(input: ThreeViewInput): Promise<ThreeViewResult>;
  generateVoiceprint?(input: VoiceprintInput): Promise<VoiceprintResult>;
  voiceprintEngineStatus?(): Promise<VoiceprintEngineStatus>;
  installVoiceprintEngine?(): Promise<AgentStatus>;
  saveNanoRefine?(autoAfterSheet: boolean, mode: NanoRefineMode): Promise<AgentStatus>;
  installCli?(provider: CliProviderId): Promise<InstallCliResult>;
  refineSheet?(input: RefineSheetInput): Promise<RefineSheetResult>;
  cancelRefineSheet?(): Promise<void>;
  revertRefinedSheet?(projectId: string, stateId: string): Promise<RevertSheetResult>;
  onAssetsChanged(listener: () => void): () => void;
  onWritingChanged?(
    listener: (change: { projectId: string; storyId?: string; documentId?: string }) => void,
  ): () => void;
  onCreativeChanged?(
    listener: (change: {
      projectId: string;
      module: string;
      action: string;
      storyId?: string;
    }) => void,
  ): () => void;
}
