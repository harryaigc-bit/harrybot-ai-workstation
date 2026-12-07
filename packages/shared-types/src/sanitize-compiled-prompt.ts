export interface SanitizeCompiledPromptTextOptions {
  readonly allowedCharacterNames?: readonly string[];
  readonly subjectNameByIndex?: ReadonlyMap<number, string>;
}

const SUBJECT_TAG_RE = /<Subject\s+(\d+)>/gi;
const SHOT_LINE_RE = /^(\[Shot\s+\d+\]\s+At\s+\d{2}:\d{2}\.\d{3},\s*)(.+)$/;
const FACS_AU_LEAK_RE = /\bAU\s*0*\d{1,2}\b/gi;
const STRUCTURED_BLOCKING_RE = /（\s*结构化站位\s*\{[^}]*\}\s*）|\(\s*structured blocking\s*\{[^}]*\}\s*\)/gi;
const INTERNAL_CAPABILITY_RE = /〔(?:目标不支持|能力未验证)[^〕]*〕|\[(?:capability unverified|unsupported by target[^\]]*)\]/gi;
const HOST_DP_LOCK_TAG_RE = /\[HOST(?:\s+SCENE\s+DP\s+LOCK)?[^\]]*\]/gi;
const INTERNAL_DP_FIELD_RE = /\b(?:axisSide|xMeters|yMeters|zMeters|blockingCameraSetupId|dpLock)\s*[:：]\s*[^\s,;，；。\n]+/gi;

function splitSubjectHead(head: string): string[] {
  return head
    .split(/\s*[；;]\s*/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function sanitizeShotLine(
  prefix: string,
  body: string,
  allowedCharacterNames: readonly string[] | undefined,
): string {
  if (body.startsWith('无处于')) {
    return `${prefix}画面位于${body.slice('无处于'.length)}`;
  }
  if (body.startsWith('None in ')) {
    return `${prefix}Scene set in ${body.slice('None in '.length)}`;
  }

  if (allowedCharacterNames === undefined) {
    return `${prefix}${body}`;
  }

  const allowedSet = new Set(allowedCharacterNames.map((n) => n.trim()).filter(Boolean));
  const stripEndState = (text: string): string =>
    text.split(/[；;]\s*(?:镜头结束状态|Shot end state)/i)[0] ?? text;

  const zhIdx = body.indexOf('处于');
  if (zhIdx > 0) {
    const head = body.slice(0, zhIdx).trim();
    const rest = body.slice(zhIdx + '处于'.length);
    const visibleRest = stripEndState(rest);
    if (
      head &&
      !head.startsWith('画面') &&
      !/[，。：！？\n]/.test(head) &&
      (head.includes('；') || head.includes(';'))
    ) {
      const names = splitSubjectHead(head);
      if (names.length >= 2) {
        if (allowedSet.size === 0) {
          if (names.every((name) => !visibleRest.includes(name))) {
            return `${prefix}画面位于${rest}`;
          }
        } else {
          const kept = names.filter((name) => allowedSet.has(name) || visibleRest.includes(name));
          if (kept.length === 0) {
            return `${prefix}画面位于${rest}`;
          }
          if (kept.length < names.length) {
            return `${prefix}${kept.join('；')}处于${rest}`;
          }
        }
      }
    }
  }

  const enIdx = body.indexOf(' in ');
  if (enIdx > 0) {
    const head = body.slice(0, enIdx).trim();
    const rest = body.slice(enIdx + ' in '.length);
    const visibleRest = stripEndState(rest);
    if (
      head &&
      !head.startsWith('Scene set ') &&
      !/[.,:!?\n]/.test(head) &&
      (head.includes('；') || head.includes(';'))
    ) {
      const names = splitSubjectHead(head);
      if (names.length >= 2) {
        const delim = head.includes('；') ? '；' : '; ';
        if (allowedSet.size === 0) {
          if (names.every((name) => !visibleRest.includes(name))) {
            return `${prefix}Scene set in ${rest}`;
          }
        } else {
          const kept = names.filter((name) => allowedSet.has(name) || visibleRest.includes(name));
          if (kept.length === 0) {
            return `${prefix}Scene set in ${rest}`;
          }
          if (kept.length < names.length) {
            return `${prefix}${kept.join(delim)} in ${rest}`;
          }
        }
      }
    }
  }

  return `${prefix}${body}`;
}

/**
 * Cleans up leaked `<Subject N>` tags, empty-cast `无处于` / `None in ` heads, and
 * off-screen cast backfill lists inside compiled H3 prompts for display and copy.
 */
export function sanitizeCompiledPromptText(
  prompt: string,
  options?: SanitizeCompiledPromptTextOptions,
): string {
  if (!prompt) return prompt;
  const sanitized = prompt
    .replace(SUBJECT_TAG_RE, (_match, rawNum: string) => {
      return options?.subjectNameByIndex?.get(Number(rawNum))?.trim() ?? '';
    })
    .replace(FACS_AU_LEAK_RE, '')
    .replace(STRUCTURED_BLOCKING_RE, '')
    .replace(INTERNAL_CAPABILITY_RE, '')
    .replace(HOST_DP_LOCK_TAG_RE, '')
    .replace(INTERNAL_DP_FIELD_RE, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/[ \t]+\n/g, '\n');

  const allowedCharacterNames = options?.allowedCharacterNames;
  return sanitized
    .split('\n')
    .map((line) => {
      const match = line.match(SHOT_LINE_RE);
      if (!match) return line;
      return sanitizeShotLine(match[1]!, match[2]!, allowedCharacterNames);
    })
    .join('\n');
}
