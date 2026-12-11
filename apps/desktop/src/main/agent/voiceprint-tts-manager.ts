import { rm } from 'node:fs/promises';
import { execFile, spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import {
  createWriteStream,
  existsSync,
  mkdirSync,
  lstatSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, delimiter, dirname, join, resolve, sep } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import type { VoiceprintEngineStatus } from '../../shared/agent';
const execFileAsync = promisify(execFile);
export const SHERPA_ONNX_NODE_VERSION = '2.0.3';
const runtimeHashes: Readonly<Record<string, string>> = {
  'sherpa-onnx-node': 'aReA35w32vyoFvX6W1D7nfcN2E7ITOSvs7IU8hjSIN2GaiqIJnjpGhTECC+TwL37DqCTWHqWAMVCQdyBgIC2CA==',
  'sherpa-onnx-win-x64': 'UDPUCNmuhWWC0oNMphHjgdRE0M8bVbUFXk9AyyJUuOtubmxhQBLz2sd2v6RWIAXSDh/7GwPbImLqAWI51ITTNQ==',
  'sherpa-onnx-win-ia32': 'Y2t59PcLLCkMm0EYAFN+Qy8/PEaM04hTmIRTwnL5xo5c9G/EsAvwFw7LODALomBFNNoOE/MOLI3RIaTpO7MZTg==',
  'sherpa-onnx-linux-x64': 'cORrflhfgu/vD22UAfU4DvwCjKC6cSmVGM2o2fXnM6O9meN8Mpu5enqb/afIi+Nwweo9eS6YmaQcvmT+L6ia2A==',
  'sherpa-onnx-win-arm64': 'oRBCmaF705o+LD9gMexG2yUcQRT619xD+HGKpuTTYyxM3BB/4GtNkt5rXrKT9Z9ZzFt8guKeAw29Xob3K6LMlg==',
  'sherpa-onnx-linux-arm64': 'F4cciAFw4rrV39CR6o1yNLG1e/Gcd4Je2wGxi4Q+jl1NJh7VSvE3n4NCz4bQzBlvZWgU8ThhV9ggD6xC5iJWFQ==',
};
export const VOICEPRINT_ENGINE_NAME = 'sherpa-onnx-kokoro-v1.1-zh' as const;
export const VOICEPRINT_ENGINE_LABEL = 'Kokoro v1.1-zh 本地开源真人语音（免费离线）';
const KOKORO_EN_SPEAKERS = ['af_maple', 'af_sol', 'bf_vale'] as const;
const KOKORO_ZH_FEMALE_SPEAKERS = [
  'zf_001',
  'zf_002',
  'zf_003',
  'zf_004',
  'zf_005',
  'zf_006',
  'zf_007',
  'zf_008',
  'zf_017',
  'zf_018',
  'zf_019',
  'zf_021',
  'zf_022',
  'zf_023',
  'zf_024',
  'zf_026',
  'zf_027',
  'zf_028',
  'zf_032',
  'zf_036',
  'zf_038',
  'zf_039',
  'zf_040',
  'zf_042',
  'zf_043',
  'zf_044',
  'zf_046',
  'zf_047',
  'zf_048',
  'zf_049',
  'zf_051',
  'zf_059',
  'zf_060',
  'zf_067',
  'zf_070',
  'zf_071',
  'zf_072',
  'zf_073',
  'zf_074',
  'zf_075',
  'zf_076',
  'zf_077',
  'zf_078',
  'zf_079',
  'zf_083',
  'zf_084',
  'zf_085',
  'zf_086',
  'zf_087',
  'zf_088',
  'zf_090',
  'zf_092',
  'zf_093',
  'zf_094',
  'zf_099',
] as const;
const KOKORO_ZH_MALE_SPEAKERS = [
  'zm_009',
  'zm_010',
  'zm_011',
  'zm_012',
  'zm_013',
  'zm_014',
  'zm_015',
  'zm_016',
  'zm_020',
  'zm_025',
  'zm_029',
  'zm_030',
  'zm_031',
  'zm_033',
  'zm_034',
  'zm_035',
  'zm_037',
  'zm_041',
  'zm_045',
  'zm_050',
  'zm_052',
  'zm_053',
  'zm_054',
  'zm_055',
  'zm_056',
  'zm_057',
  'zm_058',
  'zm_061',
  'zm_062',
  'zm_063',
  'zm_064',
  'zm_065',
  'zm_066',
  'zm_068',
  'zm_069',
  'zm_080',
  'zm_081',
  'zm_082',
  'zm_089',
  'zm_091',
  'zm_095',
  'zm_096',
  'zm_097',
  'zm_098',
  'zm_100',
] as const;
export const KOKORO_V1_1_ZH_SPEAKERS: readonly string[] = [
  ...KOKORO_EN_SPEAKERS,
  ...KOKORO_ZH_FEMALE_SPEAKERS,
  ...KOKORO_ZH_MALE_SPEAKERS,
];
const FEMALE_SID_START = KOKORO_EN_SPEAKERS.length;
const FEMALE_SID_END = FEMALE_SID_START + KOKORO_ZH_FEMALE_SPEAKERS.length - 1;
const MALE_SID_START = FEMALE_SID_END + 1;
const MALE_SID_END = KOKORO_V1_1_ZH_SPEAKERS.length - 1;
const REQUIRED_KOKORO_AUX_FILES = [
  'voices.bin',
  'tokens.txt',
  'lexicon-zh.txt',
  'lexicon-us-en.txt',
  'phone-zh.fst',
  'date-zh.fst',
  'number-zh.fst',
] as const;
const MODEL_DOWNLOAD_FILES = ['model.int8.onnx', ...REQUIRED_KOKORO_AUX_FILES] as const;
const KOKORO_REVISION = '1355334be009ccce397060ee639a874137a128fa';
const KOKORO_ARCHIVE_HASH = '259c9c8bc906d6078e4e0570421885dabb68b539c2f970fcbb890a58eeaf3e9c';
const KOKORO_FILES: Record<(typeof MODEL_DOWNLOAD_FILES)[number], string> = {
  'model.int8.onnx': '05d793700b0b507f760c183c0e39bdd6a97b43d32fdc7bf7b54a5179f1b11222',
  'voices.bin': 'e64a5a581d8c2a350d848f51c3121657cd83aa07ed6109172177345874a7244c',
  'lexicon-us-en.txt': '7daaab53a181be9885b853a8582bf1838186317e5dadacbcef9c426d6fa0da14',
  'lexicon-zh.txt': 'fea060803db3e59193987f1a3436f56917bda09f3b3595b6588e46ae60cebf93',
  'tokens.txt': '931ab2df2400cd65d580a22402024c2347ced8ae9ea300e545144b1aacc48e14',
  'date-zh.fst': 'eb8aa079ae3cb81d8f4404992f39d61a0cb990947512b5b8d1e54d1f6980e718',
  'phone-zh.fst': '1ac2b6fa56b1442320c4de7db08353bab8963a2b57f365eebcdd3a2d3562f8d7',
  'number-zh.fst': '743f402181fcfebf76cc2f0546b71fa26476e626fbe4e460fb7b4c3a7a8bd5bd',
};
const DOWNLOAD_HOSTS = new Set([
  'github.com', 'release-assets.githubusercontent.com', 'objects.githubusercontent.com',
  'registry.npmmirror.com', 'registry.npmjs.org', 'registry-cdn.npmmirror.com',
  'huggingface.co', 'hf-mirror.com', 'cas-bridge.xethub.hf.co',
  'cdn-lfs.huggingface.co', 'cdn-lfs-us-1.huggingface.co', 'cdn-lfs-eu-1.huggingface.co',
]);
async function fetchVoiceprintDownload(input: string, signal: AbortSignal): Promise<Response> {
  let url = new URL(input);
  for (let hop = 0; hop <= 5; hop++) {
    if (url.protocol !== 'https:' || url.username || url.password || url.port ||
        !DOWNLOAD_HOSTS.has(url.hostname)) throw new Error('语音包下载地址不受信任。');
    const response = await fetch(url, { redirect: 'manual', signal });
    if (![301, 302, 303, 307, 308].includes(response.status)) return response;
    const location = response.headers.get('location');
    void response.body?.cancel().catch(() => undefined);
    if (!location) break;
    url = new URL(location, url);
  }
  throw new Error('无法跟随语音包下载地址。');
}
interface InstallProgressState {
  installing: boolean;
  stage: string | null;
  progressPct: number | null;
  error: string | null;
}
const installProgressByRoot = new Map<string, InstallProgressState>();
const inFlightInstalls = new Map<string, Promise<VoiceprintEngineStatus>>();
function updateProgress(ttsRoot: string, patch: Partial<InstallProgressState>): void {
  const prev = installProgressByRoot.get(ttsRoot) ?? {
    installing: false,
    stage: null,
    progressPct: null,
    error: null,
  };
  installProgressByRoot.set(ttsRoot, { ...prev, ...patch });
}
function platformBinaryPackage(): string {
  if (process.platform === 'win32') return `sherpa-onnx-win-${process.arch}`;
  if (process.platform === 'linux') return `sherpa-onnx-linux-${process.arch}`;
  throw new Error(`Unsupported platform for local voiceprint engine: ${process.platform}`);
}
export function resolveVoiceprintTtsRoot(userDataPath?: string | null): string | null {
  const envDir = process.env['HAIRUIBO_VOICEPRINT_TTS_DIR']?.trim();
  if (envDir) return envDir;
  const base = userDataPath?.trim();
  return base ? join(base, 'voiceprint-tts') : null;
}
function speakerGenderFromName(name: string): 'male' | 'female' {
  return name.startsWith('zm_') || name.startsWith('am_') || name.startsWith('bm_')
    ? 'male'
    : 'female';
}
export function resolveKokoroSpeaker(params: {
  readonly gender: 'male' | 'female';
  readonly seed: number;
  readonly explicitSpeakerId?: string | null;
}): {
  readonly sid: number;
  readonly name: string;
  readonly gender: 'male' | 'female';
  readonly label: string;
} {
  const raw = params.explicitSpeakerId?.trim();
  if (raw) {
    const normalized = raw.toLowerCase();
    const byName = KOKORO_V1_1_ZH_SPEAKERS.findIndex((item) => item === normalized);
    if (byName >= 0) {
      const name = KOKORO_V1_1_ZH_SPEAKERS[byName]!;
      const resolvedGender = speakerGenderFromName(name);
      return {
        sid: byName,
        name,
        gender: resolvedGender,
        label: `Kokoro 开源${resolvedGender === 'male' ? '男声' : '女声'} (${name})`,
      };
    }
    if (/^\d+$/.test(normalized)) {
      const idx = Number(normalized);
      if (Number.isInteger(idx) && idx >= 0 && idx < KOKORO_V1_1_ZH_SPEAKERS.length) {
        const name = KOKORO_V1_1_ZH_SPEAKERS[idx]!;
        const resolvedGender = speakerGenderFromName(name);
        return {
          sid: idx,
          name,
          gender: resolvedGender,
          label: `Kokoro 开源${resolvedGender === 'male' ? '男声' : '女声'} (${name})`,
        };
      }
    }
  }
  const start = params.gender === 'male' ? MALE_SID_START : FEMALE_SID_START;
  const end = params.gender === 'male' ? MALE_SID_END : FEMALE_SID_END;
  const count = end - start + 1;
  const sid = start + ((params.seed >>> 0) % count);
  const name = KOKORO_V1_1_ZH_SPEAKERS[sid]!;
  return {
    sid,
    name,
    gender: params.gender,
    label: `Kokoro 开源${params.gender === 'male' ? '男声' : '女声'} (${name})`,
  };
}
function hasNonEmptyFile(filePath: string): boolean {
  try {
    return existsSync(filePath) && statSync(filePath).isFile() && statSync(filePath).size > 0;
  } catch {
    return false;
  }
}
export interface VoiceprintEngineInspection {
  readonly installed: boolean;
  readonly runtimeEntry: string | null;
  readonly nativeAddonDir: string | null;
  readonly modelDir: string | null;
  readonly modelFile: string | null;
  readonly missing: readonly string[];
}
export function inspectVoiceprintEngine(ttsRoot: string | null): VoiceprintEngineInspection {
  if (!ttsRoot) {
    return {
      installed: false,
      runtimeEntry: null,
      nativeAddonDir: null,
      modelDir: null,
      modelFile: null,
      missing: ['ttsRoot'],
    };
  }
  const missing: string[] = [];
  const binPkg = platformBinaryPackage();
  const runtimeDir = join(ttsRoot, 'runtime', 'node_modules');
  const runtimeEntry = join(runtimeDir, 'sherpa-onnx-node', 'sherpa-onnx.js');
  const nativeAddonDir = join(runtimeDir, binPkg);
  const nativeAddon = join(nativeAddonDir, 'sherpa-onnx.node');
  if (!hasNonEmptyFile(runtimeEntry)) missing.push('runtime/sherpa-onnx-node');
  if (!hasNonEmptyFile(nativeAddon)) missing.push(`runtime/${binPkg}`);
  const modelDir = join(ttsRoot, 'models', 'kokoro-v1_1-zh');
  const int8Path = join(modelDir, 'model.int8.onnx');
  const fp32Path = join(modelDir, 'model.onnx');
  const modelFile = hasNonEmptyFile(int8Path) ? int8Path : hasNonEmptyFile(fp32Path) ? fp32Path : null;
  if (!modelFile) missing.push('model.int8.onnx');
  for (const rel of REQUIRED_KOKORO_AUX_FILES) {
    if (!hasNonEmptyFile(join(modelDir, rel))) {
      missing.push(rel);
    }
  }
  return {
    installed: missing.length === 0,
    runtimeEntry: hasNonEmptyFile(runtimeEntry) ? runtimeEntry : null,
    nativeAddonDir: hasNonEmptyFile(nativeAddon) ? nativeAddonDir : null,
    modelDir: existsSync(modelDir) ? modelDir : null,
    modelFile,
    missing,
  };
}
export function getVoiceprintEngineStatus(ttsRoot: string | null): VoiceprintEngineStatus {
  const inspection = inspectVoiceprintEngine(ttsRoot);
  const progress = ttsRoot ? installProgressByRoot.get(ttsRoot) : undefined;
  return {
    installed: inspection.installed,
    installing: progress?.installing ?? false,
    engineName: VOICEPRINT_ENGINE_NAME,
    engineLabel: VOICEPRINT_ENGINE_LABEL,
    modelDir: inspection.installed ? inspection.modelDir : ttsRoot ? join(ttsRoot, 'models', 'kokoro-v1_1-zh') : null,
    sizeHintMb: 155,
    speakerCounts: {
      male: KOKORO_ZH_MALE_SPEAKERS.length,
      female: KOKORO_ZH_FEMALE_SPEAKERS.length,
    },
    stage: progress?.stage ?? null,
    progressPct: progress?.progressPct ?? null,
    error: progress?.error ?? null,
  };
}
async function downloadFileWithMirrors(
  urls: readonly string[],
  destPath: string,
  signal: AbortSignal | undefined,
  onBytes: ((received: number, total: number | null) => void) | undefined,
  integrity: { hash: string; algorithm: 'sha256' | 'sha512'; encoding: 'hex' | 'base64' },
): Promise<void> {
  mkdirSync(dirname(destPath), { recursive: true });
  let lastError: unknown = null;
  for (const url of urls) {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 180_000);
      const combined = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;
      try {
        const response = await fetchVoiceprintDownload(url, combined);
        if (!response.ok || !response.body) {
          throw new Error(`HTTP ${response.status} (${url})`);
        }
        const totalHeader = response.headers.get('content-length');
        const total = totalHeader ? Number(totalHeader) : null;
        let received = 0;
        const body = response.body;
        const nodeStream = Readable.fromWeb(body as unknown as import('node:stream/web').ReadableStream);
        const hash = createHash(integrity.algorithm);
        const limit = 512 * 1024 * 1024;
        const check = new Transform({transform(chunk: Buffer, _encoding, callback) {
          received += chunk.length;
          if (received > limit) return callback(new Error('语音包超过大小上限。'));
          hash.update(chunk);
          onBytes?.(received, Number.isFinite(total) && (total ?? 0) > 0 ? total : null);
          callback(null, chunk);
        }});
        await pipeline(nodeStream, check, createWriteStream(destPath), { signal: combined });
        if (hash.digest(integrity.encoding) !== integrity.hash) throw new Error('语音引擎安装包校验失败。');
        if (!hasNonEmptyFile(destPath)) {
          throw new Error(`Downloaded empty file from ${url}`);
        }
        return;
      } finally {
        clearTimeout(timeoutId);
      }
    } catch (error) {
      lastError = error;
      rmSync(destPath, { force: true });
      if (signal?.aborted) throw error;
    }
  }
  throw lastError instanceof Error ? lastError : new Error('下载文件失败。');
}
export async function extractTarArchive(archivePath: string, destDir: string, stripComponents = 1): Promise<void> {
  const tarBin = process.platform === 'win32' ? 'tar.exe' : 'tar';
  const isBz2 = archivePath.endsWith('.tar.bz2') || archivePath.endsWith('.tbz2');
  // Validate original paths before stripping can conceal traversal. Model/runtime
  // packages need only regular files and directories, so reject all links.
  const listingOptions = { timeout: 120_000, windowsHide: true, maxBuffer: 16 * 1024 * 1024 };
  const names = await execFileAsync(tarBin, ['-tf', archivePath], listingOptions);
  const details = await execFileAsync(tarBin, ['-tvf', archivePath], listingOptions);
  if (details.stdout.split(/\r?\n/).filter(Boolean).some(line => !['-', 'd'].includes(line[0]!))) {
    throw new Error('不安全的 tar 条目：不允许链接或特殊文件。');
  }
  const entryNames = names.stdout.split(/\r?\n/).filter(Boolean);
  for (const name of entryNames) {
    if (name.startsWith('/') || /[\\:\x00-\x1f]/.test(name) || name.split('/').includes('..')) {
      throw new Error(`不安全的 tar 路径：${name}`);
    }
  }
  const resolvedDest = resolve(destDir);
  if (existsSync(resolvedDest) && lstatSync(resolvedDest).isSymbolicLink()) {
    throw new Error(`不安全的 tar 目标：${resolvedDest}`);
  }
  const existedBefore = existsSync(resolvedDest);
  mkdirSync(resolvedDest, { recursive: true });
  try {
    const realRoot = realpathSync(resolvedDest);
    for (const name of entryNames) {
      const strippedParts = name.split('/').filter(Boolean).slice(stripComponents);
      if (strippedParts.length === 0) continue;
      const target = resolve(realRoot, ...strippedParts);
      if (target !== realRoot && !target.startsWith(realRoot + sep)) {
        throw new Error(`不安全的 tar 目标：${target}`);
      }
      // Existing subdirectories inside realRoot must not redirect writes outside the destination;
      // stop strictly at realRoot so host OS ancestor symlinks (e.g. Linux mounted volumes) do not fail.
      for (let current = target; ; current = dirname(current)) {
        if (current === realRoot) break;
        try {
          if (lstatSync(current).isSymbolicLink()) throw new Error(`不安全的 tar 目标：${current}`);
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
        }
        if (current === dirname(current)) break;
      }
    }
    const flags = [
      isBz2 ? '-xjf' : '-xzf',
      archivePath,
      ...(stripComponents > 0 ? [`--strip-components=${stripComponents}`] : []),
      '-C',
      realRoot,
    ];
    await execFileAsync(tarBin, flags, { timeout: 120_000, windowsHide: true });
  } catch (err) {
    if (!existedBefore) rmSync(resolvedDest, { recursive: true, force: true });
    throw err;
  }
}
function replaceDirectoryAtomic(srcDir: string, destDir: string): void {
  mkdirSync(dirname(destDir), { recursive: true });
  const backupDir = existsSync(destDir) ? `${destDir}.bak-${randomUUID().slice(0, 8)}` : null;
  if (backupDir) renameSync(destDir, backupDir);
  try {
    renameSync(srcDir, destDir);
  } catch (err) {
    if (backupDir && !existsSync(destDir) && existsSync(backupDir)) {
      try {
        renameSync(backupDir, destDir);
      } catch {
        /* best-effort rollback */
      }
    }
    throw err;
  }
  if (backupDir) rmSync(backupDir, { recursive: true, force: true });
}
const KOKORO_WORKER_SCRIPT = `
const fs = require('node:fs');
const chunks = [];
process.stdin.on('data', (chunk) => chunks.push(chunk));
process.stdin.on('end', () => {
  try {
    const cfg = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    const sherpa = require(cfg.runtimeEntry);
    const tts = new sherpa.OfflineTts({
      model: {
        kokoro: {
          model: cfg.modelFile,
          voices: cfg.voices,
          tokens: cfg.tokens,
          lexicon: cfg.lexicon,
          lengthScale: cfg.lengthScale,
        },
        numThreads: cfg.numThreads || 2,
        debug: false,
        provider: 'cpu',
      },
      ruleFsts: cfg.ruleFsts,
      maxNumSentences: 1,
    });
    const audio = tts.generate({
      text: cfg.text,
      sid: cfg.sid,
      speed: 1.0,
      enableExternalBuffer: false,
    });
    if (!audio || !audio.samples || audio.samples.length === 0) {
      throw new Error('Kokoro generated zero samples');
    }
    const ok = sherpa.writeWave(cfg.outPath, {
      samples: audio.samples,
      sampleRate: audio.sampleRate,
    });
    if (!ok || !fs.existsSync(cfg.outPath)) {
      throw new Error('writeWave failed');
    }
  } catch (err) {
    process.stderr.write(err && err.stack ? err.stack : String(err));
    process.exit(1);
  }
});
`;
async function runKokoroWorker(params: {
  readonly runtimeEntry: string;
  readonly nativeAddonDir: string | null;
  readonly modelDir: string;
  readonly modelFile: string;
  readonly text: string;
  readonly sid: number;
  readonly speechRate: 'slow' | 'medium' | 'fast';
  readonly signal?: AbortSignal;
}): Promise<Buffer> {
  const workDir = mkdtempSync(join(tmpdir(), 'hairuibo-kokoro-'));
  const outPath = join(workDir, 'kokoro.wav');
  const lexicon = [join(params.modelDir, 'lexicon-us-en.txt'), join(params.modelDir, 'lexicon-zh.txt')].join(',');
  const ruleFsts = [
    join(params.modelDir, 'phone-zh.fst'),
    join(params.modelDir, 'date-zh.fst'),
    join(params.modelDir, 'number-zh.fst'),
  ].join(',');
  const lengthScale = params.speechRate === 'slow' ? 1.14 : params.speechRate === 'fast' ? 0.9 : 1.0;
  let processClosed: Promise<void> | undefined;
  try {
    const existingPath = process.env['PATH'] ?? process.env['Path'] ?? '';
    const existingLdPath = process.env['LD_LIBRARY_PATH'] ?? '';
    const workerEnv: NodeJS.ProcessEnv = {
      ...process.env,
      ELECTRON_RUN_AS_NODE: '1',
      NODE_OPTIONS: '',
    };
    if (params.nativeAddonDir) {
      if (process.platform === 'win32') {
        workerEnv['PATH'] = existingPath
          ? `${params.nativeAddonDir}${delimiter}${existingPath}`
          : params.nativeAddonDir;
      } else if (process.platform === 'linux') {
        workerEnv['LD_LIBRARY_PATH'] = existingLdPath
          ? `${params.nativeAddonDir}${delimiter}${existingLdPath}`
          : params.nativeAddonDir;
      }
    }
    const payload = JSON.stringify({
      runtimeEntry: params.runtimeEntry,
      modelFile: params.modelFile,
      voices: join(params.modelDir, 'voices.bin'),
      tokens: join(params.modelDir, 'tokens.txt'),
      lexicon,
      ruleFsts,
      lengthScale,
      numThreads: 2,
      text: params.text,
      sid: params.sid,
      outPath,
    });
    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const child = spawn(process.execPath, ['-e', KOKORO_WORKER_SCRIPT], {
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe'],
        env: workerEnv,
      });
      processClosed = new Promise((done) => child.once('close', () => done()));
      child.stdout.resume();
      const stderrChunks: Buffer[] = [];
      child.stderr.on('data', (chunk: Buffer) => stderrChunks.push(chunk));
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        child.kill();
        reject(new Error('Kokoro 语音合成超时（超过 45 秒）。'));
      }, 45_000);
      const onAbort = (): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        child.kill();
        reject(new Error('语音合成已取消。'));
      };
      params.signal?.addEventListener('abort', onAbort, { once: true });
      child.once('error', (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        params.signal?.removeEventListener('abort', onAbort);
        reject(err);
      });
      child.once('exit', (code) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        params.signal?.removeEventListener('abort', onAbort);
        if (code === 0) {
          resolve();
          return;
        }
        const errText = Buffer.concat(stderrChunks).toString('utf8').trim();
        reject(new Error(errText || `Kokoro worker exited with code ${code ?? 'unknown'}`));
      });
      child.stdin.write(payload, 'utf8');
      child.stdin.end();
    });
    const bytes = readFileSync(outPath);
    if (
      bytes.length <= 256 ||
      bytes.toString('ascii', 0, 4) !== 'RIFF' ||
      bytes.toString('ascii', 8, 12) !== 'WAVE'
    ) {
      throw new Error('Kokoro 输出音频文件不是有效的 WAV 格式。');
    }
    return bytes;
  } finally {
    void Promise.resolve(processClosed).then(() => {
      if (dirname(workDir) === resolve(tmpdir()) && basename(workDir).startsWith('hairuibo-kokoro-')) {
        return rm(workDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
      }
    }).catch(() => undefined);
  }
}
export async function synthesizeWithKokoro(params: {
  readonly ttsRoot: string;
  readonly text: string;
  readonly sid: number;
  readonly speechRate: 'slow' | 'medium' | 'fast';
  readonly signal?: AbortSignal;
}): Promise<Buffer> {
  const inspection = inspectVoiceprintEngine(params.ttsRoot);
  if (!inspection.installed || !inspection.runtimeEntry || !inspection.modelDir || !inspection.modelFile) {
    throw new Error(`本地开源语音包未完整安装（缺少：${inspection.missing.join(', ')}）。`);
  }
  return runKokoroWorker({
    runtimeEntry: inspection.runtimeEntry,
    nativeAddonDir: inspection.nativeAddonDir,
    modelDir: inspection.modelDir,
    modelFile: inspection.modelFile,
    text: params.text,
    sid: params.sid,
    speechRate: params.speechRate,
    signal: params.signal,
  });
}
function cleanupStaleStaging(ttsRoot: string): void {
  if (!existsSync(ttsRoot)) return;
  for (const entry of readdirSync(ttsRoot, { withFileTypes: true })) {
    if (entry.isDirectory() && entry.name.startsWith('.staging-')) {
      rmSync(join(ttsRoot, entry.name), { recursive: true, force: true });
    }
  }
}
export async function installVoiceprintEngine(
  ttsRoot: string,
  signal?: AbortSignal,
): Promise<VoiceprintEngineStatus> {
  const existing = inFlightInstalls.get(ttsRoot);
  if (existing) return existing;
  const task = (async (): Promise<VoiceprintEngineStatus> => {
    mkdirSync(ttsRoot, { recursive: true });
    cleanupStaleStaging(ttsRoot);
    const stagingDir = join(ttsRoot, `.staging-${randomUUID().slice(0, 8)}`);
    const binPkg = platformBinaryPackage();
    const runtimeStaging = join(stagingDir, 'runtime');
    const modelStaging = join(stagingDir, 'models', 'kokoro-v1_1-zh');
    const archivesDir = join(stagingDir, 'archives');
    try {
      updateProgress(ttsRoot, {
        installing: true,
        stage: '正在下载本地开源语音引擎（sherpa-onnx）…',
        progressPct: 8,
        error: null,
      });
      const nodeTgz = join(archivesDir, `sherpa-onnx-node-${SHERPA_ONNX_NODE_VERSION}.tgz`);
      await downloadFileWithMirrors(
        [
          `https://registry.npmmirror.com/sherpa-onnx-node/-/sherpa-onnx-node-${SHERPA_ONNX_NODE_VERSION}.tgz`,
          `https://registry.npmjs.org/sherpa-onnx-node/-/sherpa-onnx-node-${SHERPA_ONNX_NODE_VERSION}.tgz`,
        ],
        nodeTgz,
        signal,
        undefined,
        { hash: runtimeHashes['sherpa-onnx-node']!, algorithm: 'sha512', encoding: 'base64' },
      );
      await extractTarArchive(
        nodeTgz,
        join(runtimeStaging, 'node_modules', 'sherpa-onnx-node'),
        1,
      );
      updateProgress(ttsRoot, {
        stage: `正在下载平台原生加速组件（${binPkg}）…`,
        progressPct: 18,
      });
      const binTgz = join(archivesDir, `${binPkg}-${SHERPA_ONNX_NODE_VERSION}.tgz`);
      await downloadFileWithMirrors(
        [
          `https://registry.npmmirror.com/${binPkg}/-/${binPkg}-${SHERPA_ONNX_NODE_VERSION}.tgz`,
          `https://registry.npmjs.org/${binPkg}/-/${binPkg}-${SHERPA_ONNX_NODE_VERSION}.tgz`,
        ],
        binTgz,
        signal,
        undefined,
        { hash: runtimeHashes[binPkg]!, algorithm: 'sha512', encoding: 'base64' },
      );
      await extractTarArchive(binTgz, join(runtimeStaging, 'node_modules', binPkg), 1);
      updateProgress(ttsRoot, {
        stage: '正在下载 Kokoro v1.1-zh 开源中文语音模型（约 140 MB）…',
        progressPct: 24,
      });
      let modelReady = false;
      const modelArchive = join(archivesDir, 'kokoro-int8-multi-lang-v1_1.tar.bz2');
      try {
        await downloadFileWithMirrors(
          [
            'https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/kokoro-int8-multi-lang-v1_1.tar.bz2',
          ],
          modelArchive,
          signal,
          (received, total) => {
            const frac = total ? Math.min(1, received / total) : 0.4;
            updateProgress(ttsRoot, { progressPct: Math.round(24 + frac * 56) });
          },
          { hash: KOKORO_ARCHIVE_HASH, algorithm: 'sha256', encoding: 'hex' },
        );
        updateProgress(ttsRoot, {
          stage: '正在解压开源中文语音模型…',
          progressPct: 82,
        });
        await extractTarArchive(modelArchive, modelStaging, 1);
        modelReady = inspectVoiceprintEngine(stagingDir).installed;
      } catch {
        if (signal?.aborted) throw new Error('语音包下载已取消。');
        modelReady = false;
      }
      if (!modelReady) {
        updateProgress(ttsRoot, {
          stage: '正在从镜像节点逐个下载 Kokoro 模型文件…',
          progressPct: 35,
        });
        for (let i = 0; i < MODEL_DOWNLOAD_FILES.length; i += 1) {
          const filename = MODEL_DOWNLOAD_FILES[i]!;
          const target = join(modelStaging, filename);
          await downloadFileWithMirrors(
            [
              `https://hf-mirror.com/csukuangfj/kokoro-int8-multi-lang-v1_1/resolve/${KOKORO_REVISION}/${filename}`,
              `https://huggingface.co/csukuangfj/kokoro-int8-multi-lang-v1_1/resolve/${KOKORO_REVISION}/${filename}`,
            ],
            target,
            signal,
            undefined,
            { hash: KOKORO_FILES[filename], algorithm: 'sha256', encoding: 'hex' },
          );
          updateProgress(ttsRoot, {
            progressPct: Math.round(35 + ((i + 1) / MODEL_DOWNLOAD_FILES.length) * 48),
          });
        }
      }
      const stagedInspection = inspectVoiceprintEngine(stagingDir);
      if (!stagedInspection.installed || !stagedInspection.runtimeEntry || !stagedInspection.modelFile) {
        throw new Error(
          `语音包文件校验不完整（缺少：${stagedInspection.missing.join(', ')}）。`,
        );
      }
      updateProgress(ttsRoot, {
        stage: '正在进行本地试音自检…',
        progressPct: 90,
      });
      const smokeWav = await runKokoroWorker({
        runtimeEntry: stagedInspection.runtimeEntry,
        nativeAddonDir: stagedInspection.nativeAddonDir,
        modelDir: modelStaging,
        modelFile: stagedInspection.modelFile,
        text: '你好，试音正常。',
        sid: MALE_SID_START,
        speechRate: 'medium',
        signal,
      });
      if (smokeWav.length < 2048) {
        throw new Error('开源语音包试音自检失败（输出音频过短）。');
      }
      updateProgress(ttsRoot, {
        stage: '正在完成本地安装…',
        progressPct: 96,
      });
      replaceDirectoryAtomic(runtimeStaging, join(ttsRoot, 'runtime'));
      replaceDirectoryAtomic(modelStaging, join(ttsRoot, 'models', 'kokoro-v1_1-zh'));
      updateProgress(ttsRoot, {
        installing: false,
        stage: null,
        progressPct: 100,
        error: null,
      });
      return getVoiceprintEngineStatus(ttsRoot);
    } catch (error) {
      const msg = error instanceof Error ? error.message : '开源语音包安装失败。';
      updateProgress(ttsRoot, {
        installing: false,
        stage: null,
        progressPct: null,
        error: msg,
      });
      throw error;
    } finally {
      rmSync(stagingDir, { recursive: true, force: true });
      inFlightInstalls.delete(ttsRoot);
    }
  })();
  inFlightInstalls.set(ttsRoot, task);
  return task;
}
