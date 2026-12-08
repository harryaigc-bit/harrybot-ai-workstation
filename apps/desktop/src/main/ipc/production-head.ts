import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  CF01_CANONICAL_FACS_CONTROL_DATASET,
  deriveOfficialFACSShapeKeyNames,
} from '@hairuibo/database-entry-core';
import { CF01_PRODUCTION_SHA256, FACS_PROCEDURAL_ACTIONS } from '@hairuibo/ipc-contracts';
import type { AssetReadModelResponse, FacsCorrectiveRule } from '@hairuibo/ipc-contracts';
import { readModelFiles } from './model-asset-reader';
export async function readProductionHead(root: string): Promise<AssetReadModelResponse> {
  const response = await readModelFiles('CF01_FACS_ART_HEAD_Production.glb', root);
  if (response.status !== 'loaded') return response;
  if (
    createHash('sha256').update(new Uint8Array(response.bytes)).digest('hex') !==
    CF01_PRODUCTION_SHA256
  ) {
    return { status: 'invalid-model' };
  }
  try {
    const ruleBytes = await readFile(join(root, 'correctives.json'));
    if (
      createHash('sha256').update(ruleBytes).digest('hex') !==
      'b6b7ea9075139c6cb71235d32ff770da9590ef44a449cf97643fd7526f5233c5'
    ) {
      return { status: 'invalid-model' };
    }
    const rules = JSON.parse(ruleBytes.toString('utf8')) as { mappings: FacsCorrectiveRule[] };
    const dataset = CF01_CANONICAL_FACS_CONTROL_DATASET;
    return {
      ...response,
      facsRuntime: {
        assetSha256: CF01_PRODUCTION_SHA256,
        proceduralAus: FACS_PROCEDURAL_ACTIONS.map((action) => ({
          id: action.code,
          name: action.name,
          description: action.summary,
          facialRegion: action.region,
          sideSupport: action.code === 'AU36' ? 'UNILATERAL_ONLY' : 'UNILATERAL_OR_BILATERAL',
          driver: 'PROCEDURAL' as const,
          shapeKeyNames: [],
          eyeClosureMappings: [],
        })),
        aus: dataset.officialInventory.actionUnits.map((au) => ({
          id: au.canonicalId,
          name: au.officialName,
          description: au.summary,
          facialRegion: au.facialRegion,
          sideSupport: au.sideSupport,
          shapeKeyNames: deriveOfficialFACSShapeKeyNames(au),
          eyeClosureMappings: dataset.sharedCoreMorphContract.canonicalMappings.filter(
            (mapping) => mapping.canonicalId === au.canonicalId,
          ),
        })),
        physicalEyeMorphs: dataset.sharedCoreMorphContract.physicalMorphs,
        correctives: rules.mappings,
      },
    };
  } catch {
    return { status: 'invalid-model' };
  }
}
