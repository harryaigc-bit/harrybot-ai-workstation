import { existsSync, mkdirSync } from 'node:fs';
import { lstat, open, opendir, readdir, realpath, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import type {
  CacheCategoryItem,
  CacheCategoryKey,
  CacheClearResult,
  LogFileContent,
  LogFileItem,
  LogsClearResult,
  StorageLocationItem,
  StorageMode,
  StorageOverview,
  StoragePathKey,
} from '../shared/app-preferences';
import {
  DIRECTOR_TEMP_PATTERN,
  directorCoreTempCutoff,
  isStaleDirectorCoreTemp,
  type DirectorCoreTempTiming,
} from './director-core-temp';
export const CHROMIUM_CACHE_DIRS = [
  'Cache',
  'GPUCache',
  'Code Cache',
  'DawnWebGPUCache',
  'DawnGraphiteCache',
] as const;
export const DATABASE_SUBDIRS = ['data', 'registry', 'general-library', 'world-map-v2'] as const;
export const CREATABLE_STORAGE_KEYS: readonly StoragePathKey[] = [
  'userData',
  'workspaces',
  'codexAssistant',
  'voiceprintTts',
  'databases',
  'logs',
];
export interface PathStats {
  readonly exists: boolean;
  readonly sizeBytes: number;
  readonly fileCount: number;
  readonly incomplete: boolean;
}
export interface StorageMaintenanceDeps {
  readonly mode: StorageMode;
  readonly softwareDir: string;
  readonly userDataDir: string;
  readonly referenceLibraryDir: string;
  readonly tempDir?: string;
  readonly directorTempTiming?: DirectorCoreTempTiming;
  readonly clearSessionCache?: () => Promise<void>;
}
export const STORAGE_SCAN_LIMITS = { maxDepth: 32, maxEntries: 10_000, maxDurationMs: 1_500 } as const;
interface ScanBudget { remaining: number; deadline: number }
export async function measurePath(
  targetPath: string,
  options: { excludePaths?: readonly string[]; maxDepth?: number; maxEntries?: number; maxDurationMs?: number; budget?: ScanBudget } = {},
): Promise<PathStats> {
  const excluded = new Set((options.excludePaths ?? []).map((item) => resolve(item)));
  const resolvedTarget = resolve(targetPath);
  if (excluded.has(resolvedTarget) || !existsSync(resolvedTarget)) {
    return { exists: false, sizeBytes: 0, fileCount: 0, incomplete: false };
  }
  const budget = options.budget ?? {
    remaining: options.maxEntries ?? STORAGE_SCAN_LIMITS.maxEntries,
    deadline: performance.now() + (options.maxDurationMs ?? STORAGE_SCAN_LIMITS.maxDurationMs),
  };
  let sizeBytes = 0;
  let fileCount = 0;
  let incomplete = false;
  const exhausted = () => budget.remaining <= 0 || performance.now() >= budget.deadline;
  const walk = async (dir: string, depth: number): Promise<void> => {
    if (exhausted()) { incomplete = true; return; }
    try {
      const directory = await opendir(dir);
      for await (const entry of directory) {
        if (exhausted()) { incomplete = true; break; }
        budget.remaining -= 1;
        if (entry.isSymbolicLink()) continue;
        const fullPath = join(dir, entry.name);
        if (excluded.has(resolve(fullPath))) continue;
        if (entry.isDirectory()) {
          if (depth >= (options.maxDepth ?? STORAGE_SCAN_LIMITS.maxDepth)) incomplete = true;
          else await walk(fullPath, depth + 1);
        } else if (entry.isFile()) {
          try { sizeBytes += (await stat(fullPath)).size; fileCount += 1; }
          catch { incomplete = true; }
        }
      }
    } catch { incomplete = true; }
  };
  await walk(resolvedTarget, 0);
  return { exists: true, sizeBytes, fileCount, incomplete };
}
function combineStats(items: readonly PathStats[]): PathStats {
  let exists = false;
  let sizeBytes = 0;
  let fileCount = 0;
  for (const item of items) {
    if (item.exists) exists = true;
    sizeBytes += item.sizeBytes;
    fileCount += item.fileCount;
  }
  return { exists, sizeBytes, fileCount, incomplete: items.some((item) => item.incomplete) };
}
async function measureDirectorTemp(tempDir: string, budget: ScanBudget): Promise<PathStats> {
  const matched: PathStats[] = [];
  let incomplete = false;
  try {
    const directory = await opendir(tempDir);
    for await (const entry of directory) {
      if (budget.remaining <= 0 || performance.now() >= budget.deadline) { incomplete = true; break; }
      budget.remaining -= 1;
      if (!DIRECTOR_TEMP_PATTERN.test(entry.name) || !entry.isDirectory()) continue;
      matched.push(await measurePath(join(tempDir, entry.name), { budget }));
    }
  } catch { incomplete = true; }
  const result = combineStats(matched);
  return { ...result, incomplete: incomplete || result.incomplete };
}
export async function buildStorageOverview(deps: StorageMaintenanceDeps): Promise<StorageOverview> {
  const userDataDir = resolve(deps.userDataDir);
  const softwareDir = resolve(deps.softwareDir);
  const referenceLibraryDir = resolve(deps.referenceLibraryDir);
  const tempDir = resolve(deps.tempDir ?? tmpdir());
  const workspacesPath = join(userDataDir, 'workspaces');
  const codexAssistantPath = join(userDataDir, 'codex-assistant');
  const voiceprintTtsPath = join(userDataDir, 'voiceprint-tts');
  const databasesPath = join(userDataDir, 'data');
  const logsPath = join(userDataDir, 'logs');
  const chromiumPath = join(userDataDir, 'Cache');
  const codexImagesPath = join(codexAssistantPath, 'images');
  // One shared budget also bounds overlapping roots and all director temp folders.
  const budget = { remaining: STORAGE_SCAN_LIMITS.maxEntries, deadline: performance.now() + STORAGE_SCAN_LIMITS.maxDurationMs };
  const measure = (path: string, options: { excludePaths?: readonly string[] } = {}) => measurePath(path, { ...options, budget });
  const [
    userDataStats,
    workspacesStats,
    referenceStats,
    codexAssistantStats,
    voiceprintTtsStats,
    databaseGroupStats,
    logsStats,
    softwareStats,
    chromiumGroupStats,
    codexImagesStats,
    directorTempStats,
  ] = await Promise.all([
    measure(userDataDir),
    measure(workspacesPath),
    measure(referenceLibraryDir),
    measure(codexAssistantPath),
    measure(voiceprintTtsPath),
    Promise.all(DATABASE_SUBDIRS.map((name) => measure(join(userDataDir, name)))).then(
      combineStats,
    ),
    measure(logsPath),
    measure(softwareDir, { excludePaths: [userDataDir] }),
    Promise.all(CHROMIUM_CACHE_DIRS.map((name) => measure(join(userDataDir, name)))).then(
      combineStats,
    ),
    measure(codexImagesPath),
    measureDirectorTemp(tempDir, budget),
  ]);
  const locations: readonly StorageLocationItem[] = [
    {
      key: 'userData',
      label: '应用数据根目录',
      description: '全部本地创作数据、数据库、助手记录与运行缓存的统一存放目录',
      path: userDataDir,
      ...userDataStats,
    },
    {
      key: 'workspaces',
      label: '本地作品与资产数据',
      description: '所有作品的剧本、角色、提示词、作品集与图片/视频资产',
      path: workspacesPath,
      ...workspacesStats,
    },
    {
      key: 'referenceLibrary',
      label: '参考素材库',
      description: '内置只读影视参考图与知识数据包（可随数据目录便携迁移）',
      path: referenceLibraryDir,
      ...referenceStats,
    },
    {
      key: 'codexAssistant',
      label: 'AI 助手数据',
      description: 'Codex / Gemini 助手会话记录与生成图片缓存',
      path: codexAssistantPath,
      ...codexAssistantStats,
    },
    {
      key: 'voiceprintTts',
      label: '开源声纹语音包',
      description: 'Kokoro v1.1-zh 本地离线语音模型与词典文件',
      path: voiceprintTtsPath,
      ...voiceprintTtsStats,
    },
    {
      key: 'databases',
      label: '全局数据库与注册表',
      description: '表情/动作/FACS 词库、通用角色库与项目注册表',
      path: databasesPath,
      ...databaseGroupStats,
    },
    {
      key: 'logs',
      label: '运行日志',
      description: '主进程启动诊断与错误日志',
      path: logsPath,
      ...logsStats,
    },
    {
      key: 'software',
      label: '软件安装目录',
      description: '可执行程序与资源文件所在位置',
      path: softwareDir,
      ...softwareStats,
    },
  ];
  const caches: readonly CacheCategoryItem[] = [
    {
      key: 'chromium',
      label: '浏览器与渲染缓存',
      description: '界面资源、着色器与 GPU 缓存，清理后下次启动会自动重建，不影响任何作品数据',
      path: chromiumPath,
      ...chromiumGroupStats,
    },
    {
      key: 'codexImages',
      label: 'Codex 助手预览图缓存',
      description: '助手对话中保留的中间生成图片；不影响已入库作品资产，清理后旧对话缩略图将不再显示',
      path: codexImagesPath,
      ...codexImagesStats,
    },
    {
      key: 'directorTemp',
      label: '导演核心临时解包缓存',
      description:
        '提示词知识包的临时解包目录。清理时保留本次运行使用的目录和最近两天的解包目录',
      path: tempDir,
      exists: directorTempStats.exists,
      sizeBytes: directorTempStats.sizeBytes,
      fileCount: directorTempStats.fileCount,
      incomplete: directorTempStats.incomplete,
    },
  ];
  return {
    mode: deps.mode,
    softwareDir,
    userDataDir,
    totalUserDataBytes: userDataStats.sizeBytes,
    locations,
    caches,
  };
}
async function clearDirectoryContents(
  targetDir: string,
): Promise<{ removedFiles: number; freedBytes: number; skippedFiles: number }> {
  if (!existsSync(targetDir)) return { removedFiles: 0, freedBytes: 0, skippedFiles: 0 };
  let removedFiles = 0;
  let freedBytes = 0;
  let skippedFiles = 0;
  const cleanDir = async (dir: string, removeSelf: boolean): Promise<void> => {
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      const fullPath = join(dir, entry.name);
      if (entry.isDirectory()) {
        await cleanDir(fullPath, true);
      } else if (entry.isFile()) {
        let size = 0;
        try {
          size = (await stat(fullPath)).size;
        } catch {
          // Size stays 0 if stat failed.
        }
        try {
          await rm(fullPath, { force: true, maxRetries: 0 });
          removedFiles += 1;
          freedBytes += size;
        } catch {
          skippedFiles += 1;
        }
      }
    }
    if (removeSelf) {
      try {
        await rm(dir, { recursive: true, force: true, maxRetries: 0 });
      } catch {
        // Keep folder if a locked file inside could not be removed.
      }
    }
  };
  await cleanDir(targetDir, false);
  return { removedFiles, freedBytes, skippedFiles };
}
export async function clearCacheCategory(
  key: CacheCategoryKey,
  deps: StorageMaintenanceDeps,
): Promise<CacheClearResult> {
  const userDataDir = resolve(deps.userDataDir);
  const tempDir = resolve(deps.tempDir ?? tmpdir());
  let removedFiles = 0;
  let freedBytes = 0;
  let skippedFiles = 0;
  if (key === 'chromium') {
    try {
      await deps.clearSessionCache?.();
    } catch {
      // Best-effort session HTTP cache flush before sweeping cache directories.
    }
    for (const name of CHROMIUM_CACHE_DIRS) {
      const res = await clearDirectoryContents(join(userDataDir, name));
      removedFiles += res.removedFiles;
      freedBytes += res.freedBytes;
      skippedFiles += res.skippedFiles;
    }
  } else if (key === 'codexImages') {
    const res = await clearDirectoryContents(join(userDataDir, 'codex-assistant', 'images'));
    removedFiles += res.removedFiles;
    freedBytes += res.freedBytes;
    skippedFiles += res.skippedFiles;
  } else {
    const cutoff = directorCoreTempCutoff(deps.directorTempTiming);
    let names: string[];
    try {
      names = await readdir(tempDir);
    } catch {
      names = [];
    }
    for (const name of names) {
      if (!DIRECTOR_TEMP_PATTERN.test(name)) continue;
      const target = join(tempDir, name);
      const info = await lstat(target).catch(() => null);
      if (!info?.isDirectory()) continue;
      const stats = await measurePath(target);
      if (!isStaleDirectorCoreTemp(info, cutoff)) {
        skippedFiles += stats.fileCount;
        continue;
      }
      try {
        const current = await lstat(target);
        if (current.ino !== info.ino || !isStaleDirectorCoreTemp(current, cutoff)) {
          skippedFiles += stats.fileCount;
          continue;
        }
        await rm(target, { recursive: true, force: true, maxRetries: 0 });
        removedFiles += stats.fileCount;
        freedBytes += stats.sizeBytes;
      } catch {
        skippedFiles += Math.max(1, stats.fileCount);
      }
    }
  }
  return { key, removedFiles, freedBytes, skippedFiles };
}
export function ensureCreatableDirectory(key: StoragePathKey, targetPath: string): void {
  if (CREATABLE_STORAGE_KEYS.includes(key) && !existsSync(targetPath)) {
    mkdirSync(targetPath, { recursive: true });
  }
}
export async function listLogFiles(logsDir: string): Promise<readonly LogFileItem[]> {
  const resolved = resolve(logsDir);
  if (!existsSync(resolved)) return [];
  let entries;
  try {
    entries = await readdir(resolved, { withFileTypes: true });
  } catch {
    return [];
  }
  const items: { item: LogFileItem; mtimeMs: number }[] = [];
  for (const entry of entries) {
    if (!entry.isFile() || entry.isSymbolicLink()) continue;
    try {
      const info = await stat(join(resolved, entry.name));
      items.push({
        item: {
          name: entry.name,
          sizeBytes: info.size,
          updatedAt: info.mtime.toISOString(),
        },
        mtimeMs: info.mtimeMs,
      });
    } catch {
      // Skip transient or unreadable log files.
    }
  }
  items.sort((a, b) => b.mtimeMs - a.mtimeMs);
  return items.map((entry) => entry.item);
}
export async function readLogTail(
  logsDir: string,
  fileName: string,
  maxLines = 150,
  maxBytes = 48 * 1024,
): Promise<LogFileContent> {
  if (
    typeof fileName !== 'string' ||
    !fileName ||
    fileName === '.' ||
    fileName === '..' ||
    fileName.includes('\0') ||
    /[/\\]/.test(fileName)
  ) {
    throw new Error('无效的日志文件名。');
  }
  const resolvedRoot = resolve(logsDir);
  const resolvedFile = resolve(resolvedRoot, fileName);
  const rel = relative(resolvedRoot, resolvedFile);
  if (!rel || rel.startsWith('..') || rel !== fileName) {
    throw new Error('不允许读取日志目录之外的文件。');
  }
  if (!existsSync(resolvedFile)) {
    throw new Error(`未找到日志文件：${fileName}`);
  }
  const info = await lstat(resolvedFile);
  if (!info.isFile() || relative(await realpath(resolvedRoot), await realpath(resolvedFile)) !== fileName) {
    throw new Error('不允许读取日志目录之外的文件。');
  }
  const handle = await open(resolvedFile, 'r');
  try {
    const opened = await handle.stat();
    if (!opened.isFile() || opened.dev !== info.dev || opened.ino !== info.ino) {
      throw new Error('日志文件已发生变化，请重试。');
    }
    const sizeBytes = opened.size;
    const length = Math.min(sizeBytes, maxBytes);
    const buffer = Buffer.alloc(length);
    let count = 0;
    while (count < length) {
      const { bytesRead } = await handle.read(buffer, count, length - count, sizeBytes - length + count);
      if (!bytesRead) break;
      count += bytesRead;
    }
    let first = 0;
    while (sizeBytes > length && first < count && ((buffer[first] ?? 0) & 0xc0) === 0x80) first++;
    const lines = buffer.toString('utf8', first, count).split(/\r?\n/);
    return {
      fileName,
      content: lines.slice(-maxLines).join('\n'),
      truncated: sizeBytes > length || lines.length > maxLines,
      sizeBytes,
    };
  } finally {
    await handle.close();
  }
}
export async function clearLogFiles(logsDir: string): Promise<LogsClearResult> {
  return clearDirectoryContents(resolve(logsDir));
}
