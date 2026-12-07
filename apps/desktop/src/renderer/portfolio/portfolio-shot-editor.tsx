import { useState } from 'react';
import type {
  CoverageAxisSide,
  CoverageSetupRole,
  SegmentShotBinding,
} from '@hairuibo/portfolio-domain';
import type { PortfolioViewProps } from './portfolio-view-props';
import { portfolioDisabled } from './portfolio-view-props';
import { selectedPortfolioScope } from './portfolio-ui-state';
import { PortfolioModal } from './portfolio-modal';
import { PortfolioAssetSelect } from './portfolio-asset-select';
export function PortfolioShotEditor({
  state,
  store,
  shot,
  onClose,
}: PortfolioViewProps & {
  shot: SegmentShotBinding | null;
  onClose: () => void;
}): React.ReactElement {
  const [label, setLabel] = useState(shot?.label ?? ''),
    [notes, setNotes] = useState(shot?.notes ?? '');
  const [assets, setAssets] = useState(shot?.linkedAssetIds ?? []);
  const [coverageRole, setCoverageRole] = useState<'' | CoverageSetupRole>(
    shot?.coverageRole ?? '',
  );
  const [cameraSlot, setCameraSlot] = useState(shot?.cameraSlot ?? '');
  const [lensMm, setLensMm] = useState(shot?.lensMm !== undefined ? String(shot.lensMm) : '');
  const [axisSide, setAxisSide] = useState<'' | CoverageAxisSide>(shot?.axisSide ?? '');
  const [coverageStartOffsetSec, setCoverageStartOffsetSec] = useState(
    shot?.coverageStartOffsetSec !== undefined ? String(shot.coverageStartOffsetSec) : '',
  );
  const [coverageDurationSec, setCoverageDurationSec] = useState(
    shot?.coverageDurationSec !== undefined ? String(shot.coverageDurationSec) : '',
  );
  const selection = selectedPortfolioScope(state);
  const isMovieWork =
    state.production?.state.works.find((item) => item.id === selection?.workId)?.kind === 'MOVIE';
  return (
    <PortfolioModal title={shot ? '管理镜头资产' : '添加镜头'} onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!selection) return;
          const parsedLens = lensMm.trim() ? Number(lensMm.trim()) : undefined;
          const parsedOffset = coverageStartOffsetSec.trim()
            ? Number(coverageStartOffsetSec.trim())
            : undefined;
          const parsedDur = coverageDurationSec.trim()
            ? Number(coverageDurationSec.trim())
            : undefined;
          void store
            .mutate(
              shot
                ? {
                    action: 'edit-shot',
                    ...selection,
                    shotId: shot.shotId,
                    patch: {
                      label,
                      notes,
                      linkedAssetIds: assets,
                      manualConfirmed: true,
                      ...(isMovieWork && coverageRole ? { coverageRole } : {}),
                      ...(isMovieWork && cameraSlot.trim()
                        ? { cameraSlot: cameraSlot.trim() }
                        : {}),
                      ...(isMovieWork && parsedLens !== undefined && Number.isFinite(parsedLens)
                        ? { lensMm: parsedLens }
                        : {}),
                      ...(isMovieWork && axisSide ? { axisSide } : {}),
                      ...(isMovieWork && parsedOffset !== undefined && Number.isFinite(parsedOffset)
                        ? { coverageStartOffsetSec: parsedOffset }
                        : {}),
                      ...(isMovieWork && parsedDur !== undefined && Number.isFinite(parsedDur)
                        ? { coverageDurationSec: parsedDur }
                        : {}),
                    },
                  }
                : { action: 'create-shot', ...selection, label },
            )
            .then((saved) => {
              if (saved) onClose();
            });
        }}
      >
        <label>
          镜头名称
          <input
            aria-label="镜头名称"
            value={label}
            onChange={(event) => setLabel(event.target.value)}
          />
        </label>
        {shot && (
          <>
            <label>
              镜头备注
              <textarea
                aria-label="镜头备注"
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
              />
            </label>
            <PortfolioAssetSelect
              state={state}
              label="镜头关联资产"
              selected={assets}
              onChange={setAssets}
            />
            {isMovieWork && (
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))',
                  gap: 8,
                }}
              >
                <label>
                  机位功能
                  <select
                    aria-label="机位功能"
                    value={coverageRole}
                    onChange={(e) => setCoverageRole(e.target.value as '' | CoverageSetupRole)}
                  >
                    <option value="">未设定</option>
                    <option value="MASTER">MASTER 主全景</option>
                    <option value="WIDE">WIDE 全景</option>
                    <option value="OTS">OTS 过肩</option>
                    <option value="MCU">MCU 中近</option>
                    <option value="CU">CU 特写</option>
                    <option value="INSERT">INSERT 插入</option>
                    <option value="REACTION">REACTION 反应</option>
                    <option value="CUSTOM">CUSTOM 自定义</option>
                  </select>
                </label>
                <label>
                  机位槽位
                  <input
                    aria-label="机位槽位"
                    placeholder="如 A机"
                    value={cameraSlot}
                    onChange={(e) => setCameraSlot(e.target.value)}
                  />
                </label>
                <label>
                  焦段 (12–300mm)
                  <input
                    type="number"
                    min={12}
                    max={300}
                    aria-label="焦段"
                    value={lensMm}
                    onChange={(e) => setLensMm(e.target.value)}
                  />
                </label>
                <label>
                  轴线侧
                  <select
                    aria-label="轴线侧"
                    value={axisSide}
                    onChange={(e) => setAxisSide(e.target.value as '' | CoverageAxisSide)}
                  >
                    <option value="">未设定</option>
                    <option value="LEFT">LEFT</option>
                    <option value="RIGHT">RIGHT</option>
                    <option value="NEUTRAL">NEUTRAL</option>
                  </select>
                </label>
                <label>
                  起点偏移(s)
                  <input
                    type="number"
                    min={0}
                    step={0.5}
                    aria-label="起点偏移"
                    value={coverageStartOffsetSec}
                    onChange={(e) => setCoverageStartOffsetSec(e.target.value)}
                  />
                </label>
                <label>
                  覆盖时长(s)
                  <input
                    type="number"
                    min={0.5}
                    step={0.5}
                    aria-label="覆盖时长"
                    value={coverageDurationSec}
                    onChange={(e) => setCoverageDurationSec(e.target.value)}
                  />
                </label>
              </div>
            )}
          </>
        )}
        <div className="foot">
          <button
            type="button"
            className="btn btn-secondary"
            aria-label="关闭对话框"
            onClick={onClose}
          >
            取消
          </button>
          <button
            type="submit"
            className="btn btn-primary"
            disabled={portfolioDisabled(state) || !label.trim()}
          >
            保存镜头
          </button>
        </div>
      </form>
    </PortfolioModal>
  );
}
