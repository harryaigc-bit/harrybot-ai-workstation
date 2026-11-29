/** Core stays external: its native ESM paths locate the sealed knowledge runtime. */
export type DirectorCorePublicApi = typeof import('@prompt-skills/h3-prompt-director');

export async function loadDirectorCore(): Promise<DirectorCorePublicApi> {
  return import('@prompt-skills/h3-prompt-director');
}

export async function loadDirectorCoreSkills(): Promise<
  ReturnType<ReturnType<DirectorCorePublicApi['createDefaultRegistry']>['list']>
> {
  const core = await loadDirectorCore();
  return core.createDefaultRegistry().list();
}
