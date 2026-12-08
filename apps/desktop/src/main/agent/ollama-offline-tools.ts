const localModules = new Set([
  'writing', 'characters', 'assets', 'database', 'map', 'mapEditor', 'worldMapV2',
  'portfolio', 'promptWorkspace', 'workflow',
]);
const localQueries = new Set([
  'comfyui.STATE', 'execution.DETAIL', 'execution.LIST', 'execution.OPEN_RESULT', 'execution.SOURCES',
]);
const networkActions = new Set([
  'requestCharacterAIProposal', 'promptWorkspace.GENERATE', 'promptWorkspace.PLAN_SEGMENTS',
  'createScriptDocument', 'addScriptBlock', 'updateScriptBlock', 'removeScriptBlock',
  'updateScriptDocument', 'importScript',
]);
export function offlineAction(action: string, module: string): boolean {
  return localQueries.has(action) || (localModules.has(module) && !networkActions.has(action));
}
