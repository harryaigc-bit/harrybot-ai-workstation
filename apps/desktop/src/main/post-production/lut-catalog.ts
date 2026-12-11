import { existsSync, lstatSync, readdirSync } from 'node:fs';
import { basename, extname, join, resolve } from 'node:path';
const MAX_CUSTOM_LUT_BYTES = 32 * 1024 * 1024;
export interface BuiltinLutPreset {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly fileName: string;
}
export const BUILTIN_LUT_PRESETS: readonly BuiltinLutPreset[] = [
  {
    id: 'neutral-rec709',
    name: 'Rec.709 标准中性',
    description: '标准 Rec.709 色彩还原曲线，保留原生反差与肤色',
    fileName: 'neutral-rec709.cube',
  },
  {
    id: 'cinema-teal-orange',
    name: '电影青橙调色',
    description: '暗部冷青、肤色暖橙高光分离，适合戏剧冲突夜戏/外景',
    fileName: 'cinema-teal-orange.cube',
  },
  {
    id: 'warm-film-35mm',
    name: '35mm 暖调胶片',
    description: '模拟 35mm 钨丝灯胶片暖调宽容度，柔和高光滚降',
    fileName: 'warm-film-35mm.cube',
  },
  {
    id: 'noir-high-contrast',
    name: '黑色电影高反差',
    description: '低饱和度冷峻 S 曲线，突出光比轮廓与悬疑质感',
    fileName: 'noir-high-contrast.cube',
  },
];
export interface ResolvedLutEntry extends BuiltinLutPreset {
  readonly absPath: string;
  readonly isBuiltin: true;
}
export interface ResolveLutDirOptions {
  readonly resourcesPath?: string;
  readonly appPath?: string;
  readonly cwd?: string;
}
export function resolveLutResourcesDirectory(options: ResolveLutDirOptions = {}): string | null {
  const proc =
    typeof process !== 'undefined'
      ? (process as unknown as { resourcesPath?: string; cwd?: () => string })
      : undefined;
  const resourcesPath = options.resourcesPath ?? proc?.resourcesPath;
  const cwd = options.cwd ?? proc?.cwd?.();
  const candidates = [
    ...(resourcesPath
      ? [
          join(resourcesPath, 'luts'),
          join(resourcesPath, 'app', 'resources', 'luts'),
        ]
      : []),
    ...(options.appPath ? [join(options.appPath, 'resources', 'luts')] : []),
    resolve(__dirname, '../../../resources/luts'),
    resolve(__dirname, '../../resources/luts'),
    ...(cwd ? [resolve(cwd, 'apps/desktop/resources/luts'), resolve(cwd, 'resources/luts')] : []),
  ];
  for (const dir of candidates) {
    if (existsSync(dir)) return dir;
  }
  return null;
}
export function listBuiltinLuts(options: ResolveLutDirOptions = {}): ResolvedLutEntry[] {
  const dir = resolveLutResourcesDirectory(options);
  if (!dir) return [];
  const entries: ResolvedLutEntry[] = [];
  for (const preset of BUILTIN_LUT_PRESETS) {
    const absPath = join(dir, preset.fileName);
    if (existsSync(absPath)) {
      entries.push({ ...preset, absPath, isBuiltin: true });
    }
  }
  return entries;
}
export function resolveLutFilePath(
  lutPresetId?: string | null,
  customLutPath?: string | null,
  options: ResolveLutDirOptions = {},
): string | null {
  if (customLutPath && customLutPath.trim().length > 0) {
    const trimmed = customLutPath.trim();
    if (/^(?:\\\\|\/\/)/.test(trimmed) || /^\\\\\?\\unc\\/i.test(trimmed)) {
      return null;
    }
    if (extname(trimmed).toLowerCase() === '.cube' && existsSync(trimmed)) {
      try {
        const st = lstatSync(trimmed);
        if (st.isFile() && !st.isSymbolicLink() && st.size > 0 && st.size <= MAX_CUSTOM_LUT_BYTES) {
          return resolve(trimmed);
        }
      } catch {
        return null;
      }
    }
    return null;
  }
  if (!lutPresetId || !lutPresetId.trim()) return null;
  const dir = resolveLutResourcesDirectory(options);
  if (!dir) return null;
  const known = BUILTIN_LUT_PRESETS.find((p) => p.id === lutPresetId || p.fileName === lutPresetId);
  if (known) {
    const abs = join(dir, known.fileName);
    return existsSync(abs) ? abs : null;
  }
  const files = readdirSync(dir);
  const match = files.find(
    (f) => extname(f).toLowerCase() === '.cube' && basename(f, '.cube') === lutPresetId,
  );
  return match ? join(dir, match) : null;
}
