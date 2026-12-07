import type { AssemblyDiPresetDto, BuiltinLutDto } from '@hairuibo/ipc-contracts';

export interface DiLookDrawerProps {
  readonly aspectRatio: string;
  readonly width: number;
  readonly height: number;
  readonly preset: AssemblyDiPresetDto;
  readonly luts: readonly BuiltinLutDto[];
  readonly disabled?: boolean;
  readonly onChange: (nextPreset: AssemblyDiPresetDto) => void;
  readonly onImportCustomLut?: () => void;
}

export function DiLookDrawer({
  aspectRatio,
  width,
  height,
  preset,
  luts,
  disabled = false,
  onChange,
  onImportCustomLut,
}: DiLookDrawerProps): React.ReactElement {
  const isWidescreen = width / Math.max(1, height) > 16 / 9;

  return (
    <div className="ac-card" data-testid="di-look-drawer" role="region" aria-label="DI 调色与响度">
      <strong>
        DI 调色与统一出片（{aspectRatio} · {width}×{height}）
      </strong>

      <label className="ac-field">
        <span>LUT 调色风格预设</span>
        <div style={{ display: 'flex', gap: 6 }}>
          <select
            style={{ flex: 1 }}
            value={preset.lutPresetId ?? ''}
            disabled={disabled}
            onChange={(e) =>
              onChange({
                ...preset,
                lutPresetId: e.target.value || null,
              })
            }
          >
            <option value="">不挂载 LUT（原片直出）</option>
            {luts.map((lut) => (
              <option key={lut.id} value={lut.id}>
                {lut.isBuiltin ? lut.name : `[导入] ${lut.name}`}
              </option>
            ))}
          </select>
          {onImportCustomLut && (
            <button
              type="button"
              className="btn btn-secondary sm"
              disabled={disabled}
              onClick={onImportCustomLut}
            >
              导入 .cube
            </button>
          )}
        </div>
      </label>

      <div className="ac-field-row">
        <label className="ac-field">
          <span>曝光偏置 ({(preset.exposure ?? 0).toFixed(2)})</span>
          <input
            type="range"
            min="-0.3"
            max="0.3"
            step="0.02"
            value={preset.exposure ?? 0}
            disabled={disabled}
            onChange={(e) => onChange({ ...preset, exposure: Number(e.target.value) })}
          />
        </label>

        <label className="ac-field">
          <span>对比度 ({(preset.contrast ?? 1).toFixed(2)})</span>
          <input
            type="range"
            min="0.7"
            max="1.5"
            step="0.05"
            value={preset.contrast ?? 1}
            disabled={disabled}
            onChange={(e) => onChange({ ...preset, contrast: Number(e.target.value) })}
          />
        </label>
      </div>

      <div className="ac-field-row">
        <label className="ac-field">
          <span>饱和度 ({(preset.saturation ?? 1).toFixed(2)})</span>
          <input
            type="range"
            min="0.3"
            max="1.6"
            step="0.05"
            value={preset.saturation ?? 1}
            disabled={disabled}
            onChange={(e) => onChange({ ...preset, saturation: Number(e.target.value) })}
          />
        </label>

        <label className="ac-field">
          <span>目标响度 (LUFS)</span>
          <select
            value={String(preset.targetLufs ?? -16)}
            disabled={disabled}
            onChange={(e) => onChange({ ...preset, targetLufs: Number(e.target.value) })}
          >
            <option value="-14">-14 LUFS（流媒体/短剧）</option>
            <option value="-16">-16 LUFS（标准网络成片）</option>
            <option value="-23">-23 LUFS（EBU R128 影院/广电）</option>
          </select>
        </label>
      </div>

      <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
        <input
          type="checkbox"
          data-testid="di-letterbox-checkbox"
          checked={preset.letterboxTo16x9 === true}
          disabled={disabled || !isWidescreen}
          onChange={(e) => onChange({ ...preset, letterboxTo16x9: e.target.checked })}
        />
        <span>宽银幕强制填充 16:9 影院上下黑边（默认关闭，保持原生比例）</span>
      </label>
    </div>
  );
}
