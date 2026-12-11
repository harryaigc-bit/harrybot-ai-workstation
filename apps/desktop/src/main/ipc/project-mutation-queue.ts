const projectMutations = new Map<string, Promise<unknown>>();

export function queueProjectMutation<T>(
  projectId: string,
  run: () => T | PromiseLike<T>,
): Promise<T> {
  const previous = projectMutations.get(projectId);
  const result = previous ? previous.then(run, run) : Promise.resolve().then(run);
  projectMutations.set(projectId, result);
  const release = (): void => {
    if (projectMutations.get(projectId) === result) projectMutations.delete(projectId);
  };
  void result.then(release, release);
  return result;
}
