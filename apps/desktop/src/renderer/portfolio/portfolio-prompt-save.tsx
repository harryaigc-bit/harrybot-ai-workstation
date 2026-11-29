import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { expandPromptWithCharacterBehaviors } from '@hairuibo/shared-types';
import {
  buildBehaviorExpansionInputs,
  loadProjectCharacterBehaviors,
  type CharacterBehaviorEntry,
} from '../characters/behavior-lookup';
import { Dialog } from '../shell/Dialog';
import { SegmentTilePicker } from '../shell/SegmentTilePicker';
import { emitPortfolioPromptImported } from '../prompt-workspace/prompt-handoff';
import { PortfolioStore } from './portfolio-store';

export interface MaterialAlignmentPreview {
  readonly characters: readonly string[];
  readonly scenesAndLocations: readonly string[];
  readonly propsAndCostumes: readonly string[];
  readonly assets: readonly string[];
}

export function PortfolioPromptSaveDialog({
  projectId,
  versionId,
  onClose,
  focusWorkId,
  initialDivisionId,
  generatedResult,
  materialAlignmentPreview,
}: {
  projectId: string;
  versionId: string;
  focusWorkId?: string | undefined;
  initialDivisionId?: string | undefined;
  generatedResult?:
    | {
        resultId: string;
        versionIds: string[];
        durationSeconds: number;
        targetSegmentCount?: number | undefined;
        segmentDurations?: number[] | undefined;
        targetSegmentIds?: string[] | undefined;
      }
    | undefined;
  materialAlignmentPreview?: MaterialAlignmentPreview | undefined;
  onClose(): void;
}): React.ReactElement {
  const store = useMemo(() => new PortfolioStore(window.hairuiboAPI), []);
  const state = useSyncExternalStore(store.subscribe, store.getState, store.getState);
  const [workId, setWorkId] = useState(focusWorkId ?? ''),
    [divisionId, setDivisionId] = useState(initialDivisionId ?? ''),
    [segmentId, setSegmentId] = useState('');
  const [charEntries, setCharEntries] = useState<readonly CharacterBehaviorEntry[]>([]);
  const [autoExpand, setAutoExpand] = useState(true);
  const [alignAssets, setAlignAssets] = useState(true);
  const [mismatchAction, setMismatchAction] = useState<'' | 'overwrite' | 'append'>('');
  useEffect(() => {
    setMismatchAction('');
  }, [divisionId, generatedResult?.resultId]);
  useEffect(() => {
    void store.init();
  }, [store]);
  useEffect(() => {
    let alive = true;
    void loadProjectCharacterBehaviors(projectId).then((loaded) => {
      if (alive) setCharEntries(loaded);
    });
    return () => {
      alive = false;
    };
  }, [projectId]);

  const business = state.production?.state;
  const shortDrama = business?.works.find((item) => item.id === workId)?.kind === 'SHORT_DRAMA';
  const units =
    business?.divisions.filter(
      (item) =>
        item.workId === workId &&
        !item.detachedAt &&
        item.kind === (shortDrama ? 'EPISODE' : 'SCENE'),
    ) ?? [];
  const validUnit = units.some((item) => item.id === divisionId);
  const mismatch = state.project?.projectId !== projectId;
  const activeSegments =
    business?.segments
      .filter(
        (item) =>
          item.workId === workId && item.actOrEpisodeId === divisionId && item.state === 'ACTIVE',
      )
      .sort((a, b) => a.order - b.order) ?? [];
  const isSegmentEmpty = (item: (typeof activeSegments)[number]): boolean =>
    !item.adoptedPromptBindingId &&
    !item.linkedAssetIds?.length &&
    ![
      ...business!.promptBindings,
      ...business!.characterBindings,
      ...business!.shots,
      ...business!.generationSegments,
      ...business!.packageBindings,
      ...business!.results,
    ].some((binding) => binding.segmentId === item.id);
  const empty = activeSegments.filter(isSegmentEmpty);
  const occupiedCount = activeSegments.length - empty.length;
  const targetedIds = generatedResult?.targetSegmentIds ?? [];
  const matchesTargetIdsInPlace = useMemo(() => {
    if (!generatedResult || targetedIds.length === 0 || activeSegments.length === 0) return false;
    return targetedIds.every((segId, idx) => {
      const targetSeg = activeSegments.find((item) => item.id === segId);
      if (!targetSeg) return false;
      const expectedDur = generatedResult.segmentDurations?.[idx];
      return expectedDur === undefined || Math.abs(targetSeg.durationSeconds - expectedDur) <= 0.15;
    });
  }, [generatedResult, targetedIds, activeSegments]);
  const isSingleSegmentTarget = Boolean(
    targetedIds.length === 1 && matchesTargetIdsInPlace && activeSegments.length > 1,
  );
  const matchedSingleOrder = isSingleSegmentTarget
    ? activeSegments.findIndex((seg) => seg.id === targetedIds[0]) + 1
    : null;
  const matchesExistingInPlace = useMemo(() => {
    if (!generatedResult || activeSegments.length === 0) return false;
    if (matchesTargetIdsInPlace) return true;
    if (generatedResult.segmentDurations && generatedResult.segmentDurations.length > 0) {
      return (
        generatedResult.segmentDurations.length === activeSegments.length &&
        generatedResult.segmentDurations.every(
          (dur, idx) => Math.abs(activeSegments[idx]!.durationSeconds - dur) <= 0.15,
        )
      );
    }
    const countMatches =
      (generatedResult.targetSegmentCount ?? generatedResult.versionIds.length) ===
      activeSegments.length;
    const actualTotal = activeSegments.reduce((sum, seg) => sum + seg.durationSeconds, 0);
    return countMatches && Math.abs(actualTotal - generatedResult.durationSeconds) <= 0.5;
  }, [generatedResult, activeSegments, matchesTargetIdsInPlace]);
  const effectiveFillMode: 'auto' | 'update-existing' | 'append' | 'overwrite' =
    matchesExistingInPlace
      ? 'update-existing'
      : occupiedCount === 0
        ? 'auto'
        : mismatchAction === 'overwrite'
          ? 'overwrite'
          : 'append';
  const isSingleSegmentResult =
    !generatedResult ||
    (generatedResult.targetSegmentCount ?? generatedResult.versionIds.length) === 1;
  const showSegmentPicker = Boolean(
    validUnit &&
    isSingleSegmentResult &&
    activeSegments.length > 0 &&
    (generatedResult
      ? activeSegments.length > 1 || (occupiedCount > 0 && !matchesExistingInPlace)
      : activeSegments.length > 1 || occupiedCount > 0),
  );
  useEffect(() => {
    if (!showSegmentPicker) {
      setSegmentId('');
      return;
    }
    const matchedTarget = targetedIds.find((id) => activeSegments.some((seg) => seg.id === id));
    const fallbackId = matchedTarget ?? empty[0]?.id ?? activeSegments[0]?.id ?? '';
    setSegmentId((cur) =>
      cur === '__append__' || activeSegments.some((seg) => seg.id === cur) ? cur : fallbackId,
    );
  }, [showSegmentPicker, divisionId, activeSegments, targetedIds, empty]);

  const pickingSpecificSegment = Boolean(
    showSegmentPicker && segmentId && segmentId !== '__append__',
  );
  const appendingSingleSegment = Boolean(
    showSegmentPicker && segmentId === '__append__' && generatedResult,
  );
  const mismatchBlocked =
    pickingSpecificSegment || appendingSingleSegment
      ? false
      : Boolean(
          generatedResult && occupiedCount > 0 && !matchesExistingInPlace && mismatchAction === '',
        );

  const targetIds = useMemo(
    () => generatedResult?.versionIds ?? (versionId ? [versionId] : []),
    [generatedResult, versionId],
  );
  const promptVersions = state.sources?.promptHistory?.core.versions ?? [];

  const previewApplied = useMemo(() => {
    if (charEntries.length === 0 || targetIds.length === 0) return [];
    const seen = new Set<string>();
    const labels: string[] = [];
    for (const vid of targetIds) {
      const promptText = promptVersions.find((v) => v.id === vid)?.prompt ?? '';
      if (!promptText) continue;
      const inputs = buildBehaviorExpansionInputs(charEntries, promptText, {
        includeAlwaysActive: false,
      });
      const expanded = expandPromptWithCharacterBehaviors(promptText, inputs);
      for (const label of expanded.applied) {
        if (!seen.has(label)) {
          seen.add(label);
          labels.push(label);
        }
      }
    }
    return labels;
  }, [charEntries, targetIds, promptVersions]);

  const hasAlignmentPreview = Boolean(
    materialAlignmentPreview &&
    (materialAlignmentPreview.characters.length > 0 ||
      materialAlignmentPreview.scenesAndLocations.length > 0 ||
      materialAlignmentPreview.propsAndCostumes.length > 0 ||
      materialAlignmentPreview.assets.length > 0),
  );
  const usesBindPromptPath = pickingSpecificSegment || !generatedResult;

  const bind = async (): Promise<void> => {
    let alignedSegmentId: string | null = null;
    if (pickingSpecificSegment) {
      const chosenSeg = activeSegments.find((seg) => seg.id === segmentId);
      if (!chosenSeg) return;
      const needReplace = !isSegmentEmpty(chosenSeg);
      const versionsToBind = generatedResult?.versionIds.length
        ? generatedResult.versionIds
        : [versionId];
      for (let i = 0; i < versionsToBind.length; i += 1) {
        const vid = versionsToBind[i]!;
        const ok = await store.mutate({
          action: 'bind-prompt',
          workId,
          actOrEpisodeId: divisionId,
          segmentId: chosenSeg.id,
          versionId: vid,
          adopt: i === 0,
          ...(needReplace || i > 0 ? { confirmReplace: true } : {}),
        });
        if (!ok) return;
      }
      alignedSegmentId = chosenSeg.id;
    } else if (appendingSingleSegment && generatedResult) {
      const ok = await store.mutate({
        action: 'fill-prompts',
        workId,
        actOrEpisodeId: divisionId,
        resultId: generatedResult.resultId,
        versionIds: generatedResult.versionIds,
        mode: 'append',
      });
      if (!ok) return;
    } else {
      const first = empty[0];
      if (!generatedResult && !first) return;
      const ok = await store.mutate(
        generatedResult
          ? {
              action: 'fill-prompts',
              workId,
              actOrEpisodeId: divisionId,
              resultId: generatedResult.resultId,
              versionIds: generatedResult.versionIds,
              mode: effectiveFillMode,
            }
          : {
              action: 'bind-prompt',
              workId,
              actOrEpisodeId: divisionId,
              segmentId: first!.id,
              versionId,
              adopt: true,
            },
      );
      if (!ok) return;
      if (!generatedResult && first) {
        alignedSegmentId = first.id;
      }
    }
    const saved = store.getState().production?.state;
    const ids = generatedResult?.versionIds ?? [versionId];
    if (autoExpand && charEntries.length > 0 && saved) {
      for (const vid of ids) {
        const versionObj = store
          .getState()
          .sources?.promptHistory?.core.versions.find((v) => v.id === vid);
        const rawPrompt = versionObj?.prompt ?? '';
        if (!rawPrompt) continue;
        const binding = saved.promptBindings.find(
          (item) =>
            item.promptVersionId === vid &&
            saved.segments.some(
              (seg) =>
                seg.id === item.segmentId &&
                seg.workId === workId &&
                seg.actOrEpisodeId === divisionId,
            ),
        );
        if (!binding) continue;
        const inputs = buildBehaviorExpansionInputs(charEntries, rawPrompt, {
          includeAlwaysActive: false,
        });
        const expanded = expandPromptWithCharacterBehaviors(rawPrompt, inputs);
        if (expanded.applied.length > 0) {
          await store.mutate({
            action: 'edit-prompt',
            workId,
            actOrEpisodeId: divisionId,
            segmentId: binding.segmentId,
            bindingId: binding.id,
            text: expanded.expandedText,
            confirmReplace: true,
          });
        }
      }
    }
    if (alignAssets && alignedSegmentId) {
      await store.mutate({
        action: 'sync-scene-assets',
        workId,
        actOrEpisodeId: divisionId,
        segmentId: alignedSegmentId,
      });
    }
    const latest = store.getState().production?.state ?? saved;
    const target = latest?.segments
      .filter(
        (segment) =>
          segment.workId === workId &&
          segment.actOrEpisodeId === divisionId &&
          latest.promptBindings.some(
            (binding) => binding.segmentId === segment.id && ids.includes(binding.promptVersionId),
          ),
      )
      .sort((a, b) => a.order - b.order)[0];
    if (!target) return;
    await store.navigate({
      workId,
      actOrEpisodeId: divisionId,
      selectedSegmentId: target.id,
      selectedNodeId: null,
      route: 'PRODUCTION',
      expandedPanels: ['PROMPT', 'SHOT'],
    });
    if (!store.getState().error) {
      const divTitle = state.sources?.divisions.find((d) => d.id === divisionId)?.title;
      emitPortfolioPromptImported({
        projectId,
        workId,
        divisionId,
        ...(divTitle ? { divisionTitle: divTitle } : {}),
        segmentId: target.id,
        segmentCount: ids.length,
      });
      onClose();
      window.location.hash = '#portfolio';
    }
  };
  return (
    <Dialog
      title="保存到作品集"
      dataOdId="prompt-save-dialog"
      busy={state.busy}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            关闭
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={
              state.busy ||
              mismatch ||
              state.project?.readOnly === true ||
              !validUnit ||
              mismatchBlocked ||
              (showSegmentPicker
                ? !segmentId || (segmentId === '__append__' && !generatedResult)
                : !generatedResult && !empty.length)
            }
            onClick={() => void bind()}
          >
            保存并查看
          </button>
        </>
      }
    >
      {generatedResult && (
        <>
          <b>
            {generatedResult.targetSegmentCount !== undefined
              ? `${generatedResult.versionIds.length} 条提示词 → ${generatedResult.targetSegmentCount} 个段 · ${Math.round(generatedResult.durationSeconds * 10) / 10} 秒`
              : `${generatedResult.versionIds.length} 条提示词 → ${generatedResult.versionIds.length} 个段`}
          </b>
          {validUnit && (
            <div style={{ display: 'grid', gap: 6, marginTop: 4 }}>
              <p className="muted" style={{ fontSize: 12.5, margin: 0 }}>
                {pickingSpecificSegment
                  ? `将把提示词保存并采用到所选制作段中，其余分段不受影响。`
                  : appendingSingleSegment
                    ? `保存时将在现有 ${activeSegments.length} 个段之后追加第 ${activeSegments.length + 1} 段并绑定本条提示词。`
                    : isSingleSegmentTarget && matchedSingleOrder !== null
                      ? `将单独把新提示词写入第 ${matchedSingleOrder} 段并切换为当前采用版本，原有历史版本、其余分段与已生成视频均完整保留（不重复建段）。`
                      : occupiedCount === 0 && !matchesExistingInPlace
                        ? `保存时将自动按本次结果对齐创建 ${generatedResult.targetSegmentCount ?? generatedResult.versionIds.length} 个制作段（总时长 ${Math.round(generatedResult.durationSeconds * 10) / 10} 秒），并绑定提示词、角色与参考素材${
                            activeSegments.length > 0
                              ? `（原 ${activeSegments.length} 个空测试段将自动归档）`
                              : ''
                          }。`
                        : matchesExistingInPlace
                          ? `本场已有 ${activeSegments.length} 个制作段与本次结果完全一致：保存将把本版本写入各段并切换为当前采用提示词，原有历史版本、角色、素材与已生成视频均完整保留（不重复建段）。`
                          : `本场已有 ${activeSegments.length} 个制作段（共 ${Math.round(activeSegments.reduce((sum, s) => sum + s.durationSeconds, 0) * 10) / 10} 秒），与本次 ${generatedResult.targetSegmentCount ?? generatedResult.versionIds.length} 段（${Math.round(generatedResult.durationSeconds * 10) / 10} 秒）不一致；请确认如何处理现有分段：`}
              </p>
              {!showSegmentPicker && occupiedCount > 0 && !matchesExistingInPlace && (
                <div style={{ display: 'grid', gap: 6 }}>
                  <label className="pf-behavior-check">
                    <input
                      type="radio"
                      name="prompt-save-mismatch-action"
                      data-od-id="prompt-save-allow-overwrite"
                      checked={mismatchAction === 'overwrite'}
                      onChange={() => setMismatchAction('overwrite')}
                    />
                    <span>
                      覆盖现有分段并重建（系统会自动备份当前版本，可随时在作品集一键回退）
                    </span>
                  </label>
                  <label className="pf-behavior-check">
                    <input
                      type="radio"
                      name="prompt-save-mismatch-action"
                      data-od-id="prompt-save-allow-append"
                      checked={mismatchAction === 'append'}
                      onChange={() => setMismatchAction('append')}
                    />
                    <span>
                      仍将本次{' '}
                      {generatedResult.targetSegmentCount ?? generatedResult.versionIds.length}{' '}
                      段追加到现有制作段之后
                    </span>
                  </label>
                </div>
              )}
            </div>
          )}
        </>
      )}
      {previewApplied.length > 0 && (
        <div className="pf-behavior-expand-box" data-od-id="prompt-save-behavior-expand">
          <label className="pf-behavior-check">
            <input
              type="checkbox"
              checked={autoExpand}
              onChange={(event) => setAutoExpand(event.target.checked)}
            />
            <span>导入时自动按角色特征行为扩充生视频提示词（命中 {previewApplied.length} 项）</span>
          </label>
          <div className="pf-behavior-expand-tags">
            {previewApplied.map((label) => (
              <span key={label} className="tag">
                {label}
              </span>
            ))}
          </div>
        </div>
      )}
      {(hasAlignmentPreview || usesBindPromptPath) && (
        <div className="pf-behavior-expand-box" data-od-id="prompt-save-material-alignment">
          {usesBindPromptPath ? (
            <label className="pf-behavior-check">
              <input
                type="checkbox"
                data-od-id="prompt-save-align-assets"
                checked={alignAssets}
                onChange={(event) => setAlignAssets(event.target.checked)}
              />
              <span>导入时自动对齐人物、场景、道具与参考素材</span>
            </label>
          ) : (
            <span className="muted" style={{ fontSize: 12.5 }}>
              保存时将自动对齐以下引用的素材到目标制作段
            </span>
          )}
          {hasAlignmentPreview && materialAlignmentPreview && (
            <div className="pf-behavior-expand-tags">
              {materialAlignmentPreview.characters.map((label) => (
                <span key={`char-${label}`} className="tag">
                  人物 · {label}
                </span>
              ))}
              {materialAlignmentPreview.scenesAndLocations.map((label) => (
                <span key={`scene-${label}`} className="tag">
                  场景 · {label}
                </span>
              ))}
              {materialAlignmentPreview.propsAndCostumes.map((label) => (
                <span key={`prop-${label}`} className="tag">
                  道具/服装 · {label}
                </span>
              ))}
              {materialAlignmentPreview.assets.map((label) => (
                <span key={`asset-${label}`} className="tag">
                  素材 · {label}
                </span>
              ))}
            </div>
          )}
        </div>
      )}
      {state.error && <p role="alert">{state.error}</p>}
      {mismatch && !state.busy && <p role="alert">当前项目已变化，不能保存原项目结果。</p>}
      {!focusWorkId && (
        <div className="field">
          <label htmlFor="sv-work">作品</label>
          <span className="select-wrap">
            <select
              className="select"
              id="sv-work"
              aria-label="保存目标作品"
              value={workId}
              onChange={(event) => {
                setWorkId(event.target.value);
                setDivisionId('');
                setSegmentId('');
              }}
            >
              <option value="">选择作品</option>
              {business?.works.map((item) => (
                <option key={item.id} value={item.id}>
                  {state.sources?.works.find((source) => source.id === item.id)?.title ??
                    '来源缺失'}
                </option>
              ))}
            </select>
          </span>
        </div>
      )}
      <div className="field">
        <label htmlFor="sv-division">{shortDrama ? '集' : '场'}</label>
        <span className="select-wrap">
          <select
            className="select"
            id="sv-division"
            aria-label={shortDrama ? '保存目标集' : '保存目标场'}
            value={validUnit ? divisionId : ''}
            onChange={(event) => {
              setDivisionId(event.target.value);
              setSegmentId('');
            }}
          >
            <option value="">{shortDrama ? '选择集' : '选择场'}</option>
            {units.map((item) => (
              <option key={item.id} value={item.id}>
                {state.sources?.divisions.find((source) => source.id === item.id)?.title ??
                  '来源缺失'}
              </option>
            ))}
          </select>
        </span>
      </div>
      {showSegmentPicker && (
        <div className="field">
          <label htmlFor="sv-segment">段</label>
          <SegmentTilePicker
            id="sv-segment"
            ariaLabel="保存目标段"
            dataOdId="sv-segment-picker"
            value={segmentId}
            options={[
              ...activeSegments.map((seg, idx) => {
                const empty = isSegmentEmpty(seg);
                return {
                  value: seg.id,
                  label: String(idx + 1),
                  ...(!empty ? { status: 'occupied' as const } : {}),
                  title: `第 ${idx + 1} 段${empty ? ' · 空白' : ' · 已有提示词/内容'}`,
                };
              }),
              ...(generatedResult
                ? [
                    {
                      value: '__append__',
                      label: '+新段',
                      wide: true,
                      title: `追加为第 ${activeSegments.length + 1} 段`,
                    },
                  ]
                : []),
            ]}
            onChange={setSegmentId}
          />
        </div>
      )}
    </Dialog>
  );
}
