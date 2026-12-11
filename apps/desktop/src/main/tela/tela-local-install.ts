import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { link, mkdir, mkdtemp, rename, rm, stat, statfs } from 'node:fs/promises';
import { dirname, isAbsolute, join } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import type { TelaConfig, TelaLocalInstallRequest } from '@hairuibo/ipc-contracts';
import {
  installPortableFfmpeg, managedFfmpegBinaryPath, managedFfprobeBinaryPath,
} from '../post-production/ffmpeg-runtime';
import { resolveMediaBinary } from '../post-production/binary-probe';
import { TELA_FAST_LORAS, TELA_INT8_CHECKPOINTS, TELA_RELEASE_ROOT, TELA_VERSION } from './tela-model-specs';

const run = promisify(execFile);
const comfyRevision = '4b53a35191437de05370da548e59aeabe2a5a09a';
const pikaRevision = 'ca45d99f9b1d1859ffb9dc1cd6bfaaa994257f56';
const modelSource = 'Comfy-Org/MiniMax-H3/resolve/' + comfyRevision;
const pikaSource = 'Pika-Labs/Pika-H3-Flex/resolve/' + pikaRevision;

interface Download {
  readonly path: string;
  readonly url: string;
  readonly bytes: number;
  readonly sha256: string;
}

function model(path: string, bytes: number, sha256: string): Download {
  return { path, bytes, sha256, url: 'https://huggingface.co/' + modelSource + '/' + path };
}

const int8Models = [
  model('diffusion_models/' + TELA_INT8_CHECKPOINTS.fl2va, 20970379616, 'e889202c41dafb67b10d67b97f0d8541508036a6090af23425a5c2615d03c47a'),
  model('diffusion_models/' + TELA_INT8_CHECKPOINTS.ref2va, 20970379616, '9255f52b6677845ad238f20dfaafa94727053694127ab7f255c048f0f9365779'),
  model('text_encoders/qwen3vl_32b_minimax_h3_int8_convrot.safetensors', 27141342152, 'bc2ced0fbea64757fa9acddccfc0b3f4819d1dcf1da6c124d690d368be283923'),
  model('vae/minimax_h3_video_vae_int8_convrot.safetensors', 2811065184, '52a2c8c73583c86e4f41cdcce3a6ad0ea562987bc0bf3d60a0cef5f5c8e60c0e'),
  model('vae/minimax_h3_audio_vae_fp32.safetensors', 605254808, '8e505d95dd1561d47abd43d4238fd40d9bb1ae9e147ed0a4cba778d76ae4db48'),
  model('loras/' + TELA_FAST_LORAS.fl2va, 1956193000, '2339acdf19bfe123f46b971ea35d367a84adb85de43627e1eceafa5a5b2b111e'),
] as const;
const pikaPath = 'loras/' + TELA_FAST_LORAS.ref2va;
const pika: Download = {
  path: pikaPath, bytes: 1956172176,
  sha256: 'e4d058fbd027377b925a0ee607b514ddd9037873fee3afa05d73b302e6f7f8e1',
  url: 'https://huggingface.co/' + pikaSource + '/comfy/' + pikaPath,
};
const telaArchiveName = 'tela-windows-x86_64.zip';
const telaArchive: Download = {
  path: telaArchiveName,
  url: TELA_RELEASE_ROOT + '/' + telaArchiveName,
  bytes: 625116711,
  sha256: '1311800bb30599fc33c626020c2c07e5d1cf1f9e74ef52665732d167adb976d1',
};
const upscaleArchiveName = 'realesrgan-ncnn-vulkan-20220424-windows.zip';
const upscaleArchive: Download = {
  path: upscaleArchiveName,
  url: 'https://github.com/xinntao/Real-ESRGAN/releases/download/v0.2.5.0/' + upscaleArchiveName,
  bytes: 45474481,
  sha256: 'abc02804e17982a3be33675e4d471e91ea374e65b70167abc09e31acb412802d',
};

export function localTelaDownloadSources(url: string, mirror: boolean): string[] {
  if (!mirror) return [url];
  const origin = new URL(url);
  if (origin.hostname === 'huggingface.co') return ['https://hf-mirror.com' + origin.pathname, url];
  if (origin.hostname === 'github.com') return ['https://ghfast.top/' + url, url];
  return [url];
}

async function fileSize(file: string): Promise<number | undefined> {
  const info = await stat(file).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return undefined;
    throw error;
  });
  if (info && !info.isFile()) throw new Error('安装目标不是文件：' + file);
  return info?.size;
}

async function checksum(file: string, signal: AbortSignal): Promise<string> {
  const hash = createHash('sha256');
  for await (const bytes of createReadStream(file, { signal })) hash.update(bytes);
  return hash.digest('hex');
}

export async function downloadLocalTelaFile(
  info: Download,
  directory: string,
  mirror: boolean,
  signal: AbortSignal,
  progress: (bytes: number) => void,
  fetcher = fetch,
): Promise<string> {
  const dest = join(directory, info.path);
  await mkdir(dirname(dest), { recursive: true });
  signal.throwIfAborted();
  const existing = await fileSize(dest);
  if (existing !== undefined) {
    if (existing !== info.bytes || await checksum(dest, signal) !== info.sha256)
      throw new Error('已有同名文件与官方校验值不符，请先移走该文件：' + dest);
    progress(info.bytes);
    return dest;
  }
  const part = dest + '.' + info.sha256.slice(0, 12) + '.partial';
  let lastError: unknown;
  const sources = localTelaDownloadSources(info.url, mirror);
  for (const url of [...sources, info.url]) {
    signal.throwIfAborted();
    try {
      let offset = await fileSize(part) ?? 0;
      if (offset > info.bytes) {
        await rm(part, { force: true });
        offset = 0;
      }
      if (offset < info.bytes) {
        const disk = await statfs(dirname(dest));
        if (disk.bavail * disk.bsize < info.bytes - offset)
          throw new Error('磁盘空间不足，无法安装 ' + info.path);
        const abort = new AbortController();
        const transferSignal = AbortSignal.any([signal, abort.signal]);
        const timeout = setTimeout(() => abort.abort(new Error('下载连接超时')), 45_000);
        try {
          const response = await fetcher(url, {
            headers: offset ? { Range: 'bytes=' + offset + '-' } : {},
            signal: transferSignal,
          });
          if (!response.body || (response.status !== 200 && response.status !== 206)) {
            await response.body?.cancel();
            throw new Error('下载响应 HTTP ' + response.status);
          }
          if (response.status === 206) {
            const range = response.headers.get('Content-Range');
            if (range !== 'bytes ' + offset + '-' + (info.bytes - 1) + '/' + info.bytes) {
              await response.body.cancel();
              throw new Error('服务器返回的续传范围与文件大小不一致');
            }
          } else if (offset) {
            const restartDisk = await statfs(dirname(dest));
            if (restartDisk.bavail * restartDisk.bsize + offset < info.bytes) {
              await response.body.cancel();
              throw new Error('镜像不支持续传，磁盘空间不足以重新下载');
            }
            offset = 0;
          }
          let written = offset;
          let lastProgress = 0;
          const count = new Transform({
            transform(chunk: Buffer, _encoding, callback) {
              timeout.refresh();
              written += chunk.length;
              if (written > info.bytes) return callback(new Error('下载文件超出预期大小'));
              if (Date.now() - lastProgress >= 350) {
                lastProgress = Date.now();
                progress(written);
              }
              callback(null, chunk);
            },
          });
          progress(offset);
          await pipeline(
            Readable.from(response.body), count,
            createWriteStream(part, { flags: offset ? 'a' : 'w', mode: 0o600 }),
            { signal: transferSignal },
          );
        } finally {
          clearTimeout(timeout);
        }
      }
      if (await fileSize(part) !== info.bytes) throw new Error('下载中断，已保留续传进度');
      if (await checksum(part, signal) !== info.sha256) {
        await rm(part, { force: true });
        throw new Error('文件 SHA-256 校验失败');
      }
      signal.throwIfAborted();
      await link(part, dest);
      await rm(part, { force: true });
      progress(info.bytes);
      return dest;
    } catch (error) {
      lastError = error;
      signal.throwIfAborted();
    }
  }
  const detail = lastError instanceof Error ? lastError.message : String(lastError);
  throw new Error('无法安装 ' + info.path + '。' + detail, { cause: lastError });
}

export function localTelaUpscalerPath(root: string): string {
  return join(root, 'tools', 'realesrgan-0.2.5.0', 'realesrgan-ncnn-vulkan.exe');
}

export function localTelaMedia(
  userDataPath: string, binary: string, name: 'ffmpeg' | 'ffprobe',
): string | null {
  const managed = name === 'ffmpeg' ? managedFfmpegBinaryPath : managedFfprobeBinaryPath;
  const local = isAbsolute(binary) ? join(dirname(binary), name + (process.platform === 'win32' ? '.exe' : '')) : '';
  return resolveMediaBinary(name, { customPath: local }).path ??
    resolveMediaBinary(name, { customPath: managed(userDataPath) }).path;
}

async function installWindowsArchive(
  archive: Download, root: string, destination: string, file: string, mirror: boolean,
  signal: AbortSignal, progress: (bytes: number) => void,
): Promise<string> {
  if (await fileSize(join(destination, file))) {
    progress(archive.bytes);
    return join(destination, file);
  }
  if (process.platform !== 'win32' || process.arch !== 'x64')
    throw new Error('当前自动安装包适用于 Windows x64。');
  const download = await downloadLocalTelaFile(archive, join(root, 'downloads'), mirror, signal, progress);
  const tools = dirname(destination);
  await mkdir(tools, { recursive: true });
  const unpacked = await mkdtemp(join(tools, '.unpack-tela-'));
  try {
    const tar = join(process.env['SystemRoot'] ?? 'C:\\Windows', 'System32', 'tar.exe');
    await run(tar, ['-xf', download, '-C', unpacked], { signal, windowsHide: true });
    if (!await fileSize(join(unpacked, file))) throw new Error('安装包缺少程序文件 ' + file);
    if (file === 'bin/tela.exe') {
      await run(join(unpacked, file), ['--version'], { cwd: join(unpacked, 'bin'), signal, windowsHide: true });
    }
    await rename(unpacked, destination);
    await rm(download, { force: true });
    return join(destination, file);
  } finally {
    await rm(unpacked, { recursive: true, force: true });
  }
}

export async function installLocalTela(
  root: string, config: TelaConfig, request: TelaLocalInstallRequest, signal: AbortSignal,
  progress: (name: string, bytes: number, total: number) => void,
): Promise<Partial<TelaConfig>> {
  const userDataPath = dirname(root);
  const models = isAbsolute(config.localModelsDir) ? config.localModelsDir : join(root, 'models');
  const { kind, useMirror } = request;
  if (kind === 'runtime') {
    const localBinaryPath = isAbsolute(config.localBinaryPath) &&
      await fileSize(config.localBinaryPath)
      ? config.localBinaryPath
      : await installWindowsArchive(
        telaArchive, root, join(root, 'tools', TELA_VERSION), 'bin/tela.exe', useMirror,
        signal, (bytes) => progress('Tela ' + TELA_VERSION, bytes, telaArchive.bytes),
      );
    if (!localTelaMedia(userDataPath, localBinaryPath, 'ffmpeg') ||
        !localTelaMedia(userDataPath, localBinaryPath, 'ffprobe')) {
      progress('FFmpeg / ffprobe', 0, 0);
      await installPortableFfmpeg({ userDataPath, signal, requireProbe: true });
      if (!localTelaMedia(userDataPath, localBinaryPath, 'ffprobe'))
        throw new Error('FFmpeg 已就绪，请安装同套版本的 ffprobe。');
    }
    return { localBinaryPath, localModelsDir: models };
  }
  if (kind === 'upscale') {
    await installWindowsArchive(
      upscaleArchive, root, dirname(localTelaUpscalerPath(root)), 'realesrgan-ncnn-vulkan.exe',
      useMirror, signal, (bytes) => progress('Real-ESRGAN', bytes, upscaleArchive.bytes),
    );
    return {};
  }
  const files: readonly Download[] = kind === 'pika' ? [pika] : int8Models;
  const total = files.reduce((sum, file) => sum + file.bytes, 0);
  let completed = 0;
  for (const file of files) {
    progress(file.path, completed, total);
    await downloadLocalTelaFile(file, models, useMirror, signal,
      (bytes) => progress(file.path, completed + bytes, total));
    completed += file.bytes;
  }
  return { localModelsDir: models };
}
