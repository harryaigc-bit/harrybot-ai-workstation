import { existsSync } from 'node:fs';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { CharacterService } from '@hairuibo/character-core';
import { RegisteredProjectRepository } from '@hairuibo/database';
import type { CharacterIpCrossProjectAppearanceItem } from '@hairuibo/ipc-contracts';
import { WorkLinkService } from '@hairuibo/portfolio-production';
import { readCharacterIpAppearances, readCharacterIpOrigin } from '@hairuibo/shared-types';
import type { CharacterIpScope } from './character-ip-transfer';
import { getRegistryDatabase } from './project-session-access';
function collectFromProjectDb(
  projectId: string,
  projectNameFallback: string,
  projectPath: string,
  db: Database.Database,
  generalCharacterId: string,
  knownCharacterIds: ReadonlySet<string>,
  isCurrentProject: boolean,
): CharacterIpCrossProjectAppearanceItem[] {
  const projectRow = db
    .prepare('SELECT name FROM t_project WHERE id = ? AND deleted_at IS NULL')
    .get(projectId) as { name: string } | undefined;
  const projectName = projectRow?.name || projectNameFallback;
  const charService = new CharacterService(db);
  const worksByCollection = new Map(
    new WorkLinkService(db).list(projectId).map((work) => [work.collectionId, work]),
  );
  const collectionsById = new Map(
    charService.listCollections(projectId).map((col) => [col.id, col]),
  );
  const actors = charService.listCharacters(projectId, { archiveFilter: 'ACTIVE' });
  const results: CharacterIpCrossProjectAppearanceItem[] = [];
  for (const actor of actors) {
    if (actor.archivedAt) continue;
    const states = charService.listStates(projectId, actor.id);
    const defaultState = states.find((s) => s.id === actor.defaultStateId);
    const origin = readCharacterIpOrigin(defaultState?.metadata);
    const matches =
      origin?.generalCharacterId === generalCharacterId || knownCharacterIds.has(actor.id);
    if (!matches) continue;
    const work = worksByCollection.get(actor.collectionId);
    const collection = collectionsById.get(actor.collectionId);
    results.push({
      projectId,
      projectName,
      projectPath,
      workTitle: work?.title ?? collection?.name ?? '作品角色',
      collectionId: actor.collectionId,
      characterId: actor.id,
      characterName: actor.name,
      roleLabel: actor.roleLabel ?? null,
      stateCount: states.length,
      statesSummary: states.slice(0, 6).map((s) => s.name),
      isCurrentProject,
    });
  }
  return results;
}
export async function listCharacterIpCrossProjectAppearances(
  general: CharacterIpScope,
  activeProject: { readonly projectId: string; readonly projectRoot: string } | null,
  activeDb: Database.Database | null,
  generalCharacterId: string,
): Promise<CharacterIpCrossProjectAppearanceItem[]> {
  const generalChars = new CharacterService(general.db);
  let master: ReturnType<CharacterService['getCharacter']>;
  let masterDefault: ReturnType<CharacterService['getState']>;
  try {
    master = generalChars.getCharacter(general.projectId, generalCharacterId);
    masterDefault = generalChars.getState(general.projectId, master.defaultStateId);
  } catch {
    return [];
  }
  const recorded = readCharacterIpAppearances(masterDefault.metadata);
  const knownByProject = new Map<string, Set<string>>();
  for (const item of recorded) {
    const set = knownByProject.get(item.projectId) ?? new Set<string>();
    set.add(item.characterId);
    knownByProject.set(item.projectId, set);
  }
  const projects: Array<{ projectId: string; projectPath: string; nameFallback: string }> = [];
  const seenProjectIds = new Set<string>();
  if (activeProject) {
    seenProjectIds.add(activeProject.projectId);
    projects.push({
      projectId: activeProject.projectId,
      projectPath: activeProject.projectRoot,
      nameFallback: '当前项目',
    });
  }
  try {
    const registryDb = await getRegistryDatabase();
    const registered = new RegisteredProjectRepository(registryDb).findAllActive();
    for (const reg of registered) {
      if (seenProjectIds.has(reg.projectId)) continue;
      seenProjectIds.add(reg.projectId);
      projects.push({
        projectId: reg.projectId,
        projectPath: reg.projectPath,
        nameFallback: reg.projectPath.split(/[\\/]/).pop() || reg.projectId,
      });
    }
  } catch {
    // Registry DB may not be initialized in isolated test harnesses.
  }
  const items: CharacterIpCrossProjectAppearanceItem[] = [];
  const coveredPairs = new Set<string>();
  for (const proj of projects) {
    const isCurrent = Boolean(
      activeProject && proj.projectId === activeProject.projectId && activeDb,
    );
    const knownIds = knownByProject.get(proj.projectId) ?? new Set<string>();
    if (isCurrent && activeDb) {
      try {
        const found = collectFromProjectDb(
          proj.projectId,
          proj.nameFallback,
          proj.projectPath,
          activeDb,
          generalCharacterId,
          knownIds,
          true,
        );
        for (const entry of found) {
          coveredPairs.add(`${entry.projectId}:${entry.characterId}`);
          items.push(entry);
        }
      } catch {
        // Ignore broken active db queries cleanly.
      }
      continue;
    }
    const dbPath = join(proj.projectPath, 'project.db');
    if (!existsSync(dbPath)) continue;
    let externalDb: Database.Database | null = null;
    try {
      externalDb = new Database(dbPath, { readonly: true, fileMustExist: true });
      const found = collectFromProjectDb(
        proj.projectId,
        proj.nameFallback,
        proj.projectPath,
        externalDb,
        generalCharacterId,
        knownIds,
        false,
      );
      for (const entry of found) {
        coveredPairs.add(`${entry.projectId}:${entry.characterId}`);
        items.push(entry);
      }
    } catch {
      // Unreadable or outdated project DBs degrade silently to recorded snapshots below.
    } finally {
      externalDb?.close();
    }
  }
  for (const rec of recorded) {
    if (coveredPairs.has(`${rec.projectId}:${rec.characterId}`)) continue;
    items.push({
      projectId: rec.projectId,
      projectName: rec.projectName ?? '已归档/未注册项目',
      projectPath: '',
      workTitle: rec.workTitle,
      collectionId: rec.collectionId,
      characterId: rec.characterId,
      characterName: rec.characterName,
      roleLabel: null,
      stateCount: 0,
      statesSummary: [],
      isCurrentProject: Boolean(activeProject && rec.projectId === activeProject.projectId),
    });
  }
  return items;
}
