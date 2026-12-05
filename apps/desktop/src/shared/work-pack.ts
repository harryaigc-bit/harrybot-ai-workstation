const digits = '零一二三四五六七八九';
const partNumber = /^(?:\d+|[一二三四五六七八九两]?十[一二三四五六七八九]?|[一二三四五六七八九两])$/u;

function parsePartNumber(token: string): number {
  if (/^\d+$/u.test(token)) return Number(token);
  const [tens, ones] = token.replaceAll('两', '二').split('十');
  if (ones === undefined) return digits.indexOf(tens ?? '');
  return (tens ? digits.indexOf(tens) : 1) * 10 + (ones ? digits.indexOf(ones) : 0);
}

/** Work-pack navigation and cross-part cast links use the same title convention. */
export function readWorkPackPart(title: string): { name: string; ordinal: number; subtitle: string } | null {
  const match = /^(.+?)[：:]\s*第\s*([^\s部]+)\s*部(?:\s*[·・：:—–－\-、]\s*(.*))?\s*$/u.exec(
    title.trim().replace(/^#{1,6}\s+/u, ''),
  );
  if (!match) return null;
  const name = match[1]!.trim();
  const token = match[2]!.normalize('NFKC');
  if (!name || !partNumber.test(token)) return null;
  const ordinal = parsePartNumber(token);
  if (!Number.isSafeInteger(ordinal) || ordinal < 1) return null;
  return { name, ordinal, subtitle: match[3]?.trim() ?? '' };
}
