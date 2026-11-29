// Types for the AUTHORED ComfyUI test stub (comfy-stub-server.mjs). Not ComfyUI.
export declare const STUB_OUTPUT_PNG: Buffer;
export declare const FAKE_FRONTEND_SCRIPT: string;

export interface ComfyStubEntry {
  id: string;
  number: number;
  prompt: Record<string, { class_type: string; inputs: Record<string, unknown> }>;
  clientId: string;
  startedAt: number;
}

export interface ComfyStubState {
  pending: ComfyStubEntry[];
  running: ComfyStubEntry | null;
  history: Map<string, unknown>;
  uploads: Map<string, Buffer>;
  outputs: Map<string, Buffer>;
  prompts: ComfyStubEntry[];
  interrupts: number;
  interrupted: string[];
  requests: string[];
}

export interface ComfyStub {
  port: number;
  baseUrl: string;
  state: ComfyStubState;
  advance(): 'finished' | 'started' | 'idle';
  close(): Promise<void>;
}

export declare function startComfyStub(options?: {
  nodes?: string[];
  runMs?: number;
  port?: number;
  outputBytes?: Buffer;
  outcome?: (prompt: ComfyStubEntry['prompt']) => 'success' | 'error' | 'no-output';
  version?: string;
  legacyInterrupt?: boolean;
  beforeInterrupt?: () => void;
}): Promise<ComfyStub>;
