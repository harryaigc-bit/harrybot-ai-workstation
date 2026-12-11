import { randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import type { CreativeReplyPatches } from '@hairuibo/shared-types';
import type { ExchangeSnapshot } from './export-creative-pack';
import type { ExchangeCandidateSummary } from '../../shared/gemini-exchange';
import { episodeNumber } from '../ipc/douyin-screenplay-export';
import type { CreativeMissing } from './creative-pack-contract';
export interface CandidateReceipt {
  readonly id: string;
  readonly fingerprint: string;
  readonly patchIds: string;
}
function currentWork(db: Database.Database, projectId: string, storyId: string): boolean {
  return Boolean(db.prepare('SELECT 1 FROM t_story WHERE id = ? AND project_id = ? AND deleted_at IS NULL')
    .get(storyId, projectId));
}
export function findCreativeCandidate(db: Database.Database, storyId: string, requestId: string, replyId: string) {
  return db.prepare(`SELECT id, fingerprint, json_extract(payload_json, '$.patchIds') AS patchIds FROM t_creative_exchange_candidate
    WHERE story_id = ? AND request_id = ? AND reply_id = ?`)
    .get(storyId, requestId, replyId) as CandidateReceipt | undefined;
}
export function saveCreativeCandidate(
  db: Database.Database, storyId: string, draft: {
    requestId: string; replyId: string; fingerprint: string; baseRevision: number;
    patches: CreativeReplyPatches; patchIds: readonly string[]; entityRevisions: Readonly<Record<string, string>>;
    summary: string; previewMarkdown: string; submissionMarkdown?: string; missing?: CreativeMissing;
  },
): string {
  const id = randomUUID();
  db.prepare(`INSERT INTO t_creative_exchange_candidate
    (id, story_id, request_id, reply_id, fingerprint, base_revision, payload_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(
    id, storyId, draft.requestId, draft.replyId, draft.fingerprint, draft.baseRevision,
    JSON.stringify({
      patches: draft.patches, patchIds: draft.patchIds, summary: draft.summary,
      entityRevisions: draft.entityRevisions, previewMarkdown: draft.previewMarkdown,
      submissionMarkdown: draft.patchIds.includes('screenplay') ? draft.submissionMarkdown : undefined,
      missing: draft.missing,
    }), new Date().toISOString(),
  );
  return id;
}
export function listCreativeCandidates(
  db: Database.Database, projectId: string, storyId: string,
): readonly ExchangeCandidateSummary[] {
  if (!currentWork(db, projectId, storyId)) throw new Error('请先打开对应作品。');
  const rows = db.prepare(`SELECT id, reply_id AS replyId, base_revision AS baseRevision, created_at AS createdAt,
     json_extract(payload_json, '$.summary') AS summary,
     json_extract(payload_json, '$.patchIds') AS patchIds
     FROM t_creative_exchange_candidate WHERE story_id = ? ORDER BY created_at DESC, id LIMIT 100`)
    .all(storyId) as (Omit<ExchangeCandidateSummary, 'patchIds'> & { patchIds: string })[];
  return rows.map((row) => ({ ...row, patchIds: JSON.parse(row.patchIds) as string[] }));
}
export function undoCreativeCandidate(
  db: Database.Database, projectId: string, storyId: string, candidateId: string,
): boolean {
  return db.transaction(() => {
    if (!currentWork(db, projectId, storyId)) throw new Error('候选稿不属于当前作品。');
    return db.prepare('DELETE FROM t_creative_exchange_candidate WHERE id = ? AND story_id = ?')
      .run(candidateId, storyId).changes === 1;
  }).immediate();
}
export function validateCreativeBindings(
  snapshot: ExchangeSnapshot, patches: CreativeReplyPatches, seen: Readonly<Record<string, string>>,
  revisions: Readonly<Record<string, string>>,
): void {
  const bad = (): never => { throw new Error('创作回执含有断链、重复标识或超出范围的实体修订。'); };
  const characterError = (field: string, value: string, reason: string): never => {
    throw new Error(field + '（' + value.replace(/\s+/gu, ' ').slice(0, 72) + '）：' + reason);
  };
  const isSeen = (id: string) => Object.hasOwn(seen, id);
  const needsRevision = (id: string) => {
    if (!isSeen(id) || !Object.hasOwn(revisions, id) || seen[id] !== revisions[id]) bad();
  };
  for (const [id, hash] of Object.entries(revisions)) if (!isSeen(id) || seen[id] !== hash) bad();
  if (patches.briefPatch) needsRevision(snapshot.storyId);
  const containers = new Set(snapshot.outline.acts.map((act) => act.actId).filter(isSeen));
  const episodes = new Map(snapshot.outline.acts.map((act) => [act.actId, act.episodeNumber]));
  const sceneCodes = new Map<string, string>();
  const sceneParents = new Map(snapshot.outline.acts.flatMap((act) => act.sequences.flatMap((sequence) =>
    sequence.scenes.map(({ sceneId }) => [sceneId, act.actId] as const))));
  const scenes = new Set([...sceneParents.keys()].filter(isSeen));
  const characters = new Set(snapshot.characters.formal.map((character) => character.characterId).filter(isSeen));
  const refCharacters = new Set(snapshot.characters.formal.map((character) => character.characterId));
  const refNames = new Set(snapshot.characters.formal.map((character) => character.name));
  const refCharactersAndLooks = new Set<string>(refCharacters);
  for (const character of snapshot.characters.formal) {
    refCharactersAndLooks.add(character.name);
    if (character.defaultStateId) {
      refCharactersAndLooks.add(character.defaultStateId);
      refCharactersAndLooks.add(`${character.name}:${character.defaultStateId}`);
    }
    for (const look of character.sceneLooks) {
      refCharactersAndLooks.add(look.stateId);
      refCharactersAndLooks.add(`${character.name}:${look.stateId}`);
      if (look.wardrobe?.lookKey) {
        refCharactersAndLooks.add(look.wardrobe.lookKey);
        refCharactersAndLooks.add(`${character.name}:${look.wardrobe.lookKey}`);
      }
    }
  }
  for (const patchChar of patches.characterPatches ?? []) {
    if (patchChar.name) refCharactersAndLooks.add(patchChar.name);
    if (patchChar.tempCharacterKey) refCharactersAndLooks.add(patchChar.tempCharacterKey);
    for (const look of patchChar.sceneLooks ?? []) {
      if (look.lookKey) {
        refCharactersAndLooks.add(look.lookKey);
        if (patchChar.name) refCharactersAndLooks.add(`${patchChar.name}:${look.lookKey}`);
      }
    }
  }
  const localKeys = new Set<string>();
  const edits = new Set<string>();
  const edit = (set: ReadonlySet<string>, id: string) => {
    if (!set.has(id) || edits.has(id)) bad();
    needsRevision(id);
    edits.add(id);
  };
  const insert = (set: Set<string>, key: string | null | undefined, ...extraSets: Set<string>[]) => {
    if (!key || isSeen(key) || localKeys.has(key)) return bad();
    localKeys.add(key);
    set.add(key);
    for (const extra of extraSets) extra.add(key);
  };
  const requireRef = (set: ReadonlySet<string>, ref: string) => { if (!set.has(ref)) bad(); };
  for (const item of patches.outlinePatch?.containers ?? []) {
    if (item.containerType !== (snapshot.formatTrack === 'MOVIE' ? 'ACT' : 'EPISODE')) bad();
    if (item.containerId) edit(containers, item.containerId);
    else insert(containers, item.tempContainerKey);
    if (snapshot.formatTrack === 'SHORT_DRAMA') episodes.set(item.containerId ?? item.tempContainerKey!, item.index);
  }
  if (snapshot.formatTrack === 'SHORT_DRAMA') {
    const numbers = [...episodes.values()];
    if (numbers.some((number) => !number || number < 1 || number > numbers.length) ||
        new Set(numbers).size !== numbers.length)
      throw new Error('短剧集号须从 1 开始连续编号，不能重复。');
  }
  const code = (line: string) => /^\s*(\d+)\s*[-—－–]\s*(\d+)(?=$|[^\d])/u.exec(line);
  for (const item of patches.outlinePatch?.scenes ?? []) {
    requireRef(containers, item.parentContainerRef);
    if (item.sceneId) {
      edit(scenes, item.sceneId);
      if (sceneParents.get(item.sceneId) !== item.parentContainerRef) bad();
    } else {
      insert(scenes, item.tempSceneKey);
      sceneParents.set(item.tempSceneKey!, item.parentContainerRef);
    }
    if (snapshot.formatTrack === 'SHORT_DRAMA') {
      const parsed = code(item.sceneCode);
      if (!parsed || Number(parsed[1]) !== episodes.get(item.parentContainerRef) || Number(parsed[2]) < 1)
        throw new Error('分场编号和所属集不一致。');
      sceneCodes.set(item.sceneId ?? item.tempSceneKey!, `${Number(parsed[1])}-${Number(parsed[2])}`);
    }
  }
  if (new Set(sceneCodes.values()).size !== sceneCodes.size) throw new Error('短剧回执中分场编号重复。');
  for (const [i, item] of (patches.characterPatches ?? []).entries()) {
    const field = `characterPatches[${i}]`;
    if (item.characterId) {
      if (!characters.has(item.characterId)) characterError(field + '.characterId', item.name,
        '角色档案未在当前作品内。新人物请填写 tempCharacterKey；复用同系列角色请使用 characterLinks。');
      if (edits.has(item.characterId)) characterError(field + '.characterId', item.name, '同一个角色在本批被重复修改。');
      if (!Object.hasOwn(revisions, item.characterId)) characterError(field + '.characterId', item.name,
        '缺少该角色的版本记录，请重新读取当前作品。');
      edit(characters, item.characterId);
    } else {
      const key = item.tempCharacterKey;
      if (!key || isSeen(key) || localKeys.has(key)) characterError(field + '.tempCharacterKey', item.name,
        key ? '临时标识「' + key.slice(0, 72) + '」已占用，请给这个角色单独分配一个。' : '新人物缺少临时标识。');
      insert(characters, key, refCharacters, refCharactersAndLooks);
    }
    refNames.add(item.name);
    for (const look of item.sceneLooks ?? []) refCharactersAndLooks.add(look.lookKey);
  }
  const scriptScenes = new Set<string>();
  for (const item of patches.screenplayPatches ?? []) {
    if (!item.sceneId && item.tempSceneKey && sceneParents.has(item.tempSceneKey) && !localKeys.has(item.tempSceneKey))
      bad();
    const scene = item.sceneId ?? item.tempSceneKey ?? '';
    if (item.sceneId && item.tempSceneKey && item.sceneId !== item.tempSceneKey) bad();
    requireRef(scenes, scene);
    if (scriptScenes.has(scene)) bad();
    scriptScenes.add(scene);
    if (item.sceneId) needsRevision(item.sceneId);
    if (snapshot.formatTrack === 'SHORT_DRAMA') {
      const parsed = code(item.slugline);
      const number = episodes.get(sceneParents.get(scene) ?? '');
      const saved = sceneCodes.get(scene);
      const header = item.episodeHeader?.match(/^第([零一二三四五六七八九十百千两]+)集$/u)?.[1];
      if (!parsed || Number(parsed[1]) !== number || Number(parsed[2]) < 1 ||
          (saved && saved !== `${Number(parsed[1])}-${Number(parsed[2])}`) ||
          (item.episodeHeader && (!header || episodeNumber(header) !== number)))
        throw new Error('短剧正文的集标题或分场编号与绑定不一致。');
    }
  }
  for (const [i, item] of (patches.characterPatches ?? []).entries()) {
    const field = `characterPatches[${i}]`;
    for (const [j, relation] of (item.relationships ?? []).entries()) {
      if (!refNames.has(relation.targetName)) characterError(`${field}.relationships[${j}].targetName`, item.name,
        '引用的人物「' + relation.targetName.replace(/\s+/gu, ' ').slice(0, 72) + '」未在本部建档或关联。');
    }
    for (const [j, look] of (item.sceneLooks ?? []).entries()) {
      for (const [k, ref] of look.boundSceneRefs.entries()) {
        if (!scenes.has(ref)) characterError(`${field}.sceneLooks[${j}].boundSceneRefs[${k}]`, item.name,
          '造型引用的场次“' + ref.slice(0, 72) + '”不属于本部大纲，也不是本批新场次。');
      }
    }
    for (const [j, event] of (item.timelineEvents ?? []).entries()) {
      if (event.sceneRef && !scenes.has(event.sceneRef)) characterError(`${field}.timelineEvents[${j}].sceneRef`, item.name,
        '时间线引用的场次“' + event.sceneRef.slice(0, 72) + '”不属于本部大纲，也不是本批新场次。');
    }
  }
  const nodes = new Set<string>();
  for (const node of patches.mapPatch?.nodes ?? []) insert(nodes, node.nodeKey);
  for (const node of patches.mapPatch?.nodes ?? []) for (const ref of node.connectedTo) requireRef(nodes, ref);
  for (const route of patches.mapPatch?.characterRoutes ?? []) {
    if (!refCharacters.has(route.characterRef) && !refNames.has(route.characterRef)) bad();
    requireRef(scenes, route.sceneRef);
    for (const node of route.pathNodeKeys) requireRef(nodes, node);
  }
  const refAssets = new Set<string>();
  for (const asset of snapshot.assetPlans) {
    refAssets.add(asset.id);
    if (asset.name) refAssets.add(asset.name);
    const geminiKey = asset.fields['geminiAssetKey'];
    if (geminiKey) refAssets.add(geminiKey);
    for (const media of asset.media) refAssets.add(media.assetId);
  }
  for (const plan of [...(patches.assetPlanPatches?.scenes ?? []), ...(patches.assetPlanPatches?.props ?? [])]) {
    insert(refAssets, plan.assetKey);
    if (plan.name) refAssets.add(plan.name);
    if (plan.existingAssetId && isSeen(plan.existingAssetId)) needsRevision(plan.existingAssetId);
    for (const ref of plan.boundSceneRefs) requireRef(scenes, ref);
  }
  for (const draft of patches.segmentAndPromptPatches ?? []) {
    requireRef(scenes, draft.sceneRef);
    for (const ref of draft.referenceBindings.sceneAndPropsFirst) requireRef(refAssets, ref);
    for (const ref of draft.referenceBindings.charactersAndLooksSecond) requireRef(refCharactersAndLooks, ref);
    for (const setup of draft.setups ?? []) {
      if (setup.referenceBindings) {
        for (const ref of setup.referenceBindings.sceneAndPropsFirst) requireRef(refAssets, ref);
        for (const ref of setup.referenceBindings.charactersAndLooksSecond) requireRef(refCharactersAndLooks, ref);
      }
    }
  }
}
