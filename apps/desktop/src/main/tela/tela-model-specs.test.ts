import { describe, expect, it } from 'vitest';
import { buildTelaColdStartScript, buildTelaDrivePrepareScript } from './tela-colab-scripts';
import { modelsFor, resolveTelaWindowOptions, serveArguments, snapTelaH3Frames, validateDriveRoot } from './tela-model-specs';
import { isCompatibleTelaVersion } from './tela-runtime-manager';

describe('Tela v0.5.1 provisioning', () => {
  it('uses the native INT8 quantization for the Comfy Ref2VA checkpoint', () => {
    const args = serveArguments('/models', 'ref2va', 'quality_25s', 8765, null,
      'minimax_h3_ref2va_pruned_int8_convrot.safetensors');
    expect(args).toContain('dit=int8');
    expect(args).not.toContain('dit=w4a8');
  });
  it('snaps the full range to the 17k+5 grid and toggles Spark explicitly', () => {
    expect([1, 3, 11.5, 13, 15, 20, 25, 30, 45].map(snapTelaH3Frames))
      .toEqual([22, 73, 277, 311, 362, 481, 600, 719, 719]);
    expect(snapTelaH3Frames(Number.NaN)).toBe(124);
    const defaults = serveArguments('/models', 'fl2va', 'fast_8s_lora', 8765);
    expect(defaults[defaults.indexOf('--spark') + 1]).toBe('on');
    const disabled = serveArguments('/models', 'fl2va', 'fast_8s_lora', 8765, null, undefined, false);
    expect(disabled[disabled.indexOf('--spark') + 1]).toBe('off');
  });

  it('chooses windows by the Spark, GPU-memory and VRAM-budget thresholds', () => {
    const colab = { backend: 'COLAB', enableSpark: true, localVramBudgetGb: null } as const;
    const local = { ...colab, backend: 'LOCAL' } as const;
    const window = { window_frames: 243, window_overlap: 39, window_blend: 'warmup', window_rope: 'local' };
    expect(resolveTelaWindowOptions(362, colab, null)).toBeUndefined();
    expect(resolveTelaWindowOptions(481, colab, null)).toEqual(window);
    expect(resolveTelaWindowOptions(719, local, 20_000)).toEqual(window);
    for (const [config, memory] of [
      [local, 19_999],
      [{ ...local, localVramBudgetGb: 16 }, 24_000],
      [{ ...colab, enableSpark: false }, 24_000],
    ] as const) {
      expect(resolveTelaWindowOptions(243, config, memory)).toBeUndefined();
      expect(resolveTelaWindowOptions(362, config, memory)).toEqual({ ...window, window_frames: 141 });
    }
  });

  it('accepts compatible local upgrades using semantic version ordering', () => {
    for (const version of ['0.5.1', 'v0.5.10', '0.6.0', '1.0.0+build.1'])
      expect(isCompatibleTelaVersion(version)).toBe(true);
    for (const version of ['0.5.0', '0.5.1-rc.1', '0.4.99', 'unknown'])
      expect(isCompatibleTelaVersion(version)).toBe(false);
  });
  it('pins the Linux release archive and checks the published digest', () => {
    const script = buildTelaDrivePrepareScript('/content/drive/MyDrive/Hairuibo-Tela', true);
    expect(script).toContain('https://github.com/sfumato-ai/tela/releases/download/v0.5.1');
    expect(script).toContain('SHA256SUMS.txt');
    expect(script).toContain('sha256sum');
    expect(script).toContain('7bc1b9b867c69da75e1ee7537f43bc279816f87f3cc8e76def5c0985e9bd0b7b');
    expect(script).toContain('ComfyUI_Cloud_2026/models');
    expect(script).toContain('ComfyUI-Cloud/models');
    expect(script).toContain('HAIRUIBO_TELA_REPO_JSON');
  });

  it('selects one DiT for a cold start without installing dependencies', () => {
    const script = buildTelaColdStartScript({
      driveRoot: '/content/drive/MyDrive/Hairuibo-Tela',
      family: 'ref2va',
      recipe: 'quality_25s',
      gpu: 'L4',
      reuse: true,
    });
    expect(script).toContain('dit/minimax-h3-ref2va-int4.safetensors');
    expect(script).not.toContain('dit/minimax-h3-fl2va-int4.safetensors');
    expect(script).toContain('/content/local-models');
    expect(script).toContain('/health');
    expect(script).toContain('TELA_READY');
    expect(script).not.toMatch(/pip install|git clone/u);
  });

  it('offers NVFP4 reuse only on Blackwell, falling back to W4A8', () => {
    expect(modelsFor('fl2va', 'quality_25s', 'L4').flatMap((group) => group.alternatives)).toEqual(
      [],
    );
    expect(
      modelsFor('fl2va', 'quality_25s', 'G4').flatMap((group) => group.alternatives),
    ).toContainEqual(expect.objectContaining({ size: 15687142551 }));
  });

  it('uses family-specific LoRAs and confines storage to a dedicated Drive directory', () => {
    expect(serveArguments('/models', 'fl2va', 'fast_8s_lora', 8765)).toContain(
      'minimax_h3_fl2v_turbo_8step_v1.0_comfyui_bf16.safetensors:1.0:branch',
    );
    expect(serveArguments('/models', 'ref2va', 'quality_25s', 8765)).toContain('none');
    expect(() => validateDriveRoot('/content/drive/MyDrive/../Shareddrives')).toThrow();
    expect(() => validateDriveRoot('/tmp/elsewhere')).toThrow();
  });
});
