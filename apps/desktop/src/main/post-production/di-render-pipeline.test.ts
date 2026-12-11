import { EventEmitter } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { describe, expect, it } from 'vitest';
import { AssetRepository } from '@hairuibo/asset-core';
import {
  AssemblyCutRepository,
  DATABASE_SCOPES,
  DailiesTakeRepository,
  MigrationRunner,
  getMigrationsForScope,
} from '@hairuibo/database';
import {
  PortfolioCoverageService,
  PortfolioStructureSync,
  WorkLinkService,
} from '@hairuibo/portfolio-production';
import { ProjectRepository } from '@hairuibo/project-core';
import { StoryService } from '@hairuibo/story-engine';
import {
  buildCoverageAutoRoughCutClips,
  buildDiFilterGraph,
  escapeFfmpegFilterPath,
  previewConcatSceneVideos,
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
  it('[FIX-7b] escapes Windows drive colons, single quotes, and filtergraph delimiters in FFmpeg lut3d filter paths', () => {
    const escaped = escapeFfmpegFilterPath("C:\\Program Files\\Director's Cut\\cinema.cube");
    expect(escaped).toBe("C\\:/Program Files/Director'\\''s Cut/cinema.cube");
    expect(escapeFfmpegFilterPath('/luts/a,b;c[0].cube')).toBe('/luts/a\\,b\\;c\\[0\\].cube');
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
    expect(plan.filterComplex).toContain('loudnorm=I=-14.0:TP=-1.5:LRA=11,aresample=48000[a_out]');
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
      '[a_0][a_1]amix=inputs=2:duration=longest:dropout_transition=0:normalize=0,loudnorm=I=-16.0:TP=-1.5:LRA=11,aresample=48000[a_out]',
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
  it('trims J-Cut audio inMs when negative lead crosses timeline 0 and clamps extreme targetLufs', () => {
    const plan = buildDiFilterGraph({
      width: 1920,
      height: 1080,
      fps: 24,
      diPreset: { targetLufs: 999 },
      lutAbsPath: null,
      v1Clips: [
        makeFakeClip('c1', 'V1', '/tmp/v1.mp4', {
          timelineStartMs: 300,
          sourceInMs: 1000,
          sourceOutMs: 4000,
          audioUnlinked: true,
          audioInMs: 200, // jCutLeadMs = -800 -> timelineStartMs + jCutLeadMs = -500 -> clippedLeadMs = 500 -> effectiveInMs = 700
          audioOutMs: 4000,
          hasAudio: true,
          hasAudioStream: true,
        }),
      ],
      v2Clips: [],
      audioClips: [],
      outputMp4Path: '/tmp/jcut.mp4',
    });
    expect(plan.filterComplex).toContain('atrim=start=0.700:end=4.000');
    expect(plan.filterComplex).not.toContain('adelay=');
    expect(plan.filterComplex).toContain('loudnorm=I=-8.0:TP=-1.5:LRA=11');
  });
  it('queries previewConcatSceneVideos against real migrated SQLite schema in Act -> Sequence -> Scene order', () => {
    const root = mkdtempSync(join(tmpdir(), 'di-preview-concat-'));
    const db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    try {
      expect(
        new MigrationRunner().run(db, getMigrationsForScope(DATABASE_SCOPES.PROJECT)).errors,
      ).toEqual([]);
      const project = new ProjectRepository(db).create({
        name: 'Concat SQL Test',
        type: 'MOVIE',
        storagePath: root,
      });
      const movie = new WorkLinkService(db).createWithCategory(project.id, '雾港', 'MOVIE');
      const stories = new StoryService(db);
      const act2 = stories.createAct({ projectId: project.id, storyId: movie.storyId, title: '第二幕', sortOrder: 1 });
      const act1 = stories.createAct({ projectId: project.id, storyId: movie.storyId, title: '第一幕', sortOrder: 0 });
      const seq1b = stories.createSequence({ projectId: project.id, actId: act1.id, title: '序B', sortOrder: 1 });
      const seq1a = stories.createSequence({ projectId: project.id, actId: act1.id, title: '序A', sortOrder: 0 });
      const seq2a = stories.createSequence({ projectId: project.id, actId: act2.id, title: '序2A', sortOrder: 0 });
      const sc2 = stories.createScene({ projectId: project.id, sequenceId: seq1b.id, title: '场2', sortOrder: 0 });
      const sc1 = stories.createScene({ projectId: project.id, sequenceId: seq1a.id, title: '场1', sortOrder: 0 });
      const sc3 = stories.createScene({ projectId: project.id, sequenceId: seq2a.id, title: '场3', sortOrder: 0 });
      const assets = new AssetRepository(db);
      const assetOld = assets.create({
        projectId: project.id,
        type: 'VIDEO',
        name: 'sc1_take1.mp4',
        mimeType: 'video/mp4',
        storagePath: 'assets/composed/sc1_take1.mp4',
        sizeBytes: 1024,
        hashSha256: 'a'.repeat(64),
        durationMs: 4000,
      });
      const assetCircled = assets.create({
        projectId: project.id,
        type: 'VIDEO',
        name: 'sc1_take2.mp4',
        mimeType: 'video/mp4',
        storagePath: 'assets/composed/sc1_take2.mp4',
        sizeBytes: 2048,
        hashSha256: 'b'.repeat(64),
        durationMs: 6500,
      });
      const assetArchived = assets.create({
        projectId: project.id,
        type: 'VIDEO',
        name: 'sc2_archived.mp4',
        mimeType: 'video/mp4',
        storagePath: 'assets/composed/sc2_archived.mp4',
        sizeBytes: 1024,
        hashSha256: 'c'.repeat(64),
        durationMs: 5000,
      });
      const dailies = new DailiesTakeRepository(db);
      dailies.create({
        projectId: project.id,
        workId: movie.storyId,
        divisionId: sc1.id,
        scope: 'SCENE',
        assetId: assetOld.id,
        label: 'Take 1',
        sourceKind: 'COMPOSED',
        durationMs: 4000,
      });
      const take2 = dailies.create({
        projectId: project.id,
        workId: movie.storyId,
        divisionId: sc1.id,
        scope: 'SCENE',
        assetId: assetCircled.id,
        label: 'Take 2',
        sourceKind: 'COMPOSED',
        durationMs: 6500,
      });
      dailies.setCircleTake(project.id, take2.id);
      const archivedTake = dailies.create({
        projectId: project.id,
        workId: movie.storyId,
        divisionId: sc2.id,
        scope: 'SCENE',
        assetId: assetArchived.id,
        label: 'Archived Take',
        sourceKind: 'COMPOSED',
        durationMs: 5000,
      });
      dailies.archive(project.id, archivedTake.id);
      const preview = previewConcatSceneVideos(db, project.id, movie.storyId);
      expect(preview.totalScenes).toBe(3);
      expect(preview.readyScenes).toBe(1);
      expect(preview.totalDurationMs).toBe(6500);
      expect(preview.scenes.map((s) => ({ id: s.sceneId, order: s.orderIndex, ready: s.ready, assetId: s.assetId }))).toEqual([
        { id: sc1.id, order: 0, ready: true, assetId: assetCircled.id },
        { id: sc2.id, order: 1, ready: false, assetId: null },
        { id: sc3.id, order: 2, ready: false, assetId: null },
      ]);
      expect(preview.missingSceneIds).toEqual([sc2.id, sc3.id]);
    } finally {
      db.close();
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('builds 42s auto L/J-Cut rough cut from 3 COVERAGE Beats x 9 Setups (106s raw footage) without concatenating duplicate beats', () => {
    const root = mkdtempSync(join(tmpdir(), 'di-coverage-roughcut-'));
    const db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    try {
      expect(
        new MigrationRunner().run(db, getMigrationsForScope(DATABASE_SCOPES.PROJECT)).errors,
      ).toEqual([]);
      const project = new ProjectRepository(db).create({
        name: 'Coverage Rough Cut Test',
        type: 'MOVIE',
        storagePath: root,
      });
      const movie = new WorkLinkService(db).createWithCategory(project.id, '长夜无眠', 'MOVIE');
      const stories = new StoryService(db);
      const act = stories.createAct({ projectId: project.id, storyId: movie.storyId, title: '第一幕' });
      const seq = stories.createSequence({ projectId: project.id, actId: act.id, title: 'S1' });
      const scene = stories.createScene({ projectId: project.id, sequenceId: seq.id, title: '第1场 密室' });
      const b1 = stories.createBeat({ projectId: project.id, sceneId: scene.id, beatType: 'DIALOGUE', content: '节拍1' });
      const b2 = stories.createBeat({ projectId: project.id, sceneId: scene.id, beatType: 'DIALOGUE', content: '节拍2' });
      const b3 = stories.createBeat({ projectId: project.id, sceneId: scene.id, beatType: 'ACTION', content: '节拍3' });

      const synced = new PortfolioStructureSync(db).reconcile(project.id);
      expect(synced).not.toBeNull();
      const coverage = new PortfolioCoverageService(db);
      const applied = coverage.applyCoverageSheet(project.id, synced!.revision, movie.storyId, scene.id, {
        beats: [
          {
            sourceBeatId: b1.id,
            durationSeconds: 14,
            setups: [
              { label: 'B1 A机全景', coverageRole: 'MASTER', cameraSlot: 'A机', coverageStartOffsetSec: 0, coverageDurationSec: 14 },
              { label: 'B1 B机过肩', coverageRole: 'OTS', cameraSlot: 'B机', coverageStartOffsetSec: 2, coverageDurationSec: 10 },
              { label: 'B1 C机特写', coverageRole: 'CU', cameraSlot: 'C机', coverageStartOffsetSec: 2, coverageDurationSec: 12 },
            ],
          },
          {
            sourceBeatId: b2.id,
            durationSeconds: 14,
            setups: [
              { label: 'B2 A机全景', coverageRole: 'MASTER', cameraSlot: 'A机', coverageStartOffsetSec: 0, coverageDurationSec: 14 },
              { label: 'B2 B机过肩', coverageRole: 'OTS', cameraSlot: 'B机', coverageStartOffsetSec: 2, coverageDurationSec: 10 },
              { label: 'B2 C机道具插镜', coverageRole: 'INSERT', cameraSlot: 'C机', coverageStartOffsetSec: 2, coverageDurationSec: 10 },
            ],
          },
          {
            sourceBeatId: b3.id,
            durationSeconds: 14,
            setups: [
              { label: 'B3 A机全景', coverageRole: 'MASTER', cameraSlot: 'A机', coverageStartOffsetSec: 0, coverageDurationSec: 14 },
              { label: 'B3 B机过肩', coverageRole: 'OTS', cameraSlot: 'B机', coverageStartOffsetSec: 2, coverageDurationSec: 10 },
              { label: 'B3 C机特写', coverageRole: 'CU', cameraSlot: 'C机', coverageStartOffsetSec: 2, coverageDurationSec: 12 },
            ],
          },
        ],
      });

      const segs = applied.state.segments
        .filter((s) => s.actOrEpisodeId === scene.id && s.state === 'ACTIVE')
        .slice()
        .sort((a, b) => a.order - b.order);
      expect(segs).toHaveLength(3);

      const assets = new AssetRepository(db);
      const dailies = new DailiesTakeRepository(db);
      const activeShots = applied.state.shots.filter(
        (sh) => sh.state === 'ACTIVE' && segs.some((s) => s.id === sh.segmentId),
      );
      expect(activeShots).toHaveLength(9);

      activeShots.forEach((sh, idx) => {
        const asset = assets.create({
          projectId: project.id,
          type: 'VIDEO',
          name: `setup_${idx}.mp4`,
          mimeType: 'video/mp4',
          storagePath: `assets/setup_${idx}.mp4`,
          sizeBytes: 512,
          hashSha256: idx.toString(16).padStart(64, 'a'),
          durationMs: Math.round((sh.coverageDurationSec ?? 14) * 1000),
        });
        const take = dailies.create({
          projectId: project.id,
          workId: movie.storyId,
          divisionId: scene.id,
          segmentId: sh.segmentId,
          shotId: sh.shotId,
          scope: 'SETUP',
          assetId: asset.id,
          label: `${sh.label} T1`,
          sourceKind: 'GENERATED',
          durationMs: Math.round((sh.coverageDurationSec ?? 14) * 1000),
        });
        dailies.setCircleTake(project.id, take.id);
      });

      const roughCut = buildCoverageAutoRoughCutClips(db, project.id, movie.storyId, scene.id);
      expect(roughCut.isCoverage).toBe(true);
      expect(roughCut.beatCount).toBe(3);
      expect(roughCut.editDurationMs).toBe(42000);

      const v1Clips = roughCut.clipInputs.filter((c) => c.trackId === 'V1');
      const a1Clips = roughCut.clipInputs.filter((c) => c.trackId === 'A1');
      const totalV1Duration = v1Clips.reduce((s, c) => s + (c.sourceOutMs - c.sourceInMs), 0);
      expect(totalV1Duration).toBe(42000);
      expect(v1Clips.every((c) => c.sourceOutMs - c.sourceInMs >= 1800)).toBe(true);
      expect(v1Clips.some((c) => (c.label ?? '').includes('B2 C机道具插镜'))).toBe(true);
      expect(v1Clips.some((c) => (c.label ?? '').includes('B2 B机过肩'))).toBe(false);

      expect(a1Clips).toHaveLength(3);
      expect(a1Clips[0]!.timelineStartMs).toBe(0);
      expect(a1Clips[1]!.timelineStartMs).toBe(14000);
      expect(a1Clips[2]!.timelineStartMs).toBe(28000);
      const firstMaster = a1Clips[0]!.assetId;
      const lastFirstBeat = v1Clips.filter((clip) => clip.segmentId === segs[0]!.id).at(-1)!;
      const secondBeat = segs[1]!.id;
      const compact = buildCoverageAutoRoughCutClips(db, project.id, movie.storyId, scene.id, {
        durationOf: (id) => id === firstMaster ? 10125 : id === lastFirstBeat.assetId ? 12400 : null,
      });
      expect(compact.editDurationMs).toBe(38125);
      expect(compact.clipInputs.find((clip) => clip.trackId === 'A1' && clip.segmentId === secondBeat))
        .toMatchObject({ timelineStartMs: 10125, sourceInMs: 0 });
      expect(compact.clipInputs.find((clip) => clip.trackId === 'V1' && clip.segmentId === secondBeat))
        .toMatchObject({ timelineStartMs: 10305, sourceInMs: 180 });
      const video = compact.clipInputs.filter((clip) => clip.trackId === 'V1');
      for (const [index, clip] of video.slice(1).entries()) {
        const previous = video[index]!;
        expect(clip.timelineStartMs).toBe(previous.timelineStartMs + previous.sourceOutMs - previous.sourceInMs);
      }

      // Existing voice-first A1 assembly cut must be reused read-only without modification
      const voiceAsset = assets.create({
        projectId: project.id,
        type: 'AUDIO',
        name: 'voice_line.wav',
        mimeType: 'audio/wav',
        storagePath: 'assets/voice_line.wav',
        sizeBytes: 256,
        hashSha256: 'f'.repeat(64),
        durationMs: 3200,
      });
      const cutRepo = new AssemblyCutRepository(db);
      const voiceCut = cutRepo.createCut({
        projectId: project.id,
        workId: movie.storyId,
        divisionId: scene.id,
        platform: 'MOVIE',
        name: '声音先行粗剪',
      });
      cutRepo.replaceClips(project.id, voiceCut.id, [
        {
          trackId: 'A1',
          clipOrder: 0,
          assetId: voiceAsset.id,
          divisionId: scene.id,
          label: '对白干声1',
          timelineStartMs: 2500,
          sourceInMs: 0,
          sourceOutMs: 3200,
          hasAudio: true,
        },
      ]);

      const withVoiceFirst = buildCoverageAutoRoughCutClips(db, project.id, movie.storyId, scene.id);
      const reusedA1 = withVoiceFirst.clipInputs.filter((c) => c.trackId === 'A1');
      expect(reusedA1).toHaveLength(1);
      expect(reusedA1[0]!.assetId).toBe(voiceAsset.id);
      expect(reusedA1[0]!.timelineStartMs).toBe(2500);
      expect(cutRepo.getCutWithClips(project.id, voiceCut.id)!.clips[0]!.timelineStartMs).toBe(2500);
    } finally {
      db.close();
      rmSync(root, { recursive: true, force: true });
    }
  });
});
