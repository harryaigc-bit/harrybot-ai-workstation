import { appendPortfolioCharacterBinding } from './character-binding-mutations';
import type {
  PortfolioCharacterOptions,
  PortfolioCharacterPatch,
  PortfolioCharacterView,
} from '@hairuibo/portfolio-domain';
export type {
  PortfolioCharacterOptions,
  PortfolioCharacterPatch,
  PortfolioCharacterView,
} from '@hairuibo/portfolio-domain';
import type Database from 'better-sqlite3';
import { CharacterService } from '@hairuibo/character-core';
import { HairuiboError, PORTFOLIO_ERROR_CODES } from '@hairuibo/error-codes';
import type { WorkCharacterSnapshot } from '@hairuibo/portfolio-domain';
import { PortfolioProductionService } from './production-service';
import type { PersistedPortfolioProduction } from './production-repository';
import { activePortfolioSegment } from './prompt-binding-mutations';
import { conflict } from './production-mutations';
import {
  assertPortfolioAssets,
  assertCharacterState,
  readCharacterProjection,
} from './character-source';
import { WorkCharacterSnapshotRepository } from './character-snapshot-repository';

export class PortfolioCharacterBindingService {
  private readonly production: PortfolioProductionService;
  private readonly snapshots: WorkCharacterSnapshotRepository;
  constructor(
    private readonly db: Database.Database,
    beforeCommit?: () => void,
  ) {
    this.production = new PortfolioProductionService(db, beforeCommit);
    this.snapshots = new WorkCharacterSnapshotRepository(db);
  }
  add(
    projectId: string,
    revision: number,
    segmentId: string,
    characterId: string,
    options: PortfolioCharacterOptions,
  ): PersistedPortfolioProduction {
    return this.production.mutate(projectId, revision, (state) => {
      appendPortfolioCharacterBinding(this.db, state, segmentId, characterId, options);
    });
  }

  remove(
    projectId: string,
    revision: number,
    segmentId: string,
    bindingId: string,
  ): PersistedPortfolioProduction {
    return this.production.mutate(projectId, revision, (state) => {
      activePortfolioSegment(state, segmentId);
      const binding = state.characterBindings.find(
        (item) =>
          item.id === bindingId && item.segmentId === segmentId && item.state !== 'ARCHIVED',
      );
      if (!binding) conflict('Active character association is missing.');
      binding.state = 'ARCHIVED';
    });
  }
  manage(
    projectId: string,
    revision: number,
    segmentId: string,
    bindingId: string,
    patch: PortfolioCharacterPatch,
  ): PersistedPortfolioProduction {
    const supplied: unknown = patch;
    if (
      !supplied ||
      typeof supplied !== 'object' ||
      Array.isArray(supplied) ||
      Object.keys(patch).some(
        (key) =>
          ![
            'role',
            'usage',
            'selectedAssetIds',
            'stateId',
            'costumeAssetIds',
            'propAssetIds',
            'relationshipNotes',
          ].includes(key),
      )
    )
      conflict('Unsupported character association field.');
    return this.production.mutate(projectId, revision, (state) => {
      activePortfolioSegment(state, segmentId);
      const binding = state.characterBindings.find(
        (item) =>
          item.id === bindingId && item.segmentId === segmentId && item.state !== 'ARCHIVED',
      );
      if (!binding) conflict('Active character association is missing.');
      new CharacterService(this.db).getCharacter(projectId, binding.characterId);
      assertCharacterState(this.db, projectId, binding.characterId, patch.stateId);
      for (const ids of [patch.selectedAssetIds, patch.costumeAssetIds, patch.propAssetIds])
        if (ids) assertPortfolioAssets(this.db, projectId, ids);
      Object.assign(binding, patch);
      if (patch.stateId)
        binding.workCharacterSnapshotId = this.snapshots.capture(
          projectId,
          binding.workId,
          binding.characterId,
          true,
          patch.stateId,
        ).id;
    });
  }
  sync(
    projectId: string,
    revision: number,
    workId: string,
    characterId: string,
  ): PersistedPortfolioProduction {
    return this.production.mutate(projectId, revision, (state) => {
      if (!state.works.some((item) => item.id === workId)) conflict('Work is missing.');
      const links = state.characterBindings.filter(
        (item) =>
          item.workId === workId && item.characterId === characterId && item.state !== 'ARCHIVED',
      );
      if (!links.length) conflict('No active work character association exists.');
      for (const binding of links)
        binding.workCharacterSnapshotId = this.snapshots.capture(
          projectId,
          workId,
          characterId,
          true,
          binding.stateId,
        ).id;
    });
  }
  snapshotHistory(projectId: string, workId: string, characterId: string): WorkCharacterSnapshot[] {
    return this.snapshots.history(projectId, workId, characterId);
  }
  view(
    projectId: string,
    segmentId: string,
  ): { segmentId: string; characters: PortfolioCharacterView[] } {
    const state = this.production.state(projectId);
    if (!state.segments.some((item) => item.id === segmentId))
      throw new HairuiboError(
        PORTFOLIO_ERROR_CODES.PORTFOLIO_INVALID_PARENT,
        'Portfolio segment is missing.',
      );
    return {
      segmentId,
      characters: state.characterBindings
        .filter((item) => item.segmentId === segmentId && item.state !== 'ARCHIVED')
        .map((binding) => {
          const snapshot = binding.workCharacterSnapshotId
            ? this.snapshots.get(
                projectId,
                binding.workId,
                binding.characterId,
                binding.workCharacterSnapshotId,
              )
            : null;
          let sourceGap = !snapshot;
          let updateAvailable = false;
          try {
            const source = readCharacterProjection(
              this.db,
              projectId,
              binding.characterId,
              binding.stateId,
            );
            updateAvailable = snapshot?.sourceFingerprint !== source.sourceFingerprint;
          } catch {
            sourceGap = true;
          }
          return { binding, snapshot, sourceGap, updateAvailable };
        }),
    };
  }
}
