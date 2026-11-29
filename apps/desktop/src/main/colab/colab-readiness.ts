import type { ColabVideoPresetId } from '@hairuibo/ipc-contracts';
import { getPresetModelSpecs, isH3HdPreset } from './colab-models';
import { COMFYUI_ERROR_CODES, HairuiboError } from '@hairuibo/error-codes';

function readinessError(message: string): HairuiboError {
  return new HairuiboError(COMFYUI_ERROR_CODES.COMFYUI_OPERATION_FAILED, message);
}

const VIDEO_NODES = [
  'MiniMaxH3ImageToVideo',
  'UNETLoader',
  'CLIPLoader',
  'VAELoader',
  'RandomNoise',
  'BasicGuider',
  'KSamplerSelect',
  'BasicScheduler',
  'SamplerCustomAdvanced',
  'VAEDecode',
  'VAEDecodeAudio',
  'CreateVideo',
  'SaveVideo',
] as const;

/** Check the actual endpoint before exposing it as ready to generate. */
export async function verifyColabVideoEndpoint(
  fetcher: typeof fetch,
  baseUrl: string,
  preset: ColabVideoPresetId,
): Promise<void> {
  if (preset === 'none') return;
  const response = await fetcher(new URL('/api/object_info', baseUrl).toString(), {
    redirect: 'error',
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok)
    throw readinessError(`无法检查云端视频环境（HTTP ${response.status}），请重新连接。`);
  const raw: unknown = await response.json();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw readinessError('云端未返回有效的视频节点信息，请重新准备环境。');
  }
  const catalog = raw as Record<string, { input?: { required?: Record<string, unknown> } }>;
  const nodes: string[] =
    preset === 'wan22_5b_hd'
      ? [
          'UNETLoader',
          'CLIPLoader',
          'VAELoader',
          'ModelSamplingSD3',
          'CLIPTextEncode',
          'Wan22ImageToVideoLatent',
          'LoadImage',
          'KSampler',
          'VAEDecodeTiled',
          'UpscaleModelLoader',
          'ImageUpscaleWithModel',
          'ImageScale',
          'CreateVideo',
          'SaveVideo',
        ]
      : [...VIDEO_NODES];
  if (preset === 'minimax_h3_reference_hd') {
    nodes.push(
      'MiniMaxH3ReferenceToVideo',
      'MiniMaxH3AddGuide',
      'LoadImage',
      'LoadVideo',
      'GetVideoComponents',
      'LoadAudio',
    );
  }
  if (preset === 'minimax_h3_turbo' || preset === 'minimax_h3_balanced_hd')
    nodes.push('LoraLoaderModelOnly');
  if (isH3HdPreset(preset)) {
    nodes.push('LatentUpscaleModelLoader', 'MiniMaxH3LatentUpscaleWithModel', 'VAEDecodeTiled');
  }
  const missing = nodes.filter((name) => !catalog[name]);
  if (missing.length) {
    throw readinessError(
      `云端缺少视频生成节点：${missing.join('、')}。请更新远端 ComfyUI 后重试。`,
    );
  }
  const fields: Record<string, readonly [string, string]> = {
    diffusion_models: ['UNETLoader', 'unet_name'],
    text_encoders: ['CLIPLoader', 'clip_name'],
    upscale_models: ['UpscaleModelLoader', 'model_name'],
    latent_upscale_models: ['LatentUpscaleModelLoader', 'model_name'],
    vae: ['VAELoader', 'vae_name'],
    loras: ['LoraLoaderModelOnly', 'lora_name'],
  };
  const missingModels = getPresetModelSpecs(preset).filter((spec) => {
    const field = fields[spec.category];
    if (!field) return true;
    const value = catalog[field[0]]?.input?.required?.[field[1]];
    const choices: unknown = Array.isArray(value)
      ? value[0] === 'COMBO'
        ? value[1]?.options
        : value[0]
      : undefined;
    return (
      !Array.isArray(choices) ||
      !choices.some(
        (name: unknown) =>
          typeof name === 'string' &&
          name.replaceAll('\\', '/').split('/').at(-1) === spec.filename,
      )
    );
  });
  if (missingModels.length) {
    throw readinessError(
      `ComfyUI 尚未识别 ${missingModels.length} 个视频模型，请检查模型目录并重新准备云端。`,
    );
  }
}
