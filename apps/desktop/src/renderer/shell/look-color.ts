/**
 * One stable colour per character look (CharacterState). The same stateId gets the same colour in the
 * 角色库 (header switcher, look cards, scene picker) and in the 作品集 character cards, so a look can be
 * recognised across pages. The default look is neutral grey.
 */
const PALETTE = ['#2f7bf6', '#e08a00', '#24a148', '#8e44ec', '#e5395f', '#1aa3b8'] as const;
export const DEFAULT_LOOK_COLOR = '#8e8e93';

export function lookColor(stateId: string | null | undefined, isDefault = false): string {
  if (!stateId || isDefault) return DEFAULT_LOOK_COLOR;
  let hash = 0;
  for (let index = 0; index < stateId.length; index++)
    hash = (hash * 31 + stateId.charCodeAt(index)) >>> 0;
  return PALETTE[hash % PALETTE.length] ?? DEFAULT_LOOK_COLOR;
}

/** "第12场 内景 …… 预计时长：7分钟" → { number: '12', title: '第12场 内景 ……', short: '……' } */
export function sceneLabel(
  title: string,
  fallbackIndex: number,
): { number: string; title: string; short: string } {
  const clean = title.replace(/\s*预计时长[:：]\s*[\d.]+\s*分钟\s*$/u, '').trim();
  const match = /第\s*(\d+)\s*场/u.exec(clean);
  const short = clean
    .replace(/^第\s*\d+\s*场[\s:：·\-—]*/u, '')
    .replace(/^(?:内\/外景|外\/内景|内景|外景)\s*/u, '')
    .trim();
  return {
    number: match?.[1] ?? String(fallbackIndex + 1),
    title: clean || title,
    short: short || clean || title,
  };
}
