export const ASSISTANT_COMPOSE_EVENT = 'hairuibo:assistant:compose';

export interface AssistantComposeDetail {
  readonly projectId: string;
  readonly text: string;
  readonly provider?: 'codex' | 'gemini';
  readonly autoSend?: boolean;
}

export function requestAssistantCompose(detail: AssistantComposeDetail): void {
  window.dispatchEvent(new CustomEvent<AssistantComposeDetail>(ASSISTANT_COMPOSE_EVENT, { detail }));
}
