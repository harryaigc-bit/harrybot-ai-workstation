import { buildMinimalMp4Buffer } from '../../post-production/test-mp4-fixture';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { join, resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import Database from 'better-sqlite3';
import { AssetRepository, AssetVersionRepository } from '@hairuibo/asset-core';
import {
  DATABASE_SCOPES,
  DailiesTakeRepository,
  getMigrationsForScope,
  MigrationRunner,
} from '@hairuibo/database';
import type {
  TelaConfig,
  TelaEnqueueJobRequest,
  TelaJobView,
  TelaRuntimeStateView,
} from '@hairuibo/ipc-contracts';
import { createEmptyPortfolioProduction } from '@hairuibo/portfolio-domain';
import { PortfolioProductionRepository } from '@hairuibo/portfolio-production';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TelaVideoRunner } from '../tela-video-runner';

vi.mock('../../ipc/project-session-access', () => ({
  getActiveProjectRef: () => null,
  getSharedProjectSession: () => {
    throw new Error('Unit tests supply their own project database');
  },
}));

const projectId = '6f529261-b062-4dff-9c18-5857a0f62bdc';
const workId = '9392bac5-698a-4caa-9b35-7a3aefe9bd76';
const divisionId = '3d4c8304-fc12-43d5-b2d0-6edda4058b40';

// Generated using FFmpeg lavfi black at 864x480/24 fps, with 73 H.264 frames and mono AAC silence.
const mp4 = readFileSync(new URL('./tela-73f-audio.mp4', import.meta.url));

interface MockVideo {
  id: string;
  status: 'queued' | 'in_progress' | 'completed';
  model: string;
  size: string;
  frames: number;
  progress: number;
  created_at: number;
}

const config: TelaConfig = {
  backend: 'COLAB',
  colabDriveRoot: '/content/drive/MyDrive/Hairuibo-Tela',
  colabGpu: 'L4',
  colabSessionName: 'isolated-test',
  reuseExistingComfyDriveModels: true,
  autoStopColabOnIdle: false,
  enableSpark: true,
  localBinaryPath: '',
  localModelsDir: '',
  localPort: 8765,
  localVramBudgetGb: null,
  defaultAudio: 'generate',
  defaultRecipe: 'fast_8s_lora',
};

function request(overrides: Partial<TelaEnqueueJobRequest> = {}): TelaEnqueueJobRequest {
  return {
    projectId,
    mode: 't2v',
    prompt: 'passing clouds',
    label: 'Test shot',
    durationSeconds: 3,
    aspectRatio: '16:9',
    sizePreset: 'preview',
    seed: 42,
    ...overrides,
  };
}

function send(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}

describe('Tela video runner against v0.5.1 HTTP routes', () => {
  let root: string;
  let db: Database.Database;
  let server: ReturnType<typeof createServer>;
  let endpoint: string;
  let runner: TelaVideoRunner;
  let runtimeConfig: TelaConfig;
  let runtimeStage: TelaRuntimeStateView['stage'];
  let remote: Map<string, MockVideo>;
  let events: TelaJobView[];
  let calls: string[];
  let posts: Array<{
    fields: Record<string, unknown>;
    images: { filename: string; sha256: string; bytes: Buffer }[];
  }>;
  let autoComplete: boolean;
  let dropReceipt: boolean;
  const setAutoStopCountdown = vi.fn();
  const stop = vi.fn();
  const ensureReady = vi.fn();

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const method = req.method;
    const url = req.url;
    calls.push(`${method} ${url}`);
    if (method === 'GET' && url === '/health') {
      send(res, 200, { status: 'ok', version: '0.5.1' });
      return;
    }
    if (method === 'GET' && url === '/v1/models') {
      send(res, 200, {
        object: 'list',
        data: [
          { id: 'minimax-h3-fl2va-int4.safetensors' },
          { id: 'minimax-h3-ref2va-int4.safetensors' },
        ],
      });
      return;
    }
    if (method === 'GET' && url === '/v1/videos') {
      send(res, 200, { object: 'list', data: [...remote.values()] });
      return;
    }
    if (method === 'POST' && url === '/v1/videos') {
      const chunks: Buffer[] = [];
      for await (const chunk of req) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string));
      }
      const body = Buffer.concat(chunks);
      const contentType = req.headers['content-type'];
      let fields: Record<string, unknown>;
      const images: (typeof posts)[number]['images'] = [];
      if (contentType?.startsWith('multipart/form-data')) {
        const form = await new Response(body, {
          headers: { 'Content-Type': contentType },
        }).formData();
        fields = {};
        for (const [key, value] of form) {
          if (typeof value === 'string') {
            fields[key] = value;
          } else {
            const bytes = Buffer.from(await value.arrayBuffer());
            images.push({
              filename: value.name,
              sha256: createHash('sha256').update(bytes).digest('hex'),
              bytes,
            });
          }
        }
      } else {
        fields = JSON.parse(body.toString('utf8')) as Record<string, unknown>;
      }
      posts.push({ fields, images });
      const job: MockVideo = {
        id: `vid_${posts.length}`,
        status: autoComplete ? 'completed' : 'in_progress',
        model: String(fields['model']),
        size: `${String(fields['width'])}x${String(fields['height'])}`,
        frames: Number(fields['frames']),
        progress: autoComplete ? 100 : 31,
        created_at: Math.floor(Date.now() / 1_000),
      };
      remote.set(job.id, job);
      if (dropReceipt) {
        dropReceipt = false;
        res.destroy();
        return;
      }
      send(res, 202, job);
      return;
    }
    const match = /^\/v1\/videos\/([^/]+)(\/content)?$/u.exec(url ?? '');
    const id = match?.[1];
    const job = id ? remote.get(id) : undefined;
    if (!job || !id) {
      send(res, 404, { error: { message: 'not found' } });
      return;
    }
    if (method === 'DELETE') {
      if (job.status === 'in_progress') {
        send(res, 409, { error: { message: 'cannot delete a video job while in_progress' } });
      } else {
        remote.delete(id);
        send(res, 200, { deleted: true });
      }
    } else if (method === 'GET' && match?.[2]) {
      if (job.status !== 'completed') {
        send(res, 409, { error: { message: 'not completed' } });
      } else {
        const [width, height] = job.size.split('x').map(Number);
        const content = job.frames === 73 ? mp4 : buildMinimalMp4Buffer({
          durationSec: job.frames / 24, timescale: 24_000, fps: 24, width: width!, height: height!, withAudio: true,
        });
        res.writeHead(200, { 'Content-Type': 'video/mp4', 'Content-Length': content.length });
        res.end(content);
      }
    } else {
      send(res, 200, job);
    }
  }

  function createRunner(): TelaVideoRunner {
    return new TelaVideoRunner(
      {
        state: () => ({
          config: runtimeConfig,
          stage: runtimeStage,
          stageLabel: runtimeStage,
          busy: false,
          activeFamily: 'fl2va',
          endpointUrl: endpoint,
          gpuName: 'L4',
          smArch: '89',
          vramUsedMb: null,
          vramTotalMb: null,
          driveAuthUrl: null,
          autoStopCountdownSec: null,
          repoFiles: [],
          lastError: null,
          logs: [],
        }),
        ensureReady,
        stageFrames: async (_jobId, frames) => ({
          paths: frames.map((_, index) => `/tmp/frame-${index}.png`),
          cleanup: async () => undefined,
        }),
        setAutoStopCountdown,
        stop,
      },
      (job) => events.push(job),
      {
        getActiveProject: () => ({
          projectId,
          sessionId: 'active-test',
          projectRoot: root,
          readOnly: false,
        }),
        getDb: () => db,
        pollIntervalMs: 20,
        idleCountdownSeconds: 1,
        reconnectTimeoutMs: 800,
      },
    );
  }

  beforeEach(async () => {
    const base = resolve('../../.tmp/tela-tests');
    root = await mkdir(base, { recursive: true }).then(() => mkdtemp(join(base, 'case-')));
    runtimeConfig = config;
    runtimeStage = 'READY';
    autoComplete = true;
    dropReceipt = false;
    events = [];
    calls = [];
    posts = [];
    remote = new Map();
    setAutoStopCountdown.mockReset();
    stop.mockReset().mockImplementation(async () => {
      runtimeStage = 'IDLE';
    });
    ensureReady.mockReset().mockImplementation(async (family: string) => ({
      endpoint,
      checkpoint: `minimax-h3-${family}-int4.safetensors`,
    }));
    db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    expect(
      new MigrationRunner().run(db, getMigrationsForScope(DATABASE_SCOPES.PROJECT)).errors,
    ).toEqual([]);
    db.prepare(
      "INSERT INTO t_project (id, name, type, storage_path) VALUES (?, 'Tela test', 'FILM', ?)",
    ).run(projectId, root);
    db.prepare("INSERT INTO t_story (id, project_id, title) VALUES (?, ?, 'Test work')").run(
      workId,
      projectId,
    );
    db.prepare(
      "INSERT INTO t_story_act (id, project_id, story_id, title) VALUES ('1f3f7390-8917-423b-826d-e593d0e3363d', ?, ?, 'Act')",
    ).run(projectId, workId);
    db.prepare(
      "INSERT INTO t_story_sequence (id, project_id, act_id, title) VALUES ('a7b83017-2803-474e-8868-e3337d9a8edc', ?, '1f3f7390-8917-423b-826d-e593d0e3363d', 'Sequence')",
    ).run(projectId);
    db.prepare(
      "INSERT INTO t_story_scene (id, project_id, sequence_id, title) VALUES (?, ?, 'a7b83017-2803-474e-8868-e3337d9a8edc', 'Scene')",
    ).run(divisionId, projectId);
    const portfolio = createEmptyPortfolioProduction(projectId);
    portfolio.works.push({ id: workId, projectId, kind: 'MOVIE' });
    portfolio.divisions.push(
      { id: '1f3f7390-8917-423b-826d-e593d0e3363d', projectId, workId, kind: 'ACT' },
      {
        id: divisionId,
        projectId,
        workId,
        kind: 'SCENE',
        parentActId: '1f3f7390-8917-423b-826d-e593d0e3363d',
      },
    );
    new PortfolioProductionRepository(db).save(projectId, portfolio, 0);
    server = createServer((req, res) => {
      void handle(req, res).catch((error: unknown) => send(res, 500, { error: String(error) }));
    });
    await new Promise<void>((ready) => {
      server.listen(0, '127.0.0.1', ready);
    });
    const addr = server.address();
    if (!addr || typeof addr === 'string') {
      throw new Error('No local HTTP listener');
    }
    endpoint = `http://127.0.0.1:${addr.port}`;
    runner = createRunner();
  });

  afterEach(async () => {
    runner?.dispose();
    if (server) {
      server.closeAllConnections();
      await new Promise<void>((done) => {
        server.close(() => done());
      });
    }
    db?.close();
    if (root) {
      await rm(root, { recursive: true, force: true });
    }
  });

  async function finished(job: TelaJobView): Promise<TelaJobView> {
    return vi.waitFor(
      () => {
        const status = runner.status(job);
        if (status.status === 'FAILED') {
          throw new Error(status.errorMessage ?? 'Job failed');
        }
        expect(status.status).toBe('SUCCEEDED');
        return status;
      },
      { interval: 20, timeout: 2_000 },
    );
  }

  async function image(
    name: string,
    bytes: Buffer,
  ): Promise<{ assetId: string; assetVersionId: string; label: string }> {
    const hashSha256 = createHash('sha256').update(bytes).digest('hex');
    await writeFile(join(root, name), bytes);
    const repo = new AssetRepository(db);
    const asset = repo.create({
      projectId,
      type: 'IMAGE',
      name,
      storagePath: name,
      mimeType: 'image/png',
      hashSha256,
      sizeBytes: bytes.length,
      lifecycleState: 'ACTIVE',
      healthState: 'OK',
    });
    const version = new AssetVersionRepository(db).create({
      assetId: asset.id,
      versionNumber: 1,
      storagePath: name,
      mimeType: 'image/png',
      hashSha256,
      sizeBytes: bytes.length,
      createdByOperation: 'IMPORT',
    });
    repo.update(asset.id, { currentVersionId: version.id });
    return { assetId: asset.id, assetVersionId: version.id, label: name };
  }

  it('persists the offline queue, starts the engine and writes the video and a Dailies take', async () => {
    let ready: () => void = () => undefined;
    ensureReady.mockImplementation(
      () =>
        new Promise((resolveReady) => {
          ready = () => resolveReady({ endpoint, checkpoint: 'minimax-h3-fl2va-int4.safetensors' });
        }),
    );
    const job = runner.enqueue(request({ workId, divisionId, scope: 'SCENE' }));
    expect(job).toMatchObject({
      status: 'QUEUED',
      phase: 'WAITING_RUNTIME',
      frames: 73,
      width: 864,
      height: 480,
    });
    expect(runner.status(job)).toMatchObject({ status: 'PREPARING', phase: 'WAITING_RUNTIME' });
    expect(ensureReady).toHaveBeenCalledWith('fl2va', expect.any(AbortSignal), {
      backend: 'COLAB',
      recipe: 'fast_8s_lora',
    });
    expect(posts).toHaveLength(0);
    ready();
    const final = await finished(job);
    expect(posts[0]?.fields).toMatchObject({
      width: 864,
      height: 480,
      frames: 73,
      audio: 'generate',
      seed: 42,
    });
    expect(final.result).toMatchObject({ hasAudio: true, takeId: expect.any(String) });
    const [take] = new DailiesTakeRepository(db).listByDivision(projectId, divisionId);
    expect(take).toMatchObject({
      id: final.result?.takeId,
      assetVersionId: final.result?.assetVersionId,
      isCircleTake: true,
    });
    expect(await readFile(join(root, 'assets/generated/tela-video', `${job.jobId}.mp4`))).toEqual(
      mp4,
    );
    await vi.waitFor(() => expect(remote.size).toBe(0));
    expect(events.some(({ phase }) => phase === 'WAITING_RUNTIME')).toBe(true);
  });

  it('submits the checkpoint selected by the local runtime', async () => {
    const checkpoint = 'minimax_h3_fl2va_pruned_int8_convrot.safetensors';
    runtimeConfig = { ...config, backend: 'LOCAL' };
    ensureReady.mockResolvedValue({ endpoint, checkpoint });
    const job = runner.enqueue(request());

    await finished(job);
    expect(posts[0]?.fields).toMatchObject({ model: checkpoint });
  });

  it('uses the effective local no-LoRA recipe for the multipart submission', async () => {
    runtimeConfig = { ...config, backend: 'LOCAL' };
    const checkpoint = 'minimax_h3_ref2va_pruned_int8_convrot.safetensors';
    ensureReady.mockResolvedValue({ endpoint, checkpoint, generationRecipe: 'quality_25s' });
    const reference = await image('guide.png', Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR7sAAAAASUVORK5CYII=', 'base64',
    ));
    await finished(runner.enqueue(request({
      mode: 'r2v', recipe: 'fast_8s_lora', referenceAssets: [reference],
    })));
    expect(posts[0]?.fields).toMatchObject({ model: checkpoint, steps: '25' });
  });

  it.each([[15, 362], [20, 481], [30, 719]])(
    'submits the complete %s-second shot and imports the %s-frame output',
    async (durationSeconds, frames) => {
      const job = runner.enqueue(request({ durationSeconds, workId, divisionId, scope: 'SCENE' }));
      const completed = await finished(job);
      expect(completed.frames).toBe(frames);
      expect(completed.result).toMatchObject({ hasAudio: true, takeId: expect.any(String) });
      expect(posts[0]?.fields['frames']).toBe(frames);
      if (frames > 362) {
        expect(posts[0]?.fields).toMatchObject({
          window_frames: 243, window_overlap: 39, window_blend: 'warmup', window_rope: 'local',
        });
      } else {
        expect(posts[0]?.fields).not.toHaveProperty('window_frames');
      }
    },
  );

  it('sends identical sliding-window options in reference-image multipart requests', async () => {
    const reference = await image('guide.png', Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR7sAAAAASUVORK5CYII=', 'base64'));
    await finished(runner.enqueue(request({
      mode: 'r2v', durationSeconds: 20, referenceAssets: [reference],
    })));
    expect(posts[0]?.fields).toMatchObject({
      frames: '481', window_frames: '243', window_overlap: '39', window_blend: 'warmup', window_rope: 'local',
    });
  });

  it('keeps a tail-only conditioned shot in the last-frame slot', async () => {
    const tail = await image('tail.png', Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR7sAAAAASUVORK5CYII=', 'base64'));
    await finished(runner.enqueue(request({
      mode: 'fl2v', lastFrameAssetId: tail.assetId, lastFrameAssetVersionId: tail.assetVersionId,
    })));
    expect(posts[0]?.fields['last_frame']).toBe('/tmp/frame-0.png');
    expect(posts[0]?.fields).not.toHaveProperty('first_frame');
  });

  it('uploads Ref2VA exact-version bytes and hashes in Picture order', async () => {
    const first = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC',
      'base64',
    );
    const second = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNgaPgPAAIDAYAkYfWXAAAAAElFTkSuQmCC',
      'base64',
    );
    const refs = [await image('picture-2.png', second), await image('picture-1.png', first)];
    const final = await finished(
      runner.enqueue(
        request({
          mode: 'r2v',
          prompt: '<Picture 1> follows <Picture 2>',
          referenceAssets: refs,
        }),
      ),
    );
    expect(final.status).toBe('SUCCEEDED');
    const [posted] = posts;
    expect(posted?.fields).toMatchObject({
      prompt: '<Picture 1> follows <Picture 2>',
      model: 'minimax-h3-ref2va-int4.safetensors',
    });
    expect(posted?.images.map(({ bytes }) => bytes)).toEqual([second, first]);
    for (const [index, uploaded] of (posted?.images ?? []).entries()) {
      expect(uploaded.filename).toBe(`picture-${index + 1}-${uploaded.sha256}.png`);
    }
  });

  it('waits after DELETE 409, never imports the cancelled video, then starts the next job', async () => {
    autoComplete = false;
    const one = runner.enqueue(request({ workId, divisionId, scope: 'SCENE' }));
    const two = runner.enqueue(request({ label: 'Next shot' }));
    await vi.waitFor(() => expect(runner.status(one).remoteJobId).toBe('vid_1'));
    expect(runner.cancel(one).cancelRequested).toBe(true);
    await vi.waitFor(() => expect(runner.status(one).stageLabel).toContain('不可强杀'));
    await wait(80);
    expect(posts).toHaveLength(1);
    expect(runner.status(two).status).toBe('QUEUED');
    const rendered = remote.get('vid_1');
    if (!rendered) {
      throw new Error('Mock rendering task missing');
    }
    rendered.status = 'completed';
    autoComplete = true;
    await finished(two);
    expect(runner.status(one)).toMatchObject({ status: 'CANCELLED', result: null });
    expect(calls.filter((call) => call === 'DELETE /v1/videos/vid_1')).toHaveLength(2);
    expect(calls).not.toContain('GET /v1/videos/vid_1/content');
    expect(new DailiesTakeRepository(db).listByDivision(projectId, divisionId)).toHaveLength(0);
  });

  it('reconciles a lost 202 receipt via GET list without a second POST', async () => {
    dropReceipt = true;
    const final = await finished(runner.enqueue(request()));
    expect(final.remoteJobId).toBe('vid_1');
    expect(posts).toHaveLength(1);
    expect(calls.filter((call) => call === 'GET /v1/videos')).toHaveLength(2);
    expect(
      events.some(({ stageLabel }) => stageLabel.includes('对账') || stageLabel.includes('核对')),
    ).toBe(true);
  });

  it('recovers an accepted job from SQLite after reopening without resubmitting', async () => {
    autoComplete = false;
    const job = runner.enqueue(request());
    await vi.waitFor(() => expect(runner.status(job).remoteJobId).toBe('vid_1'));
    runner.dispose();
    const rendering = remote.get('vid_1');
    if (!rendering) {
      throw new Error('Mock rendering task missing');
    }
    rendering.status = 'completed';
    runner = createRunner();
    const final = await finished(job);
    expect(final.remoteJobId).toBe('vid_1');
    expect(posts).toHaveLength(1);
    expect(ensureReady).toHaveBeenLastCalledWith('fl2va', expect.any(AbortSignal), {
      backend: 'COLAB',
      recipe: 'fast_8s_lora',
      recover: true,
    });
  });

  it('starts the idle countdown and releases the Colab session after the queue empties', async () => {
    runtimeConfig = { ...config, autoStopColabOnIdle: true };
    await finished(runner.enqueue(request()));
    await vi.waitFor(() => expect(setAutoStopCountdown).toHaveBeenCalledWith(1));
    await vi.waitFor(() => expect(stop).toHaveBeenCalledTimes(1), { timeout: 1_500 });
    expect(setAutoStopCountdown).toHaveBeenLastCalledWith(null);
  });

  it('deletes failed jobs cleanly and refuses to delete queued or running jobs', async () => {
    autoComplete = false;
    const activeJob = runner.enqueue(request({ label: 'Active shot' }));
    expect(() => runner.delete({ projectId, jobId: activeJob.jobId })).toThrow('先取消后再删除');

    runner.cancel(activeJob);
    await vi.waitFor(() => expect(runner.status(activeJob).status).toBe('CANCELLED'));
    expect(() => runner.delete({ projectId, jobId: activeJob.jobId })).not.toThrow();
    expect(runner.list({ projectId }).some((j) => j.jobId === activeJob.jobId)).toBe(false);

    ensureReady.mockRejectedValueOnce(new Error('Colab GPU offline'));
    const failedJob = runner.enqueue(request({ label: 'Failed shot' }));
    await vi.waitFor(() => expect(runner.status(failedJob).status).toBe('FAILED'));
    expect(runner.delete({ projectId, jobId: failedJob.jobId })).toEqual({
      deleted: true,
      jobId: failedJob.jobId,
    });
    expect(runner.list({ projectId }).some((j) => j.jobId === failedJob.jobId)).toBe(false);
  });
});
