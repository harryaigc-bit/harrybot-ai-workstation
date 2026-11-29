export interface CharacterNameCandidate {
  id: string;
  name: string;
  aliases?: string | null;
}
export function characterNames(character: CharacterNameCandidate): string[] {
  let aliases: string[] = [];
  if (character.aliases) {
    try {
      const value: unknown = JSON.parse(character.aliases);
      if (Array.isArray(value))
        aliases = value.filter((item): item is string => typeof item === 'string');
    } catch {
      /* Plain authored alias lists are also supported. */
    }
    if (!aliases.length) aliases = character.aliases.split(/[,，、;；\n|]+/u);
  }
  return [
    ...new Set(
      [character.name, ...aliases].map((name) => name.normalize('NFKC').trim()).filter(Boolean),
    ),
  ];
}
/** Match authored names only, prefer longer names, and never silently choose a shared alias. */
export function matchCharacterNames(
  text: string,
  candidates: readonly CharacterNameCandidate[],
  preferredIds: readonly string[] = [],
): { characters: CharacterNameCandidate[]; ambiguous: string[] } {
  const source = text.normalize('NFKC').toLocaleLowerCase(),
    byName = new Map<string, CharacterNameCandidate[]>();
  for (const character of candidates)
    for (const authoredName of characterNames(character)) {
      const name = authoredName.toLocaleLowerCase();
      const group = byName.get(name) ?? [];
      if (!group.some((item) => item.id === character.id)) group.push(character);
      byName.set(name, group);
    }
  const spans: { start: number; end: number }[] = [],
    found: { start: number; character: CharacterNameCandidate }[] = [],
    ambiguous = new Set<string>();
  const latin = /[\p{Script=Latin}\p{N}_]/u;
  for (const [name, choices] of [...byName].sort(
    ([a], [b]) => b.length - a.length || a.localeCompare(b),
  )) {
    let offset = 0;
    while (offset < source.length) {
      const start = source.indexOf(name, offset);
      if (start < 0) break;
      const end = start + name.length;
      offset = end;
      if (spans.some((span) => start < span.end && end > span.start)) continue;
      if (latin.test(name[0] ?? '') && latin.test(source[start - 1] ?? '')) continue;
      if (latin.test(name.at(-1) ?? '') && latin.test(source[end] ?? '')) continue;
      if (
        /^[\p{Script=Han}]$/u.test(name) &&
        !new RegExp(`(?:^|\\n)\\s*${name}\\s*(?:[:：]|$)`, 'u').test(source)
      )
        continue;
      const preferred = choices.filter((item) => preferredIds.includes(item.id)),
        chosen =
          choices.length === 1 ? choices[0] : preferred.length === 1 ? preferred[0] : undefined;
      spans.push({ start, end });
      if (chosen) found.push({ start, character: chosen });
      else ambiguous.add(name);
    }
  }
  return {
    characters: [
      ...new Map(
        found.sort((a, b) => a.start - b.start).map((item) => [item.character.id, item.character]),
      ).values(),
    ],
    ambiguous: [...ambiguous],
  };
}
