import { isDeepStrictEqual } from 'node:util';
import { normalizeWorkName } from '@hairuibo/portfolio-production';
import type { CreativeReplyPatches } from '@hairuibo/shared-types';
import { EXCHANGE_SEGMENT_NOTE_PREFIX } from '../../shared/gemini-exchange';
import { exchangeBriefTargets, parseExchangeScene, worldPatchFields } from '../exchange/apply-patches';
import type { ExchangeSnapshot } from '../exchange/export-creative-pack';

type Blocks = ExchangeSnapshot['screenplay']['documents'][number]['blocks'];
type ChangeKind = 'unchanged' | 'add' | 'review';
interface Change {
  readonly kind: ChangeKind;
  readonly apply: (patches: CreativeReplyPatches) => void;
  readonly owns: readonly string[];
  readonly refs: readonly string[];
}

const exists = (value: unknown) => value != null && (typeof value !== 'string' || Boolean(value.trim()));
const changed = (previous: unknown, incoming: unknown) => incoming !== undefined && !isDeepStrictEqual(previous, incoming);
const overwrites = (previous: unknown, incoming: unknown) => exists(previous) && changed(previous, incoming);
const fieldChange = (previous: unknown, incoming: unknown): ChangeKind =>
  !changed(previous, incoming) ? 'unchanged' : overwrites(previous, incoming) ? 'review' : 'add';
const ref = (kind: string, id: string | null | undefined) => id ? [kind + ':' + id] : [];
const sceneRef = (id: string | null | undefined) => ref('scene', id);
const castName = (name: string) => ref('character-name', normalizeWorkName(name));

export function hasNarrative(block: Blocks[number]): boolean {
  return block.type !== 'SCENE_HEADING' && block.type !== 'NOTE' && Boolean(block.text.trim());
}

/** Legacy blocks may omit scene IDs and inherit the binding of their scene heading. */
export function mainScreenplayScenes(snapshot: ExchangeSnapshot): Map<string, Blocks> {
  const scenes = new Map<string, Blocks>();
  for (const document of snapshot.screenplay.documents.filter(({ type }) => type === 'MAIN')) {
    let heading: string | null = null;
    for (const block of document.blocks) {
      if (block.type === 'SCENE_HEADING') heading = block.sceneId;
      const binding = block.sceneId ?? heading;
      if (!binding) continue;
      const blocks = scenes.get(binding) ?? [];
      blocks.push(block);
      scenes.set(binding, blocks);
    }
  }
  return scenes;
}

export function planCreativeWorkChanges(
  snapshot: ExchangeSnapshot, patches: CreativeReplyPatches, actOrder: ReadonlyMap<string, number>, rewriteRunScene: boolean,
  deepenRunCharacterId?: string,
) {
  const changes: Change[] = [];
  const add = (
    kind: ChangeKind, apply: Change['apply'], owns: readonly string[] = [], refs: readonly string[] = [],
  ) => { if (kind !== 'unchanged') changes.push({ kind, apply, owns, refs }); };
  const brief = patches.briefPatch;
  if (brief) {
    const { targetEpisodeCount, targetDurationMinutes, pendingTarget } = exchangeBriefTargets(brief, snapshot.formatTrack);
    const fields = {
      title: brief.title, logline: brief.logline, synopsis: brief.synopsis, genre: brief.genre, tone: brief.tone,
      coreTheme: brief.theme ?? brief.coreTheme, coreConflict: brief.coreConflict, targetAudience: brief.targetAudience,
      targetEpisodeCount, targetDurationMinutes,
    };
    for (const key of Object.keys(fields) as (keyof typeof fields)[]) {
      add(fieldChange(snapshot.brief[key], fields[key]), (out) =>
        Object.assign(out.briefPatch ??= {}, { [key]: fields[key] }));
    }
    if (pendingTarget || brief.pendingFields?.length) {
      const body = [
        ...(pendingTarget ? ['目标篇幅：' + pendingTarget] : []), ...(brief.pendingFields ?? []),
      ].join('\n');
      const prior = snapshot.brief.pending.find(({ title }) => title === '立项待定事项：Gemini');
      add(fieldChange(prior?.body, body), (out) => Object.assign(out.briefPatch ??= {}, {
        ...(pendingTarget ? { targetLength: brief.targetLength } : {}),
        ...(brief.pendingFields?.length ? { pendingFields: brief.pendingFields } : {}),
      }));
    }
  }
  const world = patches.worldBiblePatch;
  if (world) {
    for (const key of Object.keys(world) as (keyof typeof world)[]) {
      const field = worldPatchFields({ [key]: world[key] }).find(({ value }) => value !== undefined);
      if (!field) continue;
      const prior = snapshot.worldBible.sections.find(({ sectionId }) => sectionId === field.id);
      add(prior?.body && !Object.keys(prior.fields).length ? 'review' : fieldChange(prior?.fields[field.key], field.value),
        (out) => Object.assign(out.worldBiblePatch ??= {}, { [key]: world[key] }));
    }
  }
  if (patches.mapPatch) {
    const map = patches.mapPatch;
    const routes = map.characterRoutes ?? [];
    const prior = snapshot.map.proposals.find(({ title }) => title === '空间地图草案：Gemini');
    add(fieldChange(prior?.body, JSON.stringify(map, null, 2)), (out) => { out.mapPatch = map; }, [],
      routes.flatMap(({ sceneRef: scene, characterRef }) => [...sceneRef(scene), ...ref('character', characterRef), ...castName(characterRef)]));
  }

  const outline = patches.outlinePatch;
  const acts = new Map(snapshot.outline.acts.map((act) => [act.actId, act]));
  const scenes = new Map(snapshot.outline.acts.flatMap(({ sequences }) => sequences.flatMap((sequence) =>
    sequence.scenes.map((scene) => [scene.sceneId, scene] as const))));
  const details = new Map(snapshot.sopContext.scenes.map((scene) => [scene.sceneId, scene]));
  const containers = outline?.containers ?? [];
  const indexOffset = containers.some(({ index }) => index === 0) ? 0 : 1;
  for (const item of containers) {
    const prior = item.containerId ? acts.get(item.containerId) : undefined;
    const order = item.containerId ? actOrder.get(item.containerId) : undefined;
    const nextOrder = item.index - indexOffset;
    const kind = !prior ? 'add' : order !== nextOrder || overwrites(prior.title, item.title) ||
      overwrites(prior.summary, item.summary) ? 'review' :
        changed(prior.title, item.title) || changed(prior.summary, item.summary) ? 'add' : 'unchanged';
    add(kind, (out) => { ((out.outlinePatch ??= {}).containers ??= []).push(item); },
      [...ref('container', item.containerId ?? item.tempContainerKey), 'container-order']);
  }
  for (const item of outline?.scenes ?? []) {
    const prior = item.sceneId ? scenes.get(item.sceneId) : undefined;
    const info = item.sceneId ? details.get(item.sceneId) : undefined;
    const fields = [
      [prior?.title, item.title], [prior?.location, item.location], [prior?.timeOfDay, item.timeOfDay],
      [prior?.summary, item.summary], [prior?.purpose, item.purpose], [info?.sceneCode, item.sceneCode],
      [info?.intExt, item.intExt],
      [info?.spatialAnchor, item.spatialAnchor ? { ...item.spatialAnchor, sceneDbId: item.spatialAnchor.sceneDbId ?? null } : undefined],
    ] as const;
    const beats = prior?.beats.map(({ content }) => content) ?? [];
    const rewritesBeats = beats.some((beat, index) => exists(beat) && beat !== item.beats[index]);
    const kind = !prior ? 'add' : rewritesBeats || fields.some(([old, value]) => overwrites(old, value)) ? 'review' :
      fields.some(([old, value]) => changed(old, value)) || !isDeepStrictEqual(beats, item.beats) ? 'add' : 'unchanged';
    add(kind, (out) => { ((out.outlinePatch ??= {}).scenes ??= []).push(item); },
      [...sceneRef(item.sceneId), ...sceneRef(item.tempSceneKey)], ref('container', item.parentContainerRef));
  }
  for (const phase of outline?.phaseSummaries ?? []) {
    const prior = snapshot.outline.phaseSummaries.find(({ title }) => title === '阶段大纲：' + phase.rangeLabel);
    const text = [
      phase.summary,
      ...(phase.paywallHookEpisode == null ? [] : ['付费钩子：第' + phase.paywallHookEpisode + '集']),
      ...(phase.paywallHookReason ? [phase.paywallHookReason] : []),
    ].join('\n');
    add(fieldChange(prior?.body, text), (out) => { ((out.outlinePatch ??= {}).phaseSummaries ??= []).push(phase); });
  }

  const scripted = mainScreenplayScenes(snapshot);
  for (const item of patches.screenplayPatches ?? []) {
    const id = item.sceneId ?? item.tempSceneKey;
    const old = scripted.get(id ?? '') ?? [];
    const desired = parseExchangeScene(item);
    const identical = old.length === desired.length &&
      old.every(({ type, text }, index) => type === desired[index]?.type && text === desired[index]?.text);
    const hasSceneDetails = item.wardrobeBindings?.length || item.continuityCheck || item.episodeHeader !== undefined ||
      item.isEpisodeEnd !== undefined || item.cliffhangerType !== undefined;
    const kind = rewriteRunScene ? 'add' : old.some(hasNarrative)
      ? identical && !hasSceneDetails ? 'unchanged' : 'review' : 'add';
    add(kind, (out) => { (out.screenplayPatches ??= []).push(item); }, sceneRef(id), item.castList.flatMap(castName));
  }

  for (const item of patches.characterPatches ?? []) {
    const prior = snapshot.characters.formal.find(({ characterId, name }) =>
      characterId === item.characterId || normalizeWorkName(name) === normalizeWorkName(item.name));
    const draftExists = item.stage === 'draft' && snapshot.characters.drafts.some(({ title }) =>
      title && normalizeWorkName(title.replace(/^人物设定[：:]/u, '')) === normalizeWorkName(item.name));
    const isDeepenTarget = Boolean(deepenRunCharacterId && item.characterId === deepenRunCharacterId);
    add(!isDeepenTarget && (prior || draftExists) ? 'review' : 'add', (out) => { (out.characterPatches ??= []).push(item); }, [
      ...ref('character', item.characterId ?? item.tempCharacterKey), ...castName(item.name),
      ...(prior ? castName(prior.name) : []),
      ...(item.sceneLooks ?? []).flatMap(({ lookKey }) => ref('character', lookKey)),
    ], [
      ...(item.relationships ?? []).flatMap(({ targetName }) => castName(targetName)),
      ...(item.sceneLooks ?? []).flatMap(({ boundSceneRefs }) => boundSceneRefs.flatMap(sceneRef)),
      ...(item.timelineEvents ?? []).flatMap(({ sceneRef: scene }) => sceneRef(scene)),
    ]);
  }
  for (const item of patches.assetPlanPatches?.scenes ?? []) {
    const prior = snapshot.assetPlans.find(({ name, fields }) =>
      normalizeWorkName(name) === normalizeWorkName(item.name) || fields['geminiAssetKey'] === item.assetKey);
    add(prior ? 'review' : 'add', (out) => { ((out.assetPlanPatches ??= {}).scenes ??= []).push(item); },
      [...ref('asset', item.assetKey), ...ref('asset-name', normalizeWorkName(item.name))], item.boundSceneRefs.flatMap(sceneRef));
  }
  for (const item of patches.assetPlanPatches?.props ?? []) {
    const prior = snapshot.assetPlans.find(({ name, fields }) =>
      normalizeWorkName(name) === normalizeWorkName(item.name) || fields['geminiAssetKey'] === item.assetKey);
    add(prior ? 'review' : 'add', (out) => { ((out.assetPlanPatches ??= {}).props ??= []).push(item); },
      [...ref('asset', item.assetKey), ...ref('asset-name', normalizeWorkName(item.name))],
      [...item.boundSceneRefs.flatMap(sceneRef), ...castName(item.holderCharacterName)]);
  }
  for (const item of patches.segmentAndPromptPatches ?? []) {
    const prior = snapshot.stagedPrompts.find(({ title, anchorId }) =>
      anchorId === item.sceneRef && title === EXCHANGE_SEGMENT_NOTE_PREFIX + item.segmentIndex);
    add(fieldChange(prior?.body, JSON.stringify(item, null, 2)),
      (out) => { (out.segmentAndPromptPatches ??= []).push(item); }, [], [
        ...sceneRef(item.sceneRef),
        ...item.referenceBindings.sceneAndPropsFirst.flatMap((id) => ref('asset', id)),
        ...item.referenceBindings.charactersAndLooksSecond.flatMap((id) => ref('character', id)),
      ]);
  }
  if (patches.referenceCitations?.length) {
    const citations = patches.referenceCitations;
    const prior = snapshot.sopContext.referenceCitations.find(({ title }) => title === '资料引用：Gemini');
    add(fieldChange(prior?.body, JSON.stringify(citations, null, 2)), (out) => { out.referenceCitations = citations; });
  }
  for (const item of patches.sceneDpLockPatches ?? []) {
    add('add', (out) => { (out.sceneDpLockPatches ??= []).push(item); }, [], sceneRef(item.sceneId));
  }

  // Keep both sides of any submitted entity relationship together. Unchanged
  // entities are already available to both halves and need no dependency edge.
  const byEntity = new Map<string, Change[]>();
  for (const item of changes) {
    for (const key of [...item.owns, ...item.refs]) {
      const entries = byEntity.get(key) ?? [];
      entries.push(item);
      byEntity.set(key, entries);
    }
  }
  const owned = new Set(changes.flatMap(({ owns }) => owns));
  const review = new Set(changes.filter(({ kind }) => kind === 'review'));
  const checked = new Set<string>();
  for (const item of review) {
    for (const key of [...item.owns, ...item.refs]) {
      if (!owned.has(key) || checked.has(key)) continue;
      checked.add(key);
      for (const connected of byEntity.get(key) ?? []) review.add(connected);
    }
  }
  const direct: CreativeReplyPatches = {};
  const pending: CreativeReplyPatches = {};
  for (const item of changes) item.apply(review.has(item) ? pending : direct);
  return { direct, pending, linked: [...review].some(({ kind }) => kind === 'add') };
}
