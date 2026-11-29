import { chineseNumber } from '../writing-desk/outline/outline-model';

/** Compact navigation labels derived from the outline. The original title stays available on hover. */
function fitted(text: string, limit: number): string {
  const characters = Array.from(text.trim());
  return characters.length > limit ? characters.slice(0, limit).join('') + '…' : text.trim();
}
export function compactActTitle(title: string, ordinal: number): string {
  const text = title.trim();
  const numbered = /^(第[零〇一二三四五六七八九十百千两0-9]+幕)\s*[：:·・、—-]?\s*/u.exec(text);
  const prefix = numbered?.[1] ?? `第${chineseNumber(ordinal)}幕`;
  const body = text.slice(numbered?.[0].length ?? 0).trim();
  const name = fitted(body.split(/[·・（(]/u)[0]?.trim() || body, 8);
  return name ? `${prefix} · ${name}` : prefix;
}
export function compactSceneTitle(title: string, ordinal: number): string {
  const match =
    /^(?:第([零〇一二三四五六七八九十百千两0-9]+)场|场\s*(\d+))\s*[：:·・、—-]?\s*/u.exec(
      title.trim(),
    );
  const body = title.trim().slice(match?.[0].length ?? 0);
  const phrase = /^(.{2,}?)(?:与|、)(?=.{2})/u.exec(body)?.[1] ?? body;
  const prefix = '第' + (match?.[1] ?? match?.[2] ?? ordinal) + '场';
  return phrase ? prefix + ' · ' + fitted(phrase, phrase === body ? 9 : 12) : prefix;
}
