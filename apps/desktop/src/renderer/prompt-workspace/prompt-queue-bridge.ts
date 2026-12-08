import type { PromptPlatform } from './prompt-model';
import {
  enqueueScriptTasks,
  readStoredScriptTasks,
  writeStoredScriptTasks,
  type ScriptTaskDraftInput,
} from './script-task-queue';
export interface LivePromptQueueBridge {
  readonly projectId: string;
  readonly isRunning: () => boolean;
  readonly enqueueExternal: (
    item: ScriptTaskDraftInput,
    targetPlatform: PromptPlatform,
  ) => { readonly addedCount: number; readonly skippedCount: number };
}
const liveBridges = new Map<string, LivePromptQueueBridge>();
const inFlightPortfolioRegens = new Set<string>();
export function registerPromptQueueBridge(bridge: LivePromptQueueBridge): () => void {
  liveBridges.set(bridge.projectId, bridge);
  return () => {
    if (liveBridges.get(bridge.projectId) === bridge) {
      liveBridges.delete(bridge.projectId);
    }
  };
}
export function setPortfolioSegmentRegenBusy(projectId: string, busy: boolean): void {
  if (!projectId) return;
  if (busy) inFlightPortfolioRegens.add(projectId);
  else inFlightPortfolioRegens.delete(projectId);
}
export function isPromptQueueRunning(projectId: string): boolean {
  if (!projectId) return false;
  if (inFlightPortfolioRegens.has(projectId)) return true;
  const bridge = liveBridges.get(projectId);
  if (bridge?.isRunning()) return true;
  return false;
}
export function enqueueSegmentIntoPromptQueue(
  projectId: string,
  platform: PromptPlatform,
  item: ScriptTaskDraftInput,
): { readonly addedCount: number; readonly skippedCount: number } {
  if (!projectId) return { addedCount: 0, skippedCount: 0 };
  const bridge = liveBridges.get(projectId);
  if (bridge) {
    return bridge.enqueueExternal(item, platform);
  }
  const existing = readStoredScriptTasks(projectId, item.storyId, platform);
  const res = enqueueScriptTasks(existing, [item]);
  if (res.addedCount > 0) {
    writeStoredScriptTasks(projectId, item.storyId, platform, res.tasks);
  }
  return { addedCount: res.addedCount, skippedCount: res.skippedCount };
}
