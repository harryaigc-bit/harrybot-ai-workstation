import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { AssetService, AssetVersionRepository } from '@hairuibo/asset-core';
import { ProjectRepository } from '@hairuibo/project-core';
import { PromptWorkspaceRepository } from '@hairuibo/prompt-workspace';
import {
  readPromptFacts,
  resolvePromptAssets,
  attachPromptAssets,
  readPromptMedia,
  generateWorkspaceDirector,
  compileWorkspaceModel,
  loadDirectorCore,
  activateWorkspacePromptVersion,
} from '@hairuibo/prompt-engine';
import {
  PortfolioProductionService,
  PortfolioPromptBindingService,
  PortfolioDirectorService,
  PortfolioGenerationService,
  PortfolioExecutionService,
} from '@hairuibo/portfolio-production';
import { createPublicNeutralFixture } from '../../prompt-engine/tests/support/neutral-planning.mjs';

// Actual native owners and public Core with explicitly authored deterministic planning transport.
// Physically valid test image; not production vendor-generation evidence.
export const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR7sAAAAASUVORK5CYII=',
  'base64',
);
export async function prepareNativeImageSource(fixture) {
  mkdirSync(join(fixture.root, 'assets'), { recursive: true });
  const mediaPath = join(fixture.root, 'assets/first.png');
  writeFileSync(mediaPath, png);
  const assets = new AssetService(fixture.db),
    hash = createHash('sha256').update(png).digest('hex');
  const imported = assets.import(
    fixture.projectId,
    '',
    '真实测试首帧',
    'image/png',
    png.length,
    hash,
    'image',
    'assets/first.png',
  );
  assets.replace(
    fixture.projectId,
    imported.assetId,
    'assets/first.png',
    hash,
    png.length,
    'image/png',
  );
  const asset = assets.get(fixture.projectId, imported.assetId),
    versions = new AssetVersionRepository(fixture.db);
  const facts = await readPromptFacts(
    fixture.projectId,
    { characters: [], assets: [asset.assetId] },
    {
      project: (id) => new ProjectRepository(fixture.db).findById(id),
      asset: (projectId, id) => {
        const actual = assets.get(projectId, id);
        return { asset: actual, version: versions.findById(actual.currentVersionId) };
      },
    },
  );
  const bridge = await resolvePromptAssets(facts, [
    {
      owner: 'asset',
      id: asset.assetId,
      type: 'image',
      role: { role: 'character-reference', purpose: '作为图生视频首帧' },
    },
  ]);
  const { director: neutral, transport } = await createPublicNeutralFixture(
    'i2v',
    fixture.projectId,
  );
  const context = await attachPromptAssets(
    neutral.context,
    bridge,
    [{ materialId: asset.assetId, slot: 'inputImage' }],
    () => readPromptMedia(fixture.projectId, asset, fixture.root),
  );
  const director = await generateWorkspaceDirector(context, transport);
  const core = await loadDirectorCore(),
    platform = core.createDefaultTargetPlatform();
  const profile = {
    ...platform.capabilities.get('minimax_h3'),
    capabilityVersion: 'm11-native-i2v-test/1',
    maxSingleClipDurationSeconds: 15,
    supportedGenerationModes: ['i2v'],
    // Explicit isolated test contract, NOT a production/vendor capability declaration.
    referenceImage: { supported: true, maxCount: 1 },
  };
  profile.modelSpecific = { ...profile.modelSpecific, generationModesVerified: true };
  const target = { profile, source: 'test_override' };
  const compiled = await compileWorkspaceModel({
    director,
    selection: context.configuration,
    createdAt: new Date().toISOString(),
    adapterOptions: { targetCapabilityOverride: target },
  });
  await new PromptWorkspaceRepository(fixture.db).save(
    fixture.projectId,
    {
      ...fixture.draft(),
      configuration: context.configuration,
      context,
      director,
      history: compiled.history,
      executionPackages: [],
      selection: { characters: [], assets: [asset.assetId] },
    },
    0,
  );
  const production = new PortfolioProductionService(fixture.db);
  let saved = production.createWork(fixture.projectId, 0, 'MOVIE', '真实首帧原生测试');
  saved = production.createDivision(
    fixture.projectId,
    saved.revision,
    saved.state.works[0].id,
    '第一幕',
  );
  saved = production.createSegment(
    fixture.projectId,
    saved.revision,
    saved.state.divisions[0].id,
    600,
  );
  saved = await new PortfolioDirectorService(fixture.db).importAccepted(
    fixture.projectId,
    saved.revision,
    saved.state.segments[0].id,
  );
  const shot = saved.state.shots[0];
  saved = await new PortfolioPromptBindingService(fixture.db).bind(
    fixture.projectId,
    saved.revision,
    shot.segmentId,
    compiled.version.id,
  );
  saved = await new PortfolioGenerationService(fixture.db).create(
    fixture.projectId,
    saved.revision,
    shot.segmentId,
    shot.shotId,
    saved.state.promptBindings[0].id,
    target,
  );
  const execution = new PortfolioExecutionService(fixture.db);
  for (const generation of saved.state.generationSegments) {
    try {
      saved = await execution.create(
        fixture.projectId,
        saved.revision,
        shot.segmentId,
        shot.shotId,
        generation.generationSegmentId,
      );
    } catch (error) {
      const canonical = await new PromptWorkspaceRepository(fixture.db).load(fixture.projectId);
      const plan = (
        await new PortfolioGenerationService(fixture.db).plans(fixture.projectId, shot.shotId)
      )[0];
      const history = await activateWorkspacePromptVersion(
        canonical.state.history,
        compiled.version.id,
      );
      // Diagnostic through the public root only; never write a replacement package.
      core.createGenerationExecutionPackage({
        id: asset.assetId,
        projectId: fixture.projectId,
        handoff: plan.handoff,
        segmentId: generation.coreGenerationSegmentId,
        targetModel: 'minimax_h3',
        capabilityProfile: profile,
        capabilitySource: 'test_override',
        modelDefinition: platform.models.get('minimax_h3'),
        promptHistory: history.core,
        promptVersionId: compiled.version.id,
        generatedAt: new Date().toISOString(),
        assetContext: context.assetContext,
      });
      throw error;
    }
    saved = await execution.adopt(
      fixture.projectId,
      saved.revision,
      shot.segmentId,
      shot.shotId,
      generation.generationSegmentId,
      saved.state.packageBindings.at(-1).id,
    );
  }
  return {
    asset,
    assets,
    mediaPath,
    selection: {
      projectId: fixture.projectId,
      workId: shot.workId,
      actOrEpisodeId: shot.actOrEpisodeId,
      mode: 'DIVISION',
    },
  };
}
