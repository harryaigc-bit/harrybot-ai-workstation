import { EventEmitter } from 'node:events';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  buildDiFilterGraph,
  escapeFfmpegFilterPath,
  type ResolvedRenderClip,
} from './di-render-pipeline';
import {
  parseFfmpegProgressChunk,
  resolveFfmpegRuntime,
  runFfmpegWithProgress,
} from './ffmpeg-runtime';
import { listBuiltinLuts, resolveLutFilePath } from './lut-catalog';
function makeFakeClip(
  id: string,
  trackId: 'V1' | 'V2' | 'A1' | 'A2',
  absPath: string,
  opts: Partial<ResolvedRenderClip['clip']> & { hasAudioStream?: boolean } = {},
): ResolvedRenderClip {
  return {
    absPath,
    hasAudioStream: opts.hasAudioStream ?? false,
    clip: {
      id,
      projectId: 'proj-1',
      cutId: 'cut-1',
      trackId,
      clipOrder: opts.clipOrder ?? 0,
      sourceTakeId: null,
      assetId: `asset-${id}`,
      assetVersionId: null,
      divisionId: 'sc-1',
      segmentId: 'seg-1',
      shotId: null,
      label: id,
      timelineStartMs: opts.timelineStartMs ?? 0,
      sourceInMs: opts.sourceInMs ?? 0,
      sourceOutMs: opts.sourceOutMs ?? 4000,
      audioInMs: opts.audioInMs ?? null,
      audioOutMs: opts.audioOutMs ?? null,
      audioUnlinked: opts.audioUnlinked ?? false,
      muted: opts.muted ?? false,
      volumeDb: opts.volumeDb ?? 0,
      fadeInMs: opts.fadeInMs ?? 0,
      fadeOutMs: opts.fadeOutMs ?? 0,
      transitionIn: opts.transitionIn ?? 'cut',
      transitionMs: opts.transitionMs ?? 0,
      hasAudio: opts.hasAudio ?? false,
      metadata: {},
      createdAt: '2026-12-06T00:00:00.000Z',
      updatedAt: '2026-12-06T00:00:00.000Z',
    },
  };
}
describe('M20 FFmpeg Runtime, Built-in LUTs & DI Render Pipeline', () => {
  it('ships 4 valid 17x17x17 Adobe .cube LUT files with 4913 RGB entries', () => {
    const luts = listBuiltinLuts();
    expect(luts).toHaveLength(4);
    for (const lut of luts) {
      expect(existsSync(lut.absPath)).toBe(true);
      const rawLines = readFileSync(lut.absPath, 'utf8')
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => l.length > 0 && !l.startsWith('#'));
      expect(rawLines).toContain('LUT_3D_SIZE 17');
      const dataRows = rawLines.filter((l) => /^\d+\.\d+\s+\d+\.\d+\s+\d+\.\d+$/.test(l));
      expect(dataRows).toHaveLength(17 * 17 * 17);
    }
    const resolved = resolveLutFilePath('cinema-teal-orange');
    expect(resolved).toContain('cinema-teal-orange.cube');
  });
  it('[FIX-7b] escapes Windows drive colons and single quotes in FFmpeg lut3d filter paths', () => {
    const escaped = escapeFfmpegFilterPath("C:\\Program Files\\Director's Cut\\cinema.cube");
    expect(escaped).toBe("C\\:/Program Files/Director'\\''s Cut/cinema.cube");
  });
  it('[FIX-8][FIX-5] injects anullsrc on silent V1, normalizes multi-fps timebase, and preserves 21:9 native canvas', () => {
    const plan = buildDiFilterGraph({
      width: 1920,
      height: 822,
      fps: 24,
      diPreset: { lutPresetId: 'cinema-teal-orange', letterboxTo16x9: false },
      lutAbsPath: 'C:\\Luts\\cinema.cube',
      v1Clips: [
        makeFakeClip('c1', 'V1', 'C:\\Proj\\seg1.mp4', { timelineStartMs: 0, sourceOutMs: 3000 }),
        makeFakeClip('c2', 'V1', 'C:\\Proj\\seg2.mp4', {
          clipOrder: 1,
          timelineStartMs: 3000,
          sourceOutMs: 4000,
        }),
      ],
      v2Clips: [],
      audioClips: [],
      outputMp4Path: 'C:\\Out\\cut.mp4',
    });
    expect(plan.activeAudioStreamCount).toBe(0);
    expect(plan.filterComplex).toContain('settb=AVTB,setpts=PTS-STARTPTS');
    expect(plan.filterComplex).toContain('concat=n=2:v=1:a=0');
    expect(plan.filterComplex).toContain("lut3d=file='C\\:/Luts/cinema.cube'");
    expect(plan.filterComplex).toContain('anullsrc=channel_layout=stereo:sample_rate=48000');
    expect(plan.filterComplex).not.toContain('amix=inputs=0');
    expect(plan.filterComplex).not.toContain('pad=1920:1080');
  });
  it('[FIX-8] upsamples single Kokoro 24kHz mono A1 clip to 48kHz stereo + loudnorm + aresample', () => {
    const plan = buildDiFilterGraph({
      width: 1920,
      height: 822,
      fps: 24,
      diPreset: { targetLufs: -14, letterboxTo16x9: true },
      lutAbsPath: null,
      v1Clips: [makeFakeClip('c1', 'V1', '/tmp/v1.mp4', { sourceOutMs: 5000 })],
      v2Clips: [
        makeFakeClip('c2', 'V2', '/tmp/cutaway.mp4', {
          timelineStartMs: 1200,
          sourceOutMs: 1500,
          muted: true,
        }),
      ],
      audioClips: [
        makeFakeClip('a1', 'A1', '/tmp/kokoro.wav', {
          hasAudio: true,
          hasAudioStream: true,
          timelineStartMs: 250,
          sourceOutMs: 2200,
          fadeInMs: 50,
        }),
      ],
      outputMp4Path: '/tmp/out.mp4',
    });
    expect(plan.activeAudioStreamCount).toBe(1);
    expect(plan.filterComplex).toContain('aformat=sample_rates=48000:channel_layouts=stereo');
    expect(plan.filterComplex).toContain('adelay=250|250');
    expect(plan.filterComplex).toContain('loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000[a_out]');
    expect(plan.filterComplex).toContain('overlay=x=0:y=0');
    expect(plan.filterComplex).toContain('pad=1920:1080:0:(oh-ih)/2:black');
  });
  it('[FIX-8] mixes N >= 2 audio tracks via amix(normalize=0) + loudnorm + aresample=48000', () => {
    const plan = buildDiFilterGraph({
      width: 1920,
      height: 1080,
      fps: 24,
      diPreset: { targetLufs: -16 },
      lutAbsPath: null,
      v1Clips: [
        makeFakeClip('c1', 'V1', '/tmp/v1.mp4', {
          sourceOutMs: 4000,
          hasAudio: true,
          hasAudioStream: true,
        }),
      ],
      v2Clips: [],
      audioClips: [
        makeFakeClip('a1', 'A1', '/tmp/dialogue.wav', {
          hasAudio: true,
          hasAudioStream: true,
          timelineStartMs: 500,
          sourceOutMs: 2500,
        }),
      ],
      outputMp4Path: '/tmp/mixed.mp4',
    });
    expect(plan.activeAudioStreamCount).toBe(2);
    expect(plan.filterComplex).toContain(
      '[a_0][a_1]amix=inputs=2:duration=longest:dropout_transition=0:normalize=0,loudnorm=I=-16:TP=-1.5:LRA=11,aresample=48000[a_out]',
    );
  });
  it('[FIX-7a] resolves userData managed ffmpeg binary and supports progress parsing + AbortController cancellation', async () => {
    const winBin = join('C:\\UserData', 'tools', 'ffmpeg', 'bin', 'ffmpeg.exe');
    expect(
      resolveFfmpegRuntime({
        platform: 'win32',
        userDataPath: 'C:\\UserData',
        existsAndExecutable: (p) => p === winBin,
      }),
    ).toEqual({ found: true, path: winBin, source: 'bundled' });
    const progress = parseFfmpegProgressChunk('out_time_us=2500000\nspeed=2.0x\nprogress=continue\n', 5000);
    expect(progress?.pct).toBe(50);
    expect(progress?.speed).toBe('2.0x');
    const controller = new EventEmitter() as unknown as {
      stdout: EventEmitter;
      stderr: EventEmitter;
      kill: (sig?: string) => boolean;
      on: (ev: string, fn: (...a: unknown[]) => void) => void;
    };
    controller.stdout = new EventEmitter();
    controller.stderr = new EventEmitter();
    let killed = false;
    controller.kill = () => {
      killed = true;
      return true;
    };
    const abort = new AbortController();
    const runPromise = runFfmpegWithProgress({
      binPath: 'ffmpeg',
      args: ['-version'],
      totalDurationMs: 4000,
      signal: abort.signal,
      spawnFn: () => controller as never,
    });
    abort.abort();
    await expect(runPromise).rejects.toThrow(/取消/);
    expect(killed).toBe(true);
  });
  it('waits for delayed child close before settling a composed render cancellation', async () => {
    const child = Object.assign(new EventEmitter(), {
      stdout: new EventEmitter(), stderr: new EventEmitter(), kill: () => true,
    });
    const abort = new AbortController();
    let settled = false;
    const pending = runFfmpegWithProgress({ binPath: 'ffmpeg', args: [], totalDurationMs: 1000,
      signal: abort.signal, waitForExitOnAbort: true, spawnFn: () => child as never })
      .then(() => { settled = true; return false; }, () => { settled = true; return true; });
    abort.abort();
    await new Promise((resolve) => setImmediate(resolve));
    const settledBeforeClose = settled;
    child.emit('close', 0);
    expect(await pending).toBe(true);
    expect(settledBeforeClose).toBe(false);
  });
  it('mutes V1 audio and applies sidechaincompress BGM ducking when configured', () => {
    const plan = buildDiFilterGraph({
      width: 1920,
      height: 1080,
      fps: 24,
      diPreset: { targetLufs: -16, muteSourceVideoAudio: true, bgmDucking: true },
      lutAbsPath: null,
      v1Clips: [
        makeFakeClip('c1', 'V1', '/tmp/v1.mp4', {
          sourceOutMs: 5000,
          hasAudio: true,
          hasAudioStream: true,
        }),
      ],
      v2Clips: [],
      audioClips: [
        makeFakeClip('a1', 'A1', '/tmp/voice.wav', {
          hasAudio: true,
          hasAudioStream: true,
          timelineStartMs: 200,
          sourceOutMs: 2200,
        }),
        makeFakeClip('a2', 'A2', '/tmp/bgm.mp3', {
          hasAudio: true,
          hasAudioStream: true,
          timelineStartMs: 0,
          sourceOutMs: 5000,
        }),
      ],
      outputMp4Path: '/tmp/ducked.mp4',
    });
    expect(plan.activeAudioStreamCount).toBe(2);
    expect(plan.filterComplex).toContain('asplit=2[a1_main][a1_sc]');
    expect(plan.filterComplex).toContain('sidechaincompress=');
    expect(plan.filterComplex).toContain('[a1_main][a2_ducked]amix=');
  });
});
