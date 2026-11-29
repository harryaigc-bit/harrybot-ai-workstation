import type { SheetBlock } from './sheet-model';

/** Remove only a scene-number prefix; keep the author's title intact. */
export function sceneName(title: string): string {
  return title
    .replace(/^\s*(?:第\s*\d+\s*场|场\s*\d+|\d+(?=[\s.、:：]))\s*[·・.、:：]?\s*/, '')
    .trim();
}

const numberOf = (title: string): number | null => {
  const match = /^\s*(?:第\s*(\d+)\s*场|场\s*(\d+)|([0-9]+)(?=[\s.、:：]))/.exec(title);
  const value = match?.[1] ?? match?.[2] ?? match?.[3];
  return value ? Number(value) : null;
};

/** Read-only navigation for legacy generated headings that lack scene IDs. Never rebind data. */
export function navigationTargets(
  scenes: readonly { id: string; title: string }[],
  blocks: readonly SheetBlock[],
): ReadonlyMap<string, string> {
  const headings = blocks.flatMap((block, index) =>
    block.kind === 'heading' ? [{ block, index }] : [],
  );
  const body = (index: number): boolean => {
    const end = headings.find((heading) => heading.index > index)?.index ?? blocks.length;
    return blocks
      .slice(index + 1, end)
      .some((block) => block.kind !== 'note' && block.text.trim() !== '');
  };
  const ordinals = scenes.map((scene, index) => numberOf(scene.title) ?? index + 1);
  const names = scenes.map((scene) => sceneName(scene.title));
  const result = new Map<string, string>();
  const used = new Set<string>();
  for (const [index, scene] of scenes.entries()) {
    const bound = headings.filter((heading) => heading.block.sceneId === scene.id);
    const name = names[index];
    const named =
      name && names.filter((value) => value === name).length === 1
        ? headings.filter(
            (heading) =>
              !heading.block.sceneId &&
              sceneName(heading.block.text) === name &&
              (numberOf(heading.block.text) === null ||
                numberOf(heading.block.text) === ordinals[index]),
          )
        : [];
    const numbered =
      ordinals.filter((number) => number === ordinals[index]).length === 1
        ? headings.filter(
            (heading) => !heading.block.sceneId && numberOf(heading.block.text) === ordinals[index],
          )
        : [];
    const legacy = numbered.length === 1 ? numbered[0] : named.length === 1 ? named[0] : undefined;
    const target =
      bound.find((heading) => body(heading.index)) ??
      (legacy && body(legacy.index) ? legacy : undefined) ??
      bound[0] ??
      legacy;
    if (target && !used.has(target.block.uid)) {
      result.set(scene.id, target.block.uid);
      used.add(target.block.uid);
    }
  }
  return result;
}
