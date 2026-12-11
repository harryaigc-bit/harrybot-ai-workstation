import { useEffect, useMemo, useState } from 'react';
import type { PortfolioLoadView } from '@hairuibo/ipc-contracts';
import { Icon } from '../shell/Icon';
import { describeIpcError } from '../shell/ipc-error';
import type { ShellProject } from '../shell/shell-types';
import { readWorkPackPart } from '../../shared/work-pack';
import { loadTelaShotDraft, type TelaShotDraft } from './TelaShotPicker';

export function TelaShotPickerModal({
  open,
  project,
  portfolio,
  onSelectShot,
  onClose,
}: {
  readonly open: boolean;
  readonly project: ShellProject;
  readonly portfolio: PortfolioLoadView;
  readonly onSelectShot: (draft: TelaShotDraft) => void;
  readonly onClose: () => void;
}): React.ReactElement | null {
  const [selectedPack, setSelectedPack] = useState<string | null>(null);
  const [selectedWorkId, setSelectedWorkId] = useState('');
  const [selectedDivisionId, setSelectedDivisionId] = useState('');
  const [loadingSegId, setLoadingSegId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const prod = portfolio.production?.state;
  const works = useMemo(
    () => portfolio.sources.works.filter((work) => !work.sourceGap),
    [portfolio.sources.works],
  );

  const grouped = useMemo(() => {
    const packs = new Map<
      string,
      {
        readonly name: string;
        readonly parts: {
          readonly ordinal: number;
          readonly subtitle: string;
          readonly workId: string;
        }[];
      }
    >();
    const standalone: typeof works = [];
    for (const w of works) {
      const part = readWorkPackPart(w.title);
      if (part) {
        const cur = packs.get(part.name) ?? { name: part.name, parts: [] };
        cur.parts.push({ ordinal: part.ordinal, subtitle: part.subtitle, workId: w.id });
        packs.set(part.name, cur);
      } else {
        standalone.push(w);
      }
    }
    for (const pack of packs.values()) {
      pack.parts.sort((a, b) => a.ordinal - b.ordinal);
    }
    return { packs: [...packs.values()], standalone };
  }, [works]);

  useEffect(() => {
    if (!open) return;
    if (!selectedWorkId && works[0]) {
      setSelectedWorkId(works[0].id);
      const p = readWorkPackPart(works[0].title);
      if (p) setSelectedPack(p.name);
    }
  }, [open, works, selectedWorkId]);

  const divisions = useMemo(
    () => portfolio.sources.divisions.filter((d) => d.workId === selectedWorkId && !d.sourceGap),
    [portfolio.sources.divisions, selectedWorkId],
  );

  useEffect(() => {
    if (!selectedDivisionId || !divisions.some((d) => d.id === selectedDivisionId)) {
      setSelectedDivisionId(divisions[0]?.id ?? '');
    }
  }, [divisions, selectedDivisionId]);

  const segments = useMemo(
    () =>
      (prod?.segments ?? [])
        .filter(
          (s) =>
            s.workId === selectedWorkId &&
            s.actOrEpisodeId === selectedDivisionId &&
            s.state === 'ACTIVE',
        )
        .sort((a, b) => a.order - b.order),
    [prod?.segments, selectedWorkId, selectedDivisionId],
  );

  const promptByBindingId = useMemo(() => {
    const versions = new Map(
      (portfolio.sources.promptHistory?.core.versions ?? []).map((v) => [v.id, v]),
    );
    const map = new Map<string, string>();
    for (const b of prod?.promptBindings ?? []) {
      const txt = versions.get(b.promptVersionId)?.prompt;
      if (txt) map.set(b.id, txt);
    }
    return map;
  }, [prod?.promptBindings, portfolio.sources.promptHistory?.core.versions]);

  const promptByShotId = useMemo(() => {
    const segBindById = new Map((prod?.shotPromptBindings ?? []).map((b) => [b.id, b]));
    const map = new Map<string, string>();
    for (const sh of prod?.shots ?? []) {
      if (sh.state !== 'ACTIVE' || !sh.adoptedShotPromptBindingId) continue;
      const spb = segBindById.get(sh.adoptedShotPromptBindingId);
      const txt = spb ? promptByBindingId.get(spb.promptBindingId) : undefined;
      if (txt) map.set(sh.shotId, txt);
    }
    return map;
  }, [prod?.shots, prod?.shotPromptBindings, promptByBindingId]);

  const shotsBySegmentId = useMemo(() => {
    const map = new Map<string, NonNullable<typeof prod>['shots'][number][]>();
    for (const sh of prod?.shots ?? []) {
      if (sh.state !== 'ACTIVE') continue;
      const list = map.get(sh.segmentId) ?? [];
      list.push(sh);
      map.set(sh.segmentId, list);
    }
    for (const list of map.values()) {
      list.sort((a, b) => a.order - b.order);
    }
    return map;
  }, [prod?.shots]);

  if (!open) return null;

  const activePackObj = grouped.packs.find((p) => p.name === selectedPack) ?? null;

  const handlePick = async (segmentId: string, shotId?: string): Promise<void> => {
    if (!selectedWorkId || !selectedDivisionId) return;
    setLoadingSegId(shotId ? `${segmentId}:${shotId}` : segmentId);
    setError(null);
    try {
      const draft = await loadTelaShotDraft({
        project,
        portfolio,
        workId: selectedWorkId,
        divisionId: selectedDivisionId,
        segmentId,
        ...(shotId ? { shotId } : {}),
      });
      onSelectShot(draft);
      onClose();
    } catch (reason) {
      setError(describeIpcError(reason));
    } finally {
      setLoadingSegId(null);
    }
  };

  return (
    <div
      className="tela-modal-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="tela-modal-card"
        role="dialog"
        aria-label="从作品集导入镜头"
        data-testid="tela-shot-picker-modal"
      >
        <div className="tela-drawer-head">
          <div>
            <h3>从作品集导入镜头</h3>
            <p className="tela-muted">
              按系列 / 作品 → 场集 → 镜头分段选择，自动带入提示词与参考图
            </p>
          </div>
          <button
            type="button"
            className="tela-icon-btn"
            aria-label="关闭导入弹窗"
            onClick={onClose}
          >
            <Icon name="close" size={14} />
          </button>
        </div>

        <div className="tela-picker-grid">
          <div className="tela-picker-col">
            <div className="tela-drawer-label">作品与分部</div>
            <div className="tela-picker-list">
              {grouped.packs.map((pack) => (
                <div key={pack.name} className="tela-pack-group">
                  <button
                    type="button"
                    className={`tela-picker-item${selectedPack === pack.name ? ' is-active' : ''}`}
                    onClick={() => {
                      setSelectedPack(pack.name);
                      if (pack.parts[0]) setSelectedWorkId(pack.parts[0].workId);
                    }}
                  >
                    <strong className="tela-inline-icon">
                      <Icon name="folder" size={12} />
                      <span>{pack.name}</span>
                    </strong>
                    <small>{pack.parts.length} 部</small>
                  </button>
                  {selectedPack === pack.name && activePackObj && (
                    <div className="tela-part-grid">
                      {activePackObj.parts.map((pt) => (
                        <button
                          key={pt.workId}
                          type="button"
                          className={`tela-part-tile${selectedWorkId === pt.workId ? ' is-active' : ''}`}
                          title={pt.subtitle || `第 ${pt.ordinal} 部`}
                          onClick={() => setSelectedWorkId(pt.workId)}
                        >
                          {String(pt.ordinal).padStart(2, '0')}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ))}
              {grouped.standalone.map((w) => (
                <button
                  key={w.id}
                  type="button"
                  className={`tela-picker-item${selectedWorkId === w.id && !selectedPack ? ' is-active' : ''}`}
                  onClick={() => {
                    setSelectedPack(null);
                    setSelectedWorkId(w.id);
                  }}
                >
                  <strong>{w.title}</strong>
                </button>
              ))}
            </div>

            <div className="tela-drawer-label" style={{ marginTop: 10 }}>
              场 / 集 ({divisions.length})
            </div>
            <div className="tela-picker-list">
              {divisions.map((div) => (
                <button
                  key={div.id}
                  type="button"
                  className={`tela-picker-item${selectedDivisionId === div.id ? ' is-active' : ''}`}
                  onClick={() => setSelectedDivisionId(div.id)}
                >
                  <span>{div.title}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="tela-picker-shots">
            <div className="tela-drawer-label">镜头列表 ({segments.length})</div>
            {segments.length === 0 ? (
              <p className="tela-muted">该场 / 集暂无已拆分的镜头分段。</p>
            ) : (
              <div className="tela-shot-card-list">
                {segments.map((seg) => {
                  const segShots = shotsBySegmentId.get(seg.id) ?? [];
                  const prompt =
                    (seg.adoptedPromptBindingId
                      ? promptByBindingId.get(seg.adoptedPromptBindingId)
                      : undefined) ?? '';
                  if (segShots.length > 0) {
                    return (
                      <div key={seg.id} className="tela-shot-card">
                        <div className="tela-shot-card-head">
                          <strong>
                            节拍 #{String(seg.order + 1).padStart(2, '0')} · {seg.durationSeconds}s ·{' '}
                            {segShots.length} 机位
                          </strong>
                        </div>
                        <div className="tela-setup-picker-list">
                          {segShots.map((sh) => {
                            const key = `${seg.id}:${sh.shotId}`;
                            const setupPrompt = promptByShotId.get(sh.shotId) ?? prompt;
                            const dur = sh.coverageDurationSec ?? seg.durationSeconds;
                            return (
                              <div key={sh.shotId} className="tela-setup-row">
                                <div className="tela-setup-row-info">
                                  <strong>
                                    {sh.cameraSlot ? `${sh.cameraSlot} · ` : ''}
                                    {sh.label} ({sh.coverageRole ?? 'SETUP'}
                                    {sh.lensMm ? ` · ${sh.lensMm}mm` : ''} · {dur}s)
                                  </strong>
                                  <span className="tela-shot-card-prompt">
                                    {setupPrompt.trim() || '暂无已采用提示词（导入后可直接输入或补充）'}
                                  </span>
                                </div>
                                <button
                                  type="button"
                                  className="btn btn-secondary sm"
                                  disabled={loadingSegId !== null}
                                  onClick={() => void handlePick(seg.id, sh.shotId)}
                                >
                                  {loadingSegId === key ? '导入中…' : '导入此机位'}
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  }
                  return (
                    <div key={seg.id} className="tela-shot-card">
                      <div className="tela-shot-card-head">
                        <strong>
                          镜头 #{String(seg.order + 1).padStart(2, '0')} · {seg.durationSeconds}s
                        </strong>
                        <button
                          type="button"
                          className="btn btn-secondary sm"
                          disabled={loadingSegId !== null}
                          onClick={() => void handlePick(seg.id)}
                        >
                          {loadingSegId === seg.id ? '导入中…' : '导入此镜头'}
                        </button>
                      </div>
                      <p className="tela-shot-card-prompt">
                        {prompt.trim() || '暂无已采用提示词（导入后可直接输入或补充）'}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}
            {error && (
              <p className="tela-error" role="alert">
                {error}
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
