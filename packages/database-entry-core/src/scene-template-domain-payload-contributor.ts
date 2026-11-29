/**
 * Scene Template Domain Payload Contributor (M08-A25)
 *
 * Provides canonical payload for SCENE_TEMPLATE entries.
 * Includes architecture, spatial structure, base environment, visual traits,
 * spatial anchors, and blocking presets with all child collections.
 *
 * Canonical payload is deterministic: collections sorted by sortOrder + stable ID.
 */

import type { DatabaseEntry } from '@hairuibo/shared-types';
import type { DomainPayload, DomainPayloadContributor } from './domain-payload-contributor';
import type { GlobalSceneTemplateRepository } from './global-scene-template-repository';
import type { TemplateSpatialAnchorRepository } from './template-spatial-anchor-repository';
import type { TemplateBlockingPresetRepository } from './template-blocking-preset-repository';
import type { TemplateParticipantSlotRepository } from './template-participant-slot-repository';
import type { TemplateActorMarkRepository } from './template-actor-mark-repository';
import type { TemplateMovementPathRepository } from './template-movement-path-repository';
import type { TemplateActionAxisRepository } from './template-action-axis-repository';
import type { TemplateCameraSetupRepository } from './template-camera-setup-repository';
import type { TemplateInteractionPointRepository } from './template-interaction-point-repository';
import type { TemplateImpactPointRepository } from './template-impact-point-repository';

export class SceneTemplateDomainPayloadContributor implements DomainPayloadContributor {
  readonly key = 'SCENE_TEMPLATE';
  private readonly sceneTemplateRepo: GlobalSceneTemplateRepository;
  private readonly anchorRepo: TemplateSpatialAnchorRepository;
  private readonly blockingPresetRepo: TemplateBlockingPresetRepository;
  private readonly participantSlotRepo: TemplateParticipantSlotRepository;
  private readonly actorMarkRepo: TemplateActorMarkRepository;
  private readonly movementPathRepo: TemplateMovementPathRepository;
  private readonly actionAxisRepo: TemplateActionAxisRepository;
  private readonly cameraSetupRepo: TemplateCameraSetupRepository;
  private readonly interactionPointRepo: TemplateInteractionPointRepository;
  private readonly impactPointRepo: TemplateImpactPointRepository;

  constructor(
    sceneTemplateRepo: GlobalSceneTemplateRepository,
    anchorRepo: TemplateSpatialAnchorRepository,
    blockingPresetRepo: TemplateBlockingPresetRepository,
    participantSlotRepo: TemplateParticipantSlotRepository,
    actorMarkRepo: TemplateActorMarkRepository,
    movementPathRepo: TemplateMovementPathRepository,
    actionAxisRepo: TemplateActionAxisRepository,
    cameraSetupRepo: TemplateCameraSetupRepository,
    interactionPointRepo: TemplateInteractionPointRepository,
    impactPointRepo: TemplateImpactPointRepository,
  ) {
    this.sceneTemplateRepo = sceneTemplateRepo;
    this.anchorRepo = anchorRepo;
    this.blockingPresetRepo = blockingPresetRepo;
    this.participantSlotRepo = participantSlotRepo;
    this.actorMarkRepo = actorMarkRepo;
    this.movementPathRepo = movementPathRepo;
    this.actionAxisRepo = actionAxisRepo;
    this.cameraSetupRepo = cameraSetupRepo;
    this.interactionPointRepo = interactionPointRepo;
    this.impactPointRepo = impactPointRepo;
  }

  supports(entry: DatabaseEntry): boolean {
    return entry.entryType === 'SCENE_TEMPLATE';
  }

  getCanonicalPayload(entry: DatabaseEntry): DomainPayload | null {
    const template = this.sceneTemplateRepo.findByEntryId(entry.id);
    if (!template) {
      return null;
    }

    const anchors = this.anchorRepo
      .findByTemplateId(template.id)
      .sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));
    const blockingPresets = this.blockingPresetRepo
      .findByTemplateId(template.id)
      .sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));

    const blockingWithChildren = blockingPresets.map((preset) => {
      const slots = this.participantSlotRepo
        .findByPresetId(preset.id)
        .sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));
      const actorMarks = this.actorMarkRepo
        .findByPresetId(preset.id)
        .sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));
      const movementPaths = this.movementPathRepo
        .findByPresetId(preset.id)
        .sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));
      const actionAxes = this.actionAxisRepo
        .findByPresetId(preset.id)
        .sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));
      const cameraSetups = this.cameraSetupRepo
        .findByPresetId(preset.id)
        .sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));
      const interactionPoints = this.interactionPointRepo
        .findByPresetId(preset.id)
        .sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));
      const impactPoints = this.impactPointRepo
        .findByPresetId(preset.id)
        .sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));
      return {
        preset,
        slots,
        actorMarks,
        movementPaths,
        actionAxes,
        cameraSetups,
        interactionPoints,
        impactPoints,
      };
    });

    return {
      key: 'sceneTemplatePayload',
      payload: {
        template,
        architecture: template.architecture,
        spatialStructureJson: template.spatialStructureJson,
        baseEnvironmentJson: template.baseEnvironmentJson,
        visualTraitsJson: template.visualTraitsJson,
        anchors,
        blockingPresets: blockingWithChildren,
      },
    };
  }
}
