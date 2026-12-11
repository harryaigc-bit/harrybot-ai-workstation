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
import { buildMinimalMp4Buffer } from './test-mp4-fixture';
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
    const linuxResult = resolveMediaBinary('ffprobe', {
      platform: 'linux',
      resourcesPath: '/opt/Harrybot/resources',
      existsAndExecutable: (p) =>
        p === join('/opt/Harrybot/resources', 'bin', 'ffprobe'),
    });
    expect(linuxResult).toEqual({
      found: true,
      path: join('/opt/Harrybot/resources', 'bin', 'ffprobe'),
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
              coverageStartOffsetSec: 2,
              coverageDurationSec: 3,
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
      durationSec: 9,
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
    expect(xml.match(/<asset-clip[^>]*lane="1"[^>]*>/u)?.[0]).toContain('duration="7200/2400s"');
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

  it('exports 3-Beat (42s) x 9-Setup (106s raw) COVERAGE scene across V1-V4 tracks aligned at beatStart + coverageStartOffsetSec', async () => {
    const works = new WorkLinkService(db);
    const stories = new StoryService(db);
    const movie = works.createWithCategory(projectId, '四轨长镜头', 'MOVIE');
    const act = stories.createAct({ projectId, storyId: movie.storyId, title: '第一幕' });
    const seq = stories.createSequence({ projectId, actId: act.id, title: 'S1' });
    const scene = stories.createScene({ projectId, sequenceId: seq.id, title: '第1场 茶馆对决' });
    const b1 = stories.createBeat({ projectId, sceneId: scene.id, beatType: 'DIALOGUE', content: '节拍1' });
    const b2 = stories.createBeat({ projectId, sceneId: scene.id, beatType: 'DIALOGUE', content: '节拍2' });
    const b3 = stories.createBeat({ projectId, sceneId: scene.id, beatType: 'ACTION', content: '节拍3' });

    const synced = new PortfolioStructureSync(db).reconcile(projectId);
    if (!synced) throw new Error('Expected reconciled portfolio state');
    const applied = new PortfolioCoverageService(db).applyCoverageSheet(
      projectId,
      synced.revision,
      movie.storyId,
      scene.id,
      {
        beats: [
          {
            sourceBeatId: b1.id,
            durationSeconds: 14,
            setups: [
              { label: 'B1 Master', coverageRole: 'MASTER', cameraSlot: 'A机', lensMm: 28, coverageStartOffsetSec: 0, coverageDurationSec: 14 },
              { label: 'B1 OTS', coverageRole: 'OTS', cameraSlot: 'B机', lensMm: 50, coverageStartOffsetSec: 2, coverageDurationSec: 10 },
              { label: 'B1 CU', coverageRole: 'CU', cameraSlot: 'C机', lensMm: 85, coverageStartOffsetSec: 2, coverageDurationSec: 12 },
            ],
          },
          {
            sourceBeatId: b2.id,
            durationSeconds: 14,
            setups: [
              { label: 'B2 Master', coverageRole: 'MASTER', cameraSlot: 'A机', lensMm: 28, coverageStartOffsetSec: 0, coverageDurationSec: 14 },
              { label: 'B2 OTS', coverageRole: 'OTS', cameraSlot: 'B机', lensMm: 50, coverageStartOffsetSec: 2, coverageDurationSec: 10 },
              { label: 'B2 Insert', coverageRole: 'INSERT', cameraSlot: 'D机', lensMm: 100, coverageStartOffsetSec: 4, coverageDurationSec: 10 },
            ],
          },
          {
            sourceBeatId: b3.id,
            durationSeconds: 14,
            setups: [
              { label: 'B3 Master', coverageRole: 'MASTER', cameraSlot: 'A机', lensMm: 35, coverageStartOffsetSec: 0, coverageDurationSec: 14 },
              { label: 'B3 OTS', coverageRole: 'OTS', cameraSlot: 'B机', lensMm: 50, coverageStartOffsetSec: 2, coverageDurationSec: 10 },
              { label: 'B3 Reaction', coverageRole: 'REACTION', cameraSlot: 'C机', lensMm: 85, coverageStartOffsetSec: 2, coverageDurationSec: 12 },
            ],
          },
        ],
      },
    );

    const segs = applied.state.segments
      .filter((s) => s.actOrEpisodeId === scene.id && s.state === 'ACTIVE')
      .slice()
      .sort((a, b) => a.order - b.order);
    const allShots = applied.state.shots.filter(
      (sh) => sh.state === 'ACTIVE' && segs.some((s) => s.id === sh.segmentId),
    );
    expect(allShots).toHaveLength(9);

    mkdirSync(join(root, 'assets'), { recursive: true });
    const assets = new AssetRepository(db);
    const dailies = new DailiesTakeRepository(db);
    allShots.forEach((sh, idx) => {
      const durSec = Math.round(sh.coverageDurationSec ?? 14);
      const mp4 = buildMinimalMp4Buffer({
        durationSec: durSec,
        timescale: 24000,
        width: 2560,
        height: 1080,
        fps: 24,
        withAudio: sh.coverageRole === 'MASTER',
      });
      const fileName = `cov_${idx}.mp4`;
      writeFileSync(join(root, 'assets', fileName), mp4);
      const asset = assets.create({
        projectId,
        type: 'VIDEO',
        name: fileName,
        mimeType: 'video/mp4',
        storagePath: `assets/${fileName}`,
        sizeBytes: mp4.length,
        hashSha256: createHash('sha256').update(mp4).digest('hex'),
      });
      dailies.create({
        projectId,
        workId: movie.storyId,
        divisionId: scene.id,
        segmentId: sh.segmentId,
        shotId: sh.shotId,
        scope: 'SETUP',
        assetId: asset.id,
        label: sh.label,
        sourceKind: 'GENERATED',
        isCircleTake: true,
      });
    });

    const preview = await previewNleExport(db, root, {
      projectId,
      workId: movie.storyId,
      scope: 'SCENE',
      divisionId: scene.id,
      fps: 24,
    });
    expect(preview.primaryClipCount).toBe(3);
    expect(preview.overlayClipCount).toBe(6);
    expect(preview.estimatedDurationMs).toBe(42000);

    const exported = await runNleExport(
      db,
      root,
      exportParent,
      {
        projectId,
        workId: movie.storyId,
        scope: 'SCENE',
        divisionId: scene.id,
        fps: 24,
        formats: ['FCPXML', 'OTIO'],
        mediaTransferMode: 'copy',
      },
      { now: () => new Date('2026-12-10T10:00:00.000Z') },
    );

    const xml = readFileSync(join(exported.exportRoot, exported.response.fcpxmlFileName!), 'utf8');
    expect(xml).toContain('lane="1"');
    expect(xml).toContain('lane="2"');
    expect(xml).toContain('lane="3"');
    expect(xml).toContain('B1 Master');
    expect(xml).toContain('B2 Insert');
    expect(xml).toContain('B3 Reaction');

    const otio = JSON.parse(
      readFileSync(join(exported.exportRoot, exported.response.otioFileName!), 'utf8'),
    ) as {
      OTIO_SCHEMA: string;
      tracks: { children: Array<{ name: string }> };
    };
    expect(otio.tracks.children).toHaveLength(4);
    expect(otio.tracks.children.map((t) => t.name.slice(0, 2))).toEqual(['V1', 'V2', 'V3', 'V4']);
  });
});
