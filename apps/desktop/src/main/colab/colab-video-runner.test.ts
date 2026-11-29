import Database from 'better-sqlite3';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AssetRepository, AssetVersionRepository } from '@hairuibo/asset-core';
import { DATABASE_SCOPES, MigrationRunner, getMigrationsForScope } from '@hairuibo/database';
import { normalizeComfyEndpoint } from '@hairuibo/workflow-domain';
import { ComfyConnection } from '../comfyui/comfy-connection';
import {
  ComfyVideoRunner,
  buildMiniMaxH3ApiPrompt,
  buildWan22ApiPrompt,
  isValidVideoContainerBytes,
  resolveVideoDimensions,
  snapMiniMaxH3Length,
} from './colab-video-runner';

function openTestProjectDb(projectId: string): Database.Database {
  const db = new Database(':memory:');
  const result = new MigrationRunner().run(db, getMigrationsForScope(DATABASE_SCOPES.PROJECT));
  if (result.errors.length > 0) {
    throw new Error(`Migration failed: ${result.errors[0]?.message ?? 'unknown'}`);
  }
  db.pragma('foreign_keys = ON');
  db.prepare(`INSERT INTO t_project (id, name, type, storage_path) VALUES (?, ?, ?, ?)`).run(
    projectId,
    'Video E2E Test',
    'VIDEO',
    '/test-project',
  );
  return db;
}

describe('colab-video-runner', () => {
  let tempDir: string;
  let db: Database.Database | null = null;

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'hairuibo-video-runner-'));
  });

  afterEach(() => {
    db?.close();
    db = null;
    rmSync(tempDir, { recursive: true, force: true });
  });

  it('snaps MiniMax H3 frame counts to 17k+5 grid, resolves aspect ratios, and validates headers', () => {
    expect(snapMiniMaxH3Length(1)).toBe(22);
    expect(snapMiniMaxH3Length(3)).toBe(73);
    expect(snapMiniMaxH3Length(5)).toBe(124);
    expect(snapMiniMaxH3Length(10)).toBe(243);
    expect(snapMiniMaxH3Length(13)).toBe(311);

    expect(resolveVideoDimensions('16:9')).toEqual({ width: 864, height: 480 });
    expect(resolveVideoDimensions('9:16')).toEqual({ width: 480, height: 864 });
    expect(resolveVideoDimensions(undefined)).toEqual({ width: 864, height: 480 });

    const mp4 = Buffer.from([
      0x00, 0x00, 0x00, 0x20, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0x00, 0x00, 0x02,
      0x00,
    ]);
    const webm = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x01, 0x00]);
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect(isValidVideoContainerBytes(mp4, 'mp4')).toBe(true);
    expect(isValidVideoContainerBytes(webm, 'webm')).toBe(true);
    expect(isValidVideoContainerBytes(png, 'mp4')).toBe(false);
    expect(isValidVideoContainerBytes(new Uint8Array(0), 'mp4')).toBe(false);
  });

  it('builds MiniMax H3 T2V and FL2V API graphs matching live node schemas', () => {
    const models = {
      unet: 'minimax_h3_fl2va_pruned_int8_convrot.safetensors',
      clip: 'qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors',
      videoVae: 'minimax_h3_video_vae_fp16.safetensors',
      audioVae: 'minimax_h3_audio_vae_fp32.safetensors',
      turboLora: 'minimax_h3_fl2v_turbo_4step_v1.0_768p_comfyui_bf16.safetensors',
    };

    const turboFl2v = buildMiniMaxH3ApiPrompt({
      models,
      prompt: '海浪拍打礁石',
      width: 864,
      height: 480,
      length: 56,
      seed: 42,
      preferTurbo: true,
      firstFrameRef: 'hairuibo_video/f1.png',
      lastFrameRef: 'hairuibo_video/f2.png',
    });
    expect(turboFl2v['5']?.['class_type']).toBe('LoraLoaderModelOnly');
    expect(turboFl2v['11']?.['inputs']).toMatchObject({ model: ['5', 0], steps: 4 });
    expect(turboFl2v['17']?.['inputs']).toEqual({ image: 'hairuibo_video/f1.png' });
    expect(turboFl2v['18']?.['inputs']).toEqual({ image: 'hairuibo_video/f2.png' });
    expect(turboFl2v['7']?.['inputs']).toMatchObject({
      clip: ['2', 0],
      vae: ['3', 0],
      first_frame: ['17', 0],
      last_frame: ['18', 0],
      length: 56,
    });
    expect(turboFl2v['16']?.['inputs']).toMatchObject({ format: 'auto', codec: 'auto' });

    const stdT2v = buildMiniMaxH3ApiPrompt({
      models: { ...models, audioVae: null },
      prompt: '城市夜景延时',
      width: 864,
      height: 480,
      length: 124,
      seed: 9,
      preferTurbo: false,
    });
    expect(stdT2v['5']).toBeUndefined();
    expect(stdT2v['11']?.['inputs']).toMatchObject({ model: ['1', 0], steps: 20 });
    expect(stdT2v['14']).toBeUndefined();
    expect(stdT2v['15']?.['inputs']).toEqual({ images: ['13', 0], fps: 24 });

    const hd = buildMiniMaxH3ApiPrompt({
      models: { ...models, latentUpscaler: 'minimax-upscaler.safetensors' },
      prompt: '清晨薄雾',
      width: 1344,
      height: 768,
      length: 124,
      seed: 42,
      preferTurbo: true,
      turboSteps: 8,
      outputSize: { width: 1920, height: 1088 },
    });
    expect(hd['11']?.['inputs']).toMatchObject({ steps: 8 });
    expect(hd['20']).toEqual({
      class_type: 'MiniMaxH3LatentUpscaleWithModel',
      inputs: { model: ['19', 0], samples: ['12', 0], width: 1920, height: 1088 },
    });
    expect(hd['13']).toMatchObject({
      class_type: 'VAEDecodeTiled',
      inputs: { samples: ['20', 0] },
    });
    expect(hd['15']?.['inputs']).toMatchObject({ images: ['13', 0], audio: ['14', 0] });
  });

  it('uses the H3 reference model inputs and requires model upscaling before creating Wan video', () => {
    const models = {
      unet: 'unet.safetensors',
      clip: 'clip.safetensors',
      videoVae: 'vae.safetensors',
      audioVae: 'audio-vae.safetensors',
      turboLora: null,
      latentUpscaler: 'latent-upscale.safetensors',
      frameUpscaler: 'pixel-upscale.safetensors',
    };
    const common = {
      models,
      prompt: 'Keep the red locomotive in <Picture 1>.',
      width: 1344,
      height: 768,
      length: 124,
      seed: 9,
      outputSize: { width: 1920, height: 1088 },
    };
    const h3 = buildMiniMaxH3ApiPrompt({
      ...common,
      preferTurbo: false,
      referenceInputs: [
        { kind: 'IMAGE', reference: 'in/train.png', label: 'Train' },
        { kind: 'IMAGE', reference: 'in/valley.png', label: 'Valley' },
      ],
    });
    expect(h3['7']).toMatchObject({
      class_type: 'MiniMaxH3ReferenceToVideo',
      inputs: {
        'ref_images.ref_image_0': ['100', 0],
        'ref_images.ref_image_1': ['102', 0],
      },
    });
    expect(h3['100']?.inputs).toEqual({ image: 'in/train.png' });
    expect(h3['102']?.inputs).toEqual({ image: 'in/valley.png' });
    expect(h3['7']?.inputs['prompt']).toContain('<Picture 2> = Valley');
    expect(h3['11']?.inputs).toMatchObject({ steps: 20, scheduler: 'beta' });
    expect(h3['13']?.inputs['samples']).toEqual(['20', 0]);
    const wan = buildWan22ApiPrompt({ ...common, length: 121, firstFrameRef: 'in/train.png' });
    expect(wan['7']).toMatchObject({
      class_type: 'Wan22ImageToVideoLatent',
      inputs: { start_image: ['17', 0] },
    });
    expect(wan['11']?.class_type).toBe('ImageUpscaleWithModel');
    expect(wan['12']?.inputs).toMatchObject({ image: ['11', 0], width: 1920, height: 1088 });
    expect(wan['15']?.inputs).toEqual({ images: ['12', 0], fps: 24 });
  });

  it.each([false, true])('resumes and imports exactly once after restart (lost submit reply: %s)', async (lostReply) => {
    const projectId = 'proj-video-1';
    db = openTestProjectDb(projectId);

    // Seed an existing first-frame PNG asset inside the project
    const frameBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01]);
    const frameHash = createHash('sha256').update(frameBytes).digest('hex');
    const relFramePath = 'assets/objects/first-frame.png';
    mkdirSync(join(tempDir, 'assets', 'objects'), { recursive: true });
    writeFileSync(join(tempDir, relFramePath), frameBytes);

    const assets = new AssetRepository(db);
    const versions = new AssetVersionRepository(db);
    const frameAsset = assets.create({
      projectId,
      type: 'IMAGE',
      name: 'first-frame.png',
      mimeType: 'image/png',
      storagePath: relFramePath,
      sizeBytes: frameBytes.byteLength,
      hashSha256: frameHash,
    });
    const frameVersion = versions.create({
      assetId: frameAsset.id,
      versionNumber: 1,
      storagePath: relFramePath,
      hashSha256: frameHash,
      sizeBytes: frameBytes.byteLength,
      mimeType: 'image/png',
      createdByOperation: 'IMPORT',
    });
    assets.update(frameAsset.id, { currentVersionId: frameVersion.id });

    const generatedMp4 = Buffer.from([
      0x00, 0x00, 0x00, 0x20, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0x00, 0x00, 0x02,
      0x00, 0xaa, 0xbb,
    ]);

    let modelsPrepared = false;
    let postedPrompt: Record<string, unknown> | null = null;
    let historyPollCount = 0;
    let restarted = false;
    let promptSubmitCount = 0;
    let outputDownloadCount = 0;

    const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes('/api/object_info/UNETLoader')) {
        return new Response(
          JSON.stringify({
            UNETLoader: {
              input: {
                required: {
                  unet_name: [
                    modelsPrepared ? ['minimax_h3_fl2va_pruned_int8_convrot.safetensors'] : [],
                  ],
                },
              },
            },
          }),
          { status: 200 },
        );
      }
      if (url.includes('/api/object_info/CLIPLoader')) {
        return new Response(
          JSON.stringify({
            CLIPLoader: {
              input: {
                required: {
                  clip_name: [
                    modelsPrepared ? ['qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors'] : [],
                  ],
                },
              },
            },
          }),
          { status: 200 },
        );
      }
      if (url.includes('/api/object_info/VAELoader')) {
        return new Response(
          JSON.stringify({
            VAELoader: {
              input: {
                required: {
                  vae_name: [
                    modelsPrepared
                      ? [
                          'minimax_h3_video_vae_fp16.safetensors',
                          'minimax_h3_audio_vae_fp32.safetensors',
                        ]
                      : [],
                  ],
                },
              },
            },
          }),
          { status: 200 },
        );
      }
      if (url.includes('/api/object_info/LoraLoaderModelOnly')) {
        return new Response(
          JSON.stringify({
            LoraLoaderModelOnly: {
              input: {
                required: {
                  lora_name: [
                    modelsPrepared
                      ? ['minimax_h3_fl2v_turbo_4step_v1.0_768p_comfyui_bf16.safetensors']
                      : [],
                  ],
                },
              },
            },
          }),
          { status: 200 },
        );
      }
      if (url.includes('/api/upload/image')) {
        return new Response(
          JSON.stringify({
            name: 'uploaded_first.png',
            subfolder: 'hairuibo_video',
            type: 'input',
          }),
          { status: 200 },
        );
      }
      if (url.includes('/api/view') && url.includes('type=input')) {
        return new Response(frameBytes, { status: 200 });
      }
      if (url.includes('/api/prompt')) {
        promptSubmitCount += 1;
        postedPrompt = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
        if (lostReply) throw new Error('POST response was lost');
        return new Response(JSON.stringify({ prompt_id: 'pid-h3-100' }), { status: 200 });
      }
      if (url.includes('/api/history/pid-h3-100')) {
        if (!restarted) return new Response('{}', { status: 200 });
        historyPollCount += 1;
        if (historyPollCount === 1) {
          throw new Error('Colab tunnel disconnected');
        }
        if (historyPollCount === 2) {
          return new Response(JSON.stringify({}), { status: 200 });
        }
        return new Response(
          JSON.stringify({
            'pid-h3-100': {
              status: { status_str: 'success', completed: true, messages: [] },
              outputs: {
                '16': {
                  images: [
                    {
                      filename: 'hairuibo_gen_00001_.mp4',
                      subfolder: 'video',
                      type: 'output',
                    },
                  ],
                },
              },
            },
          }),
          { status: 200 },
        );
      }
      if (url.includes('/api/queue')) {
        return new Response(
          JSON.stringify({ queue_running: [[0, 'pid-h3-100', {}, { hairuibo_video_job: 'job-uuid-1' }]], queue_pending: [] }),
          { status: 200 },
        );
      }
      if (url.includes('/api/view') && url.includes('hairuibo_gen_00001_.mp4')) {
        outputDownloadCount += 1;
        if (outputDownloadCount === 1) throw new Error('Colab tunnel disconnected');
        return new Response(generatedMp4, { status: 200 });
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    const ensureColabModelsReady = vi.fn(async () => {
      modelsPrepared = true;
      return 'minimax_h3_turbo' as const;
    });

    const connection = new ComfyConnection();
    connection.setEndpoint(normalizeComfyEndpoint('127.0.0.1:18188'), 'SESSION');

    const makeRunner = (sessionId: string) => new ComfyVideoRunner({
      connection,
      fetcher,
      getActiveProject: () => ({
        projectId,
        sessionId,
        projectRoot: tempDir,
        readOnly: false,
      }),
      getDb: () => db!,
      getRuntimeIdentity: () => 'colab:original',
      ensureColabModelsReady,
      pollIntervalMs: 5,
      newId: () => 'job-uuid-1',
    });
    const runner = makeRunner('sess-1');

    const initial = await runner.startJob({
      projectId,
      label: '第1段视频',
      prompt: '海岸清晨薄雾中渡轮缓缓入港',
      durationSeconds: 3,
      aspectRatio: '16:9',
      firstFrameAssetId: frameAsset.id,
      firstFrameAssetVersionId: frameVersion.id,
      preferTurbo: true,
    });
    expect(initial.jobId).toBe('job-uuid-1');
    await vi.waitFor(() => expect(promptSubmitCount).toBe(1));
    runner.dispose();
    restarted = true;
    connection.setEndpoint(normalizeComfyEndpoint('127.0.0.1:18189'), 'SESSION');
    const resumed = makeRunner('sess-2');

    await vi.waitFor(() => {
      expect(resumed.getJob('job-uuid-1').status).toBe('SUCCEEDED');
    });

    expect(ensureColabModelsReady).toHaveBeenCalledTimes(1);
    expect(promptSubmitCount).toBe(1);
    expect(outputDownloadCount).toBe(2);
    const doneView = resumed.getJob('job-uuid-1');
    expect(doneView.result).toMatchObject({
      mimeType: 'video/mp4',
      fileName: 'hairuibo_gen_00001_.mp4',
      sizeBytes: generatedMp4.byteLength,
    });
    const outFile = join(tempDir, 'assets', 'generated', 'comfy-video', 'job-uuid-1.mp4');
    expect(existsSync(outFile)).toBe(true);
    expect(readFileSync(outFile)).toEqual(generatedMp4);

    const savedAsset = assets.findByIdAndProject(doneView.result!.assetId, projectId);
    expect(savedAsset?.type).toBe('VIDEO');
    expect(savedAsset?.currentVersionId).toBe(doneView.result!.assetVersionId);
    expect(postedPrompt?.['prompt']).toBeDefined();

    resumed.dispose();
    const reopened = makeRunner('sess-3');
    expect(reopened.getJob('job-uuid-1').result).toEqual(doneView.result);
    expect(promptSubmitCount).toBe(1);
    reopened.dispose();
  });

  it.each(['0.33.0', '0.32.0', 'timeout'])(
    'cancels or times out a job safely: %s',
    async (scenario) => {
      const version = scenario === 'timeout' ? '0.33.0' : scenario;
      const projectId = 'proj-video-cancel';
      db = openTestProjectDb(projectId);
      const canceledUrls: string[] = [];
      let interrupted = false;

      const fetcher = vi.fn(async (url: string) => {
        if (url.includes('system_stats'))
          return new Response(JSON.stringify({ system: { comfyui_version: version } }));
        if (url.includes('/api/queue') || url.includes('/api/interrupt')) {
          canceledUrls.push(url);
        }
        if (url.includes('/api/interrupt')) interrupted = true;
        if (url.includes('/api/object_info/UNETLoader')) {
          return new Response(
            JSON.stringify({
              UNETLoader: {
                input: {
                  required: { unet_name: [['minimax_h3_fl2va_pruned_int8_convrot.safetensors']] },
                },
              },
            }),
            { status: 200 },
          );
        }
        if (url.includes('/api/object_info/CLIPLoader')) {
          return new Response(
            JSON.stringify({
              CLIPLoader: {
                input: {
                  required: { clip_name: [['qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors']] },
                },
              },
            }),
            { status: 200 },
          );
        }
        if (url.includes('/api/object_info/VAELoader')) {
          return new Response(
            JSON.stringify({
              VAELoader: {
                input: { required: { vae_name: [['minimax_h3_video_vae_fp16.safetensors']] } },
              },
            }),
            { status: 200 },
          );
        }
        if (url.includes('/api/object_info/LoraLoaderModelOnly')) {
          return new Response(
            JSON.stringify({ LoraLoaderModelOnly: { input: { required: { lora_name: [[]] } } } }),
            {
              status: 200,
            },
          );
        }
        if (url.includes('/api/prompt')) {
          return new Response(JSON.stringify({ prompt_id: 'pid-cancel-1' }), { status: 200 });
        }
        if (url.includes('/api/history/')) {
          return new Response(JSON.stringify(interrupted ? {
            'pid-cancel-1': { status: { messages: [['execution_interrupted', {}]] } },
          } : {}), { status: 200 });
        }
        if (url.includes('/api/queue')) {
          return new Response(
            JSON.stringify({ queue_running: [[0, 'pid-cancel-1']], queue_pending: [] }),
            {
              status: 200,
            },
          );
        }
        return new Response('{}', { status: 200 });
      });

      const connection = new ComfyConnection();
      connection.setEndpoint(normalizeComfyEndpoint('127.0.0.1:18188'), 'SESSION');

      const runner = new ComfyVideoRunner({
        connection,
        fetcher,
        getActiveProject: () => ({
          projectId,
          sessionId: 'sess-cancel',
          projectRoot: tempDir,
          readOnly: false,
        }),
        getDb: () => db!,
        pollIntervalMs: 10,
        newId: () => 'job-cancel-1',
        executionTimeoutMs: scenario === 'timeout' ? 1 : undefined,
      });

      await runner.startJob({
        projectId,
        label: '可取消任务',
        prompt: '夜景霓虹雨水街景',
        durationSeconds: 3,
      });

      await vi.waitFor(() => {
        expect(runner.getJob('job-cancel-1').promptId).toBe('pid-cancel-1');
      });

      if (scenario === 'timeout') {
        try {
          await new Promise((resolve) => setTimeout(resolve, 30));
          expect(runner.getJob('job-cancel-1').status).toBe('EXECUTING');
          expect(canceledUrls.some((u) => u.includes('/api/interrupt'))).toBe(false);
        } finally {
          runner.dispose();
        }
        return;
      }
      if (version === '0.33.0') {
        await runner.cancelJob('job-cancel-1');
        await vi.waitFor(() => expect(runner.getJob('job-cancel-1').status).toBe('CANCELLED'));
      } else {
        await expect(runner.cancelJob('job-cancel-1')).rejects.toThrow('不支持定向取消');
        expect(runner.getJob('job-cancel-1').status).toBe('EXECUTING');
      }
      expect(canceledUrls.some((u) => u.includes('/api/interrupt'))).toBe(version === '0.33.0');
      runner.dispose();
    },
  );
});
