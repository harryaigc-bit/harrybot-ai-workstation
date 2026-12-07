import type Database from 'better-sqlite3';
import { HairuiboError, PORTFOLIO_ERROR_CODES } from '@hairuibo/error-codes';
import {
  remapOwnedProjectEntities,
  type ProjectCloneContributor,
  type ProjectImportContributor,
  type ProjectRemapTable,
  type ProjectLifecycleRemap,
} from '@hairuibo/project-core';
import { PortfolioProductionRepository } from './production-repository';
import { remapPortfolioProduction } from './production-remap';
import { portfolioRemapIds, remapDivisionId } from './production-remap-ids';
import { remapPortfolioWorkspace, remapPortfolioDraft } from './workspace-remap';
import { remapWorkCharacterSnapshot } from './character-snapshot-remap';
import { remapPortfolioDirectorRevision } from './director-revision-remap';
import { remapPortfolioGenerationPlan } from './generation-plan-remap';

export class PortfolioProductionLifecycleContributor
  implements ProjectCloneContributor, ProjectImportContributor
{
  readonly name = 'm10-portfolio-production';
  readonly remapTables: readonly ProjectRemapTable[] = [
    {
      table: 't_portfolio_production',
      rewrite: (row, remap) => {
        if (typeof row['production_json'] !== 'string') this.invalid();
        return {
          production_json: JSON.stringify(
            remapPortfolioProduction(JSON.parse(row['production_json']) as unknown, remap),
          ),
        };
      },
    },
    { table: 't_portfolio_workspace', rewrite: remapPortfolioWorkspace },
    { table: 't_portfolio_draft', rewrite: remapPortfolioDraft },
    {
      table: 't_portfolio_character_snapshot',
      references: { work_id: 't_story', character_id: 't_character' },
      rewrite: remapWorkCharacterSnapshot,
    },
    {
      table: 't_portfolio_director_revision',
      references: { work_id: 't_story' },
      rewrite: remapPortfolioDirectorRevision,
    },
    {
      table: 't_portfolio_generation_plan',
      references: { work_id: 't_story' },
      rewrite: remapPortfolioGenerationPlan,
    },
    {
      table: 't_scene_dp_lock',
      references: {
        scene_id: 't_story_scene',
        blocking_preset_id: 't_blocking_preset',
      },
      rewrite: (row, remap) => {
        const raw = row['spatial_anchor_asset_ids_json'];
        if (typeof raw !== 'string') return {};
        const parsed = JSON.parse(raw) as unknown;
        if (!Array.isArray(parsed)) return {};
        const mapped = parsed.map((id) => remap.id('t_asset', id));
        return { spatial_anchor_asset_ids_json: JSON.stringify(mapped) };
      },
    },
    {
      table: 't_dailies_take',
      references: {
        work_id: 't_story',
        asset_id: 't_asset',
        asset_version_id: 't_asset_version',
      },
      rewrite: (row, remap) => {
        const ids = portfolioRemapIds(remap);
        const remapOptionalPortfolioId = (value: unknown): unknown =>
          typeof value === 'string' && value.length > 0 ? (ids.get(value) ?? value) : value;
        const segmentIdsRaw = row['segment_ids_json'];
        let nextSegmentIdsJson = segmentIdsRaw;
        if (typeof segmentIdsRaw === 'string') {
          const parsed = JSON.parse(segmentIdsRaw) as unknown;
          if (Array.isArray(parsed)) {
            nextSegmentIdsJson = JSON.stringify(
              parsed.map((item) => remapOptionalPortfolioId(item)),
            );
          }
        }
        return {
          division_id:
            typeof row['division_id'] === 'string'
              ? remapDivisionId(remap, row['division_id'])
              : row['division_id'],
          segment_id: remapOptionalPortfolioId(row['segment_id']),
          segment_ids_json: nextSegmentIdsJson,
          shot_id: remapOptionalPortfolioId(row['shot_id']),
          result_id: remapOptionalPortfolioId(row['result_id']),
        };
      },
    },
    {
      table: 't_assembly_cut',
      references: { work_id: 't_story' },
      rewrite: (row, remap) => ({
        division_id:
          typeof row['division_id'] === 'string' && row['division_id'].length > 0
            ? remapDivisionId(remap, row['division_id'])
            : row['division_id'],
      }),
    },
    {
      table: 't_assembly_clip',
      references: {
        cut_id: 't_assembly_cut',
        source_take_id: 't_dailies_take',
        asset_id: 't_asset',
        asset_version_id: 't_asset_version',
      },
      rewrite: (row, remap) => {
        const ids = portfolioRemapIds(remap);
        const remapOptionalPortfolioId = (value: unknown): unknown =>
          typeof value === 'string' && value.length > 0 ? (ids.get(value) ?? value) : value;
        return {
          division_id:
            typeof row['division_id'] === 'string' && row['division_id'].length > 0
              ? remapDivisionId(remap, row['division_id'])
              : row['division_id'],
          segment_id: remapOptionalPortfolioId(row['segment_id']),
          shot_id: remapOptionalPortfolioId(row['shot_id']),
        };
      },
    },
  ];
  private invalid(): never {
    throw new HairuiboError(
      PORTFOLIO_ERROR_CODES.PORTFOLIO_PERSISTENCE_INVALID,
      'Portfolio lifecycle payload is invalid.',
    );
  }
  private present(db: Database.Database): boolean {
    return (
      db
        .prepare(
          "SELECT name FROM sqlite_master WHERE type='table' AND name='t_portfolio_production'",
        )
        .get() !== undefined
    );
  }
  contributeClone(
    sourceProjectId: string,
    _sourceRoot: string,
    _targetProjectId: string,
    _targetRoot: string,
    targetDb: Database.Database,
  ): Promise<void> {
    if (this.present(targetDb)) new PortfolioProductionRepository(targetDb).load(sourceProjectId);
    return Promise.resolve();
  }
  remapProjectReferences(
    _sourceProjectId: string,
    _targetProjectId: string,
    db: Database.Database,
    remap?: ProjectLifecycleRemap,
  ): void {
    if (!remap) this.invalid();
    remapOwnedProjectEntities(db, remap, this.remapTables);
  }
  contributeImport(
    sourceProjectId: string,
    targetProjectId: string,
    _root: string,
    db: Database.Database,
    remap?: ProjectLifecycleRemap,
  ): Promise<void> {
    if (this.present(db)) new PortfolioProductionRepository(db).load(sourceProjectId);
    this.remapProjectReferences(sourceProjectId, targetProjectId, db, remap);
    return Promise.resolve();
  }
  validateClone(projectId: string, _root: string, db: Database.Database): Promise<boolean> {
    if (this.present(db)) new PortfolioProductionRepository(db).load(projectId);
    return Promise.resolve(db.prepare('PRAGMA foreign_key_check').all().length === 0);
  }
  validateImport(projectId: string, root: string, db: Database.Database): Promise<boolean> {
    return this.validateClone(projectId, root, db);
  }
}
