import { CHARACTER_PROFILE_FIELDS, type CharacterProfileFieldKey } from '@hairuibo/shared-types';

const MAX_LENGTH_BY_KEY = new Map<string, number>(
  CHARACTER_PROFILE_FIELDS.map(({ key, maxLength }) => [key, maxLength]),
);

export const TRANSIENT_SCENE_STATE_RE =
  /(?:夜雾|雾气|潮气|雨丝|雨水|雨滴|淋湿|湿透|湿漉漉|沾水|水珠|落雪|积雪|雪花|血污|血迹|血渍|渗血|流血|鲜血|血痕|外伤|皮肉外伤|新伤|擦伤|淤青|瘀青|青紫|红肿|伤痕未愈|尘土|泥点|泥渍|灰尘|煤灰|油污|污渍|汗湿|汗珠|满头大汗|初醒|刚醒|宿醉|凌乱不堪|衣衫不整)/u;

const HEIGHT_PHRASE_RE =
  /(?:身高\s*(?:约)?\s*)(\d{2,3}(?:\.\d+)?\s*(?:cm|厘米)|\d\.\d{1,2}\s*(?:m|米))/iu;

const HAIR_COLOR_PREFIX_RE =
  /^(?:((?:乌黑|漆黑|墨黑|纯黑|黑亮|自然黑|深黑|深棕|浅棕|栗棕|茶棕|棕褐|暗棕|焦糖棕|亚麻棕|金棕|深褐|浅褐|栗|咖啡|银白|灰白|花白|雪白|霜白|斑白|纯白|浅金|暗金|金黄|亚麻金|亚麻|酒红|暗红|深红|红棕|蓝黑|青灰|灰蓝|深蓝|紫黑|浅灰|银灰)色?)(?:的)?|(黑发|白发|棕发|金发|红发))/u;

const HAIR_COLOR_ALIAS: Readonly<Record<string, string>> = {
  黑发: '黑色',
  白发: '白色',
  棕发: '棕色',
  金发: '金色',
  红发: '红色',
};

const DEMOGRAPHIC_FACE_PREFIX_RE =
  /^(?:约)?\d{1,3}\s*岁(?:左右)?\s*(?:东亚|华裔|中国|亚洲|欧美|白人|混血)?\s*(?:男|女|男性|女性|男子|女子|青年|少年|少女|中年|老年|男人|女人)[，,、\s]+/u;

const FEATURES_ANATOMY_RE =
  /(?:眉|眼|眸|瞳|单眼皮|双眼皮|内双|卧蚕|泪沟|睫毛|鼻|唇|嘴|齿|牙|耳)/u;

export function clipProfileFieldText(raw: string, maxLength: number): string {
  const trimmed = raw.trim();
  const chars = Array.from(trimmed);
  if (chars.length <= maxLength) return trimmed;
  const slice = chars.slice(0, maxLength).join('');
  const minSentence = Math.floor(maxLength * 0.5);
  let lastSentence = -1;
  for (let i = minSentence; i < slice.length; i += 1) {
    if ('。！？；.!?;'.includes(slice[i]!)) lastSentence = i;
  }
  if (lastSentence >= minSentence) {
    return slice.slice(0, lastSentence + 1).trim();
  }
  const minClause = Math.floor(maxLength * 0.65);
  let lastClause = -1;
  for (let i = minClause; i < slice.length; i += 1) {
    if ('，、,'.includes(slice[i]!)) lastClause = i;
  }
  if (lastClause >= minClause) {
    return slice.slice(0, lastClause).replace(/[，、,\s]+$/u, '').trim();
  }
  return slice.replace(/[，、,\s]+$/u, '').trim();
}

function stripTransientTailClauses(raw: string): string {
  const clauses = raw
    .split(/[，,；;。]+/u)
    .map((part) => part.trim())
    .filter(Boolean);
  if (clauses.length <= 1) return raw.trim();
  const kept = clauses.filter((part) => !TRANSIENT_SCENE_STATE_RE.test(part));
  if (kept.length === 0) return raw.trim();
  return kept.join('，');
}

function hasText(value: string | undefined | null): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

export interface NormalizeProfileOptions {
  readonly isDefaultState?: boolean;
  readonly existingFields?: Readonly<Record<string, string | undefined>> | null;
}

export function normalizeCharacterProfileFields(
  fields: Readonly<Record<string, string | undefined>> | null | undefined,
  options?: NormalizeProfileOptions,
): Record<string, string> {
  if (!fields) return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(fields)) {
    if (typeof v === 'string' && v.trim()) {
      out[k] = v.trim();
    }
  }
  const existing = options?.existingFields;
  const targetEmpty = (key: CharacterProfileFieldKey): boolean =>
    !hasText(out[key]) && !hasText(existing?.[key]);

  if (targetEmpty('height') && hasText(out['bodyType'])) {
    const match = HEIGHT_PHRASE_RE.exec(out['bodyType']);
    if (match?.[1]) {
      out['height'] = match[1].replace(/\s+/gu, '');
      const cleanedBody = out['bodyType']
        .replace(match[0], '')
        .replace(/^[，,、；;\s]+|[，,、；;\s]+$/gu, '')
        .replace(/[，,]{2,}/gu, '，')
        .trim();
      if (cleanedBody) out['bodyType'] = cleanedBody;
    }
  }

  if (targetEmpty('hairColor') && hasText(out['hairStyle'])) {
    const colorMatch = HAIR_COLOR_PREFIX_RE.exec(out['hairStyle']);
    const rawColor = colorMatch?.[1] ?? colorMatch?.[2];
    if (rawColor) {
      out['hairColor'] = HAIR_COLOR_ALIAS[rawColor] ?? rawColor;
    }
  }

  if (hasText(out['face'])) {
    const strippedDemo = out['face'].replace(DEMOGRAPHIC_FACE_PREFIX_RE, '').trim();
    if (strippedDemo) {
      out['face'] = strippedDemo;
    }
  }

  if (targetEmpty('features') && hasText(out['face'])) {
    const clauses = out['face']
      .split(/[，,；;]+/u)
      .map((part) => part.trim())
      .filter(Boolean);
    if (clauses.length >= 2) {
      const featureClauses: string[] = [];
      const faceClauses: string[] = [];
      for (const clause of clauses) {
        if (FEATURES_ANATOMY_RE.test(clause)) {
          featureClauses.push(clause);
        } else {
          faceClauses.push(clause);
        }
      }
      if (featureClauses.length > 0) {
        out['features'] = featureClauses.join('，');
        if (faceClauses.length > 0) {
          out['face'] = faceClauses.join('，');
        }
      }
    }
  }

  if (options?.isDefaultState) {
    for (const key of ['hairStyle', 'face', 'bodyTraits'] as const) {
      if (hasText(out[key])) {
        out[key] = stripTransientTailClauses(out[key]);
      }
    }
  }

  for (const [k, v] of Object.entries(out)) {
    const maxLen = MAX_LENGTH_BY_KEY.get(k);
    if (maxLen !== undefined) {
      out[k] = clipProfileFieldText(v, maxLen);
    }
  }

  return out;
}
