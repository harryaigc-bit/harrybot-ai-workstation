export function resolveCoverageCharacters(names: readonly string[], byName: ReadonlyMap<string, string>) {
  const targetCharacterIds: string[] = [];
  const droppedCharacterNames: string[] = [];
  for (const name of names) {
    const id = byName.get(name.normalize('NFKC').trim().toLowerCase());
    if (id) targetCharacterIds.push(id);
    else droppedCharacterNames.push(name);
  }
  return { targetCharacterIds, droppedCharacterNames };
}
