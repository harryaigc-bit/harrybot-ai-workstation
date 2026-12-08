export function geminiCreativeAction(action: string, module: string): boolean {
  if (module === 'execution' || module === 'comfyui') return false;
  if (action === 'promptWorkspace.BUILD_EXECUTION') return false;
  if (/(?:generate|synthesize|preview|lock).*voice|voiceprint/iu.test(action)) return false;
  return !/(?:generate|submit|queue|cancel|retry).*video|video.*(?:generate|submit|queue)/iu.test(action);
}
