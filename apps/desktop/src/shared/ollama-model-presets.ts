export interface OllamaHardware {
  readonly gpuName: string;
  readonly memoryMiB: number;
  readonly freeVramMiB?: number;
  readonly systemRamMiB: number;
  readonly unifiedMemory?: boolean;
}

interface OllamaModelTier {
  readonly label: string;
  readonly models: readonly (readonly [id: string, role: string])[];
}

const LIGHT: OllamaModelTier = {
  label: '轻量档',
  models: [['qwen3.5:4b', '通用剧本'], ['gemma4:e2b', '轻量备用']],
};

const TIERS: readonly (OllamaModelTier & {
  readonly minimumMiB: number;
  readonly hybrid?: boolean;
})[] = [
  {
    minimumMiB: 30720,
    label: '32 GB 及以上档',
    models: [['qwen3.6:35b-a3b', '通用剧本'], ['qwen3.8:27b-q8_0', '备选']],
  },
  {
    minimumMiB: 22528,
    label: '24 GB 档',
    models: [
      ['qwen3.8:27b-q4_K_M', '通用剧本'],
      ['glm-4.7-flash', '短剧创作'],
      ['zhihu/zhi-create-qwen3-32b', '备选'],
    ],
  },
  {
    minimumMiB: 15360,
    label: '16 GB 档 · 可用内存协同',
    hybrid: true,
    models: [
      ['gemma4:26b', '通用剧本'],
      ['qwen3:14b', '古装中文'],
      ['glm-4.7-flash', '短剧创作'],
    ],
  },
  {
    minimumMiB: 15360,
    label: '16 GB 档',
    models: [
      ['qwen3:14b', '通用剧本'],
      ['dengcao/Qwen3-14B:Q8_0', '古装中文'],
      ['gemma4:12b', '短剧创作'],
    ],
  },
  {
    minimumMiB: 11264,
    label: '12 GB 档',
    models: [
      ['gemma4:12b', '通用剧本'],
      ['qwen3:14b', '古装中文'],
      ['zhihu/zhi-create-dsr1-14b', '短剧试写'],
    ],
  },
  {
    minimumMiB: 7400,
    label: '8 GB 档',
    models: [
      ['qwen3.5:9b', '通用剧本'],
      ['qwen3:8b', '古装中文'],
      ['gemma4:e4b', '短剧创作'],
      ['qwen3.5:4b', '轻量备用'],
    ],
  },
];

export function getOllamaModelTier(hardware?: OllamaHardware): OllamaModelTier {
  if (!hardware) return { ...LIGHT, label: '显存未识别 · 轻量建议' };

  const availablePoolMiB = hardware.unifiedMemory
    ? hardware.memoryMiB * 0.75
    : hardware.memoryMiB;
  const canOffload = !hardware.unifiedMemory && hardware.systemRamMiB >= 30720;
  return TIERS.find((tier) =>
    availablePoolMiB >= tier.minimumMiB && (!tier.hybrid || canOffload)
  ) ?? LIGHT;
}
