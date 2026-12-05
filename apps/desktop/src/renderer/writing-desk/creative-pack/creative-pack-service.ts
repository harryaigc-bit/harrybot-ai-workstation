import type {
  ScriptBlockDto,
  WorkDto,
} from '@hairuibo/ipc-contracts';
import type { CodexMessage } from '../../../shared/codex';
import {
  characterFrom,
  charactersFrom,
  collectionFrom,
  collectionsFrom,
} from '../../characters/character-shapes';
import { emitStructureChanged } from '../../shell/structure-events';
import { emitIntroChanged } from '../../work-intro/events';
import {
  actFromResponse,
  sceneFromResponse,
  sequenceFromResponse,
  storyFromResponse,
} from '../legacy-story-shapes';
import { loadOutline } from '../outline/outline-loader';
import {
  collectOutlineSceneRefs,
  parseChineseScreenplay,
  toHairuiboScreenplayJson,
  type CreativePackSnapshot,
  type ParsedCreativeImport,
  type ParsedScreenplayBlock,
} from './creative-pack-format';

export interface CreativePackApplyOptions {
  readonly applyWork: boolean;
  readonly applyWorld: boolean;
  readonly applyCharacters: boolean;
  readonly applyOutline: boolean;
  readonly applyScreenplay: boolean;
  readonly screenplayMode: 'append' | 'replace';
}

export interface CreativePackImportSummary {
  readonly updatedWorkIntro: boolean;
  readonly createdWorldEntries: number;
  readonly createdCharacters: number;
  readonly addedCastMembers: number;
  readonly createdActs: number;
  readonly createdScenes: number;
  readonly importedBlocks: number;
  readonly updatedScriptBlocks: readonly ScriptBlockDto[] | null;
}

/**
 * Loads the complete current creative context of one work (intro, world, characters, outline,
 * main screenplay, and optional chat history) for building a Web Gemini handoff package.
 */
export async function loadWorkCreativeSnapshot(
  projectId: string,
  work: WorkDto,
  conversationMessages?: readonly CodexMessage[],
): Promise<CreativePackSnapshot> {
  const api = window.hairuiboAPI;
  const [storyRes, profile, worldRes, castRes, charsRes, outline, docsRes] = await Promise.all([
    api.getStory({ projectId, storyId: work.storyId }),
    api.getStoryProfile({ projectId, storyId: work.storyId }),
    api.listWritingWorld({ projectId, storyId: work.storyId }),
    api.listStoryCast({ projectId, storyId: work.storyId }),
    api.listCharactersByProject({ projectId }),
    loadOutline(projectId, work.storyId),
    api.listScriptDocuments({ projectId, storyId: work.storyId }),
  ]);

  const story = storyFromResponse(storyRes);
  const libraryChars = charactersFrom(charsRes);
  const castById = new Map(castRes.records.map((member) => [member.characterId, member]));

  const characters = castRes.records.map((member) => ({
    name: member.name,
    roleLabel: member.roleLabel,
    positioning: member.positioning,
    goal: member.goal,
  }));
  for (const ch of libraryChars) {
    if (
      !castById.has(ch.id) &&
      (!work.collectionId || ch.collectionId === work.collectionId)
    ) {
      characters.push({
        name: ch.name,
        roleLabel: ch.roleLabel,
        positioning: null,
        goal: null,
      });
    }
  }

  const activeDocs = docsRes.records.filter((doc) => doc.status === 'ACTIVE');
  const mainDoc = activeDocs.find((doc) => doc.documentType === 'MAIN') ?? activeDocs[0] ?? null;
  let scriptBlocks: readonly ScriptBlockDto[] = [];
  if (mainDoc) {
    const full = await api.getScriptDocument({ projectId, documentId: mainDoc.id });
    scriptBlocks = full.blocks;
  }

  return {
    work,
    story,
    profile,
    worldEntries: worldRes.records,
    characters,
    outline,
    scriptBlocks,
    ...(conversationMessages ? { conversationMessages } : {}),
  };
}

/**
 * Applies a parsed screenplay or structured creative pack from Web Gemini into the active work
 * using Hairuibo's existing IPC services (and always creating a version checkpoint before script import).
 */
export async function applyCreativePackImport(input: {
  readonly projectId: string;
  readonly work: WorkDto;
  readonly parsed: ParsedCreativeImport;
  readonly options: CreativePackApplyOptions;
}): Promise<CreativePackImportSummary> {
  const { projectId, work, parsed, options } = input;
  const api = window.hairuiboAPI;

  let updatedWorkIntro = false;
  let createdWorldEntries = 0;
  let createdCharacters = 0;
  let addedCastMembers = 0;
  let createdActs = 0;
  let createdScenes = 0;
  let importedBlocks = 0;
  let updatedScriptBlocks: readonly ScriptBlockDto[] | null = null;
  let structureChanged = false;

  if (parsed.kind === 'full_pack') {
    const { pack } = parsed;

    if (options.applyWork && pack.work) {
      const w = pack.work;
      const hasStoryFields =
        w.logline !== undefined ||
        w.synopsis !== undefined ||
        w.genre !== undefined ||
        w.tone !== undefined;
      const hasProfileFields =
        w.theme !== undefined ||
        w.coreConflict !== undefined ||
        w.targetAudience !== undefined ||
        w.targetDurationMinutes !== undefined ||
        w.targetEpisodeCount !== undefined;
      if (hasStoryFields) {
        await api.updateStory({
          projectId,
          storyId: work.storyId,
          ...(w.logline !== undefined ? { logline: w.logline } : {}),
          ...(w.synopsis !== undefined ? { synopsis: w.synopsis } : {}),
          ...(w.genre !== undefined ? { genre: w.genre } : {}),
          ...(w.tone !== undefined ? { tone: w.tone } : {}),
        });
      }
      if (hasProfileFields) {
        await api.setStoryProfile({
          projectId,
          storyId: work.storyId,
          ...(w.theme !== undefined ? { theme: w.theme } : {}),
          ...(w.coreConflict !== undefined ? { coreConflict: w.coreConflict } : {}),
          ...(w.targetAudience !== undefined ? { targetAudience: w.targetAudience } : {}),
          ...(typeof w.targetDurationMinutes === 'number'
            ? { targetDurationMinutes: w.targetDurationMinutes }
            : {}),
          ...(typeof w.targetEpisodeCount === 'number'
            ? { targetEpisodeCount: w.targetEpisodeCount }
            : {}),
        });
      }
      if (hasStoryFields || hasProfileFields) {
        updatedWorkIntro = true;
        emitIntroChanged({ kind: 'fields', projectId, storyId: work.storyId });
      }
    }

    if (options.applyWorld && Array.isArray(pack.world) && pack.world.length > 0) {
      const existing = await api.listWritingWorld({ projectId, storyId: work.storyId });
      const seenTitles = new Set(existing.records.map((e) => e.title.trim().toLowerCase()));
      for (const item of pack.world) {
        if (!item?.title?.trim()) continue;
        const key = item.title.trim().toLowerCase();
        if (seenTitles.has(key)) continue;
        const kind =
          item.kind === 'RULE' || item.kind === 'FACTION' || item.kind === 'SETTING'
            ? item.kind
            : 'SETTING';
        await api.createWritingWorldEntry({
          projectId,
          storyId: work.storyId,
          kind,
          title: item.title.trim().slice(0, 120),
          ...(item.subtype?.trim() ? { subtype: item.subtype.trim().slice(0, 60) } : {}),
          ...(item.body?.trim() ? { body: item.body.trim() } : {}),
          status: 'CANONICAL',
        });
        seenTitles.add(key);
        createdWorldEntries += 1;
      }
    }

    if (options.applyCharacters && Array.isArray(pack.characters) && pack.characters.length > 0) {
      const [charsRes, castRes, colRes] = await Promise.all([
        api.listCharactersByProject({ projectId }),
        api.listStoryCast({ projectId, storyId: work.storyId }),
        api.listCharacterCollections({ projectId }),
      ]);
      const collections = collectionsFrom(colRes);
      let collectionId = work.collectionId ?? collections[0]?.id ?? null;
      if (!collectionId) {
        const createdCol = collectionFrom(
          await api.createCharacterCollection({
            projectId,
            name: work.title,
            platform: work.category === 'SHORT_DRAMA' ? 'SHORT_DRAMA' : 'MOVIE',
          }),
        );
        collectionId = createdCol.id;
      }

      const existingChars = new Map(
        charactersFrom(charsRes).map((ch) => [ch.name.trim().toLowerCase(), ch.id]),
      );
      const castMemberByCharId = new Map(
        castRes.records.map((member) => [member.characterId, member]),
      );

      for (const ch of pack.characters) {
        const name = ch?.name?.trim();
        if (!name) continue;
        const key = name.toLowerCase();
        let charId = existingChars.get(key);
        if (!charId) {
          const created = characterFrom(
            await api.createCharacter({
              projectId,
              collectionId,
              name: name.slice(0, 80),
              ...(ch.aliases?.trim() ? { aliases: ch.aliases.trim().slice(0, 120) } : {}),
              ...(ch.roleLabel?.trim() ? { roleLabel: ch.roleLabel.trim().slice(0, 60) } : {}),
            }),
          );
          charId = created.id;
          existingChars.set(key, charId);
          createdCharacters += 1;
          structureChanged = true;
        }
        const existingMember = castMemberByCharId.get(charId);
        if (!existingMember) {
          const added = await api.addStoryCastMember({
            projectId,
            storyId: work.storyId,
            characterId: charId,
            ...(ch.positioning?.trim() ? { positioning: ch.positioning.trim() } : {}),
            ...(ch.goal?.trim() ? { goal: ch.goal.trim() } : {}),
          });
          castMemberByCharId.set(charId, added);
          addedCastMembers += 1;
        } else if (ch.positioning?.trim() || ch.goal?.trim()) {
          await api.updateStoryCastMember({
            projectId,
            castId: existingMember.id,
            ...(ch.positioning?.trim() ? { positioning: ch.positioning.trim() } : {}),
            ...(ch.goal?.trim() ? { goal: ch.goal.trim() } : {}),
          });
        }
      }
    }

    if (options.applyOutline && Array.isArray(pack.outline) && pack.outline.length > 0) {
      const currentOutline = await loadOutline(projectId, work.storyId);
      const actMap = new Map(
        currentOutline.units.map((u) => [
          (u.act.title ?? '').trim().toLowerCase(),
          {
            actId: u.act.id,
            sequenceId: u.sequences[0]?.id ?? null,
            sceneCount: u.scenes.length,
            sceneTitles: new Set(u.scenes.map((s) => (s.scene.title ?? '').trim().toLowerCase())),
          },
        ]),
      );
      let actSortOrder = currentOutline.units.length;

      for (const actInput of pack.outline) {
        const actTitle = actInput?.title?.trim();
        if (!actTitle) continue;
        const actKey = actTitle.toLowerCase();
        let entry = actMap.get(actKey);
        if (!entry) {
          const createdAct = actFromResponse(
            await api.createAct({
              projectId,
              storyId: work.storyId,
              title: actTitle.slice(0, 120),
              ...(actInput.summary?.trim() ? { summary: actInput.summary.trim() } : {}),
              sortOrder: actSortOrder,
            }),
          );
          actSortOrder += 1;
          createdActs += 1;
          structureChanged = true;
          const createdSeq = sequenceFromResponse(
            await api.createSequence({
              projectId,
              actId: createdAct.id,
              title: '序列 1',
              sortOrder: 0,
            }),
          );
          entry = {
            actId: createdAct.id,
            sequenceId: createdSeq.id,
            sceneCount: 0,
            sceneTitles: new Set(),
          };
          actMap.set(actKey, entry);
        }

        if (!entry.sequenceId) {
          const createdSeq = sequenceFromResponse(
            await api.createSequence({
              projectId,
              actId: entry.actId,
              title: '序列 1',
              sortOrder: 0,
            }),
          );
          entry.sequenceId = createdSeq.id;
        }

        if (Array.isArray(actInput.scenes)) {
          for (const sc of actInput.scenes) {
            const scTitle = sc?.title?.trim();
            if (!scTitle || entry.sceneTitles.has(scTitle.toLowerCase())) continue;
            const createdScene = sceneFromResponse(
              await api.createScene({
                projectId,
                sequenceId: entry.sequenceId,
                title: scTitle.slice(0, 120),
                ...(sc.location?.trim() ? { location: sc.location.trim().slice(0, 120) } : {}),
                ...(sc.timeOfDay?.trim() ? { timeOfDay: sc.timeOfDay.trim().slice(0, 60) } : {}),
                ...(sc.summary?.trim() ? { summary: sc.summary.trim() } : {}),
                sortOrder: entry.sceneCount,
              }),
            );
            entry.sceneCount += 1;
            entry.sceneTitles.add(scTitle.toLowerCase());
            createdScenes += 1;
            structureChanged = true;

            if (sc.purpose?.trim()) {
              await api.setScenePurpose({
                projectId,
                sceneId: createdScene.id,
                purpose: sc.purpose.trim(),
              });
            }
            if (Array.isArray(sc.beats)) {
              for (const [idx, beat] of sc.beats.entries()) {
                if (!beat?.content?.trim()) continue;
                await api.createBeat({
                  projectId,
                  sceneId: createdScene.id,
                  beatType: beat.beatType?.trim() || 'ACTION',
                  content: beat.content.trim(),
                  sortOrder: idx,
                });
              }
            }
          }
        }
      }
    }
  }

  let rawBlocks: readonly ParsedScreenplayBlock[] =
    parsed.kind === 'screenplay' ? parsed.blocks : parsed.screenplayBlocks;

  if ((parsed.kind === 'screenplay' || options.applyScreenplay) && rawBlocks.length > 0) {
    // Re-bind headings if we just added outline scenes during this import.
    if (createdScenes > 0 && parsed.kind === 'full_pack' && typeof parsed.pack.screenplayText === 'string') {
      const updatedOutline = await loadOutline(projectId, work.storyId);
      rawBlocks = parseChineseScreenplay(
        parsed.pack.screenplayText,
        collectOutlineSceneRefs(updatedOutline),
      ).blocks;
    }

    const docsRes = await api.listScriptDocuments({ projectId, storyId: work.storyId });
    const active = docsRes.records.filter((d) => d.status === 'ACTIVE');
    let documentId = (active.find((d) => d.documentType === 'MAIN') ?? active[0])?.id ?? null;
    if (!documentId) {
      const createdDoc = await api.createScriptDocument({
        projectId,
        storyId: work.storyId,
        title: work.title,
        documentType: 'MAIN',
      });
      documentId = createdDoc.id;
    }

    let finalBlocks: {
      readonly type: string;
      readonly text: string;
      readonly sceneId?: string | null;
      readonly attrsJson?: string | null;
      readonly marksJson?: string | null;
      readonly metadataJson?: string | null;
    }[] = rawBlocks.map((b) => ({
      type: b.type,
      text: b.text,
      sceneId: b.sceneId,
    }));

    if (options.screenplayMode === 'append') {
      const existingDoc = await api.getScriptDocument({ projectId, documentId });
      const existingBlocks = [...existingDoc.blocks]
        .sort((a, b) => a.index - b.index)
        .filter((b) => b.text.trim().length > 0 || existingDoc.blocks.length > 2)
        .map((b) => ({
          type: b.type,
          text: b.text,
          sceneId: b.sceneId,
          attrsJson: b.attrsJson,
          marksJson: b.marksJson,
          metadataJson: b.metadataJson,
        }));
      finalBlocks = [...existingBlocks, ...finalBlocks];
    }

    await api.importScript({
      projectId,
      documentId,
      format: 'json',
      content: toHairuiboScreenplayJson(finalBlocks),
      createCheckpoint: true,
    });
    importedBlocks = rawBlocks.length;
    const reloaded = await api.getScriptDocument({ projectId, documentId });
    updatedScriptBlocks = reloaded.blocks;
  }

  if (structureChanged) {
    emitStructureChanged({ projectId, storyId: work.storyId, source: 'creative-pack', scope: 'work' });
  }

  return {
    updatedWorkIntro,
    createdWorldEntries,
    createdCharacters,
    addedCastMembers,
    createdActs,
    createdScenes,
    importedBlocks,
    updatedScriptBlocks,
  };
}
