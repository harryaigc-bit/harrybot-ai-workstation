import type { TelaConfig, TelaModelFamily, TelaRecipeId } from '@hairuibo/ipc-contracts';
export { snapTelaH3Frames } from '@hairuibo/ipc-contracts';

export const TELA_VERSION = 'v0.5.1';
export const TELA_LINUX_ARCHIVE = 'tela-linux-x86_64.tar.gz';
export const TELA_LINUX_SHA256 = '7bc1b9b867c69da75e1ee7537f43bc279816f87f3cc8e76def5c0985e9bd0b7b';
export const TELA_RELEASE_ROOT = `https://github.com/sfumato-ai/tela/releases/download/${TELA_VERSION}`;
export const TELA_REMOTE_RUNTIME = '/content/tela-runtime';
export const TELA_REMOTE_MODELS = '/content/local-models';
export const TELA_REMOTE_PORT = 8765;
export const TELA_COLAB_LOCAL_PORT = 18765;

export function resolveTelaWindowOptions(
  frames: number,
  config: Pick<TelaConfig, 'backend' | 'enableSpark' | 'localVramBudgetGb'>,
  vramTotalMb: number | null,
): { window_frames: number; window_overlap: number; window_blend: 'warmup'; window_rope: 'local' } | undefined {
  const highVram = config.backend === 'COLAB' ||
    ((vramTotalMb ?? 0) >= 20_000 && (config.localVramBudgetGb ?? 24) > 16);
  const wide = config.enableSpark && highVram;
  if (frames <= (wide ? 362 : 243)) return undefined;
  return { window_frames: wide ? 243 : 141, window_overlap: 39, window_blend: 'warmup', window_rope: 'local' };
}

export interface TelaModelFile {
  readonly key: string;
  readonly relativePath: string;
  readonly source: string;
  readonly revision: string;
  readonly remotePath: string;
  readonly size: number;
}

interface ModelChoice {
  readonly required: TelaModelFile;
  readonly alternatives: readonly TelaModelFile[];
}

const INT4 = 'sfumato-ai/MiniMax-H3-INT4';
const INT4_REV = '7b3aca37f1a8447cf60e64108a0e6ae12a5cec2b';
const COMFY = 'Comfy-Org/MiniMax-H3';
const COMFY_REV = '4b53a35191437de05370da548e59aeabe2a5a09a';
const PIKA = 'Pika-Labs/Pika-H3-Flex';
const PIKA_REV = 'ca45d99f9b1d1859ffb9dc1cd6bfaaa994257f56';

export const TELA_CHECKPOINTS: Readonly<Record<TelaModelFamily, string>> = {
  fl2va: 'minimax-h3-fl2va-int4.safetensors',
  ref2va: 'minimax-h3-ref2va-int4.safetensors',
};
export const TELA_FL2VA_INT8_CHECKPOINT = 'minimax_h3_fl2va_pruned_int8_convrot.safetensors';
export const TELA_REF2VA_INT8_CHECKPOINT = 'minimax_h3_ref2va_pruned_int8_convrot.safetensors';
export const TELA_INT8_CHECKPOINTS: Readonly<Record<TelaModelFamily, string>> = {
  fl2va: TELA_FL2VA_INT8_CHECKPOINT,
  ref2va: TELA_REF2VA_INT8_CHECKPOINT,
};

const FL_LORA = 'minimax_h3_fl2v_turbo_8step_v1.0_comfyui_bf16.safetensors';
const REF_LORA = 'pika_h3_flex_ref2va_comfy_bf16.safetensors';
export const TELA_FAST_LORAS: Readonly<Record<TelaModelFamily, string>> = {
  fl2va: FL_LORA,
  ref2va: REF_LORA,
};
const FL_KNOTS = '1.0,0.976744,0.947368,0.909091,0.857143,0.782609,0.666667,0.461538,0.0';

function comfyFile(key: string, relativePath: string, size: number): TelaModelFile {
  return { key, relativePath, source: COMFY, revision: COMFY_REV, remotePath: relativePath, size };
}

export function modelsFor(
  family: TelaModelFamily,
  recipe: TelaRecipeId,
  gpu: 'L4' | 'G4',
): readonly ModelChoice[] {
  const checkpoint = TELA_CHECKPOINTS[family];
  const encoder = 'text_encoders/qwen3vl_32b_minimax_h3_int4.safetensors';
  const files: ModelChoice[] = [
    {
      required: {
        key: family,
        relativePath: `diffusion_models/${checkpoint}`,
        source: INT4,
        revision: INT4_REV,
        remotePath: `dit/${checkpoint}`,
        size: family === 'fl2va' ? 11776375210 : 11773628456,
      },
      alternatives: [],
    },
    {
      required: {
        key: 'encoder',
        relativePath: encoder,
        source: INT4,
        revision: INT4_REV,
        remotePath: encoder,
        size: 14725124160,
      },
      alternatives:
        gpu === 'G4'
          ? [
              comfyFile(
                'encoder',
                'text_encoders/qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors',
                15687142551,
              ),
            ]
          : [],
    },
    {
      required: comfyFile(
        'video-vae',
        'vae/minimax_h3_video_vae_int8_convrot.safetensors',
        2811065184,
      ),
      alternatives: [],
    },
    {
      required: comfyFile('audio-vae', 'vae/minimax_h3_audio_vae_fp32.safetensors', 605254808),
      alternatives: [],
    },
  ];
  if (recipe === 'fast_8s_lora') {
    const required =
      family === 'fl2va'
        ? comfyFile('fl2va-lora', `loras/${FL_LORA}`, 1956193000)
        : {
            key: 'ref2va-lora',
            relativePath: `loras/${REF_LORA}`,
            source: PIKA,
            revision: PIKA_REV,
            remotePath: `comfy/loras/${REF_LORA}`,
            size: 1956172176,
          };
    files.push({ required, alternatives: [] });
  }
  return files;
}

export function validateDriveRoot(path: string): string {
  const normalized = path.trim().replace(/\/+$/u, '');
  const prefix = '/content/drive/MyDrive/';
  if (
    !normalized.startsWith(prefix) ||
    normalized
      .slice(prefix.length)
      .split('/')
      .some(
        (part) =>
          !part ||
          part === '.' ||
          part === '..' ||
          [...part].some(
            (character) =>
              character === '\\' || character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127,
          ),
      )
  ) {
    throw new Error('Tela 云盘目录必须是 /content/drive/MyDrive 下的专用子目录。');
  }
  return normalized;
}

export function serveArguments(
  modelsDir: string,
  family: TelaModelFamily,
  recipe: TelaRecipeId,
  port: number,
  vramBudgetGb?: number | null,
  checkpoint = TELA_CHECKPOINTS[family],
  enableSpark = true,
): string[] {
  const args = [
    'serve',
    '--models',
    modelsDir,
    '--checkpoint',
    checkpoint,
    '--quant',
    checkpoint === TELA_INT8_CHECKPOINTS[family] ? 'dit=int8' : 'dit=w4a8',
    '--quant',
    'vae-video-dec=int8',
    '--listen',
    `127.0.0.1:${port}`,
  ];
  args.push('--spark', enableSpark ? 'on' : 'off');
  if (vramBudgetGb) {
    args.push('--vram-budget', `${vramBudgetGb}gb`);
  }
  if (recipe === 'quality_25s') {
    args.push('--steps', '25', '--lora', 'none');
  } else if (family === 'fl2va') {
    args.push(
      '--lora',
      `${FL_LORA}:1.0:branch`,
      '--sampler',
      'euler',
      '--cfg',
      '1.0',
      '--shift',
      '6/3',
      '--knots',
      FL_KNOTS,
    );
  } else {
    args.push('--lora', `${REF_LORA}:1.0:branch`);
  }
  return args;
}
