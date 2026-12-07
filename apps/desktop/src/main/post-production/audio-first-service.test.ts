import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  AssemblyCutRepository,
  DATABASE_SCOPES,
  MigrationRunner,
  getMigrationsForScope,
} from '@hairuibo/database';
import { PortfolioCoverageService, PortfolioStructureSync, WorkLinkService } from '@hairuibo/portfolio-production';
import { ProjectManifestService, ProjectRepository } from '@hairuibo/project-core';
import { ScriptService } from '@hairuibo/screenplay-engine';
import { StoryService } from '@hairuibo/story-engine';
import { generateAudioFirstDialogueTrack, parseWavDurationMs } from './audio-first-service';

function make24kMonoWavBuffer(durationMs: number): Buffer {
  const sampleRate = 24000;
  const numChannels = 1;
  const bitsPerSample = 16;
  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
  const dataSize = Math.round((durationMs / 1000) * byteRate);
  const buf = Buffer.alloc(44 + dataSize);
  buf.write('RIFF', 0, 4, 'ascii');
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8, 4, 'ascii');
  buf.write('fmt ', 12, 4, 'ascii');
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(numChannels, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(byteRate, 28);
  buf.writeUInt16LE((numChannels * bitsPerSample) / 8, 32);
  buf.writeUInt16LE(bitsPerSample, 34);
  buf.write('data', 36, 4, 'ascii');
  buf.writeUInt32LE(dataSize, 40);
  return buf;
}

describe('M20 Audio-First Service (Kokoro dialogue synthesis + A1 track + Beat sync)', () => {
  const baseDir = resolve('../../.tmp/m20-audio-first-tests');
  let root: string;
  let db: Database.Database;
  let projectId: string;

  beforeEach(() => {
    mkdirSync(baseDir, { recursive: true });
    root = mkdtempSync(join(baseDir, 'case-'));
    db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    expect(
      new MigrationRunner().run(db, getMigrationsForScope(DATABASE_SCOPES.PROJECT)).errors,
    ).toEqual([]);

    const project = new ProjectRepository(db).create({
      name: 'Audio First Test',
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
  });

  it('parses WAV duration, generates A1 clips with 350ms pauses, and expands short Beat durations', async () => {
    const sampleWav = make24kMonoWavBuffer(3200);
    expect(parseWavDurationMs(sampleWav)).toBe(3200);

    const works = new WorkLinkService(db);
    const stories = new StoryService(db);
    const movie = works.createWithCategory(projectId, '对白电影', 'MOVIE');
    const act = stories.createAct({ projectId, storyId: movie.storyId, title: '第一幕' });
    const seq = stories.createSequence({ projectId, actId: act.id, title: 'S1' });
    const scene = stories.createScene({ projectId, sequenceId: seq.id, title: '第1场 茶室' });
    const beat = stories.createBeat({
      projectId,
      sceneId: scene.id,
      beatType: 'DIALOGUE',
      content: '林夏和顾沉在茶室交谈。',
    });

    const scripts = new ScriptService(db);
    const doc = scripts.createDocument({
      projectId,
      storyId: movie.storyId,
      title: '主剧本',
      documentType: 'MAIN',
    });
    scripts.replaceBlocks(doc.id, projectId, [
      { documentId: doc.id, sceneId: scene.id, index: 0, type: 'SCENE_HEADING', text: '1. INT. 茶室 - 夜' },
      { documentId: doc.id, sceneId: scene.id, index: 1, type: 'CHARACTER', text: '林夏' },
      { documentId: doc.id, sceneId: scene.id, index: 2, type: 'DIALOGUE', text: '你今天来得太晚了，茶都已经凉了。' },
      { documentId: doc.id, sceneId: scene.id, index: 3, type: 'CHARACTER', text: '顾沉' },
      { documentId: doc.id, sceneId: scene.id, index: 4, type: 'DIALOGUE', text: '外头雨太大，码头那边临时封了路。' },
    ]);

    const synced = new PortfolioStructureSync(db).reconcile(projectId)!;
    new PortfolioCoverageService(db).applyCoverageSheet(
      projectId,
      synced.revision,
      movie.storyId,
      scene.id,
      {
        beats: [
          {
            sourceBeatId: beat.id,
            durationSeconds: 5,
            setups: [{ label: 'A机', coverageRole: 'MASTER', cameraSlot: 'A机', lensMm: 35 }],
          },
        ],
      },
    );

    mkdirSync(join(root, 'assets'), { recursive: true });
    writeFileSync(join(root, 'assets', 'keep.txt'), 'ok');

    const result = await generateAudioFirstDialogueTrack(
      db,
      root,
      {
        projectId,
        workId: movie.storyId,
        divisionId: scene.id,
        pauseMs: 350,
        syncBeatDurations: true,
      },
      {
        synthesize: async () => make24kMonoWavBuffer(3500),
      },
    );

    expect(result.lineCount).toBe(2);
    expect(result.clips).toHaveLength(2);
    expect(result.clips[0]).toMatchObject({ speakerName: '林夏', durationMs: 3500, timelineStartMs: 0 });
    expect(result.clips[1]).toMatchObject({ speakerName: '顾沉', durationMs: 3500, timelineStartMs: 3850 });
    // Two 3.5s lines + 350ms gap = 7350ms -> ceils to 8s > 5s initial beat duration
    expect(result.shortfallBeats).toHaveLength(1);
    expect(result.shortfallBeats[0]?.neededSeconds).toBe(8);
    expect(result.updatedSegmentCount).toBe(1);

    const cutData = new AssemblyCutRepository(db).getCutWithClips(projectId, result.cutId)!;
    expect(cutData.clips.filter((c) => c.trackId === 'A1')).toHaveLength(2);
  });
});
