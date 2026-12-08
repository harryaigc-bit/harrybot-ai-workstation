import type Database from 'better-sqlite3';
import { AssetReferenceService } from '@hairuibo/asset-core';
import { CharacterAssetService, CharacterRepository, CharacterService, CharacterStateRepository } from '@hairuibo/character-core';
import { WorkLinkService } from '@hairuibo/portfolio-production';
import { characterLookScenes, type CharacterState } from '@hairuibo/shared-types';
import { GENERAL_LIBRARY_PROJECT_ID } from '@hairuibo/ipc-contracts';
import { AgentError } from '../agent/contracts';
const workScopedActions = new Set([
  'createCharacterState', 'copyCharacterState', 'updateCharacterState',
  'setDefaultCharacterState', 'deleteCharacterState',
]);
export function isWorkScopedCharacterStateAction(action: string): boolean {
  return workScopedActions.has(action);
}
interface StateMutation {
  readonly storyId: string;
  readonly characterId?: unknown;
  readonly stateId?: unknown;
  readonly sourceStateId?: unknown;
  readonly metadata?: unknown;
}
function readLookSceneIds(metadata: string | null) {
  const data = JSON.parse(metadata ?? 'null') as {
    geminiExchangeLook?: { boundSceneRefs?: unknown; pendingSceneRefs?: unknown };
  } | null;
  const look = data?.geminiExchangeLook;
  return {
    bound: Array.isArray(look?.boundSceneRefs) ? look.boundSceneRefs : [],
    pending: Array.isArray(look?.pendingSceneRefs) ? look.pendingSceneRefs : [],
  };
}
function checkDeletion(db: Database.Database, projectId: string, state: CharacterState, subject: string): void {
  const reject = (reason: string): never => {
    throw new AgentError('CREATIVE_CHARACTER_STATE_REFERENCED', subject + reason + '，不能删除。');
  };
  const guard = new CharacterService(db).checkStateDeleteGuard(projectId, state.id);
  if (guard.references.some(({ sourceType }) => sourceType === 'DEFAULT_STATE')) reject('是默认状态');
  if (guard.references.some(({ sourceType }) => sourceType === 'LAST_STATE')) reject('是角色唯一的状态');
  if (!guard.canDelete) reject('仍被角色时间线引用');
  let references: ReturnType<typeof readLookSceneIds>;
  let scenes: ReturnType<typeof characterLookScenes>;
  try {
    references = readLookSceneIds(state.metadata);
    scenes = characterLookScenes(state.metadata);
  } catch {
    return reject('场次绑定数据无法核对');
  }
  if (scenes.length || references.bound.length) reject('仍有场次绑定');
  if (references.pending.length) reject('仍有待绑定场次');
  const assets = new CharacterAssetService(db, new AssetReferenceService(db));
  if (assets.listStateReferences(projectId, state.id).total > 0) reject('仍有关联资产');
}
export function validateCharacterStateWorkScope(
  db: Database.Database, projectId: string, action: string, request: StateMutation,
): void {
  if (typeof request.storyId !== 'string' || !request.storyId.trim())
    throw new AgentError('CREATIVE_WORK_SCOPE_REQUIRED', '角色状态修改必须填写 storyId。');
  const stateId = action === 'copyCharacterState' ? request.sourceStateId : request.stateId;
  const state = typeof stateId === 'string' ? new CharacterStateRepository(db).findByIdAndProject(stateId, projectId) : null;
  const characterId = state?.characterId ?? request.characterId;
  const role = typeof characterId === 'string' ? new CharacterRepository(db).findByIdAndProject(characterId, projectId) : null;
  if (projectId === GENERAL_LIBRARY_PROJECT_ID && request.storyId === GENERAL_LIBRARY_PROJECT_ID) {
    if (!role || (action !== 'createCharacterState' && !state) ||
      (state && request.characterId !== undefined && request.characterId !== state.characterId))
      throw new AgentError('CREATIVE_CHARACTER_SCOPE', '通用库中找不到指定角色或状态。');
    return;
  }
  const work = new WorkLinkService(db).get(projectId, request.storyId);
  const subject = role ? '角色「' + role.name + '」' : '指定角色';
  if (!work.collectionId || !role || role.collectionId !== work.collectionId ||
    (action !== 'createCharacterState' && !state) ||
    (state && request.characterId !== undefined && request.characterId !== state.characterId))
    throw new AgentError('CREATIVE_CHARACTER_SCOPE',
      '《' + work.title + '》中找不到可修改的' + subject + '或造型。请使用本部角色和状态 ID；复用前作角色时先在本部建立独立档案。');
  if (typeof request.metadata === 'string') {
    const belongs = db.prepare(
      "SELECT 1 FROM t_script_block b JOIN t_script_document d ON d.id=b.document_id " +
      "WHERE b.id=? AND b.document_id=? AND d.project_id=? AND d.story_id=? AND d.status='ACTIVE' AND b.type='SCENE_HEADING'",
    );
    let scenes: ReturnType<typeof characterLookScenes>;
    let refs: ReturnType<typeof readLookSceneIds>;
    try {
      scenes = characterLookScenes(request.metadata);
      refs = readLookSceneIds(request.metadata);
    } catch {
      throw new AgentError('CREATIVE_SCENE_SCOPE', subject + '的场次绑定格式无效，请重新读取该作品的场次。');
    }
    const outOfWork = () => new AgentError('CREATIVE_SCENE_SCOPE',
      subject + '的造型绑定包含不属于本部的场次，请使用本部场次 ID。');
    for (const ref of scenes) {
      if (!belongs.get(ref.headingBlockId, ref.scriptId, projectId, work.storyId)) throw outOfWork();
    }
    if (refs.bound.length || refs.pending.length) {
      const outlineScene = db.prepare(
        'SELECT 1 FROM t_story_scene s JOIN t_story_sequence q ON q.id=s.sequence_id ' +
        'JOIN t_story_act a ON a.id=q.act_id WHERE s.id=? AND s.project_id=? AND a.story_id=? ' +
        'AND s.deleted_at IS NULL AND q.deleted_at IS NULL AND a.deleted_at IS NULL',
      );
      for (const id of [...refs.bound, ...refs.pending]) {
        if (typeof id !== 'string' || !outlineScene.get(id, projectId, work.storyId)) throw outOfWork();
      }
    }
  }
  if (action === 'deleteCharacterState' && state) checkDeletion(db, projectId, state, subject + '的「' + state.name + '」');
}
