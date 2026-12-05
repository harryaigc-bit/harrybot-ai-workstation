import type Database from 'better-sqlite3';
import { AssetReferenceService, AssetRepository } from '@hairuibo/asset-core';
import { normalizeWorkName, WorkEntryService, type WorkEntry } from '@hairuibo/portfolio-production';
import type { CreativeReplyPatches } from '@hairuibo/shared-types';
import { StoryService, WritingNoteService } from '@hairuibo/story-engine';
import type { ReferenceLibrary } from '../reference-library/reference-library';

type AssetPlan = NonNullable<CreativeReplyPatches['assetPlanPatches']>;
const PLAN_NOTE_PREFIX = '视觉资产设计：';

function fieldLines(values: ReadonlyArray<readonly [string, string]>): string {
  return values.filter(([, value]) => value.trim()).map(([label, value]) => label + '：' + value).join('\n');
}

function rows(service: WorkEntryService, projectId: string, workId: string, libraryKey: 'SCENE' | 'PROP'): WorkEntry[] {
  const result: WorkEntry[] = [];
  for (let offset = 0;; offset += 100) {
    const page = service.list({ projectId, workId, libraryKey, limit: 100, offset });
    result.push(...page.entries);
    if (result.length >= page.total || !page.entries.length) return result;
  }
}

function plannedImage(assets: AssetRepository, projectId: string, item: {
  name: string; status: string; existingAssetId?: string | null;
}) {
  const asset = item.existingAssetId ? assets.findByIdAndProject(item.existingAssetId, projectId) : null;
  if (item.existingAssetId && (!asset || asset.type !== 'IMAGE' || !asset.currentVersionId ||
      asset.lifecycleState !== 'ACTIVE' || !['HEALTHY', 'UNKNOWN'].includes(asset.healthState)))
    throw new Error('《' + item.name + '》的复用素材不是当前项目可用的图片。请选实际图片，或将设计卡标为待补图。');
  if (item.status === 'reuse' && !asset)
    throw new Error('《' + item.name + '》缺少可复用的图片。请选实际图片，或将设计卡标为待补图。');
  return asset;
}

export function validateExchangeAssetImages(db: Database.Database, projectId: string, plan: AssetPlan): void {
  const assets = new AssetRepository(db);
  for (const item of [...(plan.scenes ?? []), ...(plan.props ?? [])]) plannedImage(assets, projectId, item);
}

export function applyExchangeAssetPlan(
  db: Database.Database,
  projectId: string,
  storyId: string,
  plan: AssetPlan,
  resolveScene: (ref: string) => string,
  library?: ReferenceLibrary | null,
  preserveExistingSceneLinks = false,
): void {
  const service = new WorkEntryService(db);
  const assets = new AssetRepository(db);
  const references = new AssetReferenceService(db);
  const stories = new StoryService(db);
  const notes = new WritingNoteService(db);
  const plans = [
    ...(plan.scenes ?? []).map((item) => ({ kind: 'SCENE' as const, item })),
    ...(plan.props ?? []).map((item) => ({ kind: 'PROP' as const, item })),
  ];
  const catalog = new Map<'SCENE' | 'PROP', WorkEntry[]>();
  const keys = new Set<string>();
  const names = new Set<string>();
  for (const planRow of plans) {
    const { kind, item } = planRow;
    const normalized = normalizeWorkName(item.name);
    const key = kind + ':' + item.assetKey;
    if (keys.has(key) || names.has(kind + ':' + normalized))
      throw new Error('同一作品的场景或道具设计卡名称或标识重复。');
    keys.add(key);
    names.add(kind + ':' + normalized);
    const existing = catalog.get(kind) ?? rows(service, projectId, storyId, kind);
    catalog.set(kind, existing);
    const byKey = existing.find((entry) => entry.fields['geminiAssetKey'] === item.assetKey);
    const byName = existing.filter((entry) => normalizeWorkName(entry.name) === normalized);
    if ((!byKey && byName.length > 1) || (byKey && byName.some((entry) => entry.id !== byKey.id)))
      throw new Error('当前作品中有同名资产设计卡，请先确认对应条目。');
    const prior = byKey ?? byName[0];
    if (prior?.fields['geminiAssetKey'] && prior.fields['geminiAssetKey'] !== item.assetKey)
      throw new Error('当前作品的同名素材关联了不同设计标识。');
    const sceneIds = [...new Set(item.boundSceneRefs.map(resolveScene))];
    const incomingIds = new Set(sceneIds);
    const priorNoteTitle = PLAN_NOTE_PREFIX + prior?.id;
    const priorNotes = prior ? notes.list(projectId, storyId)
      .filter((note) => note.title === priorNoteTitle && note.origin === 'IMPORTED') : [];
    const priorIds = priorNotes.flatMap((note) => note.anchorId ? [note.anchorId] : []);
    if (preserveExistingSceneLinks && prior?.fields['boundSceneRefs']) {
      let saved: unknown;
      try {
        saved = JSON.parse(prior.fields['boundSceneRefs']);
      } catch {
        throw new Error('素材设计卡的原有场次绑定无法验证。');
      }
      if (!Array.isArray(saved) || saved.some((id) => typeof id !== 'string'))
        throw new Error('素材设计卡的原有场次绑定无法验证。');
      priorIds.push(...saved as string[]);
    }
    const scopedSceneIds = preserveExistingSceneLinks ? [...new Set([...priorIds, ...sceneIds])] : sceneIds;
    const existingRefs = prior ? references.list(projectId, undefined, 'WORK_ENTRY', prior.id).references : [];
    const asset = plannedImage(assets, projectId, item);

    let details: Record<string, string>;
    let descriptions: ReadonlyArray<readonly [string, string]>;
    if (planRow.kind === 'SCENE') {
      const scene = planRow.item;
      const layout = scene.spatialDesign;
      const landmarks = typeof layout.landmarkProps === 'string' ? layout.landmarkProps : layout.landmarkProps.join('、');
      const source = scene.sceneDbId == null ? null : library?.get('scenes', scene.sceneDbId);
      details = {
        doorWindowOrientation: layout.doorWindowOrientation,
        keyLightPosition: layout.keyLightPosition,
        landmarkProps: landmarks,
        colorAndMaterial: layout.colorAndMaterial,
        ...(scene.sceneDbId != null ? { sceneDbId: String(scene.sceneDbId) } : {}),
        ...(source ? { referenceTitle: source.title } : {}),
      };
      descriptions = [
        ['门窗朝向', layout.doorWindowOrientation], ['主光位置', layout.keyLightPosition],
        ['地标与陈设', landmarks], ['颜色与材质', layout.colorAndMaterial],
        ...(scene.sceneDbId == null ? [] : [['参考库场景', source?.title ?? String(scene.sceneDbId)] as const]),
      ];
    } else {
      const prop = planRow.item;
      details = {
        holderCharacterName: prop.holderCharacterName,
        styleAndEra: prop.styleAndEra,
        material: prop.material,
        scaleProportion: prop.scaleProportion,
        physicalState: prop.physicalState,
      };
      descriptions = [
        ['持有人', prop.holderCharacterName], ['风格与年代', prop.styleAndEra],
        ['材质', prop.material], ['比例与尺寸', prop.scaleProportion], ['物理状态', prop.physicalState],
      ];
    }
    const body = fieldLines(descriptions);
    if (preserveExistingSceneLinks && prior && priorIds.some((id) => !incomingIds.has(id))) {
      const priorAssetId = prior.fields['existingAssetId'] ?? '';
      const nextAssetId = asset?.id ?? '';
      const assetAttachmentAllowed =
        priorAssetId === nextAssetId || (!priorAssetId && Boolean(nextAssetId));
      const statusAllowed =
        (prior.fields['planStatus'] ?? '') === item.status ||
        item.status === 'reuse' ||
        item.status === 'supplement_image';
      const designChanged =
        prior.name !== item.name ||
        !assetAttachmentAllowed ||
        !statusAllowed ||
        Object.entries(details).some(([field, value]) =>
          field !== 'referenceTitle' && (prior.fields[field] ?? '') !== value);
      if (designChanged) throw new Error('该设计卡也用于范围外的场次。续写只可沿用原设计或新建另一张卡。');
    }
    const scopedRefs = JSON.stringify(scopedSceneIds);
    const fields = {
      ...prior?.fields,
      ...details,
      geminiAssetKey: item.assetKey,
      planStatus: item.status,
      boundSceneRefs: scopedRefs.length <= 4000 ? scopedRefs : '',
      linkedSceneCount: String(scopedSceneIds.length),
      existingAssetId: asset?.id ?? '',
      promptDescription: body.length <= 4000 ? body : (prior?.fields['promptDescription'] ?? ''),
    };
    const data = {
      name: item.name,
      categoryPath: prior?.categoryPath ?? [],
      tags: prior?.tags ?? [],
      description: prior?.description ?? (body.length <= 2000 ? body : null),
      fields,
    };
    const stored = prior ? service.update(projectId, prior.id, data) : service.create(projectId, storyId, kind, data);
    if (asset && !existingRefs.some((ref) => ref.assetId === asset.id)) {
      references.attach(projectId, asset.id, 'DATABASE', 'WORK_ENTRY', stored.id,
        existingRefs.some((ref) => ref.role === 'COVER') ? 'REFERENCE' : 'COVER',
        { source: 'gemini-exchange', boundSceneIds: scopedSceneIds, designStatus: item.status });
    }
    const noteTitle = PLAN_NOTE_PREFIX + stored.id;
    if (!preserveExistingSceneLinks)
      for (const note of priorNotes)
        if (note.anchorId && !incomingIds.has(note.anchorId)) notes.delete(projectId, note.id);
    for (const sceneId of sceneIds) {
      const note = priorNotes.find((existingNote) => existingNote.anchorId === sceneId);
      const description = [item.name, body].filter(Boolean).join('\n');
      if (note) notes.update(projectId, note.id, { body: description });
      else notes.create(projectId, storyId, {
        kind: 'NOTE', title: noteTitle, body: description, origin: 'IMPORTED', anchor: { sceneId },
      });
      if (asset && !stories.listSceneAssets(projectId, sceneId, references).references.some((ref) => ref.assetId === asset.id)) {
        stories.bindAssetToScene(projectId, sceneId, asset.id, kind === 'SCENE' ? 'SCENE_REFERENCE' : 'OTHER',
          references, { source: 'gemini-exchange', workEntryId: stored.id });
      }
    }
  }
}
