import { createHash, randomUUID } from 'node:crypto';
import type { ComfyConnection } from './comfy-connection';
import { uploadAndVerifyInput, type ComfyFetch } from './comfy-uploader';
import { postPrompt, readHistory, readOutputBytes, deleteQueued } from './comfy-runtime-api';
import { registerSheetUpscaler, type SheetUpscaler } from '../agent/character-sheet';
import { AgentError } from '../agent/contracts';

export function installedUpscaleModels(body: unknown): string[] {
  const field = (
    body as { UpscaleModelLoader?: { input?: { required?: { model_name?: unknown[] } } } } | null
  )?.UpscaleModelLoader?.input?.required?.model_name;
  const options = Array.isArray(field?.[0])
    ? field[0]
    : field?.[0] === 'COMBO'
      ? (field[1] as { options?: unknown } | undefined)?.options
      : null;
  return Array.isArray(options)
    ? options.filter((name): name is string => typeof name === 'string' && !/[\\/\0]/.test(name))
    : [];
}

/** Reuses the user's connected ComfyUI session and installed SR weights; never a diffusion redraw. */
export function registerComfySheetUpscaler(
  connection: ComfyConnection,
  fetcher: ComfyFetch,
): () => void {
  return registerSheetUpscaler(createComfySheetUpscaler(connection, fetcher));
}

export function createComfySheetUpscaler(
  connection: Pick<ComfyConnection, 'endpoint' | 'revision'>,
  fetcher: ComfyFetch,
): (signal: AbortSignal) => Promise<SheetUpscaler | null> {
  return async (signal: AbortSignal) => {
    const endpoint = connection.endpoint;
    if (!endpoint) return null;
    const revision = connection.revision;
    const check = (): void => {
      signal.throwIfAborted();
      if (connection.revision !== revision)
        throw new AgentError('UPSCALER_CHANGED', '超分连接已改变。');
    };
    const response = await fetcher(
      new URL('api/object_info/UpscaleModelLoader', endpoint.baseUrl).href,
      {
        method: 'GET',
        redirect: 'error',
        signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
      },
    );
    if (!response.ok) throw new AgentError('UPSCALER_UNAVAILABLE', 'ComfyUI 超分节点不可用。');
    const names = installedUpscaleModels(await response.json());
    const model =
      names.find((name) => /4x-UltraSharp/i.test(name)) ??
      names.find((name) => /RealESRGAN_x4plus/i.test(name));
    if (!model)
      throw new AgentError('UPSCALER_UNAVAILABLE', '需要安装 UltraSharp 或 RealESRGAN 超分模型。');
    return {
      model,
      run: async (bytes, parentSignal) => {
        check();
        const taskSignal = AbortSignal.any([parentSignal, AbortSignal.timeout(240000)]);
        const id = randomUUID();
        const staged = await uploadAndVerifyInput(
          fetcher,
          endpoint,
          {
            subfolder: 'hairuibo-character-crops',
            filename: `${id}.png`,
            bytes,
            hashSha256: createHash('sha256').update(bytes).digest('hex'),
          },
          taskSignal,
        );
        check();
        const graph = {
          '1': { class_type: 'LoadImage', inputs: { image: staged.reference } },
          '2': { class_type: 'UpscaleModelLoader', inputs: { model_name: model } },
          '3': {
            class_type: 'ImageUpscaleWithModel',
            inputs: { upscale_model: ['2', 0], image: ['1', 0] },
          },
          '4': {
            class_type: 'SaveImage',
            inputs: { images: ['3', 0], filename_prefix: `hairuibo-character-sr/${id}` },
          },
        };
        const { promptId } = await postPrompt(
          fetcher,
          endpoint,
          { output: graph, workflow: {}, clientId: id },
          taskSignal,
        );
        try {
          for (;;) {
            taskSignal.throwIfAborted();
            check();
            const history = await readHistory(fetcher, endpoint, promptId, taskSignal);
            if (history?.state === 'FAILED' || history?.state === 'CANCELLED')
              throw new AgentError(
                'UPSCALE_FAILED',
                'ComfyUI 超分执行未完成，原始总图与裁片保留。',
              );
            if (history?.state === 'SUCCEEDED') {
              const output = history.outputs.find(
                (item) => item.nodeId === '4' && item.mimeType === 'image/png',
              );
              if (!output) throw new AgentError('UPSCALE_FAILED', '超分没有返回 PNG 图片。');
              const result = await readOutputBytes(
                fetcher,
                endpoint,
                output,
                taskSignal,
                64 * 1024 * 1024,
              );
              check();
              return Buffer.from(result);
            }
            await new Promise<void>((resolve) => {
              const timer = setTimeout(done, 500);
              function done(): void {
                clearTimeout(timer);
                taskSignal.removeEventListener('abort', done);
                resolve();
              }
              taskSignal.addEventListener('abort', done, { once: true });
            });
          }
        } catch (error) {
          // Only remove our own queued prompt; never interrupt another user's running work.
          await deleteQueued(fetcher, endpoint, promptId, AbortSignal.timeout(5000)).catch(
            () => undefined,
          );
          throw error;
        }
      },
    };
  };
}
