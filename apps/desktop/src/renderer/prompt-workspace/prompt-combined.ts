/**
 * The complete prompt of a planned video: every Core Shot of every planned segment, in order.
 *
 * The workspace compiles one Core Shot per prompt version, so a plan with several segments / shots has several
 * versions. The prompt box shows them together — grouped by segment, shot after shot — and an edit made in the box is
 * split back into the versions it belongs to. Pure functions; the rendering and the store use them.
 */

export interface CombinedShot {
  readonly shotId: string;
  /** The version shown for this shot; null while it has not been compiled yet. */
  readonly versionId: string | null;
  /** That version's prompt as stored. */
  readonly prompt: string;
}
export interface CombinedSegment {
  readonly index: number;
  readonly startSeconds: number;
  readonly durationSeconds: number;
  readonly reason: string;
  readonly shots: readonly CombinedShot[];
}

/** One version's slice of the combined text. */
export interface CombinedPart {
  readonly shotId: string;
  readonly versionId: string | null;
  /** The stored prompt's first line ("===== 提示词组 1 =====" and the blank line after it), restored on save. */
  readonly header: string;
  /** What the box shows for this shot (the stored prompt without that first line). */
  readonly body: string;
  /** The marker lines that precede this shot in the box. */
  readonly markers: readonly string[];
}

export interface Combined {
  readonly text: string;
  readonly parts: readonly CombinedPart[];
  /** Where each segment starts in `text` (for jumping to it). */
  readonly segmentOffsets: readonly number[];
}

const GROUP_HEADER = /^={3,}\s*(?:提示词组|Prompt Group)\s*\d+\s*={3,}[ \t]*\r?\n+/;
export const NOT_COMPILED =
  '（这个镜头的提示词还没有编译。如果创作来源已经变化，请点“生成提示词”重新生成。）';

const seconds = (value: number): string => String(Math.round(value * 10) / 10);

function splitHeader(prompt: string): { header: string; body: string } {
  const match = GROUP_HEADER.exec(prompt);
  return match
    ? { header: match[0], body: prompt.slice(match[0].length) }
    : { header: '', body: prompt };
}

export function combinePrompt(
  segments: readonly CombinedSegment[],
  language: 'zh' | 'en' = 'zh',
): Combined {
  const parts: CombinedPart[] = [];
  const offsets: number[] = [];
  let text = '';
  for (const segment of segments) {
    const end = segment.startSeconds + segment.durationSeconds;
    const segmentMarker = `===== ${language === 'en' ? 'Segment' : '片段'} ${segment.index + 1} / ${segments.length} · ${seconds(segment.startSeconds)}–${seconds(end)} ${language === 'en' ? 's' : '秒'} =====`;
    offsets.push(text.length);
    segment.shots.forEach((shot, index) => {
      const shotMarker = `--- ${language === 'en' ? 'Shot' : '镜头'} ${index + 1} / ${segment.shots.length} ---`;
      const markers = index === 0 ? [segmentMarker, shotMarker] : [shotMarker];
      const { header, body } = splitHeader(shot.prompt);
      const shown =
        shot.versionId === null
          ? language === 'en'
            ? '(This shot has not been compiled. If the source has changed, generate a new prompt.)'
            : NOT_COMPILED
          : body.replace(/\s+$/, '');
      text += `${markers.join('\n')}\n${shown}\n\n`;
      parts.push({ shotId: shot.shotId, versionId: shot.versionId, header, body: shown, markers });
    });
  }
  return { text: text.replace(/\s+$/, '') + '\n', parts, segmentOffsets: offsets };
}

export type SplitResult =
  | {
      readonly ok: true;
      readonly edits: readonly { readonly versionId: string; readonly text: string }[];
    }
  | { readonly ok: false; readonly reason: string };

/**
 * Splits an edited combined text back into the versions it belongs to. Only parts whose text changed are returned,
 * with their stored first line restored. The marker lines must still be there, in order: they say where one shot
 * ends and the next begins.
 */
export function splitCombined(text: string, parts: readonly CombinedPart[]): SplitResult {
  const found: { start: number; end: number }[] = [];
  let at = 0;
  for (const part of parts) {
    const block = part.markers.join('\n') + '\n';
    const start = text.indexOf(block, at);
    if (start < 0)
      return {
        ok: false,
        reason: `找不到“${part.markers.at(-1) ?? ''}”这一行：${part.markers.at(-1)?.includes('Shot') ? '请保留每个“===== Segment”和“--- Shot”分隔行。' : '请保留每个“=====片段”和“---镜头”分隔行。'}`,
      };
    found.push({ start, end: start + block.length });
    at = start + block.length;
  }
  const edits: { versionId: string; text: string }[] = [];
  parts.forEach((part, index) => {
    const from = found[index]?.end ?? 0;
    const to = found[index + 1]?.start ?? text.length;
    const body = text.slice(from, to).replace(/\s+$/, '');
    if (part.versionId === null || body === part.body.replace(/\s+$/, '')) return;
    edits.push({ versionId: part.versionId, text: part.header + body });
  });
  return { ok: true, edits };
}
