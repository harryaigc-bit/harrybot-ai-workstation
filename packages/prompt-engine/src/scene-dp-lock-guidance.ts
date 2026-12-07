import type { WorkspacePromptContext } from './context-adapter';

const CINEMATOGRAPHY_STAGES: ReadonlySet<string> = new Set([
  'quick_generate',
  'director_plan',
  'precision_plan',
  'storyboard_plan',
  'repair',
]);

/**
 * [FIX-6a] Injects Scene DP Lock optical/color/axis constraints and single-setup specs into
 * Core planning stages while forbidding internal host labels from leaking into final prompts.
 */
export function buildSceneDpLockGuidanceText(context: WorkspacePromptContext): string | undefined {
  const dp = context.sceneDpLock;
  const setup = context.setupSpec;
  const hasDp = Boolean(dp?.enabled);
  if (!hasDp && !setup) return undefined;

  const lines: string[] = [];
  if (dp?.enabled) {
    const dpSpecs: string[] = [];
    if (dp.keyLightDirection) dpSpecs.push(`主光方向=${dp.keyLightDirection}`);
    if (dp.contrastRatio) dpSpecs.push(`明暗光比=${dp.contrastRatio}`);
    if (dp.colorTempKelvin !== null) dpSpecs.push(`色温=${dp.colorTempKelvin}K`);
    if (dp.lutPresetId) dpSpecs.push(`色彩LUT风格=${dp.lutPresetId}`);
    if (dp.colorPaletteNotes) dpSpecs.push(`色调与禁忌=${dp.colorPaletteNotes}`);
    const effectiveFocal = setup?.lensMm ?? dp.defaultFocalMm;
    if (effectiveFocal !== null) {
      dpSpecs.push(`焦段=${effectiveFocal}mm`);
    }
    if (dp.dofStyle) dpSpecs.push(`景深=${dp.dofStyle}`);
    dpSpecs.push(`画幅=${dp.aspectRatio}`);
    if (dp.axisRuleNote) dpSpecs.push(`180度轴线约束=${dp.axisRuleNote}`);
    if (dpSpecs.length > 0) {
      lines.push(`场次摄影指导基调（Scene Photography Continuity）：${dpSpecs.join('；')}。`);
    }
  }

  if (setup) {
    const setupSpecs: string[] = [`机位「${setup.label}」`];
    if (setup.coverageRole) setupSpecs.push(`机位功能=${setup.coverageRole}`);
    if (setup.cameraSlot) setupSpecs.push(`机位槽位=${setup.cameraSlot}`);
    if (setup.lensMm !== undefined && !dp?.enabled) setupSpecs.push(`焦段=${setup.lensMm}mm`);
    if (setup.axisSide) setupSpecs.push(`摄影机轴线侧=${setup.axisSide}`);
    if (setup.coverageStartOffsetSec !== undefined && setup.coverageDurationSec !== undefined) {
      setupSpecs.push(
        `时间窗口=${setup.coverageStartOffsetSec}s~${setup.coverageStartOffsetSec + setup.coverageDurationSec}s`,
      );
    }
    if (setup.notes) setupSpecs.push(`补充说明=${setup.notes}`);
    lines.push(`本条单机位拍摄规格（Coverage Setup）：${setupSpecs.join('，')}。`);
  }

  lines.push(
    '表达规范：请将上述摄影指导与机位参数自然转译为符合目标视频模型的电影光学、构图与光线描写；严禁在输出中原文照搬任何内部工程标签或键名（禁止出现 `[HOST SCENE DP LOCK]`、`axisSide:`、`xMeters:`、`yMeters:`、`zMeters:`、`AU` 编号或 JSON 键值）。',
  );
  return lines.join('\n');
}

export function withSceneDpLockGuidance<
  T extends {
    purpose: string;
    prompt: string;
    systemPrompt?: string;
    metadata?: Readonly<Record<string, unknown>>;
  },
>(request: T, context: WorkspacePromptContext): T {
  if (
    request.metadata?.['stage'] === 'semantic_envelope' ||
    !CINEMATOGRAPHY_STAGES.has(request.purpose)
  ) {
    return request;
  }
  const guidance = buildSceneDpLockGuidanceText(context);
  if (!guidance) return request;
  return {
    ...request,
    systemPrompt: `${request.systemPrompt ?? ''}\n\n${guidance}`.trim(),
    prompt: `${request.prompt}\n\n${guidance}`,
  };
}
