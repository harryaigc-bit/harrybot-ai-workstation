const CHANGED = 'hairuibo:character-assets-changed';

export function emitCharacterAssetsChanged(projectId: string, stateId: string): void {
  window.dispatchEvent(new CustomEvent(CHANGED, { detail: { projectId, stateId } }));
}

export function onCharacterAssetsChanged(
  projectId: string,
  stateId: string,
  listener: () => void,
): () => void {
  const changed = (event: Event): void => {
    const detail = (event as CustomEvent<{ projectId: string; stateId: string }>).detail;
    if (detail.projectId === projectId && detail.stateId === stateId) listener();
  };
  window.addEventListener(CHANGED, changed);
  return () => window.removeEventListener(CHANGED, changed);
}
