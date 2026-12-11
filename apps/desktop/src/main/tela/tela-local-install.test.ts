import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { downloadLocalTelaFile } from './tela-local-install';
import { faceZoomFilter } from './tela-video-post-process';

it('resumes an interrupted mirror download on the origin and preserves verified files', async () => {
  const root = await mkdtemp(join(tmpdir(), 'tela-local-install-test-'));
  try {
    const content = 'official weights';
    const info = {
      path: 'model.safetensors',
      url: 'https://huggingface.co/source/resolve/pinned/model.safetensors',
      bytes: content.length,
      sha256: createHash('sha256').update(content).digest('hex'),
    };
    const partial = join(root, info.path + '.' + info.sha256.slice(0, 12) + '.partial');
    await writeFile(partial, content.slice(0, 5));
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('bad mirror', { status: 503 }))
      .mockResolvedValueOnce(new Response(content.slice(5), {
        status: 206, headers: { 'Content-Range': 'bytes 5-15/16' },
      }));
    const signal = new AbortController().signal;
    const progress = vi.fn();
    const installed = await downloadLocalTelaFile(info, root, true, signal, progress, fetcher);
    expect(await readFile(installed, 'utf8')).toBe(content);
    expect(fetcher.mock.calls.map(([url, init]) => [url, init?.headers])).toEqual([
      [info.url.replace('huggingface.co', 'hf-mirror.com'), { Range: 'bytes=5-' }],
      [info.url, { Range: 'bytes=5-' }],
    ]);
    await expect(downloadLocalTelaFile(info, root, true, signal, progress, fetcher)).resolves.toBe(installed);
    expect(fetcher).toHaveBeenCalledTimes(2);
    await writeFile(installed, 'different model!');
    await expect(downloadLocalTelaFile(info, root, false, signal, progress, fetcher)).rejects.toThrow('同名文件');
    expect(await readFile(installed, 'utf8')).toBe('different model!');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('clamps the face selection to the video edges and retains its output dimensions', () => {
  expect(faceZoomFilter(864, 480, {
    projectId: 'project', jobId: 'clip', effect: 'face-zoom', zoom: 2, x: 1, y: 0,
  })).toBe('crop=432:240:432:0,scale=864:480:flags=lanczos,setsar=1');
});
