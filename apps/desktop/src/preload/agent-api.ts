import { ipcRenderer } from 'electron';
import { AGENT_CHANNEL, AGENT_SETTINGS_CHANGED, type AgentSettingsChange, type AgentCommand, type HairuiboAgentApi } from '../shared/agent';
import { IMAGE_TASKS_CHANGED } from '../shared/workflow-image-task';
import { GEMINI_ACTIVITY_CHANGED } from '../shared/gemini-mcp-activity';
export function createAgentApi(): HairuiboAgentApi {
  const invoke = <T>(command: AgentCommand): Promise<T> =>
    ipcRenderer.invoke(AGENT_CHANNEL, command) as Promise<T>;
  return {
    status: () => invoke({ action: 'status' }),
    geminiActivity: (projectId) => invoke({ action: 'geminiActivity', projectId }),
    startAutoCreativeRun: (projectId, driver, brief) => invoke({ ...brief, action: 'startAutoCreativeRun', projectId, driver }),
    resumeAutoCreativeRun: (projectId, jobId, driver) => invoke({ action: 'resumeAutoCreativeRun', projectId, jobId, driver }),
    controlGeminiRun: (projectId, command) => invoke({ action: 'controlGeminiRun', projectId, command }),
    onGeminiActivityChanged: (listener) => {
      const callback = (_event: unknown, projectId: unknown): void => {
        if (typeof projectId === 'string') listener(projectId);
      };
      ipcRenderer.on(GEMINI_ACTIVITY_CHANGED, callback);
      return () => ipcRenderer.removeListener(GEMINI_ACTIVITY_CHANGED, callback);
    },
    onSettingsChanged: (listener) => {
      const changed = (_event: unknown, change: AgentSettingsChange): void => listener(change);
      ipcRenderer.on(AGENT_SETTINGS_CHANGED, changed);
      return () => ipcRenderer.removeListener(AGENT_SETTINGS_CHANGED, changed);
    },
    imageTasks: (projectId) => invoke({ action: 'imageTasks', projectId }),
    onImageTasksChanged: (listener) => {
      const callback = (_event: unknown, projectId: unknown): void => {
        if (typeof projectId === 'string') listener(projectId);
      };
      ipcRenderer.on(IMAGE_TASKS_CHANGED, callback);
      return () => ipcRenderer.removeListener(IMAGE_TASKS_CHANGED, callback);
    },
    start: (host, port) => invoke({ action: 'start', host, port }),
    stop: () => invoke({ action: 'stop' }),
    startGeminiMcp: (origin, projectId, production) => invoke({ action: 'startGeminiMcp', origin, projectId, production }),
    approveGeminiMcp: (requestId) => invoke({ action: 'approveGeminiMcp', requestId }),
    stopGeminiMcp: () => invoke({ action: 'stopGeminiMcp' }),
    refreshTailscale: () => invoke({ action: 'refreshTailscale' }),
    installTailscale: () => invoke({ action: 'installTailscale' }),
    loginTailscale: () => invoke({ action: 'loginTailscale' }),
    enableTailscaleFunnel: () => invoke({ action: 'enableTailscaleFunnel' }),
    openTailscaleFunnelConsent: () => invoke({ action: 'openTailscaleFunnelConsent' }),
    testGeminiMcp: () => invoke({ action: 'testGeminiMcp' }),
    issue: (name, tools, projectId) => invoke({ action: 'issue', name, tools, projectId }),
    revoke: (id) => invoke({ action: 'revoke', id }),
    doubao: process.platform === 'win32'
      ? (projectId, mode) => invoke({ action: 'doubao', projectId, mode })
      : undefined,
    saveImage: (baseUrl, model, apiKey) =>
      invoke({ action: 'image', baseUrl, model, ...(apiKey ? { apiKey } : {}) }),
    saveAssistantApi: (input) => invoke({ ...input, action: 'saveAssistantApi' }),
    testAssistantApi: () => invoke({ action: 'testAssistantApi' }),
    generate: (input) => invoke({ action: 'generate', input }),
    generateVoiceprint: (input) => invoke({ action: 'generateVoiceprint', input }),
    voiceDesignPreview: (input) => invoke({ action: 'voiceDesignPreview', input }),
    voiceLockCharacterSeed: (input) => invoke({ action: 'voiceLockCharacterSeed', input }),
    exportVoiceSample: (input) => invoke({ action: 'exportVoiceSample', input }),
    saveVoiceEngine: (input) => invoke({ ...input, action: 'saveVoiceEngine' }),
    testVoiceEngine: (target) => invoke({ action: 'testVoiceEngine', target }),
    voiceprintEngineStatus: () => invoke({ action: 'voiceprintEngineStatus' }),
    installVoiceprintEngine: () => invoke({ action: 'installVoiceprintEngine' }),
    saveNanoRefine: (autoAfterSheet, mode) =>
      invoke({ action: 'nanoRefineSettings', autoAfterSheet, mode }),
    installCli: (provider) => invoke({ action: 'installCli', provider }),
    refineSheet: (input) => invoke({ action: 'refineSheet', input }),
    cancelRefineSheet: () => invoke({ action: 'cancelRefineSheet' }),
    revertRefinedSheet: (projectId, stateId) =>
      invoke({ action: 'revertRefinedSheet', projectId, stateId }),
    onAssetsChanged: (listener) => {
      const callback = (): void => listener();
      ipcRenderer.on('hairuibo:agent:assets-changed', callback);
      return () => {
        ipcRenderer.removeListener('hairuibo:agent:assets-changed', callback);
      };
    },
    onWritingChanged: (listener) => {
      const callback = (_event: unknown, change: Parameters<typeof listener>[0]): void =>
        listener(change);
      ipcRenderer.on('hairuibo:agent:writing-changed', callback);
      const committed = (_event: unknown, change: Parameters<typeof listener>[0] & { writingChanged?: boolean }): void => {
        if (change.writingChanged) listener(change);
      };
      ipcRenderer.on('hairuibo:agent:creative-changed', committed);
      return () => {
        ipcRenderer.removeListener('hairuibo:agent:writing-changed', callback);
        ipcRenderer.removeListener('hairuibo:agent:creative-changed', committed);
      };
    },
    onCreativeChanged: (listener) => {
      const callback = (_event: unknown, change: Parameters<typeof listener>[0]): void =>
        listener(change);
      ipcRenderer.on('hairuibo:agent:creative-changed', callback);
      return () => {
        ipcRenderer.removeListener('hairuibo:agent:creative-changed', callback);
      };
    },
  };
}
