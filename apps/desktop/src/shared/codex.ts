import type { OllamaHardware } from './ollama-model-presets';

export const CODEX_CHANNEL = 'hairuibo:codex:control';
export const CODEX_CHANGED = 'hairuibo:codex:changed';
export const GEMINI_CHANNEL = 'hairuibo:gemini:control';
export const GEMINI_CHANGED = 'hairuibo:gemini:changed';
export const OLLAMA_CHANNEL = 'hairuibo:ollama:control';
export const OLLAMA_IMAGE_CHANNEL = 'hairuibo:ollama:image';
export const OLLAMA_HARDWARE_CHANNEL = 'hairuibo:ollama:hardware';
export const OLLAMA_CHANGED = 'hairuibo:ollama:changed';
export type AssistantProvider = 'codex' | 'gemini' | 'ollama';
export interface CodexPageContext {
  projectId: string;
  module: string;
  section?: string;
  characterId?: string;
  stateId?: string;
  storyId?: string;
  documentId?: string;
  actOrEpisodeId?: string;
  segmentId?: string;
  nodeId?: string;
}
export interface CodexMessage {
  id: string;
  role: 'user' | 'assistant' | 'activity';
  text: string;
  imageId?: string;
  imagePrompt?: string;
}
export interface CodexConversationSummary {
  id: string;
  title: string;
  updatedAt: string;
  messageCount: number;
  threadId: string | null;
}
export interface CodexView {
  revision: number;
  projectId: string | null;
  status: 'disconnected' | 'connecting' | 'ready' | 'running' | 'stopping' | 'error';
  account: string | null;
  threadId: string | null;
  model: string | null;
  models: { id: string; label: string }[];
  messages: CodexMessage[];
  error: string | null;
  conversationId?: string | null;
  conversations?: CodexConversationSummary[];
}
export type CodexCommand =
  | { action: 'setup' }
  | { action: 'newThread' }
  | { action: 'read' }
  | { action: 'connect'; projectId: string }
  | { action: 'send'; requestId: string; text: string; model?: string; page?: CodexPageContext }
  | { action: 'cancel' }
  | { action: 'reset' }
  | { action: 'disconnect' }
  | { action: 'newConversation'; projectId?: string; title?: string }
  | { action: 'selectConversation'; projectId?: string; conversationId: string }
  | { action: 'renameConversation'; projectId?: string; conversationId: string; title: string }
  | { action: 'deleteConversation'; projectId?: string; conversationId: string };
export const CODEX_IMAGE_CHANNEL = 'hairuibo:codex:image';
export interface HairuiboCodexApi {
  getOllamaHardware?(): Promise<OllamaHardware | undefined>;
  setup?(): Promise<CodexView>;
  newThread?(): Promise<CodexView>;
  newConversation?(projectId?: string, title?: string): Promise<CodexView>;
  selectConversation?(conversationId: string, projectId?: string): Promise<CodexView>;
  renameConversation?(conversationId: string, title: string, projectId?: string): Promise<CodexView>;
  deleteConversation?(conversationId: string, projectId?: string): Promise<CodexView>;
  read(): Promise<CodexView>;
  connect(projectId: string): Promise<CodexView>;
  send(
    requestId: string,
    text: string,
    model?: string,
    page?: CodexPageContext,
  ): Promise<CodexView>;
  cancel(): Promise<CodexView>;
  reset(): Promise<CodexView>;
  disconnect(): Promise<CodexView>;
  image(id: string, projectId?: string): Promise<string>;
  onChanged(listener: (view: CodexView) => void): () => void;
}
