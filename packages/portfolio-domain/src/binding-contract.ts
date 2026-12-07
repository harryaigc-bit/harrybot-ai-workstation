import type { PromptConfiguration, PromptWorkspaceState } from '@hairuibo/prompt-domain';
import type {
  CoverageAxisSide,
  CoverageSetupRole,
  PortfolioBindingProvenance,
  PortfolioSegmentScope,
  PortfolioShotScope,
  PortfolioGenerationScope,
} from './production-contract';

export interface SegmentPromptBinding extends PortfolioSegmentScope {
  id: string;
  /** Existing Core descriptor.variantId, never a newly generated Portfolio variant identity. */
  promptVariantId: string;
  promptVersionId: string;
  provenance: PortfolioBindingProvenance;
  stale: boolean;
  needsRegeneration: boolean;
  state?: 'ACTIVE' | 'ARCHIVED';
}
export interface SegmentCharacterBinding extends PortfolioSegmentScope {
  id: string;
  characterId: string;
  role: string;
  usage: string;
  selectedAssetIds: string[];
  provenance: PortfolioBindingProvenance;
  stateId?: string;
  workCharacterSnapshotId?: string;
  state?: 'ACTIVE' | 'ARCHIVED';
  costumeAssetIds?: string[];
  propAssetIds?: string[];
  relationshipNotes?: string;
}
/** This is a work Shot instance, not a camera database template or an editable Core result. */
export interface SegmentShotBinding extends PortfolioSegmentScope {
  shotId: string;
  order: number;
  label: string;
  notes: string;
  linkedAssetIds: string[];
  manualConfirmed: boolean;
  state: 'ACTIVE' | 'ARCHIVED';
  provenance: PortfolioBindingProvenance;
  coreShotId?: string;
  directorRevisionId?: string;
  adoptedShotPromptBindingId?: string;
  coverageRole?: CoverageSetupRole;
  cameraSlot?: string;
  blockingCameraSetupId?: string;
  lensMm?: number;
  axisSide?: CoverageAxisSide;
  targetCharacterIds?: string[];
  coverageStartOffsetSec?: number;
  coverageDurationSec?: number;
}
export interface ShotPromptBinding extends PortfolioShotScope {
  id: string;
  promptBindingId: string;
  setupSpecHash?: string;
  provenance: PortfolioBindingProvenance;
}

export function coverageSetupSpecKey(shot: Partial<SegmentShotBinding>): string {
  return JSON.stringify({
    coverageRole: shot.coverageRole ?? null,
    cameraSlot: shot.cameraSlot ?? null,
    blockingCameraSetupId: shot.blockingCameraSetupId ?? null,
    lensMm: shot.lensMm ?? null,
    axisSide: shot.axisSide ?? null,
    targetCharacterIds: [...(shot.targetCharacterIds ?? [])].sort(),
    coverageStartOffsetSec: shot.coverageStartOffsetSec ?? null,
    coverageDurationSec: shot.coverageDurationSec ?? null,
  });
}
export interface GenerationSegmentBinding extends PortfolioShotScope {
  generationPlanId?: string;
  generationSegmentId: string;
  coreGenerationSegmentId: string;
  order: number;
  durationSeconds: number;
  targetModel: PromptConfiguration['targetModel'];
  modelVersion: string;
  generationMode: PromptConfiguration['generationMode'];
  promptBindingId: string;
  assetIds: string[];
  capabilityVersion: string;
  /** Attested target capability value, checked by Main against the actual public profile. */
  capabilityLimitSeconds: number;
  capabilitySource: PromptWorkspaceState['executionPackages'][number]['capabilitySource'];
  status: 'PLANNED' | 'READY' | 'STALE' | 'FAILED';
  provenance: PortfolioBindingProvenance;
  adoptedPackageBindingId?: string;
  adoptedResultId?: string;
}
export interface ExecutionPackageBinding extends PortfolioGenerationScope {
  id: string;
  executionPackageId: string;
  promptBindingId: string;
  promptVersionId: string;
  targetModel: PromptConfiguration['targetModel'];
  modelVersion: string;
  capabilityVersion: string;
  createdAt: string;
  status: 'PREPARED' | 'STALE' | 'FAILED';
  provenance: PortfolioBindingProvenance;
}
export interface VideoResultBinding extends PortfolioGenerationScope {
  resultId: string;
  executionPackageBindingId: string;
  executionPackageId: string;
  status: 'SUCCEEDED' | 'FAILED' | 'MISSING';
  durationSeconds: number | null;
  createdAt: string;
  provenance: PortfolioBindingProvenance;
  assetId?: string;
  assetVersionId?: string;
  failure?: string;
}
