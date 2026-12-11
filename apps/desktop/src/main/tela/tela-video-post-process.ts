import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, stat, statfs, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { promisify } from 'node:util';
import type { TelaJobView, TelaVideoPostProcessRequest } from '@hairuibo/ipc-contracts';
import { MAX_TELA_OUTPUT_BYTES } from './tela-video-media';

const run = promisify(execFile);
const encoding = ['-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'fast', '-crf', '17', '-movflags', '+faststart'];

export interface TelaLocalVideoTools {
  readonly ffmpeg: string;
  readonly upscaler: string;
  readonly signal: AbortSignal;
}

export function faceZoomFilter(
  width: number, height: number, selection: Extract<TelaVideoPostProcessRequest, { effect: 'face-zoom' }>,
): string {
  const { x, y, zoom } = selection;
  const cropWidth = 2 * Math.floor(width / (2 * zoom));
  const cropHeight = 2 * Math.floor(height / (2 * zoom));
  const edge = (center: number, size: number, crop: number): number =>
    Math.min(size - crop, Math.max(0, 2 * Math.round((center * size - crop / 2) / 2)));
  const crop = [cropWidth, cropHeight, edge(x, width, cropWidth), edge(y, height, cropHeight)];
  return 'crop=' + crop.join(':') + ',scale=' + width + ':' + height + ':flags=lanczos,setsar=1';
}

export async function processTelaVideo(
  video: Uint8Array,
  source: Pick<TelaJobView, 'width' | 'height' | 'frames'>,
  request: TelaVideoPostProcessRequest,
  tools: TelaLocalVideoTools,
): Promise<{ bytes: Buffer; width: number; height: number }> {
  const { ffmpeg, upscaler, signal } = tools;
  const workspace = await mkdtemp(join(tmpdir(), 'hairuibo-tela-video-'));
  const input = join(workspace, 'input.mp4');
  const output = join(workspace, 'output.mp4');
  const options = { signal, windowsHide: true, maxBuffer: 2 * 1024 * 1024 };
  const ff = (args: string[]): Promise<unknown> =>
    run(ffmpeg, ['-nostdin', '-hide_banner', '-loglevel', 'error', ...args], options);
  let { width, height } = source;
  try {
    await writeFile(input, video, { signal });
    if (request.effect === 'face-zoom') {
      await ff(['-i', input, '-map', '0:v:0', '-map', '0:a:0?', '-c:a', 'copy',
        '-vf', faceZoomFilter(width, height, request), ...encoding, output]);
    } else {
      if (!await stat(upscaler).then((file) => file.isFile(), () => false)) {
        throw new Error('请先在「算力与云盘」安装 AI 超分组件。');
      }
      const free = await statfs(workspace);
      if (free.bavail * free.bsize < width * height * source.frames * 16) {
        throw new Error('系统临时目录磁盘空间不足，无法生成超分帧序列。');
      }
      const frames = join(workspace, 'frames');
      const enhanced = join(workspace, 'enhanced');
      const pattern = 'frame-%06d.png';
      await mkdir(frames);
      await mkdir(enhanced);
      await ff(['-i', input, '-map', '0:v:0', '-fps_mode', 'passthrough', join(frames, pattern)]);
      await run(upscaler, [
        '-i', frames, '-o', enhanced, '-n', 'realesrgan-x4plus', '-s', '4', '-f', 'png',
        '-m', join(dirname(upscaler), 'models'), '-t', '128', '-j', '1:1:1',
      ], { ...options, cwd: dirname(upscaler) });
      width *= 2;
      height *= 2;
      await ff(['-framerate', '24', '-i', join(enhanced, pattern), '-i', input, '-map', '0:v:0',
        '-map', '1:a:0?', '-c:a', 'copy', '-vf', 'scale=' + width + ':' + height + ':flags=lanczos,setsar=1',
        ...encoding, output]);
    }
    if ((await stat(output)).size > MAX_TELA_OUTPUT_BYTES) {
      throw new Error('后处理成片超出 256 MiB 入库上限。');
    }
    const bytes = await readFile(output, { signal });
    return { bytes, width, height };
  } catch (error) {
    signal.throwIfAborted();
    const operation = error as { stderr?: string };
    if (operation.stderr) {
      throw new Error('视频后处理失败：' + operation.stderr.trim().slice(-700), { cause: error });
    }
    throw error;
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
}
