import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AssetRepository } from '@hairuibo/asset-core';
import {
  DATABASE_SCOPES,
  DailiesTakeRepository,
  MigrationRunner,
  SceneDpLockRepository,
  getMigrationsForScope,
} from '@hairuibo/database';
import { PortfolioCoverageService, PortfolioStructureSync, WorkLinkService } from '@hairuibo/portfolio-production';
import { ProjectManifestService, ProjectRepository } from '@hairuibo/project-core';
import { StoryService } from '@hairuibo/story-engine';
import { resolveMediaBinary } from './binary-probe';
import { parseMp4ContainerMetadata } from './media-probe';
import { previewNleExport, runNleExport } from './nle-export-service';

function makeBox(type: string, payload: Buffer): Buffer {
  const header = Buffer.alloc(8);
  header.writeUInt32BE(8 + payload.length, 0);
  header.write(type, 4, 4, 'latin1');
  return Buffer.concat([header, payload]);
}

function buildMinimalMp4Buffer(opts: {
  durationSec: number;
  timescale: number;
  width: number;
  height: number;
  fps: number;
  withAudio: boolean;
}): Buffer {
  const mvhdPayload = Buffer.alloc(24);
  mvhdPayload.writeUInt32BE(opts.timescale, 12);
  mvhdPayload.writeUInt32BE(Math.round(opts.durationSec * opts.timescale), 16);

  const tkhdPayload = Buffer.alloc(84);
  tkhdPayload.writeUInt32BE(opts.width << 16, 76);
  tkhdPayload.writeUInt32BE(opts.height << 16, 80);

  const mdhdPayload = Buffer.alloc(24);
  mdhdPayload.writeUInt32BE(opts.timescale, 12);
  mdhdPayload.writeUInt32BE(Math.round(opts.durationSec * opts.timescale), 16);

  const hdlrVideo = Buffer.alloc(16);
  hdlrVideo.write('vide', 8, 4, 'latin1');

  const sttsPayload = Buffer.alloc(16);
  sttsPayload.writeUInt32BE(1, 4); // entry_count = 1
  sttsPayload.writeUInt32BE(Math.round(opts.durationSec * opts.fps), 8); // sample_count
  sttsPayload.writeUInt32BE(Math.round(opts.timescale / opts.fps), 12); // sample_delta

  const stbl = makeBox('stbl', makeBox('stts', sttsPayload));
  const minf = makeBox('minf', stbl);
  const mdiaVideo = makeBox(
    'mdia',
    Buffer.concat([makeBox('mdhd', mdhdPayload), makeBox('hdlr', hdlrVideo), minf]),
  );
  const trakVideo = makeBox('trak', Buffer.concat([makeBox('tkhd', tkhdPayload), mdiaVideo]));

  const tracks = [makeBox('mvhd', mvhdPayload), trakVideo];
  if (opts.withAudio) {
    const mdhdAudio = Buffer.alloc(24);
    mdhdAudio.writeUInt32BE(48000, 12);
    mdhdAudio.writeUInt32BE(Math.round(opts.durationSec * 48000), 16);
    const hdlrAudio = Buffer.alloc(16);
    hdlrAudio.write('soun', 8, 4, 'latin1');
    const mdiaAudio = makeBox(
      'mdia',
      Buffer.concat([makeBox('mdhd', mdhdAudio), makeBox('hdlr', hdlrAudio)]),
    );
    tracks.push(makeBox('trak', mdiaAudio));
  }

  return Buffer.concat([makeBox('ftyp', Buffer.alloc(8)), makeBox('moov', Buffer.concat(tracks))]);
}

describe('M19 Post-Production Services: Binary Probe, Media Probe & NLE Export', () => {
  const baseDir = resolve('../../.tmp/m19-nle-export-tests');
  let root: string;
  let exportParent: string;
  let db: Database.Database;
  let projectId: string;

  beforeEach(() => {
    mkdirSync(baseDir, { recursive: true });
    root = mkdtempSync(join(baseDir, 'proj-'));
    exportParent = mkdtempSync(join(baseDir, 'out-'));
    db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    expect(
      new MigrationRunner().run(db, getMigrationsForScope(DATABASE_SCOPES.PROJECT)).errors,
    ).toEqual([]);

    const project = new ProjectRepository(db).create({
      name: 'M19 NLE Export Test',
      type: 'MOVIE',
      storagePath: root,
    });
    projectId = project.id;
    const manifests = new ProjectManifestService();
    manifests.writeManifest(root, manifests.createManifestFromProject(project));
  });

  afterEach(() => {
    db.close();
    rmSync(root, { recursive: true, force: true });
    rmSync(exportParent, { recursive: true, force: true });
  });

  it('[FIX-7a] probes cross-platform ffmpeg/ffprobe binaries with platform-appropriate suffix', () => {
    const winResult = resolveMediaBinary('ffprobe', {
      platform: 'win32',
      env: { PATH: 'C:\\Tools\\ffmpeg\\bin' },
      existsAndExecutable: (p) => p === join('C:\\Tools\\ffmpeg\\bin', 'ffprobe.exe'),
    });
    expect(winResult).toEqual({
      found: true,
      path: join('C:\\Tools\\ffmpeg\\bin', 'ffprobe.exe'),
      source: 'path',
    });

    const macResult = resolveMediaBinary('ffprobe', {
      platform: 'darwin',
      resourcesPath: '/Applications/Harrybot.app/Contents/Resources',
      existsAndExecutable: (p) =>
        p === join('/Applications/Harrybot.app/Contents/Resources', 'bin', 'ffprobe'),
    });
    expect(macResult).toEqual({
      found: true,
      path: join('/Applications/Harrybot.app/Contents/Resources', 'bin', 'ffprobe'),
      source: 'bundled',
    });
  });

  it('parses MP4 container header fallback (dimensions, duration, fps, audio track) without ffprobe', () => {
    const mp4 = buildMinimalMp4Buffer({
      durationSec: 4,
      timescale: 24000,
      width: 2048,
      height: 858,
      fps: 24,
      withAudio: true,
    });
    const parsed = parseMp4ContainerMetadata(mp4);
    expect(parsed).toEqual({
      durationMs: 4000,
      fps: 24,
      width: 2048,
      height: 858,
      hasAudio: true,
      audioChannels: 2,
      audioSampleRate: 48000,
      probeSource: 'mp4-header',
    });
  });

  it('[FIX-7c][FIX-7d] exports FCPXML 1.10 & OTIO with RFC 3986 URIs, sanitized Chinese names, coverage lanes, and EXDEV copy fallback', async () => {
    const works = new WorkLinkService(db);
    const stories = new StoryService(db);
    const movie = works.createWithCategory(projectId, '夜市谜案', 'MOVIE');
    const act = stories.createAct({ projectId, storyId: movie.storyId, title: '第一幕' });
    const seq = stories.createSequence({ projectId, actId: act.id, title: 'S1' });
    const sceneTitle = '第1场: 夜市/雨夜?';
    const scene = stories.createScene({ projectId, sequenceId: seq.id, title: sceneTitle });
    const beat = stories.createBeat({
      projectId,
      sceneId: scene.id,
      beatType: 'DIALOGUE',
      content: '林夏与顾沉在夜市茶摊交谈。',
    });

    const synced = new PortfolioStructureSync(db).reconcile(projectId);
    if (!synced) throw new Error('Expected reconciled portfolio state');

    const coverage = new PortfolioCoverageService(db);
    const applied = coverage.applyCoverageSheet(projectId, synced.revision, movie.storyId, scene.id, {
      beats: [
        {
          sourceBeatId: beat.id,
          durationSeconds: 5,
          setups: [
            {
              label: 'A机 Master',
              coverageRole: 'MASTER',
              cameraSlot: 'A机',
              lensMm: 35,
            },
            {
              label: 'B机 OTS',
              coverageRole: 'OTS',
              cameraSlot: 'B机',
              lensMm: 50,
            },
          ],
        },
      ],
    });
    const seg = applied.state.segments.find((s) => s.actOrEpisodeId === scene.id)!;
    const activeShots = applied.state.shots.filter((sh) => sh.segmentId === seg.id);
    const masterShot = activeShots.find((sh) => sh.coverageRole === 'MASTER')!;
    const otsShot = activeShots.find((sh) => sh.coverageRole === 'OTS')!;

    new SceneDpLockRepository(db).upsert({
      projectId,
      sceneId: scene.id,
      enabled: true,
      aspectRatio: '2.39:1',
    });

    const masterBytes = buildMinimalMp4Buffer({
      durationSec: 5,
      timescale: 24000,
      width: 2048,
      height: 858,
      fps: 24,
      withAudio: true,
    });
    const otsBytes = buildMinimalMp4Buffer({
      durationSec: 5,
      timescale: 24000,
      width: 2048,
      height: 858,
      fps: 24,
      withAudio: false,
    });
    mkdirSync(join(root, 'assets'), { recursive: true });
    writeFileSync(join(root, 'assets', 'master.mp4'), masterBytes);
    writeFileSync(join(root, 'assets', 'ots.mp4'), otsBytes);

    const assets = new AssetRepository(db);
    const masterAsset = assets.create({
      projectId,
      type: 'VIDEO',
      name: 'master.mp4',
      mimeType: 'video/mp4',
      storagePath: 'assets/master.mp4',
      sizeBytes: masterBytes.length,
      hashSha256: createHash('sha256').update(masterBytes).digest('hex'),
    });
    const otsAsset = assets.create({
      projectId,
      type: 'VIDEO',
      name: 'ots.mp4',
      mimeType: 'video/mp4',
      storagePath: 'assets/ots.mp4',
      sizeBytes: otsBytes.length,
      hashSha256: createHash('sha256').update(otsBytes).digest('hex'),
    });

    const dailies = new DailiesTakeRepository(db);
    dailies.create({
      projectId,
      workId: movie.storyId,
      divisionId: scene.id,
      segmentId: seg.id,
      shotId: masterShot.shotId,
      scope: 'SETUP',
      assetId: masterAsset.id,
      label: 'A机 Master Take 1',
      sourceKind: 'GENERATED',
      isCircleTake: true,
      issueMarkers: [
        {
          id: 'mk-hand',
          timeMs: 1000,
          severity: 'ARTIFACT',
          category: 'HAND',
          note: '左手穿帮需特写遮盖',
        },
      ],
    });
    dailies.create({
      projectId,
      workId: movie.storyId,
      divisionId: scene.id,
      segmentId: seg.id,
      shotId: otsShot.shotId,
      scope: 'SETUP',
      assetId: otsAsset.id,
      label: 'B机 OTS Take 1',
      sourceKind: 'GENERATED',
      isCircleTake: true,
    });

    const preview = await previewNleExport(db, root, {
      projectId,
      workId: movie.storyId,
      scope: 'WORK',
      fps: 24,
    });
    expect(preview.aspectRatio).toBe('2.39:1');
    expect(preview.width).toBe(2048);
    expect(preview.height).toBe(858);
    expect(preview.primaryClipCount).toBe(1);
    expect(preview.overlayClipCount).toBe(1);
    expect(preview.totalMarkerCount).toBe(1);
    expect(preview.estimatedDurationMs).toBe(5000);

    // [FIX-7d] Simulate cross-volume EXDEV on fs.link
    const runResult = await runNleExport(
      db,
      root,
      exportParent,
      {
        projectId,
        workId: movie.storyId,
        scope: 'WORK',
        fps: 24,
        formats: ['FCPXML', 'OTIO'],
        mediaTransferMode: 'hardlink',
      },
      {
        now: () => new Date('2026-12-06T20:15:00.000Z'),
        fsOps: {
          link: async () => {
            throw Object.assign(new Error('cross-device link not permitted'), { code: 'EXDEV' });
          },
        },
      },
    );

    expect(runResult.response.cancelled).toBe(false);
    expect(runResult.response.fallbackCopiedCount).toBe(2);
    expect(runResult.response.hardlinkedCount).toBe(0);
    expect(runResult.response.warnings.some((w) => w.includes('EXDEV'))).toBe(true);

    const fcpxmlPath = join(runResult.exportRoot, runResult.response.fcpxmlFileName!);
    const otioPath = join(runResult.exportRoot, runResult.response.otioFileName!);
    const manifestPath = join(runResult.exportRoot, runResult.response.manifestFileName!);
    expect(existsSync(fcpxmlPath)).toBe(true);
    expect(existsSync(otioPath)).toBe(true);
    expect(existsSync(manifestPath)).toBe(true);

    const xml = readFileSync(fcpxmlPath, 'utf8');
    expect(xml).toContain('<fcpxml version="1.10">');
    expect(xml).toContain('width="2048" height="858"');
    expect(xml).toContain('duration="12000/2400s"');
    expect(xml).toContain('lane="1"');
    expect(xml).toContain('[ARTIFACT/HAND] 左手穿帮需特写遮盖');
    expect(xml).toContain('src="file:///');
    expect(xml).not.toContain('\\');

    const otio = JSON.parse(readFileSync(otioPath, 'utf8')) as {
      OTIO_SCHEMA: string;
      tracks: { children: Array<unknown> };
    };
    expect(otio.OTIO_SCHEMA).toBe('Timeline.1');
    expect(otio.tracks.children).toHaveLength(2);

    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
      counts: { fallbackCopiedCount: number };
      files: Array<{ actualMode: string; relPath: string }>;
    };
    expect(manifest.counts.fallbackCopiedCount).toBe(2);
    expect(manifest.files.every((f) => f.actualMode === 'copy-fallback')).toBe(true);
    expect(manifest.files.every((f) => existsSync(join(runResult.exportRoot, f.relPath)))).toBe(true);
  });
});
