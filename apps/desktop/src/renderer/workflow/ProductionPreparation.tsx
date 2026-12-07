import { useMemo, useState } from 'react';
import type {
  VideoPreparationScene,
  VideoPreparationSegment,
  VideoPreparationView,
} from '@hairuibo/ipc-contracts';
import {
  requestPortfolioTargetHandoff,
  requestPromptTargetHandoff,
} from '../prompt-workspace/prompt-handoff';
import { requestAssistantCompose } from '../codex/assistant-compose';
import { Icon } from '../shell/Icon';
import { useWorkflow } from './WorkflowProvider';
import { openInWritingDesk } from '../portfolio/overview/jump-to-writing';
import './production-preparation.css';

export const SCRIPT = { saved: '正文已保存', missing: '缺剧本正文', unlinked: '待核对剧本与分场关联' };
export const PROMPT = {
  missing: '缺提示词',
  unadopted: '提示词待采用',
  stale: '提示词需更新',
  ready: '提示词已采用',
};
const PAGE_SIZE = 18;

export const castReady = (part: VideoPreparationSegment): boolean =>
  !part.castReview &&
  part.characters.every((item) => item.linked && item.missingViews.length === 0);
export const materialsReady = (part: VideoPreparationSegment): boolean =>
  !part.materialReview && part.materialGaps.length === 0;
export const segmentReady = (part: VideoPreparationSegment): boolean =>
  castReady(part) && materialsReady(part) && part.prompt === 'ready';

export function counts(scenes: readonly VideoPreparationScene[]) {
  const segments = scenes.flatMap((scene) => scene.segments);
  const segmentedScenes = scenes.filter((scene) => scene.segments.length > 0);
  const sceneRatio = (
    predicate: (part: VideoPreparationSegment) => boolean,
    requireScript = false,
  ): number =>
    segmentedScenes.reduce((sum, scene) => {
      if (requireScript && scene.script !== 'saved') return sum;
      const hit = scene.segments.filter(predicate).length;
      return sum + hit / scene.segments.length;
    }, 0);
  const segmented = segmentedScenes.length;
  return {
    scenes: scenes.length,
    scripted: scenes.filter((scene) => scene.script === 'saved').length,
    segmented,
    unsegmented: scenes.length - segmented,
    segmentedTitles: segmentedScenes.map((scene) => scene.title),
    segments: segments.length,
    cast: segments.filter(castReady).length,
    materials: segments.filter(materialsReady).length,
    generatedPrompts: segments.filter((part) => part.prompt !== 'missing').length,
    prompts: segments.filter((part) => part.prompt === 'ready').length,
    stalePrompts: segments.filter((part) => part.prompt === 'stale').length,
    ready: scenes.reduce(
      (total, scene) =>
        total + (scene.script === 'saved' ? scene.segments.filter(segmentReady).length : 0),
      0,
    ),
    promptGeneratedScenes: segmentedScenes.filter((scene) =>
      scene.segments.every((part) => part.prompt !== 'missing'),
    ).length,
    promptAdoptedScenes: segmentedScenes.filter((scene) =>
      scene.segments.every((part) => part.prompt === 'ready'),
    ).length,
    readyScenes: segmentedScenes.filter(
      (scene) => scene.script === 'saved' && scene.segments.every(segmentReady),
    ).length,
    weightedMaterials: sceneRatio(materialsReady),
    weightedCast: sceneRatio(castReady),
    weightedGeneratedPrompts: sceneRatio((part) => part.prompt !== 'missing'),
    weightedPrompts: sceneRatio((part) => part.prompt === 'ready'),
    weightedReady: sceneRatio(segmentReady, true),
  };
}

export function adoptedPromptSummary(totals: ReturnType<typeof counts>): string {
  const stale = totals.stalePrompts;
  return `${totals.prompts + stale}/${totals.segments} 段已采用${stale ? ` · ${stale} 段待更新` : ''}`;
}

function SegmentChecklist({ part }: { readonly part: VideoPreparationSegment }) {
  const references = [
    [part.references.images, '图'],
    [part.references.videos, '视频'],
    [part.references.audio, '音频'],
  ]
    .filter(([number]) => Number(number) > 0)
    .map(([number, label]) => `${number} ${label}`)
    .join(' · ');
  return (
    <ul className="wf-prep-gaps">
      <li>{PROMPT[part.prompt]}</li>
      {part.castReview && <li>待核对本段出场人物</li>}
      {part.characters.map((character) => (
        <li key={`${character.name}:${character.look ?? ''}`}>
          {character.name}
          {character.look ? ` · ${character.look}` : ''}
          {character.missingViews.length
            ? ` · 缺${character.missingViews.join('、')}`
            : ' · 四视图已入库'}
          {character.linked ? ' · 已绑定到本段' : ' · 待绑定到本段'}
        </li>
      ))}
      {part.materialReview && <li>待核对本段场景与道具清单</li>}
      {part.materialGaps.map((gap) => (
        <li key={gap}>{gap}</li>
      ))}
      <li>{references ? `已绑定 ${references}` : '暂无已绑定参考素材'}</li>
      {part.preparedWorkflow && <li>导出执行包已准备</li>}
    </ul>
  );
}

function SceneChecklist({
  scene,
  open,
  openSmart,
}: {
  readonly scene: VideoPreparationScene;
  readonly open: (
    divisionId?: string,
    segmentId?: string,
    options?: { shotId?: string; openDailies?: boolean },
  ) => void;
  readonly openSmart?: (scene: VideoPreparationScene) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const ready = scene.script === 'saved' ? scene.segments.filter(segmentReady).length : 0;
  const tone =
    scene.segments.length === 0
      ? 'idle'
      : ready === scene.segments.length && scene.script === 'saved'
        ? 'ok'
        : 'progress';
  const showMovieCoverage = scene.dpLock !== undefined || scene.coverageSummary !== undefined;
  return (
    <details
      className={`wf-prep-scene tone-${tone}`}
      onToggle={(event) => setExpanded(event.currentTarget.open)}
    >
      <summary>
        <span className={`wf-prep-scene-dot tone-${tone}`} aria-hidden="true" />
        <strong>{scene.title}</strong>
        <span className={`wf-prep-pill ${scene.script === 'saved' ? 'ok' : 'warn'}`}>
          {SCRIPT[scene.script]}
        </span>
        <span className={`wf-prep-pill ${tone}`}>
          {scene.segments.length ? `${ready}/${scene.segments.length} 段就绪` : '待制作分段'}
        </span>
        {showMovieCoverage && (
          <span
            className={`wf-prep-pill ${scene.dpLock?.enabled ? 'ok' : 'neutral'}`}
            data-testid="prep-dp-lock-pill"
          >
            {scene.dpLock?.enabled
              ? `DP Lock · ${scene.dpLock.aspectRatio}${
                  scene.dpLock.colorTempKelvin ? ` · ${scene.dpLock.colorTempKelvin}K` : ''
                }`
              : 'DP Lock 未启用'}
          </span>
        )}
        {showMovieCoverage && scene.coverageSummary && scene.coverageSummary.totalSetups > 0 && (
          <span className="wf-prep-pill neutral" data-testid="prep-coverage-pill">
            机位 {scene.coverageSummary.circledSetups}/{scene.coverageSummary.totalSetups} 保底 · 提示词{' '}
            {scene.coverageSummary.readyPrompts}/{scene.coverageSummary.totalSetups}
          </span>
        )}
      </summary>
      {expanded && (
        <div className="wf-prep-scene-content">
          {scene.cast.length > 0 && (
            <p>
              分场人物 ·{' '}
              {scene.cast
                .map(
                  (character) =>
                    `${character.name}${character.missingViews.length ? '（形象资产待补）' : '（已入库）'}`,
                )
                .join('、')}
            </p>
          )}
          {scene.location && (
            <p>
              剧本地点 · {scene.location.name} ·{' '}
              {scene.location.assetSaved ? '参考图已入库' : '待核对地点参考图'}
            </p>
          )}
          {scene.segments.length > 0 ? (
            <ol className="wf-prep-segments">
              {scene.segments.map((part, index) => (
                <li key={part.id}>
                  <div className="wf-prep-part-heading">
                    <strong>
                      第 {index + 1} 段 · {part.durationSeconds} 秒
                    </strong>
                    <button
                      className="btn btn-secondary sm wf-prep-locate"
                      type="button"
                      onClick={() => open(part.divisionId, part.id)}
                    >
                      定位制作段
                    </button>
                  </div>
                  <SegmentChecklist part={part} />
                  {part.setups && part.setups.length > 0 && (
                    <ul className="wf-prep-setups" data-testid="prep-setup-list">
                      {part.setups.map((setup) => (
                        <li key={setup.shotId} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                          <span>
                            {setup.label} · {setup.coverageRole}
                            {setup.lensMm !== undefined ? ` · ${setup.lensMm}mm` : ''} ·{' '}
                            {PROMPT[setup.prompt]} ·{' '}
                            {setup.circleTakeId ? '★ 已定保底' : `待定保底 (${setup.takeCount}条)`}
                          </span>
                          <button
                            type="button"
                            className="btn btn-secondary sm"
                            onClick={() =>
                              open(part.divisionId, part.id, {
                                shotId: setup.shotId,
                                openDailies: true,
                              })
                            }
                          >
                            选片室定位
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ol>
          ) : (
            <div className="wf-prep-scene-actions">
              {scene.script === 'saved' && scene.divisionId && scene.divisionKind && openSmart && (
                <button
                  className="btn btn-primary sm"
                  type="button"
                  onClick={() => openSmart(scene)}
                >
                  智能分段
                </button>
              )}
              <button
                className="btn btn-secondary sm"
                type="button"
                onClick={() => open(scene.divisionId ?? undefined)}
              >
                {scene.divisionId ? '打开作品集分场' : '打开作品集'}
              </button>
            </div>
          )}
        </div>
      )}
    </details>
  );
}

export interface NextActionItem {
  key: string;
  label: string;
  cta: string;
  target: 'writing' | 'characters' | 'prompts' | 'portfolio';
  divisionId?: string;
  divisionKind?: VideoPreparationScene['divisionKind'];
  segmentId?: string;
  smartSegment?: boolean;
  assistantPrompt?: string;
  writingNodeId?: string;
  writingTab?: 'outline' | 'story' | 'script' | 'assets';
}

export function buildNextActions(work: WorkPreparation): NextActionItem[] {
  const actions: NextActionItem[] = [];
  for (const scene of work.scenes) {
    if (actions.length >= 3) break;
    if (scene.script === 'saved') continue;
    actions.push({
      key: `script-${scene.id}`,
      label: `「${scene.title}」${SCRIPT[scene.script]}`,
      cta: '去写作台',
      target: 'writing',
      writingNodeId: scene.script === 'missing' ? scene.id : undefined,
      writingTab: scene.script === 'missing' ? 'outline' : 'script',
      assistantPrompt: scene.script === 'missing'
        ? `请参照大纲为「${scene.title}」撰写并保存剧本正文。`
        : `请核对「${scene.title}」的已有剧本与分场关联。`,
    });
  }
  for (const material of work.profile.materials) {
    if (actions.length >= 3) break;
    if (material.kind === 'SOUND' || (material.entrySaved && material.imageSaved && material.nanoRefined)) continue;
    const name = `${material.kind === 'SCENE' ? '场景' : '道具'}「${material.name}」`;
    const action = !material.entrySaved ? '待建档' : !material.imageSaved ? '缺参考图' : '待 Nano 去噪';
    actions.push({
      key: `material-${material.kind}-${material.name}`,
      label: `${name}${action}`,
      cta: '去写作台',
      target: 'writing',
      writingTab: 'assets',
      assistantPrompt: `请核对当前作品的${name}，处理此项缺口：${action}。`,
    });
  }
  for (const person of work.profile.people) {
    if (actions.length >= 3) break;
    if (!person.created) {
      actions.push({
        key: `char-create-${person.name}`,
        label: `角色「${person.name}」待在角色库创建`,
        cta: '去角色库',
        target: 'characters',
        assistantPrompt: `帮我把角色「${person.name}」建入当前作品角色库，并补齐基础档案与默认形象资料。`,
      });
    } else if (!person.voiceprintSaved) {
      actions.push({
        key: `voice-${person.name}`,
        label: `角色「${person.name}」待生成声纹`,
        cta: '去角色库',
        target: 'characters',
        assistantPrompt: `请为角色「${person.name}」生成角色声纹图和试听语音样本，并同步到声音库。`,
      });
    } else {
      const missingLook = person.looks.find((l) => l.missingViews.length > 0);
      if (missingLook) {
        actions.push({
          key: `look-${person.name}-${missingLook.look ?? 'default'}`,
          label: `${person.name} 缺${missingLook.missingViews.join('、')}视图`,
          cta: '去角色库',
          target: 'characters',
          assistantPrompt: `请为角色「${person.name}」补齐缺失的${missingLook.missingViews.join('、')}角色四视图。`,
        });
      }
    }
  }
  const unsegmentedScripted = work.scenes.filter(
    (scene) => scene.script === 'saved' && scene.segments.length === 0,
  );
  if (actions.length < 3 && unsegmentedScripted.length > 0) {
    const first = unsegmentedScripted[0]!;
    actions.push({
      key: `unsegmented-${first.id}`,
      label:
        unsegmentedScripted.length === 1
          ? `「${first.title}」待建立制作分段`
          : `「${first.title}」等 ${unsegmentedScripted.length} 场尚未分段`,
      cta: '去分段',
      target: first.divisionId && first.divisionKind ? 'prompts' : 'portfolio',
      divisionId: first.divisionId ?? undefined,
      divisionKind: first.divisionKind,
      smartSegment: Boolean(first.divisionId && first.divisionKind),
      assistantPrompt: `帮我梳理「${first.title}」等尚未分段的场次，先给出合理的分段规划建议。`,
    });
  }
  if (
    actions.length < 3 &&
    work.profile.outline.scenes > 0 &&
    work.profile.outline.purposes !== undefined &&
    work.profile.outline.purposes < work.profile.outline.scenes
  ) {
    actions.push({
      key: `outline-purpose-${work.id}`,
      label: `大纲还有 ${work.profile.outline.scenes - work.profile.outline.purposes} 场未填场景目的`,
      cta: '去大纲',
      target: 'writing',
      assistantPrompt: `请为作品《${work.title}》（storyId=${work.id}）补全故事大纲中缺失的「场景目的」和「剧情节拍」，不改写已有剧本正文。`,
    });
  }
  for (const scene of work.scenes) {
    if (actions.length >= 3) break;
    if (scene.script !== 'saved') continue;
    for (const part of scene.segments) {
      if (actions.length >= 3) break;
      const missing = [
        ...part.materialGaps,
        ...(part.materialReview ? ['待核对场景／道具清单'] : []),
        ...part.characters.filter((character) => !character.linked).map((character) => `未绑定角色「${character.name}」`),
        ...part.characters.filter((character) => character.linked && character.missingViews.length > 0)
          .map((character) => `「${character.name}」缺${character.missingViews.join('、')}`),
        ...(part.castReview ? ['待核对出场角色'] : []),
      ];
      if (missing.length || part.prompt !== 'ready') {
        actions.push({
          key: `segment-${part.id}`,
          label: `${scene.title} · 第 ${part.order + 1} 段 · ${missing.length ? missing.join('、') : PROMPT[part.prompt]}`,
          cta: '去作品集',
          target: 'portfolio',
          divisionId: part.divisionId,
          segmentId: part.id,
          assistantPrompt: `请核对「${scene.title}」第 ${part.order + 1} 段的素材、角色绑定和已采用的提示词，优先处理当前缺项。`,
        });
      }
    }
  }
  return actions.slice(0, 3);
}

export type WorkPreparation = NonNullable<VideoPreparationView['work']>;

export function writingProgress(work: WorkPreparation) {
  const { profile } = work;
  const { outline } = profile;
  const drafted = profile.people.filter((person) => person.draftSaved).length;
  const scripted = work.scenes.filter((scene) => scene.script === 'saved').length;
  const unlinked = work.scenes.filter((scene) => scene.script === 'unlinked').length;
  const outlineReady =
    outline.scenes > 0 &&
    outline.purposes === outline.scenes &&
    outline.scenesWithBeats === outline.scenes;
  const scriptReady = outline.scenes > 0 && scripted === outline.scenes && unlinked === 0;
  const done =
    Number(profile.introductionSaved) +
    Number(outlineReady) +
    Number(scriptReady) +
    Number(drafted > 0 && drafted === profile.people.length) +
    Number(profile.worldEntries > 0);
  return { done, drafted, scripted, unlinked, outlineReady };
}

export function assetProgress(work: WorkPreparation) {
  const { people, materials } = work.profile;
  const created = people.filter((person) => person.created);
  const missingProfiles = created.filter((person) => person.profileGaps.length > 0).length;
  const missingLooks = created.reduce(
    (sum, person) => sum + Math.max(1, person.looks.length) -
      person.looks.filter((look) => look.missingViews.length === 0).length,
    0,
  );
  const missingVoiceprints = created.filter((person) => !person.voiceprintSaved).length;
  const visuals = materials.filter((material) => material.kind !== 'SOUND');
  const missingImages = visuals.filter((material) => !material.entrySaved || !material.imageSaved).length;
  const pendingRefinements =
    created.flatMap((person) => person.looks).filter((look) => !look.missingViews.length && !look.nanoRefined).length +
    visuals.filter((material) => material.imageSaved && !material.nanoRefined).length;
  const ready =
    (people.length > 0 || visuals.length > 0) &&
    created.length === people.length &&
    missingProfiles + missingLooks + missingVoiceprints + missingImages + pendingRefinements === 0;
  return { ready, missingProfiles, missingLooks, missingVoiceprints, missingImages, pendingRefinements };
}

function WritingProgress({
  work,
  compact,
  onOpenWriting,
}: {
  readonly work: WorkPreparation;
  readonly compact: boolean;
  readonly onOpenWriting: () => void;
}) {
  const { profile } = work;
  const { done: doneCount, drafted, scripted, unlinked } = writingProgress(work);
  const header = (
    <>
      <h3>
        <span className="wf-prep-step-ico">
          <Icon name="write" size={14} />
        </span>
        1. 写作台创作
      </h3>
      <span className={`wf-prep-pill ${doneCount === 5 ? 'ok' : 'neutral'}`}>
        {doneCount}/5 项完成
      </span>
    </>
  );
  const body = (
    <dl className="wf-prep-facts">
      <div>
        <dt>作品简介</dt>
        <dd>{profile.introductionSaved ? '已填写' : '待填写'}</dd>
      </div>
      <div>
        <dt>大纲</dt>
        <dd>
          {profile.outline.acts} 幕／集 · {profile.outline.scenes} 场
          {profile.outline.scenes > 0 && profile.outline.purposes !== undefined
            ? ` · 目的 ${profile.outline.purposes}/${profile.outline.scenes} 场 · 节拍 ${profile.outline.scenesWithBeats ?? '待核对'}/${profile.outline.scenes} 场`
            : ''}
        </dd>
      </div>
      <div>
        <dt>剧本正文</dt>
        <dd>{scripted}/{profile.outline.scenes} 场正文已关联{unlinked > 0 ? ` · ${unlinked} 项待核对归属` : ''}</dd>
      </div>
      <div>
        <dt>人物设定</dt>
        <dd>{drafted}/{profile.people.length} 人有设定</dd>
      </div>
      <div>
        <dt>世界观</dt>
        <dd>{profile.worldEntries ? `${profile.worldEntries} 条已填写` : '待填写'}</dd>
      </div>
    </dl>
  );
  if (compact) {
    return (
      <details
        className="wf-prep-phase wf-prep-compact-fold"
        open={doneCount !== 5}
      >
        <summary className="wf-prep-phase-head">{header}</summary>
        <div className="wf-prep-compact-fold-body">
          {body}
          <div className="wf-prep-phase-foot">
            <button type="button" className="btn btn-secondary sm" onClick={onOpenWriting}>
              打开写作台
            </button>
          </div>
        </div>
      </details>
    );
  }
  return (
    <section className="wf-prep-phase">
      <div className="wf-prep-phase-head">{header}</div>
      {body}
    </section>
  );
}

function AssetProgress({
  work,
  compact,
  onOpenCharacters,
}: {
  readonly work: WorkPreparation;
  readonly compact: boolean;
  readonly onOpenCharacters: () => void;
}) {
  const { people, materials } = work.profile;
  const created = people.filter((person) => person.created);
  const detailed = created.filter((person) => person.profileGaps.length === 0);
  const looks = created.flatMap((person) => person.looks);
  const savedLooks = looks.filter((look) => !look.missingViews.length);
  const savedLooksRefined = savedLooks.filter((look) => look.nanoRefined).length;
  const savedVoiceprints = created.filter((person) => person.voiceprintSaved).length;
  const scenes = materials.filter((material) => material.kind === 'SCENE');
  const props = materials.filter((material) => material.kind === 'PROP');
  const sounds = materials.filter((material) => material.kind === 'SOUND');
  const materialStatus = (items: typeof materials) =>
    items.length
      ? `${items.filter((item) => item.imageSaved).length}/${items.length} 已入库 · ${items.filter((item) => item.nanoRefined).length} 已去噪`
      : '待列清单';
  const assetsAllReady = assetProgress(work).ready;
  const header = (
    <>
      <h3>
        <span className="wf-prep-step-ico">
          <Icon name="users" size={14} />
        </span>
        2. 角色与制作资产
      </h3>
      <span className="wf-prep-pill neutral">
        {created.length}/{people.length} 角色
      </span>
    </>
  );
  const facts = (
    <dl className="wf-prep-facts">
      <div>
        <dt>角色库人物</dt>
        <dd>
          {created.length}/{people.length} 已创建 · {detailed.length} 已补齐基础细节
        </dd>
      </div>
      <div>
        <dt>角色四视图</dt>
        <dd>
          {savedLooks.length}/{looks.length} 已入库 · {savedLooksRefined} 已去噪
        </dd>
      </div>
      <div>
        <dt>角色声纹</dt>
        <dd>
          {savedVoiceprints}/{created.length} 已生成{sounds.length > 0 ? ` · 声音库 ${sounds.length} 条` : ''}
        </dd>
      </div>
      <div>
        <dt>场景图</dt>
        <dd>{materialStatus(scenes)}</dd>
      </div>
      <div>
        <dt>道具图</dt>
        <dd>{materialStatus(props)}</dd>
      </div>
    </dl>
  );
  if (compact) {
    return (
      <details className="wf-prep-phase wf-prep-compact-fold" open={!assetsAllReady}>
        <summary className="wf-prep-phase-head">{header}</summary>
        <div className="wf-prep-compact-fold-body">
          {facts}
          <div className="wf-prep-phase-foot">
            <button type="button" className="btn btn-secondary sm" onClick={onOpenCharacters}>
              打开角色库
            </button>
          </div>
        </div>
      </details>
    );
  }
  return (
    <section className="wf-prep-phase">
      <div className="wf-prep-phase-head">{header}</div>
      {facts}
      {(people.length > 0 || materials.length > 0) && (
        <details className="wf-prep-scene">
          <summary>查看人物与素材缺项</summary>
          <ul className="wf-prep-gaps wf-prep-asset-list">
            {people.map((person, index) => (
              <li key={`${person.name}:${index}`}>
                <strong>{person.name}</strong>
                {!person.created
                  ? ' · 人物设定已写，待在角色库创建'
                  : person.profileGaps.length
                    ? ` · 待补${person.profileGaps.join('、')}`
                    : ' · 人物资料已填写'}
                {person.created ? (person.voiceprintSaved ? ' · 声纹已生成' : ' · 待生成声纹') : ''}
                {person.looks.length > 0 && (
                  <ul>
                    {person.looks.map((look, lookIndex) => (
                      <li key={`${look.look}:${lookIndex}`}>
                        {look.look ?? '默认形象'} ·{' '}
                        {look.missingViews.length
                          ? `缺${look.missingViews.join('、')}`
                          : look.nanoRefined
                            ? '四视图已入库 · Nano 已去噪'
                            : '四视图已入库 · 待 Nano 去噪'}
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
            {materials.map((item) => (
              <li key={`${item.kind}:${item.name}`}>
                {item.kind === 'SCENE' ? '场景' : item.kind === 'SOUND' ? '声纹' : '道具'} · {item.name} ·{' '}
                {item.nanoRefined
                  ? 'Nano 已去噪'
                  : item.imageSaved
                    ? '已入库 · 待 Nano 去噪'
                    : item.entrySaved
                      ? '有资料条目，待生图'
                      : '待建资料与生图'}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

export function ProductionPreparation({ compact = false }: { readonly compact?: boolean }) {
  const { project, preparation, navigate, setView } = useWorkflow();
  const { work, works, selectedWorkId, available, loading, error, selectWork, refresh } =
    preparation;
  const totals = useMemo(() => (work ? counts(work.scenes) : null), [work]);
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [sceneFilter, setSceneFilter] = useState<'all' | 'segmented' | 'unsegmented'>('all');

  const hasPartialSegmentation = Boolean(totals && totals.unsegmented > 0);
  const allPromptsAdopted = Boolean(
    totals &&
      totals.scenes > 0 &&
      totals.unsegmented === 0 &&
      totals.segments > 0 &&
      totals.prompts === totals.segments,
  );
  const allScenesReady = Boolean(
    totals &&
      totals.scenes > 0 &&
      totals.unsegmented === 0 &&
      totals.segments > 0 &&
      totals.ready === totals.segments,
  );

  const steps = totals
    ? [
        {
          label: '已建立制作分段',
          text: `${totals.segmented}/${totals.scenes} 场`,
          barValue: totals.segmented,
          barMax: totals.scenes || 1,
          incomplete: totals.scenes === 0 || totals.segmented < totals.scenes,
        },
        {
          label: '场景、道具和参考素材已绑定',
          text: hasPartialSegmentation
            ? `已分场 ${totals.materials}/${totals.segments} 段`
            : `${totals.materials}/${totals.segments} 段`,
          barValue: hasPartialSegmentation ? totals.weightedMaterials : totals.materials,
          barMax: (hasPartialSegmentation ? totals.scenes : totals.segments) || 1,
          incomplete:
            hasPartialSegmentation || totals.segments === 0 || totals.materials < totals.segments,
        },
        {
          label: '角色与形象已绑定',
          text: hasPartialSegmentation
            ? `已分场 ${totals.cast}/${totals.segments} 段`
            : `${totals.cast}/${totals.segments} 段`,
          barValue: hasPartialSegmentation ? totals.weightedCast : totals.cast,
          barMax: (hasPartialSegmentation ? totals.scenes : totals.segments) || 1,
          incomplete:
            hasPartialSegmentation || totals.segments === 0 || totals.cast < totals.segments,
        },
        {
          label: '视频提示词已生成',
          text: hasPartialSegmentation
            ? `已分场 ${totals.generatedPrompts}/${totals.segments} 段`
            : `${totals.generatedPrompts}/${totals.segments} 段`,
          barValue: hasPartialSegmentation
            ? totals.weightedGeneratedPrompts
            : totals.generatedPrompts,
          barMax: (hasPartialSegmentation ? totals.scenes : totals.segments) || 1,
          incomplete:
            hasPartialSegmentation ||
            totals.segments === 0 ||
            totals.generatedPrompts < totals.segments,
        },
        {
          label: '视频提示词已采用且有效',
          text: hasPartialSegmentation
            ? `已分场 ${totals.prompts}/${totals.segments} 段`
            : `${totals.prompts}/${totals.segments} 段`,
          barValue: hasPartialSegmentation ? totals.weightedPrompts : totals.prompts,
          barMax: (hasPartialSegmentation ? totals.scenes : totals.segments) || 1,
          incomplete:
            hasPartialSegmentation || totals.segments === 0 || totals.prompts < totals.segments,
        },
      ]
    : [];
  const open = (
    divisionId?: string,
    segmentId?: string,
    options?: { shotId?: string; openDailies?: boolean },
  ): void => {
    if (!work || !project) return;
    navigate(
      'portfolio',
      requestPortfolioTargetHandoff({
        projectId: project.projectId,
        workId: work.id,
        divisionId,
        segmentId,
        ...(options?.shotId ? { shotId: options.shotId } : {}),
        ...(options?.openDailies ? { openDailies: options.openDailies } : {}),
      }),
    );
  };

  const targetScene =
    work?.scenes.find(
      (scene) => scene.divisionId && scene.script === 'saved' && scene.segments.length === 0,
    ) ?? work?.scenes.find((scene) => scene.divisionId && scene.script === 'saved');
  function openSmartForScene(scene?: VideoPreparationScene): void {
    const target = scene ?? targetScene;
    if (!project || !work || !target?.divisionId || !target.divisionKind) return;
    navigate(
      'prompts',
      requestPromptTargetHandoff({
        projectId: project.projectId,
        workId: work.id,
        divisionId: target.divisionId,
        divisionKind: target.divisionKind,
        startSmartSegmentation: true,
      }),
    );
  }
  function openSmartSegmentation(): void {
    openSmartForScene(targetScene);
  }

  const nextActions = useMemo(() => (work ? buildNextActions(work) : []), [work]);
  const writingDoneCount = work ? writingProgress(work).done : 0;
  const assets = work ? assetProgress(work) : null;
  const createdPeopleCount = work ? work.profile.people.filter((p) => p.created).length : 0;
  const totalPeopleCount = work ? work.profile.people.length : 0;

  return (
    <section
      className={`wf-preparation${compact ? ' is-compact' : ''}`}
      aria-label="生视频准备"
      data-od-id="wf-production-preparation"
    >
      <header className="wf-prep-header">
        <h2>
          <Icon name="workflow" size={compact ? 15 : 19} /> 生视频准备
        </h2>
        <div className="wf-rail-links">
          {compact && (
            <button
              className="link-btn"
              type="button"
              data-od-id="wf-rail-tasks"
              onClick={() => setView('tasks')}
            >
              查看分场
            </button>
          )}
          <button
            className="link-btn"
            type="button"
            onClick={refresh}
            disabled={!project || !available}
          >
            刷新准备进度
          </button>
        </div>
      </header>
      {works.length > 0 && (
        <div className="wf-prep-toolbar">
          <label className="wf-prep-picker">
            <span>当前作品</span>
            <select
              value={selectedWorkId || work?.id || ''}
              onChange={(event) => {
                selectWork(event.target.value);
                setLimit(PAGE_SIZE);
              }}
            >
              {works.length > 1 && <option value="">选择作品</option>}
              {works.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.title}
                </option>
              ))}
            </select>
          </label>
          {work && totals && (
            <div className="wf-prep-summary-bar" aria-label="总体制作就绪度">
              <div className="wf-prep-summary-text">
                <span>{hasPartialSegmentation ? '全片制作就绪' : '制作就绪度'}</span>
                <strong>
                  {hasPartialSegmentation
                    ? `${totals.readyScenes} / ${totals.scenes} 场`
                    : `${totals.ready} / ${totals.segments} 段`}
                </strong>
              </div>
              <progress
                aria-label="总体制作就绪度"
                value={hasPartialSegmentation ? totals.weightedReady : totals.ready}
                max={(hasPartialSegmentation ? totals.scenes : totals.segments) || 1}
              />
              {hasPartialSegmentation && (
                <div className="wf-prep-summary-sub">
                  {totals.segmented === 0
                    ? `共 ${totals.scenes} 场，尚未建立制作分段`
                    : totals.segmented === 1
                      ? `仅「${totals.segmentedTitles[0]}」已分段（${totals.ready}/${totals.segments} 段就绪），还有 ${totals.unsegmented} 场未分段`
                      : `仅已分段 ${totals.segmented}/${totals.scenes} 场（${totals.ready}/${totals.segments} 段就绪），还有 ${totals.unsegmented} 场未分段`}
                </div>
              )}
            </div>
          )}
        </div>
      )}
      {!work || !totals ? (
        <p className="wf-prep-note" role="status">
          {!project
            ? '打开项目后即可查看制作准备。'
            : !available
              ? '当前安装版未提供准备进度接口。'
              : error
                ? '暂时无法读取保存进度，请刷新重试。'
                : loading
                  ? '正在读取剧本与素材关联…'
                  : works.length > 0
                    ? '请选择要继续制作的作品。'
                    : '项目里还没有作品。可先和 AI 助手讨论创作需求。'}
        </p>
      ) : (
        <>
          {nextActions.length > 0 && (
            <section className="wf-prep-next-card" aria-label="下一步待处理">
              <div className="wf-prep-next-head">
                <b>优先待处理</b>
              </div>
              <ul className="wf-prep-next-list">
                {nextActions.map((item) => (
                  <li key={item.key}>
                    <span>{item.label}</span>
                    <span className="wf-prep-next-acts">
                      {item.assistantPrompt && project && (
                        <button
                          type="button"
                          className="wf-prep-ask-btn"
                          data-od-id="wf-prep-next-ask"
                          onClick={() =>
                            requestAssistantCompose({
                              projectId: project.projectId,
                              text: item.assistantPrompt!,
                              autoSend: false,
                            })
                          }
                        >
                          问助手
                        </button>
                      )}
                      <button
                        type="button"
                        className="link-btn"
                        onClick={() => {
                          if (
                            item.target === 'prompts' &&
                            item.smartSegment &&
                            project &&
                            item.divisionId &&
                            item.divisionKind
                          ) {
                            navigate(
                              'prompts',
                              requestPromptTargetHandoff({
                                projectId: project.projectId,
                                workId: work.id,
                                divisionId: item.divisionId,
                                divisionKind: item.divisionKind,
                                startSmartSegmentation: true,
                              }),
                            );
                          } else if (item.target === 'portfolio') {
                            open(item.divisionId, item.segmentId);
                          } else if (
                            item.target === 'writing' &&
                            project &&
                            item.writingTab &&
                            typeof (
                              globalThis as unknown as {
                                hairuiboAPI?: Partial<Window['hairuiboAPI']>;
                              }
                            ).hairuiboAPI?.setWritingWorkspaceState === 'function'
                          ) {
                            void openInWritingDesk(project.projectId, work.id, item.writingNodeId, item.writingTab)
                              .then((route) => navigate('writing', route), () => navigate('writing'));
                          } else {
                            navigate(item.target);
                          }
                        }}
                      >
                        {item.cta}
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {!compact && (
            <div className="wf-prep-pipeline" aria-label="全流程制作流水线">
              <div className="wf-prep-pipe-nodes">
                <div className={`wf-prep-pipe-node ${writingDoneCount === 5 ? 'is-ok' : 'is-active'}`}>
                  <span className="wf-prep-pipe-no">01</span>
                  <div>
                    <b>写作台</b>
                    <small>{writingDoneCount}/5 项完成</small>
                  </div>
                </div>
                <div className="wf-prep-pipe-line" aria-hidden="true" />
                <div
                  className={`wf-prep-pipe-node ${assets?.ready ? 'is-ok' : 'is-active'}`}
                >
                  <span className="wf-prep-pipe-no">02</span>
                  <div>
                    <b>角色与资产</b>
                    <small>
                      {createdPeopleCount}/{totalPeopleCount} 角色
                      {assets?.missingImages ? ` · 缺 ${assets.missingImages} 张场景／道具图` : ''}
                      {assets?.pendingRefinements ? ` · ${assets.pendingRefinements} 项待去噪` : ''}
                    </small>
                  </div>
                </div>
                <div className="wf-prep-pipe-line" aria-hidden="true" />
                <div
                  className={`wf-prep-pipe-node ${allPromptsAdopted ? 'is-ok' : 'is-warn'}`}
                >
                  <span className="wf-prep-pipe-no">03</span>
                  <div>
                    <b>提示词</b>
                    <small>
                      {hasPartialSegmentation
                        ? `${totals.promptAdoptedScenes}/${totals.scenes} 场就绪 · ${adoptedPromptSummary(totals)}`
                        : adoptedPromptSummary(totals)}
                    </small>
                  </div>
                </div>
                <div className="wf-prep-pipe-line" aria-hidden="true" />
                <div
                  className={`wf-prep-pipe-node ${allScenesReady ? 'is-ok' : 'is-active'}`}
                >
                  <span className="wf-prep-pipe-no">04</span>
                  <div>
                    <b>视频生成准备</b>
                    <small>
                      {hasPartialSegmentation
                        ? `${totals.readyScenes}/${totals.scenes} 场就绪 · 已分 ${totals.ready}/${totals.segments} 段`
                        : `${totals.ready}/${totals.segments} 段就绪`}
                    </small>
                  </div>
                </div>
              </div>
              <div className="wf-prep-pipe-cta">
                <div className="wf-prep-pipe-score">
                  <strong>
                    {hasPartialSegmentation ? totals.readyScenes : totals.ready}
                    <span>{hasPartialSegmentation ? ` / ${totals.scenes} 场就绪` : ` / ${totals.segments} 段可生成`}</span>
                  </strong>
                  {hasPartialSegmentation && (
                    <div className="wf-prep-pipe-sub">
                      已分 {totals.segmented} 场内 {totals.ready}/{totals.segments} 段可生成
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  className="btn btn-primary sm wf-prep-cta"
                  onClick={() => open(targetScene?.divisionId ?? undefined)}
                >
                  打开作品集生成视频
                </button>
              </div>
            </div>
          )}
          <div className="wf-prep-grid">
            <WritingProgress
              work={work}
              compact={compact}
              onOpenWriting={() => navigate('writing')}
            />
            <AssetProgress
              work={work}
              compact={compact}
              onOpenCharacters={() => navigate('characters')}
            />
            {compact ? (
              <details className="wf-prep-phase wf-prep-compact-fold" open={!allPromptsAdopted}>
                <summary className="wf-prep-phase-head">
                  <h3>
                    <span className="wf-prep-step-ico">
                      <Icon name="prompt" size={14} />
                    </span>
                    3. 提示词制作
                  </h3>
                  <span
                    className={`wf-prep-pill ${
                      hasPartialSegmentation ? 'warn' : allPromptsAdopted ? 'ok' : 'neutral'
                    }`}
                  >
                    {hasPartialSegmentation
                      ? `${totals.promptAdoptedScenes}/${totals.scenes} 场完 · 仅分 ${totals.segmented} 场`
                      : adoptedPromptSummary(totals)}
                  </span>
                </summary>
                <div className="wf-prep-compact-fold-body">
                  {hasPartialSegmentation && totals.segments > 0 && (
                    <p className="wf-prep-scope-alert" role="note">
                      {totals.segmented === 1
                        ? `当前 ${totals.segments} 段仅来自「${totals.segmentedTitles[0]}」，其余 ${totals.unsegmented} 场尚未分段。`
                        : `当前 ${totals.segments} 段仅统计已分段的 ${totals.segmented}/${totals.scenes} 场，尚有 ${totals.unsegmented} 场未分段。`}
                    </p>
                  )}
                  <ul className="wf-prep-steps">
                    {steps.map((step) => (
                      <li key={step.label} className={step.incomplete ? 'is-incomplete' : 'is-complete'}>
                        <div>
                          <span>{step.label}</span>
                          <strong>{step.text}</strong>
                        </div>
                        <progress aria-label={step.label} value={step.barValue} max={step.barMax} />
                      </li>
                    ))}
                  </ul>
                  <div className="wf-prep-phase-foot">
                    {targetScene?.divisionId && targetScene.divisionKind && (
                      <button
                        type="button"
                        className="btn btn-secondary sm"
                        onClick={openSmartSegmentation}
                      >
                        智能分段
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-secondary sm"
                      onClick={() => navigate('prompts')}
                    >
                      去提示词页
                    </button>
                  </div>
                </div>
              </details>
            ) : (
              <section className="wf-prep-phase">
                <div className="wf-prep-phase-head">
                  <h3>
                    <span className="wf-prep-step-ico">
                      <Icon name="prompt" size={14} />
                    </span>
                    3. 提示词制作
                  </h3>
                  <span
                    className={`wf-prep-pill ${
                      hasPartialSegmentation ? 'warn' : allPromptsAdopted ? 'ok' : 'neutral'
                    }`}
                  >
                    {hasPartialSegmentation
                      ? `${totals.promptAdoptedScenes}/${totals.scenes} 场完 · 仅分 ${totals.segmented} 场`
                      : adoptedPromptSummary(totals)}
                  </span>
                </div>
                {hasPartialSegmentation && totals.segments > 0 && (
                  <p className="wf-prep-scope-alert" role="note">
                    {totals.segmented === 1
                      ? `当前 ${totals.segments} 段仅来自「${totals.segmentedTitles[0]}」，其余 ${totals.unsegmented} 场尚未分段。`
                      : `当前 ${totals.segments} 段仅统计已分段的 ${totals.segmented}/${totals.scenes} 场，尚有 ${totals.unsegmented} 场未分段。`}
                  </p>
                )}
                {targetScene?.divisionId && (
                  <div className="wf-prep-choices" role="group" aria-label="分段方式">
                    <span>分段方式</span>
                    <button
                      type="button"
                      className="btn btn-secondary sm"
                      disabled={!targetScene.divisionKind}
                      onClick={openSmartSegmentation}
                    >
                      智能分段
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary sm"
                      onClick={() => open(targetScene.divisionId ?? undefined)}
                    >
                      手动分段
                    </button>
                  </div>
                )}
                <ul className="wf-prep-steps">
                  {steps.map((step) => (
                    <li key={step.label} className={step.incomplete ? 'is-incomplete' : 'is-complete'}>
                      <div>
                        <span>{step.label}</span>
                        <strong>{step.text}</strong>
                      </div>
                      <progress aria-label={step.label} value={step.barValue} max={step.barMax} />
                    </li>
                  ))}
                </ul>
              </section>
            )}
            <section className="wf-prep-phase wf-prep-phase-final">
              <div className="wf-prep-phase-head">
                <h3>
                  <span className="wf-prep-step-ico">
                    <Icon name="film" size={14} />
                  </span>
                  4. 视频生成
                </h3>
                <span className={`wf-prep-pill ${allScenesReady ? 'ok' : 'progress'}`}>
                  {allScenesReady ? '全部就绪' : '制作准备中'}
                </span>
              </div>
              <div className="wf-prep-result">
                <strong>
                  {hasPartialSegmentation ? totals.readyScenes : totals.ready}
                  <span>{hasPartialSegmentation ? ` / ${totals.scenes} 场就绪` : ` / ${totals.segments} 段`}</span>
                </strong>
                <div>
                  {hasPartialSegmentation
                    ? `已分段 ${totals.segmented}/${totals.scenes} 场内 ${totals.ready}/${totals.segments} 段齐备，尚有 ${totals.unsegmented} 场未分段`
                    : '分段关联已齐备'}
                </div>
                <progress
                  aria-label="视频生成就绪分段"
                  value={hasPartialSegmentation ? totals.weightedReady : totals.ready}
                  max={(hasPartialSegmentation ? totals.scenes : totals.segments) || 1}
                />
                <button
                  type="button"
                  className="btn btn-secondary sm wf-prep-cta"
                  onClick={() => open(targetScene?.divisionId ?? undefined)}
                >
                  {compact ? '打开作品集' : '在作品集查看分场'}
                </button>
              </div>
            </section>
          </div>
          {compact ? (
            <p className="wf-prep-note">
              {hasPartialSegmentation
                ? `共 ${totals.scenes} 场（已写正文 ${work.authoredSceneCount} 场），仅 ${totals.segmented} 场已分段，还有 ${totals.unsegmented} 场待分段。`
                : totals.scenes
                  ? `已保存 ${work.authoredSceneCount} 个剧本场次，可查看各场绑定情况。`
                  : '下一步可在写作台保存剧本。'}
            </p>
          ) : (
            <div className="wf-prep-scenes">
              <div className="wf-prep-scenes-head">
                <h3>
                  逐场检查 <span>{work.scenes.length} 场</span>
                </h3>
                {totals.unsegmented > 0 && totals.segmented > 0 && (
                  <div className="wf-prep-scene-filters" role="group" aria-label="分场筛选">
                    {(
                      [
                        ['all', `全部 ${work.scenes.length}`],
                        ['segmented', `已分段 ${totals.segmented}`],
                        ['unsegmented', `待分段 ${totals.unsegmented}`],
                      ] as const
                    ).map(([id, text]) => (
                      <button
                        key={id}
                        type="button"
                        className={`wf-prep-filter-chip${sceneFilter === id ? ' is-active' : ''}`}
                        onClick={() => {
                          setSceneFilter(id);
                          setLimit(PAGE_SIZE);
                        }}
                      >
                        {text}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              {work.scenes.length === 0 && (
                <p className="wf-prep-note">保存剧本或创建分场后，这里会显示制作检查项。</p>
              )}
              {(() => {
                const filteredScenes = work.scenes.filter((scene) =>
                  sceneFilter === 'segmented'
                    ? scene.segments.length > 0
                    : sceneFilter === 'unsegmented'
                      ? scene.segments.length === 0
                      : true,
                );
                return (
                  <>
                    {filteredScenes.slice(0, limit).map((scene) => (
                      <SceneChecklist
                        key={scene.id}
                        scene={scene}
                        open={open}
                        openSmart={openSmartForScene}
                      />
                    ))}
                    {filteredScenes.length > limit && (
                      <button
                        className="btn btn-secondary sm"
                        type="button"
                        onClick={() => setLimit((value) => value + PAGE_SIZE)}
                      >
                        显示更多分场
                      </button>
                    )}
                  </>
                );
              })()}
            </div>
          )}
        </>
      )}
    </section>
  );
}
