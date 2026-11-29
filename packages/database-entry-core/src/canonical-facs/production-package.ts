import type { CanonicalFACSDataPackage } from './canonical-facs-types';
import type {
  OfficialFACSInventoryItem,
  OfficialFACSSharedCoreMorphContract,
} from './production-dataset';
import { CANONICAL_FACS_MORPH_WEIGHT_CONTRACT } from './canonical-facs-control-contract';
import { deriveOfficialFACSShapeKeyNames } from './official-dataset-validator';

/** Adapt the existing official inventory to the existing database seed contract.
 * No AU definitions live here. Detailed regions and side capabilities stay in
 * unitSource; the legacy database region is only a broad search category.
 */
export function buildProductionCanonicalPackage(
  units: readonly OfficialFACSInventoryItem[],
  eyeContract: OfficialFACSSharedCoreMorphContract,
): CanonicalFACSDataPackage {
  return {
    classification: 'PRODUCTION',
    datasetVersion: 1,
    provenance: {
      standard: 'FACS',
      referenceEdition: '2002',
      internalDatasetVersion: 1,
      verificationStatus: 'VERIFIED',
      verifiedBy: 'Codex / FACS_CANONICAL_DATA_TAKEOVER_AND_SEAL',
      verifiedAt: '2026-10-07',
      sourceNote:
        'CF01 page-cited FACS 2002 inventory; archived Manual and Investigator’s Guide SHA256 rechecked during takeover.',
      conversionNotes: [
        'Only existing ACTION_UNIT entries are seeded; AU definitions are not duplicated.',
        'Database row IDs remain UUIDs; unitSource.canonicalId is the stable AU code.',
        'Definition laterality stays null; unitSource.sideSupport describes supported instance sides.',
        'Observer A–E scores are ordinal; project morph weights are independent continuous 0–1 values.',
      ],
      exclusions: [
        'Action descriptors, combinations, head/eye codes, scoring support, AUX, CUSTOM and knowledge-only entries are not Canonical AU rows.',
      ],
    },
    units: units.map((unit, sortOrder) => ({
      auNumber: unit.officialCode,
      name: unit.officialName,
      description: unit.summary,
      laterality: null,
      facialRegion:
        unit.facialRegion === 'NECK'
          ? 'neck'
          : ['BROW', 'EYE'].includes(unit.facialRegion)
            ? 'upper'
            : ['NOSE', 'CHEEK', 'MULTI_REGION'].includes(unit.facialRegion)
              ? 'midface'
              : 'lower',
      notes: unit.specialIntensityNote ?? null,
      sortOrder,
      unitSource: {
        ...unit,
        sourceId: unit.sourceDocument,
        reference: `FACS 2002 Manual, printed p. ${unit.sourcePage.printedPage}, PDF p. ${unit.sourcePage.pdfPage}`,
        shapeKeyNames: deriveOfficialFACSShapeKeyNames(unit),
        eyeClosureMappings: eyeContract.canonicalMappings.filter(
          (mapping) => mapping.canonicalId === unit.canonicalId,
        ),
        morphWeightContract: CANONICAL_FACS_MORPH_WEIGHT_CONTRACT,
      },
    })),
  };
}
