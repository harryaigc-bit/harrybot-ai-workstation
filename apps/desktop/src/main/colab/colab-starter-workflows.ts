/**
 * Built-in MiniMax H3 ComfyUI UI-format starter workflows provisioned into
 * `<comfyDir>/user/default/workflows/` on the remote Colab instance so users immediately see
 * ready-to-run T2V, First-Last-Frame I2V, and 4-Step Turbo workflows in ComfyUI's sidebar.
 */
import type { JsonValue } from '@hairuibo/workflow-domain';
import { getPresetModelSpecs } from './colab-models';
// Native templates adapted from Comfy-Org/workflow_templates (MIT); source revisions are in each graph.
import h3Reference from './colab-template-h3-reference.json';
import wan22 from './colab-template-wan22-hd.json';

export interface ColabStarterWorkflow {
  readonly filename: string;
  readonly jsonText: string;
}

const UNET_DEFAULT = 'minimax_h3_fl2va_pruned_int8_convrot.safetensors';
const CLIP_DEFAULT = 'qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors';
const VIDEO_VAE_DEFAULT = 'minimax_h3_video_vae_fp16.safetensors';
const AUDIO_VAE_DEFAULT = 'minimax_h3_audio_vae_fp32.safetensors';
const HD_UPSCALER = getPresetModelSpecs('minimax_h3_quality_hd').find(
  (spec) => spec.category === 'latent_upscale_models',
)?.filename;
const BALANCED_LORA = getPresetModelSpecs('minimax_h3_balanced_hd').find(
  (spec) => spec.category === 'loras',
)?.filename;
const TURBO_LORA_DEFAULT = 'minimax_h3_fl2v_turbo_4step_v1.0_768p_comfyui_bf16.safetensors';

function buildH3UiWorkflow(options: {
  readonly id: string;
  readonly prompt: string;
  readonly durationSec: number;
  readonly withFrames: boolean;
  readonly withTurboLora: boolean;
  readonly balanced?: boolean;
  readonly withUpscale?: boolean;
  readonly filenamePrefix: string;
}): Record<string, JsonValue> {
  const steps = options.balanced ? 8 : options.withTurboLora ? 4 : 20;
  const decodeType = options.withUpscale ? 'VAEDecodeTiled' : 'VAEDecode';
  const nodes: JsonValue[] = [];
  const links: JsonValue[] = [];
  let linkId = 1;
  const addLink = (
    fromId: number,
    fromSlot: number,
    toId: number,
    toSlot: number,
    type: string,
  ): number => {
    const id = linkId++;
    links.push([id, fromId, fromSlot, toId, toSlot, type]);
    return id;
  };

  // Core node IDs:
  // 1: UNETLoader, 2: CLIPLoader, 3: VAELoader (video), 4: VAELoader (audio),
  // 5: PrimitiveFloat (duration), 6: ComfyMathExpression, 7: ResolutionSelector,
  // 8: MiniMaxH3ImageToVideo, 9: RandomNoise, 10: KSamplerSelect, 11: BasicGuider,
  // 12: BasicScheduler, 13: SamplerCustomAdvanced, 14: VAEDecode, 15: VAEDecodeAudio,
  // 16: CreateVideo, 17: SaveVideo
  // Optional: 18: LoraLoaderModelOnly, 19: LoadImage (first), 20: LoadImage (last)

  const clipOut = addLink(2, 0, 8, 0, 'CLIP');
  const vaeCondOut = addLink(3, 0, 8, 1, 'VAE');
  const vaeDecodeOut = addLink(3, 0, 14, 1, 'VAE');
  const audioVaeDecodeOut = addLink(4, 0, 15, 1, 'VAE');
  const durLink = addLink(5, 0, 6, 0, 'FLOAT');
  const lengthLink = addLink(6, 1, 8, 7, 'INT');
  const widthLink = addLink(7, 0, 8, 5, 'INT');
  const heightLink = addLink(7, 1, 8, 6, 'INT');

  const modelSourceId = options.withTurboLora ? 18 : 1;
  const unetToLoraLink = options.withTurboLora ? addLink(1, 0, 18, 0, 'MODEL') : null;
  const modelToGuiderLink = addLink(modelSourceId, 0, 11, 0, 'MODEL');
  const modelToSchedulerLink = addLink(modelSourceId, 0, 12, 0, 'MODEL');

  const condToGuiderLink = addLink(8, 0, 11, 1, 'CONDITIONING');
  const latentToSamplerLink = addLink(8, 1, 13, 4, 'LATENT');
  const noiseToSamplerLink = addLink(9, 0, 13, 0, 'NOISE');
  const guiderToSamplerLink = addLink(11, 0, 13, 1, 'GUIDER');
  const samplerToCustomLink = addLink(10, 0, 13, 2, 'SAMPLER');
  const sigmasToCustomLink = addLink(12, 0, 13, 3, 'SIGMAS');
  const latentToVaeLink = addLink(options.withUpscale ? 22 : 13, 0, 14, 0, 'LATENT');
  const upscaleModelLink = options.withUpscale
    ? addLink(21, 0, 22, 0, 'LATENT_UPSCALE_MODEL')
    : null;
  const latentToUpscaleLink = options.withUpscale ? addLink(13, 0, 22, 1, 'LATENT') : null;
  const latentToAudioVaeLink = addLink(13, 0, 15, 0, 'LATENT');
  const imgToVideoLink = addLink(14, 0, 16, 0, 'IMAGE');
  const audioToVideoLink = addLink(15, 0, 16, 1, 'AUDIO');
  const videoToSaveLink = addLink(16, 0, 17, 0, 'VIDEO');

  const firstFrameLink = options.withFrames ? addLink(19, 0, 8, 2, 'IMAGE') : null;
  const lastFrameLink = options.withFrames ? addLink(20, 0, 8, 3, 'IMAGE') : null;

  nodes.push(
    {
      id: 1,
      type: 'UNETLoader',
      pos: [-1800, 200],
      size: [460, 82],
      flags: {},
      order: 0,
      mode: 0,
      inputs: [
        { name: 'unet_name', type: 'COMBO', widget: { name: 'unet_name' }, link: null },
        { name: 'weight_dtype', type: 'COMBO', widget: { name: 'weight_dtype' }, link: null },
      ],
      outputs: [
        {
          name: 'MODEL',
          type: 'MODEL',
          links:
            unetToLoraLink !== null ? [unetToLoraLink] : [modelToGuiderLink, modelToSchedulerLink],
        },
      ],
      properties: { 'Node name for S&R': 'UNETLoader' },
      widgets_values: [UNET_DEFAULT, 'default'],
    },
    {
      id: 2,
      type: 'CLIPLoader',
      pos: [-1800, 330],
      size: [460, 106],
      flags: {},
      order: 1,
      mode: 0,
      inputs: [
        { name: 'clip_name', type: 'COMBO', widget: { name: 'clip_name' }, link: null },
        { name: 'type', type: 'COMBO', widget: { name: 'type' }, link: null },
        { name: 'device', type: 'COMBO', widget: { name: 'device' }, link: null },
      ],
      outputs: [{ name: 'CLIP', type: 'CLIP', links: [clipOut] }],
      properties: { 'Node name for S&R': 'CLIPLoader' },
      widgets_values: [CLIP_DEFAULT, 'minimax', 'default'],
    },
    {
      id: 3,
      type: 'VAELoader',
      pos: [-1800, 480],
      size: [460, 58],
      flags: {},
      order: 2,
      mode: 0,
      title: 'Video VAE',
      inputs: [{ name: 'vae_name', type: 'COMBO', widget: { name: 'vae_name' }, link: null }],
      outputs: [{ name: 'VAE', type: 'VAE', links: [vaeCondOut, vaeDecodeOut] }],
      properties: { 'Node name for S&R': 'VAELoader' },
      widgets_values: [VIDEO_VAE_DEFAULT],
    },
    {
      id: 4,
      type: 'VAELoader',
      pos: [-1800, 580],
      size: [460, 58],
      flags: {},
      order: 3,
      mode: 0,
      title: 'Audio VAE',
      inputs: [{ name: 'vae_name', type: 'COMBO', widget: { name: 'vae_name' }, link: null }],
      outputs: [{ name: 'VAE', type: 'VAE', links: [audioVaeDecodeOut] }],
      properties: { 'Node name for S&R': 'VAELoader' },
      widgets_values: [AUDIO_VAE_DEFAULT],
    },
    {
      id: 5,
      type: 'PrimitiveFloat',
      pos: [-1800, 700],
      size: [260, 62],
      flags: {},
      order: 4,
      mode: 0,
      title: '视频时长（秒）',
      inputs: [{ name: 'value', type: 'FLOAT', widget: { name: 'value' }, link: null }],
      outputs: [{ name: 'FLOAT', type: 'FLOAT', links: [durLink] }],
      properties: { 'Node name for S&R': 'PrimitiveFloat' },
      widgets_values: [options.durationSec],
    },
    {
      id: 6,
      type: 'ComfyMathExpression',
      pos: [-1480, 700],
      size: [360, 140],
      flags: {},
      order: 8,
      mode: 0,
      inputs: [
        { label: 'a', name: 'values.a', type: 'FLOAT,INT,BOOLEAN', link: durLink },
        { name: 'expression', type: 'STRING', widget: { name: 'expression' }, link: null },
      ],
      outputs: [
        { name: 'FLOAT', type: 'FLOAT', links: [] },
        { name: 'INT', type: 'INT', links: [lengthLink] },
        { name: 'BOOL', type: 'BOOLEAN', links: [] },
      ],
      properties: { 'Node name for S&R': 'ComfyMathExpression' },
      widgets_values: ['max(5, round(a * 24)) + (5 - (max(5, round(a * 24)) % 17)) % 17'],
    },
    {
      id: 7,
      type: 'ResolutionSelector',
      pos: [-1060, 700],
      size: [270, 150],
      flags: {},
      order: 5,
      mode: 0,
      inputs: [
        { name: 'aspect_ratio', type: 'COMBO', widget: { name: 'aspect_ratio' }, link: null },
        { name: 'megapixels', type: 'FLOAT', widget: { name: 'megapixels' }, link: null },
        { name: 'multiple', type: 'INT', widget: { name: 'multiple' }, link: null },
      ],
      outputs: [
        { name: 'INT', type: 'INT', links: [widthLink] },
        { name: 'INT', type: 'INT', links: [heightLink] },
      ],
      properties: { 'Node name for S&R': 'ResolutionSelector' },
      widgets_values: ['16:9 (Widescreen)', options.withUpscale ? 0.98 : 0.4, 32],
    },
    {
      id: 8,
      type: 'MiniMaxH3ImageToVideo',
      pos: [-1060, 180],
      size: [420, 480],
      flags: {},
      order: 10,
      mode: 0,
      inputs: [
        { name: 'clip', type: 'CLIP', link: clipOut },
        { name: 'vae', type: 'VAE', link: vaeCondOut },
        { name: 'first_frame', shape: 7, type: 'IMAGE', link: firstFrameLink },
        { name: 'last_frame', shape: 7, type: 'IMAGE', link: lastFrameLink },
        { name: 'prompt', type: 'STRING', widget: { name: 'prompt' }, link: null },
        { name: 'width', type: 'INT', widget: { name: 'width' }, link: widthLink },
        { name: 'height', type: 'INT', widget: { name: 'height' }, link: heightLink },
        { name: 'length', type: 'INT', widget: { name: 'length' }, link: lengthLink },
      ],
      outputs: [
        { name: 'positive', type: 'CONDITIONING', links: [condToGuiderLink] },
        { name: 'Latent', type: 'LATENT', links: [latentToSamplerLink] },
      ],
      properties: { 'Node name for S&R': 'MiniMaxH3ImageToVideo' },
      widgets_values: [options.prompt, 864, 480, 73],
    },
    {
      id: 9,
      type: 'RandomNoise',
      pos: [-580, 180],
      size: [320, 82],
      flags: {},
      order: 6,
      mode: 0,
      inputs: [{ name: 'noise_seed', type: 'INT', widget: { name: 'noise_seed' }, link: null }],
      outputs: [{ name: 'NOISE', type: 'NOISE', links: [noiseToSamplerLink] }],
      properties: { 'Node name for S&R': 'RandomNoise' },
      widgets_values: [123456789, 'randomize'],
    },
    {
      id: 10,
      type: 'KSamplerSelect',
      pos: [-580, 400],
      size: [320, 58],
      flags: {},
      order: 7,
      mode: 0,
      inputs: [
        { name: 'sampler_name', type: 'COMBO', widget: { name: 'sampler_name' }, link: null },
      ],
      outputs: [{ name: 'SAMPLER', type: 'SAMPLER', links: [samplerToCustomLink] }],
      properties: { 'Node name for S&R': 'KSamplerSelect' },
      widgets_values: ['res_multistep'],
    },
    {
      id: 11,
      type: 'BasicGuider',
      pos: [-580, 300],
      size: [320, 60],
      flags: {},
      order: 11,
      mode: 0,
      inputs: [
        { name: 'model', type: 'MODEL', link: modelToGuiderLink },
        { name: 'conditioning', type: 'CONDITIONING', link: condToGuiderLink },
      ],
      outputs: [{ name: 'GUIDER', type: 'GUIDER', links: [guiderToSamplerLink] }],
      properties: { 'Node name for S&R': 'BasicGuider' },
      widgets_values: [],
    },
    {
      id: 12,
      type: 'BasicScheduler',
      pos: [-580, 500],
      size: [320, 106],
      flags: {},
      order: 9,
      mode: 0,
      inputs: [
        { name: 'model', type: 'MODEL', link: modelToSchedulerLink },
        { name: 'scheduler', type: 'COMBO', widget: { name: 'scheduler' }, link: null },
        { name: 'steps', type: 'INT', widget: { name: 'steps' }, link: null },
        { name: 'denoise', type: 'FLOAT', widget: { name: 'denoise' }, link: null },
      ],
      outputs: [{ name: 'SIGMAS', type: 'SIGMAS', links: [sigmasToCustomLink] }],
      properties: { 'Node name for S&R': 'BasicScheduler' },
      widgets_values: ['simple', steps, 1],
    },
    {
      id: 13,
      type: 'SamplerCustomAdvanced',
      pos: [-200, 260],
      size: [240, 130],
      flags: {},
      order: 12,
      mode: 0,
      inputs: [
        { name: 'noise', type: 'NOISE', link: noiseToSamplerLink },
        { name: 'guider', type: 'GUIDER', link: guiderToSamplerLink },
        { name: 'sampler', type: 'SAMPLER', link: samplerToCustomLink },
        { name: 'sigmas', type: 'SIGMAS', link: sigmasToCustomLink },
        { name: 'latent_image', type: 'LATENT', link: latentToSamplerLink },
      ],
      outputs: [
        {
          name: 'output',
          type: 'LATENT',
          links: [latentToUpscaleLink ?? latentToVaeLink, latentToAudioVaeLink],
        },
        { name: 'denoised_output', type: 'LATENT', links: [] },
      ],
      properties: { 'Node name for S&R': 'SamplerCustomAdvanced' },
      widgets_values: [],
    },
    {
      id: 14,
      type: decodeType,
      pos: [100, 240],
      size: [210, 58],
      flags: {},
      order: 13,
      mode: 0,
      inputs: [
        { name: 'samples', type: 'LATENT', link: latentToVaeLink },
        { name: 'vae', type: 'VAE', link: vaeDecodeOut },
        ...(options.withUpscale
          ? ['tile_size', 'overlap', 'temporal_size', 'temporal_overlap'].map((name) => ({
              name,
              type: 'INT',
              widget: { name },
              link: null,
            }))
          : []),
      ],
      outputs: [{ name: 'IMAGE', type: 'IMAGE', links: [imgToVideoLink] }],
      properties: { 'Node name for S&R': decodeType },
      widgets_values: options.withUpscale ? [512, 64, 64, 8] : [],
    },
    {
      id: 15,
      type: 'VAEDecodeAudio',
      pos: [100, 340],
      size: [210, 58],
      flags: {},
      order: 14,
      mode: 0,
      inputs: [
        { name: 'samples', type: 'LATENT', link: latentToAudioVaeLink },
        { name: 'vae', type: 'VAE', link: audioVaeDecodeOut },
      ],
      outputs: [{ name: 'AUDIO', type: 'AUDIO', links: [audioToVideoLink] }],
      properties: { 'Node name for S&R': 'VAEDecodeAudio' },
      widgets_values: [],
    },
    {
      id: 16,
      type: 'CreateVideo',
      pos: [370, 260],
      size: [260, 110],
      flags: {},
      order: 15,
      mode: 0,
      inputs: [
        { name: 'images', type: 'IMAGE', link: imgToVideoLink },
        { name: 'audio', shape: 7, type: 'AUDIO', link: audioToVideoLink },
        { name: 'fps', type: 'FLOAT', widget: { name: 'fps' }, link: null },
        { name: 'bit_depth', shape: 7, type: 'INT', widget: { name: 'bit_depth' }, link: null },
      ],
      outputs: [{ name: 'VIDEO', type: 'VIDEO', links: [videoToSaveLink] }],
      properties: { 'Node name for S&R': 'CreateVideo' },
      widgets_values: [24, 8],
    },
    {
      id: 17,
      type: 'SaveVideo',
      pos: [690, 260],
      size: [360, 120],
      flags: {},
      order: 16,
      mode: 0,
      inputs: [
        { name: 'video', type: 'VIDEO', link: videoToSaveLink },
        {
          name: 'filename_prefix',
          type: 'STRING',
          widget: { name: 'filename_prefix' },
          link: null,
        },
        { name: 'format', type: 'COMBO', widget: { name: 'format' }, link: null },
        { name: 'codec', type: 'COMFY_DYNAMICCOMBO_V3', widget: { name: 'codec' }, link: null },
      ],
      outputs: [{ name: 'video', type: 'VIDEO', links: null }],
      properties: { 'Node name for S&R': 'SaveVideo' },
      widgets_values: [options.filenamePrefix, 'auto', 'auto'],
    },
  );

  if (options.withTurboLora && unetToLoraLink !== null) {
    nodes.push({
      id: 18,
      type: 'LoraLoaderModelOnly',
      pos: [-1260, 180],
      size: [360, 82],
      flags: {},
      order: 4,
      mode: 0,
      title: `MiniMax H3 ${steps}-Step LoRA`,
      inputs: [
        { name: 'model', type: 'MODEL', link: unetToLoraLink },
        { name: 'lora_name', type: 'COMBO', widget: { name: 'lora_name' }, link: null },
        { name: 'strength_model', type: 'FLOAT', widget: { name: 'strength_model' }, link: null },
      ],
      outputs: [{ name: 'MODEL', type: 'MODEL', links: [modelToGuiderLink, modelToSchedulerLink] }],
      properties: { 'Node name for S&R': 'LoraLoaderModelOnly' },
      widgets_values: [
        options.balanced ? (BALANCED_LORA ?? TURBO_LORA_DEFAULT) : TURBO_LORA_DEFAULT,
        1,
      ],
    });
  }

  if (options.withFrames && firstFrameLink !== null && lastFrameLink !== null) {
    nodes.push(
      {
        id: 19,
        type: 'LoadImage',
        pos: [-1440, 180],
        size: [280, 260],
        flags: {},
        order: 4,
        mode: 0,
        title: '首帧图（First Frame）',
        inputs: [
          { name: 'image', type: 'COMBO', widget: { name: 'image' }, link: null },
          { name: 'upload', type: 'IMAGEUPLOAD', widget: { name: 'upload' }, link: null },
        ],
        outputs: [
          { name: 'IMAGE', type: 'IMAGE', links: [firstFrameLink] },
          { name: 'MASK', type: 'MASK', links: null },
        ],
        properties: { 'Node name for S&R': 'LoadImage' },
        widgets_values: ['example.png', 'image'],
      },
      {
        id: 20,
        type: 'LoadImage',
        pos: [-1440, 480],
        size: [280, 260],
        flags: {},
        order: 5,
        mode: 0,
        title: '尾帧图（Last Frame，可断开）',
        inputs: [
          { name: 'image', type: 'COMBO', widget: { name: 'image' }, link: null },
          { name: 'upload', type: 'IMAGEUPLOAD', widget: { name: 'upload' }, link: null },
        ],
        outputs: [
          { name: 'IMAGE', type: 'IMAGE', links: [lastFrameLink] },
          { name: 'MASK', type: 'MASK', links: null },
        ],
        properties: { 'Node name for S&R': 'LoadImage' },
        widgets_values: ['example.png', 'image'],
      },
    );
  }

  if (options.withUpscale && upscaleModelLink !== null && latentToUpscaleLink !== null) {
    nodes.push(
      {
        id: 21,
        type: 'LatentUpscaleModelLoader',
        pos: [-280, 630],
        size: [370, 90],
        flags: {},
        order: 14,
        mode: 0,
        inputs: [{ name: 'model_name', type: 'COMBO', widget: { name: 'model_name' }, link: null }],
        outputs: [
          { name: 'LATENT_UPSCALE_MODEL', type: 'LATENT_UPSCALE_MODEL', links: [upscaleModelLink] },
        ],
        widgets_values: [HD_UPSCALER ?? ''],
      },
      {
        id: 22,
        type: 'MiniMaxH3LatentUpscaleWithModel',
        pos: [110, 520],
        size: [295, 130],
        flags: {},
        order: 15,
        mode: 0,
        inputs: [
          { name: 'model', type: 'LATENT_UPSCALE_MODEL', link: upscaleModelLink },
          { name: 'samples', type: 'LATENT', link: latentToUpscaleLink },
          { name: 'width', type: 'INT', widget: { name: 'width' }, link: null },
          { name: 'height', type: 'INT', widget: { name: 'height' }, link: null },
        ],
        outputs: [{ name: 'LATENT', type: 'LATENT', links: [latentToVaeLink] }],
        widgets_values: [1920, 1088],
      },
    );
  }

  return {
    id: options.id,
    revision: 0,
    last_node_id: options.withUpscale ? 22 : 20,
    last_link_id: linkId - 1,
    nodes,
    links,
    groups: [],
    config: {},
    extra: {},
    version: 0.4,
  };
}

export function buildColabStarterWorkflows(): readonly ColabStarterWorkflow[] {
  const presets = [
    {
      filename: 'MiniMax_H3_4步极速_首尾帧图生视频.json',
      id: 'hairuibo-h3-turbo-fl2v',
      prompt:
        '电影感中近景缓慢推进，人物自然微笑转身，柔和自然光影流动，环境细微风声与轻柔氛围音效。',
      durationSec: 3,
      withFrames: true,
      withTurboLora: true,
      filenamePrefix: 'video/MiniMaxH3_Turbo_FL2V',
    },
    {
      filename: 'MiniMax_H3_首尾帧图生视频.json',
      id: 'hairuibo-h3-standard-fl2v',
      prompt: '细腻写实运动镜头，从首帧平滑过渡到尾帧，光影连贯自然，配真实环境立体声音效。',
      durationSec: 5,
      withFrames: true,
      withTurboLora: false,
      filenamePrefix: 'video/MiniMaxH3_FL2V',
    },
    {
      filename: 'MiniMax_H3_文生视频.json',
      id: 'hairuibo-h3-t2v',
      prompt:
        '清晨海港薄雾中一艘渡轮缓缓靠岸，海鸥盘旋鸣叫，温暖金色朝阳洒在波光粼粼的海面上，轻柔海浪声与汽笛声。',
      durationSec: 5,
      withFrames: false,
      withTurboLora: true,
      filenamePrefix: 'video/MiniMaxH3_T2V',
    },
    {
      filename: 'MiniMax_H3_8步均衡_文生视频_超分.json',
      id: 'hairuibo-h3-balanced-upscale-t2v',
      prompt: '海边灯塔在晨雾中逐渐显现，镜头缓慢前移，保留岩石和海浪细节，伴随自然海浪声。',
      durationSec: 5,
      withFrames: false,
      withTurboLora: true,
      balanced: true,
      withUpscale: true,
      filenamePrefix: 'video/MiniMaxH3_Balanced_HD',
    },
    {
      filename: 'MiniMax_H3_20步高画质_首尾帧图生视频_超分.json',
      id: 'hairuibo-h3-quality-upscale-fl2v',
      prompt: '保持参考图中的构图与主体，逐渐显露光影变化，转场自然，运动细腻，环境音连续。',
      durationSec: 5,
      withFrames: true,
      withTurboLora: false,
      withUpscale: true,
      filenamePrefix: 'video/MiniMaxH3_Quality_HD',
    },
  ];
  return [
    ...presets.map((item) => ({
      filename: item.filename,
      jsonText: JSON.stringify(buildH3UiWorkflow(item), null, 2),
    })),
    { filename: 'MiniMax_H3_多参考_超分.json', jsonText: JSON.stringify(h3Reference, null, 2) },
    { filename: 'Wan_2.2_5B_文生或单图_超分.json', jsonText: JSON.stringify(wan22, null, 2) },
  ];
}
