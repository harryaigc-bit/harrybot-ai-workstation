/**
 * Character relationship IPC handlers — Pre-M14 G-08.
 *
 * Thin handlers over CharacterRelationService. Sender, open-Project, project-id and read-only
 * checks plus exact request schemas come from the shared project-scoped registrar.
 */

import { CharacterRelationService } from '@hairuibo/character-core';
import {
  CHARACTER_RELATION_CHANNELS as C,
  CHARACTER_RELATION_WRITE_CHANNELS,
} from '@hairuibo/ipc-contracts';
import { id, nullable, oneOf, str, text } from './request-schema';
import {
  createProjectScopedRegistrar,
  defaultProjectScopedDeps,
  type ProjectScopedDeps,
} from './project-scoped-ipc';

const TONES = ['POSITIVE', 'NEGATIVE', 'NEUTRAL'];

/** Register the relation channels. Returns a disposer (tests). */
export function registerCharacterRelationHandlers(
  deps: ProjectScopedDeps = defaultProjectScopedDeps(),
): () => void {
  const registrar = createProjectScopedRegistrar(deps);
  const write = (channel: string): boolean => CHARACTER_RELATION_WRITE_CHANNELS.includes(channel);

  registrar.handle(
    C.LIST,
    { optional: { characterId: id } },
    { write: write(C.LIST) },
    ({ request, db }) => {
      const r = request as unknown as { projectId: string; characterId?: string };
      const service = new CharacterRelationService(db);
      if (r.characterId === undefined) return { records: service.listForProject(r.projectId) };
      const { outgoing, incoming } = service.listForCharacter(r.projectId, r.characterId);
      return { records: [...outgoing, ...incoming] };
    },
  );

  registrar.handle(
    C.CREATE,
    {
      required: { fromCharacterId: id, toCharacterId: id, label: str(200) },
      optional: { tone: oneOf(TONES), note: nullable(text(5000)), reverseLabel: str(200) },
    },
    { write: write(C.CREATE) },
    ({ request, db }) => {
      const r = request as unknown as Parameters<CharacterRelationService['create']>[0];
      return new CharacterRelationService(db).create(r);
    },
  );

  registrar.handle(
    C.UPDATE,
    {
      required: { relationId: id },
      optional: { label: str(200), tone: oneOf(TONES), note: nullable(text(5000)) },
    },
    { write: write(C.UPDATE) },
    ({ request, db }) => {
      const { projectId, relationId, ...fields } = request as unknown as {
        projectId: string;
        relationId: string;
      } & Parameters<CharacterRelationService['update']>[2];
      return new CharacterRelationService(db).update(projectId, relationId, fields);
    },
  );

  registrar.handle(
    C.DELETE,
    { required: { relationId: id } },
    { write: write(C.DELETE) },
    ({ request, db }) => {
      const r = request as unknown as { projectId: string; relationId: string };
      new CharacterRelationService(db).delete(r.projectId, r.relationId);
      return { removed: true };
    },
  );

  return () => registrar.dispose();
}
