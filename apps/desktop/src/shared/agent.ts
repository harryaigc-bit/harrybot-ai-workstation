import type { WorkflowImageTask } from './workflow-image-task';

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
] as const;
export type AgentTool = (typeof AGENT_TOOLS)[number];
export const AGENT_SETTINGS_CHANGED = 'hairuibo:agent:settings-changed';
export type AgentSettingsChange = Partial<Pick<AgentStatus, 'assistantApi' | 'image' | 'nanoRefine'>>;
export const AGENT_CHANNEL = 'hairuibo:agent:control';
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
export type CliProviderId = 'codex' | 'antigravity' | 'claude' | 'qwen';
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
  | { action: 'imageTasks'; projectId: string }
  | { action: 'start'; host: string; port: number }
  | { action: 'stop' }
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
  onSettingsChanged?(listener: (change: AgentSettingsChange) => void): () => void;
  imageTasks?(projectId: string): Promise<WorkflowImageTask[]>;
  onImageTasksChanged?(listener: (projectId: string) => void): () => void;
  start(host: string, port: number): Promise<AgentStatus>;
  stop(): Promise<AgentStatus>;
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
