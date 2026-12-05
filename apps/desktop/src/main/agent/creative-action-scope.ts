/** Embedded Gemini can prepare a work. Existing provider/editor commands retain their own authorization. */
export function geminiCreativeAction(action: string, module: string): boolean {
  if (module === 'execution' || module === 'comfyui') return false;
  if (action === 'promptWorkspace.BUILD_EXECUTION') return false;
  return !/(?:generate|submit|queue|cancel|retry).*video|video.*(?:generate|submit|queue)/iu.test(action);
}
