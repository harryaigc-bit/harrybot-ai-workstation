import { AssetReferenceService } from '@hairuibo/asset-core';
import { CharacterService } from '@hairuibo/character-core';
import { MIN_TIMELINE_NODE_GAP_SECONDS } from '@hairuibo/portfolio-domain';
import { matchCharacterNames } from '@hairuibo/prompt-domain';
import {
  appendPortfolioCharacterBinding,
  syncPortfolioCharacterBinding,
} from './character-binding-mutations';
import type Database from 'better-sqlite3';
import { PromptWorkspaceRepository } from '@hairuibo/prompt-workspace';
import { PortfolioProductionRepository } from './production-repository';
import {
  bindPromptVersionToSegment,
  resolveSceneFillTargets,
  type PromptFillMode,
} from './prompt-fill-coordination';
import { portfolioSegmentIsEmpty } from './prompt-fill-layout';
import { conflict } from './production-mutations';
import type { PersistedPortfolioProduction } from './production-repository';
import { applyPlannedEntitiesToSegment } from './scene-duration-plan';
import { roundTimelineSeconds } from './timeline-precision';
import { extractActivePromptCharacterText } from './segment-material-matching';
import {
  filterActiveProjectAssets,
  loadSceneMaterialCatalog,
  resolveCharacterStateForScene,
  resolveCharacterStateForSegment,
  resolveCharacterStateMaterials,
  resolveSegmentSceneAndPropAssets,
} from './segment-material-resolver';

/**
 * Publishes compiled Director prompt results into existing Portfolio segments, honoring `director.portfolioFill`
 * clip-to-segment boundaries and automatically binding segment characters and ComfyUI / MiniMax H3 visual materials.
 */
export class PortfolioPromptFillService {
  constructor(
    private readonly db: Database.Database,
    private readonly beforeCommit?: () => void,
  ) {}

  async fill(
    projectId: string,
    revision: number,
    workId: string,
    actOrEpisodeId: string,
    resultId: string,
    versionIds: readonly string[],
    mode: PromptFillMode = 'auto',
  ): Promise<PersistedPortfolioProduction> {
    const prompts = await new PromptWorkspaceRepository(this.db).load(projectId);
    if (!prompts || (prompts.state.selection.storyId && prompts.state.selection.storyId !== workId))
      conflict('当前生成结果或来源已变化，未保存；请切回对应的提示词结果。');
    const director = prompts.state.director;
    const isActiveDirectorResult = Boolean(
      director &&
        director.resultId === resultId &&
        prompts.state.context?.sourceFingerprint === director.sourceFingerprint,
    );
    const matchingHistoryVersions = prompts.state.history.core.versions.filter(
      (item) =>
        versionIds.includes(item.id) &&
        !item.stale &&
        prompts.state.history.origins[item.id]?.resultId === resultId,
    );
    if (!isActiveDirectorResult && matchingHistoryVersions.length === 0)
      conflict('当前生成结果或来源已变化，未保存；请切回对应的提示词结果。');

    const latestHistoryVersion = matchingHistoryVersions.at(-1);
    const latestOrigin = latestHistoryVersion
      ? prompts.state.history.origins[latestHistoryVersion.id]
      : undefined;
    const historyIR = latestHistoryVersion?.sourceDirectorIR as
      | { legacy?: { segments?: NonNullable<typeof director>['planning']['directorIR']['legacy']['segments'] } }
      | undefined;
    const legacyClips = isActiveDirectorResult
      ? director!.planning.directorIR.legacy.segments
      : historyIR?.legacy?.segments;
    if (!legacyClips?.length)
      conflict('当前版本的导演片段结构不可用，未保存。');

    const resultContext = isActiveDirectorResult ? director!.context : prompts.state.context;
    const resultSourceFingerprint = isActiveDirectorResult
      ? director!.sourceFingerprint
      : (latestOrigin?.sourceFingerprint ?? prompts.state.sourceFactsFingerprint ?? '');

    const repository = new PortfolioProductionRepository(this.db),
      saved = repository.load(projectId);
    if (!saved || saved.revision !== revision) conflict('作品集已变化，请刷新后重新保存。');
    const state = saved.state;
    const unit = state.divisions.find(
      (item) =>
        item.id === actOrEpisodeId &&
        item.workId === workId &&
        !item.detachedAt &&
        (item.kind === 'SCENE' || item.kind === 'EPISODE'),
    );
    if (!unit) conflict('请选择当前作品中的场次，不能选择整幕。');

    const library = new CharacterService(this.db)
      .listCharacters(projectId)
      .filter((item) => item.archiveStatus === 'ACTIVE');
    const preferred = prompts.state.selection.characters.map((item) => item.characterId);
    const contextIds = resultContext?.coreContext.characters.map((item) => item.characterId) ?? [];
    const source = [
      resultContext?.script?.parsed.sourceText ?? resultContext?.coreContext.creationText ?? '',
      prompts.state.input.kind === 'NATURAL_LANGUAGE' ? prompts.state.input.text : '',
      ...(resultContext?.coreContext.characters.map((item) => item.displayName) ?? []),
    ]
      .filter(Boolean)
      .join('\n');
    const sourceCast = matchCharacterNames(source, library, preferred);
    if (sourceCast.ambiguous.length)
      conflict(`“${sourceCast.ambiguous.join('、')}”对应多个角色，请先明确角色关联。`);
    const cast = library.filter(
      (character) =>
        sourceCast.characters.some((item) => item.id === character.id) ||
        preferred.includes(character.id) ||
        contextIds.includes(character.id),
    );

    const clipItems = legacyClips.map((clip) => {
      const items = clip.shots.map((shot) => {
        const version = prompts.state.history.core.versions
          .filter(
            (item) =>
              versionIds.includes(item.id) &&
              item.shotId === shot.id &&
              !item.stale &&
              prompts.state.history.origins[item.id]?.resultId === resultId,
          )
          .sort((a, b) => b.version - a.version)[0];
        if (!version) conflict('这批提示词还有镜头未编译，未保存。');
        const oldLink = state.shotPromptBindings.find(
          (link) =>
            link.workId === workId &&
            link.actOrEpisodeId === actOrEpisodeId &&
            state.promptBindings.some(
              (binding) =>
                binding.id === link.promptBindingId && binding.promptVersionId === version.id,
            ) &&
            state.shots.some(
              (item) =>
                item.shotId === link.shotId &&
                item.state === 'ACTIVE' &&
                item.coreShotId === shot.id &&
                item.provenance.sourceRevision === resultId,
            ),
        );
        const oldShot = oldLink
          ? state.shots.find((item) => item.shotId === oldLink.shotId)
          : undefined;
        return { shot, version, oldLink, oldShot };
      });
      return { clip, items };
    });

    const allShotItems = clipItems.flatMap((entry) => entry.items);
    if (
      !allShotItems.length ||
      new Set(allShotItems.map((row) => row.version.id)).size !== versionIds.length ||
      versionIds.some((id) => !allShotItems.some((row) => row.version.id === id))
    )
      conflict('保存版本与当前完整生成结果不一致，未保存。');

    const rawFill = isActiveDirectorResult ? director!.portfolioFill : latestOrigin?.portfolioFill;
    const fillPlan =
      rawFill?.workId === workId &&
      rawFill.actOrEpisodeId === actOrEpisodeId &&
      rawFill.targets.length > 0
        ? rawFill.targets
        : null;
    const clipById = new Map(clipItems.map((entry) => [entry.clip.id, entry]));
    const planCoversAllClips =
      fillPlan !== null &&
      fillPlan.every((target) => target.coreSegmentIds.every((id) => clipById.has(id))) &&
      fillPlan.flatMap((target) => target.coreSegmentIds).length === clipItems.length &&
      new Set(fillPlan.flatMap((target) => target.coreSegmentIds)).size === clipItems.length;

    const rawPlanned = isActiveDirectorResult
      ? director!.plannedSegments
      : latestOrigin?.plannedSegments;
    const plannedList = rawPlanned?.length ? rawPlanned : null;
    const plannedCoversAllClips =
      !planCoversAllClips &&
      plannedList !== null &&
      plannedList.every((target) => target.coreSegmentIds.every((id) => clipById.has(id))) &&
      plannedList.flatMap((target) => target.coreSegmentIds).length === clipItems.length &&
      new Set(plannedList.flatMap((target) => target.coreSegmentIds)).size === clipItems.length;

    const groups = (
      planCoversAllClips
        ? fillPlan.map((target) => {
            const matchedClips = target.coreSegmentIds.map((id) => clipById.get(id)!);
            return {
              preferredSegmentId: target.segmentId,
              durationSeconds: target.durationSeconds,
              ...(target.characters !== undefined ? { plannedCharacters: target.characters } : {}),
              ...(target.scenes !== undefined ? { plannedScenes: target.scenes } : {}),
              ...(target.props !== undefined ? { plannedProps: target.props } : {}),
              narrativeNotes: matchedClips
                .map((entry) => entry.clip.narrativePurpose || entry.clip.boundaryReason || '')
                .filter(Boolean)
                .join('\n'),
              items: matchedClips.flatMap((entry) => entry.items),
            };
          })
        : plannedCoversAllClips
          ? plannedList.map((target) => {
              const matchedClips = target.coreSegmentIds.map((id) => clipById.get(id)!);
              return {
                preferredSegmentId: undefined as string | undefined,
                durationSeconds: Math.max(
                  MIN_TIMELINE_NODE_GAP_SECONDS,
                  roundTimelineSeconds(target.durationSeconds),
                ),
                ...(target.characters !== undefined ? { plannedCharacters: target.characters } : {}),
                ...(target.scenes !== undefined ? { plannedScenes: target.scenes } : {}),
                ...(target.props !== undefined ? { plannedProps: target.props } : {}),
                narrativeNotes: matchedClips
                  .map((entry) => entry.clip.narrativePurpose || entry.clip.boundaryReason || '')
                  .filter(Boolean)
                  .join('\n'),
                items: matchedClips.flatMap((entry) => entry.items),
              };
            })
          : clipItems.map((entry) => ({
              preferredSegmentId: undefined as string | undefined,
              durationSeconds: Math.max(
                MIN_TIMELINE_NODE_GAP_SECONDS,
                roundTimelineSeconds(entry.clip.durationSeconds),
              ),
              plannedCharacters: undefined as string[] | undefined,
              plannedScenes: undefined as string[] | undefined,
              plannedProps: undefined as string[] | undefined,
              narrativeNotes: [entry.clip.narrativePurpose, entry.clip.boundaryReason]
                .filter(Boolean)
                .join('\n'),
              items: entry.items,
            }))
    ).filter((group) => group.items.length > 0);

    const isScriptMode = prompts.state.input.kind === 'SCRIPT';
    const scriptId = prompts.state.selection.scriptId;
    const headingBlockId =
      prompts.state.input.kind === 'SCRIPT' ? prompts.state.input.sceneHeadingBlockId : undefined;
    const naturalBriefText = isScriptMode
      ? ''
      : [
          prompts.state.input.kind === 'NATURAL_LANGUAGE' ? prompts.state.input.text : '',
          resultContext?.coreContext.creationText ?? '',
        ]
          .filter(Boolean)
          .join('\n');
    const boundPromptAssetIds = new Set(
      (prompts.state.assetSelections ?? [])
        .filter(
          (item) =>
            item.owner === 'asset' && item.subjectBindings && item.subjectBindings.length > 0,
        )
        .map((item) => item.id),
    );
    const nonCharacterPromptAssets = isScriptMode
      ? []
      : filterActiveProjectAssets(this.db, projectId, [
          ...(prompts.state.assetSelections ?? [])
            .filter(
              (item) =>
                item.owner === 'asset' &&
                (!item.subjectBindings || item.subjectBindings.length === 0),
            )
            .map((item) => item.id),
          ...(prompts.state.selection.assets ?? []).filter(
            (id) => !boundPromptAssetIds.has(id),
          ),
        ]);
    const sceneCatalog = loadSceneMaterialCatalog(this.db, projectId, workId, actOrEpisodeId);
    const selectedLocationAssetIds =
      !isScriptMode && prompts.state.selection.locationId
        ? filterActiveProjectAssets(
            this.db,
            projectId,
            sceneCatalog.locations.find((loc) => loc.id === prompts.state.selection.locationId)
              ?.assetIds ?? [],
          )
        : [];
    const selectedSceneAssetIds =
      !isScriptMode && prompts.state.selection.sceneId
        ? filterActiveProjectAssets(
            this.db,
            projectId,
            new AssetReferenceService(this.db)
              .list(projectId, undefined, 'SCENE', prompts.state.selection.sceneId)
              .references.map((ref) => ref.assetId),
          )
        : [];
    const sceneHeadingText = [resultContext?.coreContext.chapter?.name, sceneCatalog.sceneContextText]
      .filter(Boolean)
      .join('\n');
    const sceneFallbackAssets = resolveSegmentSceneAndPropAssets(
      sceneCatalog,
      '',
      sceneHeadingText,
    ).sceneAssetIds;
    const castFallbackAssets = filterActiveProjectAssets(
      this.db,
      projectId,
      cast.slice(0, 2).flatMap((character) => {
        const chosen = prompts.state.selection.characters.find(
          (item) => item.characterId === character.id,
        );
        const stateId = resolveCharacterStateForScene(this.db, projectId, character.id, {
          ...(chosen?.stateId ? { explicitStateId: chosen.stateId } : {}),
          ...(scriptId ? { scriptId } : {}),
          ...(headingBlockId ? { headingBlockId } : {}),
          ...(unit.kind === 'SCENE' ? { sceneId: actOrEpisodeId } : {}),
        });
        return resolveCharacterStateMaterials(this.db, projectId, character.id, stateId)
          .turnaroundAssetIds;
      }),
    );

    const enrichedGroups = groups.map((group) => {
      const typedIds = [...new Set(group.items.flatMap((item) => item.shot.subjectIds))];
      const typedChars = cast.filter((character) => typedIds.includes(character.id));
      const textForMatch = [
        ...group.items.map((item) => item.version.prompt),
        group.narrativeNotes,
      ]
        .filter(Boolean)
        .join('\n');
      const charMatchText = isScriptMode
        ? textForMatch
        : [textForMatch, naturalBriefText].filter(Boolean).join('\n');
      const groupCharacters = isScriptMode && group.plannedCharacters !== undefined ? [] : [...typedChars];
      if (group.plannedCharacters !== undefined) {
        const plannedText = group.plannedCharacters.join('\n');
        const plannedMatched = plannedText
          ? matchCharacterNames(plannedText, library, preferred)
          : { characters: [], ambiguous: [] };
        for (const candidate of plannedMatched.characters) {
          const matchedChar = library.find((entry) => entry.id === candidate.id);
          if (matchedChar && !groupCharacters.some((existing) => existing.id === matchedChar.id)) {
            groupCharacters.push(matchedChar);
          }
        }
        const activePromptText = extractActivePromptCharacterText(textForMatch);
        if (activePromptText) {
          const actionMatched = matchCharacterNames(activePromptText, library, preferred);
          for (const candidate of actionMatched.characters) {
            const matchedChar = library.find((entry) => entry.id === candidate.id);
            if (matchedChar && !groupCharacters.some((existing) => existing.id === matchedChar.id)) {
              groupCharacters.push(matchedChar);
            }
          }
        }
      } else {
        const named = matchCharacterNames(charMatchText, cast, preferred);
        if (named.ambiguous.length)
          conflict(`提示词中的“${named.ambiguous.join('、')}”对应多个角色，未保存。`);
        for (const candidate of named.characters) {
          const matchedChar = library.find((entry) => entry.id === candidate.id);
          if (matchedChar && !groupCharacters.some((existing) => existing.id === matchedChar.id)) {
            groupCharacters.push(matchedChar);
          }
        }
      }
      if (!isScriptMode && (groups.length === 1 || groupCharacters.length === 0)) {
        for (const characterId of preferred) {
          const matchedChar = library.find((entry) => entry.id === characterId);
          if (matchedChar && !groupCharacters.some((existing) => existing.id === matchedChar.id)) {
            groupCharacters.push(matchedChar);
          }
        }
      }

      const characterSpecs = groupCharacters.map((character) => {
        const selected = prompts.state.selection.characters.find(
          (item) => item.characterId === character.id,
        );
        const charBehaviorCues = (resultContext?.characterBehaviors ?? [])
          .filter((cue) => cue.characterId === character.id)
          .map((cue) => ({
            name: cue.name,
            matched: cue.matched,
            ...(cue.targetStateId ? { targetStateId: cue.targetStateId } : {}),
          }));
        const stateSelection = resolveCharacterStateForSegment(this.db, projectId, character.id, {
          ...(selected?.stateId ? { explicitStateId: selected.stateId } : {}),
          ...(scriptId ? { scriptId } : {}),
          ...(headingBlockId ? { headingBlockId } : {}),
          ...(unit.kind === 'SCENE' ? { sceneId: actOrEpisodeId } : {}),
          segmentText: textForMatch,
          ...(charBehaviorCues.length > 0 ? { behaviorCues: charBehaviorCues } : {}),
        });
        const explicitAssets = isScriptMode
          ? []
          : (prompts.state.assetSelections ?? [])
              .filter(
                (item) => item.owner === 'asset' && item.subjectBindings?.includes(character.id),
              )
              .map((item) => item.id);
        const materials = resolveCharacterStateMaterials(
          this.db,
          projectId,
          character.id,
          stateSelection.stateId,
          stateSelection.extraStateIds,
        );
        const selectedAssetIds = filterActiveProjectAssets(this.db, projectId, [
          ...explicitAssets,
          ...materials.primaryAssetIds,
        ]);
        const turnaroundAssetIds = filterActiveProjectAssets(
          this.db,
          projectId,
          materials.turnaroundAssetIds,
        );
        const costumeAssetIds = filterActiveProjectAssets(
          this.db,
          projectId,
          materials.costumeAssetIds,
        );
        const propAssetIds = filterActiveProjectAssets(this.db, projectId, materials.propAssetIds);
        const lib = library.find((item) => item.id === character.id);
        return {
          character,
          stateId: stateSelection.stateId,
          selectedAssetIds,
          turnaroundAssetIds,
          costumeAssetIds,
          propAssetIds,
          role: [lib?.roleLabel, lib?.identity].filter(Boolean).join(' · ') || '出场角色',
        };
      });

      const hasPlannedEntities =
        group.plannedCharacters !== undefined ||
        group.plannedScenes !== undefined ||
        group.plannedProps !== undefined;
      const scenePropSearchText = isScriptMode
        ? textForMatch
        : [textForMatch, naturalBriefText].filter(Boolean).join('\n');
      const segSceneAndProp = resolveSegmentSceneAndPropAssets(
        sceneCatalog,
        scenePropSearchText,
        sceneHeadingText,
        {
          ...(group.plannedScenes !== undefined ? { scenes: group.plannedScenes } : {}),
          ...(group.plannedProps !== undefined ? { props: group.plannedProps } : {}),
        },
      );
      const resolvedGroupAssets = filterActiveProjectAssets(this.db, projectId, [
        ...characterSpecs.flatMap((spec) => spec.turnaroundAssetIds),
        ...segSceneAndProp.sceneAssetIds,
        ...segSceneAndProp.propAssetIds,
        ...selectedLocationAssetIds,
        ...selectedSceneAssetIds,
        ...nonCharacterPromptAssets,
      ]);
      const fallbackAssets = filterActiveProjectAssets(this.db, projectId, [
        ...sceneFallbackAssets,
        ...castFallbackAssets,
      ]);
      const segmentAssetIds =
        resolvedGroupAssets.length > 0 || hasPlannedEntities ? resolvedGroupAssets : fallbackAssets;

      return { ...group, characterSpecs, segmentAssetIds };
    });

    const inPlaceSceneSegments = state.segments
      .filter(
        (segment) =>
          segment.workId === workId &&
          segment.actOrEpisodeId === actOrEpisodeId &&
          segment.state === 'ACTIVE',
      )
      .sort((a, b) => a.order - b.order);
    const placementGroups = enrichedGroups.map((group, groupIndex) => {
      const preferredTarget = group.preferredSegmentId
        ? state.segments.find(
            (segment) =>
              segment.id === group.preferredSegmentId && segment.state === 'ACTIVE',
          )
        : undefined;
      const layoutTarget =
        !preferredTarget &&
        inPlaceSceneSegments.length === enrichedGroups.length &&
        Math.abs(inPlaceSceneSegments[groupIndex]!.durationSeconds - group.durationSeconds) <= 0.15
          ? inPlaceSceneSegments[groupIndex]
          : undefined;
      const target = preferredTarget ?? layoutTarget;
      if (!target || portfolioSegmentIsEmpty(state, target.id)) return group;

      const expectedCoreShotIds = new Set(group.items.map((item) => item.shot.id));
      const activeShots = state.shots.filter(
        (shot) => shot.segmentId === target.id && shot.state === 'ACTIVE',
      );
      const shotsMatch =
        activeShots.length > 0 &&
        activeShots.length === expectedCoreShotIds.size &&
        activeShots.every(
          (shot) =>
            !shot.manualConfirmed &&
            Boolean(shot.coreShotId) &&
            expectedCoreShotIds.has(shot.coreShotId!),
        );
      const sameResultShots =
        shotsMatch && activeShots.every((shot) => shot.provenance.sourceRevision === resultId);
      const explicitSameShots = mode === 'update-existing' && shotsMatch;
      const promptOnlyUpdate =
        mode === 'update-existing' &&
        activeShots.length === 0 &&
        !state.characterBindings.some(
          (binding) => binding.segmentId === target.id && binding.state !== 'ARCHIVED',
        ) &&
        !target.linkedAssetIds?.length &&
        ![
          ...state.generationSegments,
          ...state.packageBindings,
          ...state.results,
        ].some((item) => item.segmentId === target.id);
      const expectedCharacterIds = new Set(
        group.characterSpecs.map((spec) => spec.character.id),
      );
      const hasExtraSceneCharacter = state.characterBindings.some(
        (binding) =>
          binding.segmentId === target.id &&
          binding.state !== 'ARCHIVED' &&
          binding.usage === '本场出场' &&
          !expectedCharacterIds.has(binding.characterId),
      );
      const scriptAssetsWillChange =
        isScriptMode &&
        (group.segmentAssetIds.length > 0 ||
          group.plannedCharacters !== undefined ||
          group.plannedScenes !== undefined ||
          group.plannedProps !== undefined);
      const scriptAssetsMatch =
        !scriptAssetsWillChange ||
        JSON.stringify(target.linkedAssetIds ?? []) === JSON.stringify(group.segmentAssetIds);

      return {
        ...group,
        allowOccupiedPreferred:
          (sameResultShots || explicitSameShots || promptOnlyUpdate) &&
          !hasExtraSceneCharacter &&
          scriptAssetsMatch,
      };
    });

    const groupSegmentsIfPlaced = enrichedGroups.map((group) => {
      if (!group.items.every((item) => item.oldShot)) return null;
      const distinctIds = [...new Set(group.items.map((item) => item.oldShot!.segmentId))];
      return distinctIds.length === 1 ? distinctIds[0]! : null;
    });
    const alreadyPlaced =
      groupSegmentsIfPlaced.every((id) => id !== null) &&
      new Set(groupSegmentsIfPlaced).size === enrichedGroups.length;

    if (
      alreadyPlaced &&
      enrichedGroups.every((group, idx) => {
        const segmentId = groupSegmentsIfPlaced[idx]!;
        const target = state.segments.find(
          (segment) => segment.id === segmentId && segment.state === 'ACTIVE',
        );
        if (!target) return false;
        const charsReady = group.characterSpecs.every((spec) => {
          const binding = state.characterBindings.find(
            (item) =>
              item.segmentId === segmentId &&
              item.characterId === spec.character.id &&
              item.state !== 'ARCHIVED',
          );
          if (!binding) return false;
          if (spec.stateId && binding.stateId !== spec.stateId) return false;
          if (
            isScriptMode
              ? JSON.stringify(binding.selectedAssetIds) !== JSON.stringify(spec.selectedAssetIds)
              : spec.selectedAssetIds.some((id) => !binding.selectedAssetIds.includes(id))
          ) {
            return false;
          }
          if (spec.costumeAssetIds.some((id) => !(binding.costumeAssetIds ?? []).includes(id))) {
            return false;
          }
          if (spec.propAssetIds.some((id) => !(binding.propAssetIds ?? []).includes(id))) {
            return false;
          }
          return true;
        });
        if (!charsReady) return false;
        if (isScriptMode) {
          if (
            group.segmentAssetIds.length > 0 &&
            JSON.stringify(target.linkedAssetIds ?? []) !== JSON.stringify(group.segmentAssetIds)
          ) {
            return false;
          }
        } else if (group.segmentAssetIds.some((id) => !(target.linkedAssetIds ?? []).includes(id))) {
          return false;
        }
        const firstLinkId = group.items[0]?.oldLink?.id;
        const firstBindingId = group.items[0]?.oldLink?.promptBindingId;
        if (firstBindingId && target.adoptedPromptBindingId !== firstBindingId) return false;
        if (
          !group.items.every(
            (item) => item.oldShot && item.oldLink && item.oldShot.adoptedShotPromptBindingId === item.oldLink.id,
          )
        )
          return false;
        void firstLinkId;
        return true;
      })
    )
      return saved;

    // Only the previous automatic placement of this exact result may be rearranged.
    // Other bindings, user-confirmed shots, assets and downstream media are never displaced.
    const owned = new Set(
      alreadyPlaced
        ? []
        : enrichedGroups.flatMap((group) =>
            group.items.flatMap((row) =>
              row.oldShot && row.oldShot.segmentId !== group.preferredSegmentId
                ? [row.oldShot.segmentId]
                : [],
            ),
          ),
    );
    for (const id of owned) {
      if (state.segments.find((segment) => segment.id === id)?.linkedAssetIds?.length)
        conflict('原段已关联素材，未移动或覆盖。');
      if (
        state.promptBindings.some(
          (binding) => binding.segmentId === id && !versionIds.includes(binding.promptVersionId),
        ) ||
        state.shots.some(
          (shot) =>
            shot.segmentId === id &&
            (!allShotItems.some((row) => row.oldShot?.shotId === shot.shotId) ||
              shot.manualConfirmed ||
              shot.linkedAssetIds.length > 0 ||
              shot.directorRevisionId),
        ) ||
        [
          ...state.characterBindings,
          ...state.generationSegments,
          ...state.packageBindings,
          ...state.results,
        ].some((item) => item.segmentId === id)
      )
        conflict('原保存段已有其他制作内容，未移动或覆盖。');
    }

    const { placed, inPlaceUpdate } = resolveSceneFillTargets({
      state,
      workId,
      actOrEpisodeId,
      groups: placementGroups,
      owned,
      alreadyPlaced,
      groupSegmentsIfPlaced,
      planCoversAllClips,
      plannedCoversAllClips,
      mode,
    });

    let globalShotCounter = 0;
    return this.db.transaction(() => {
      this.beforeCommit?.();
      for (const id of owned) {
        const segment = state.segments.find((item) => item.id === id);
        if (
          segment?.adoptedPromptBindingId &&
          state.promptBindings.some(
            (binding) =>
              binding.id === segment.adoptedPromptBindingId &&
              versionIds.includes(binding.promptVersionId),
          )
        )
          delete segment.adoptedPromptBindingId;
      }

      for (const group of placed) {
        const { target, items, characterSpecs, segmentAssetIds } = group;
        for (const [itemIndex, item] of items.entries()) {
          globalShotCounter += 1;
          const { shot, version, oldShot, oldLink } = item;
          if (oldShot && oldLink) {
            const binding = state.promptBindings.find(
              (entry) => entry.id === oldLink.promptBindingId,
            );
            if (!binding) conflict('原提示词绑定已变化，未保存。');
            binding.segmentId = target.id;
            oldLink.segmentId = target.id;
            oldShot.segmentId = target.id;
            oldShot.order = itemIndex;
            oldShot.adoptedShotPromptBindingId = oldLink.id;
            if (itemIndex === 0) target.adoptedPromptBindingId = binding.id;
          } else {
            bindPromptVersionToSegment({
              state,
              promptsState: prompts.state,
              projectId,
              workId,
              actOrEpisodeId,
              target,
              shot,
              versionId: version.id,
              resultId,
              sourceFingerprint: resultSourceFingerprint,
              itemIndex,
              globalShotCounter,
              inPlaceUpdate,
            });
          }
        }

        if (isScriptMode || group.plannedCharacters !== undefined || group.items.length > 0) {
          const keepIds = new Set(characterSpecs.map((spec) => spec.character.id));
          for (const existing of state.characterBindings) {
            if (
              existing.segmentId === target.id &&
              existing.state !== 'ARCHIVED' &&
              existing.usage === '本场出场' &&
              !keepIds.has(existing.characterId)
            ) {
              existing.state = 'ARCHIVED';
            }
          }
        }

        for (const spec of characterSpecs) {
          const existing = state.characterBindings.find(
            (binding) =>
              binding.segmentId === target.id &&
              binding.characterId === spec.character.id &&
              binding.state !== 'ARCHIVED',
          );
          if (existing) {
            syncPortfolioCharacterBinding(this.db, state, existing, {
              ...(spec.stateId ? { stateId: spec.stateId } : {}),
              selectedAssetIds: spec.selectedAssetIds,
              costumeAssetIds: spec.costumeAssetIds,
              propAssetIds: spec.propAssetIds,
              replaceSelectedAssets: isScriptMode,
            });
            continue;
          }
          appendPortfolioCharacterBinding(this.db, state, target.id, spec.character.id, {
            role: spec.role,
            usage: '剧本出场',
            selectedAssetIds: [...spec.selectedAssetIds],
            ...(spec.costumeAssetIds.length > 0 ? { costumeAssetIds: [...spec.costumeAssetIds] } : {}),
            ...(spec.propAssetIds.length > 0 ? { propAssetIds: [...spec.propAssetIds] } : {}),
            ...(spec.stateId ? { stateId: spec.stateId } : {}),
          });
        }

        const effectivePlannedCharacters =
          Array.isArray(group.plannedCharacters) &&
          group.plannedCharacters.length === 0 &&
          characterSpecs.length > 0
            ? characterSpecs.map((spec) => spec.character.name)
            : group.plannedCharacters;
        applyPlannedEntitiesToSegment(target, {
          ...(effectivePlannedCharacters !== undefined
            ? { characters: effectivePlannedCharacters }
            : {}),
          ...(group.plannedScenes !== undefined ? { scenes: group.plannedScenes } : {}),
          ...(group.plannedProps !== undefined ? { props: group.plannedProps } : {}),
        });

        if (segmentAssetIds.length > 0) {
          if (isScriptMode) {
            target.linkedAssetIds = [...segmentAssetIds];
          } else {
            const existingIds = target.linkedAssetIds ?? [];
            const mergedIds = [...existingIds];
            for (const id of segmentAssetIds) {
              if (!mergedIds.includes(id)) mergedIds.push(id);
            }
            target.linkedAssetIds = mergedIds;
          }
        } else if (
          isScriptMode &&
          (group.plannedCharacters !== undefined ||
            group.plannedScenes !== undefined ||
            group.plannedProps !== undefined)
        ) {
          target.linkedAssetIds = [];
        }
      }

      return repository.save(
        projectId,
        state,
        revision,
        () => {
          this.beforeCommit?.();
          const current = this.db
            .prepare('SELECT revision FROM t_prompt_workspace WHERE project_id=?')
            .get(projectId) as { revision: number } | undefined;
          if (current?.revision !== prompts.revision)
            conflict('生成结果已变化，未保存，请刷新重试。');
        },
        { relocatePromptResult: { resultId, versionIds } },
      );
    })();
  }
}
