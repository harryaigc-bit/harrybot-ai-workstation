export const CHARACTER_GENDER_OPTIONS = ['男', '女', '其他', '未知'] as const;

const GENDER_ZH_MAP: Readonly<Record<string, string>> = {
  male: '男',
  m: '男',
  man: '男',
  boy: '男',
  男性: '男',
  男: '男',
  female: '女',
  f: '女',
  woman: '女',
  girl: '女',
  女性: '女',
  女: '女',
  other: '其他',
  'non-binary': '其他',
  nonbinary: '其他',
  nb: '其他',
  neutral: '其他',
  中性: '其他',
  无性别: '其他',
  其他: '其他',
  其它: '其他',
  unknown: '未知',
  unspecified: '未知',
  none: '未知',
  'n/a': '未知',
  na: '未知',
  未定: '未知',
  未知: '未知',
  保密: '未知',
};

export function normalizeCharacterGenderZh(raw: string | null | undefined): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return '';
  return GENDER_ZH_MAP[trimmed.toLowerCase()] ?? trimmed;
}

export function validateCharacterGenderZh(raw: string): string | null {
  const normalized = normalizeCharacterGenderZh(raw);
  if (!normalized) return null;
  if (/[a-zA-Z]/.test(normalized)) {
    return '请使用中文填写性别（例如：男 / 女 / 其他 / 未知）。';
  }
  return null;
}
