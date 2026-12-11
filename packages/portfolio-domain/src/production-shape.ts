import {
  exact,
  uuid,
  archiveId,
  opaqueArchiveId,
  text,
  finite,
  order,
  iso,
  provenance,
  invalid,
} from './validation-primitives';
type RowShape = {
  uuids: string[];
  archives?: string[];
  opaqueArchives?: string[];
  text?: string[];
  numbers?: string[];
  orders?: string[];
  ids?: string[];
  stringLists?: string[];
  flags?: string[];
  dates?: string[];
  enums?: Record<string, readonly (string | number)[]>;
  optional?: string[];
  provenance?: boolean;
  nullableNumbers?: string[];
};
const scope = ['projectId', 'workId', 'actOrEpisodeId'];
const segment = [...scope, 'segmentId'];
const shot = [...segment, 'shotId'];
const generation = [...shot, 'generationSegmentId'];
const states = ['ACTIVE', 'ARCHIVED'];
const shapes: Record<string, RowShape> = {
  works: { uuids: ['id', 'projectId'], enums: { kind: ['MOVIE', 'SHORT_DRAMA'] } },
  divisions: {
    uuids: ['id', 'projectId', 'workId', 'parentActId'],
    enums: { kind: ['ACT', 'EPISODE', 'SCENE'] },
    text: ['detachedTitle'],
    dates: ['detachedAt'],
    optional: ['parentActId', 'detachedTitle', 'detachedAt'],
  },
  timelines: {
    uuids: ['id', ...scope],
    numbers: ['totalDurationSeconds'],
    enums: { displayScale: [0.6, 1, 1.6] },
  },
  nodes: {
    uuids: ['id', 'timelineId', ...scope],
    numbers: ['timeSeconds'],
    orders: ['order'],
    text: ['label'],
    enums: { state: states },
  },
  segments: {
    uuids: [
      'id',
      'timelineId',
      ...scope,
      'startNodeId',
      'endNodeId',
      'sourceSceneId',
      'sourceBeatId',
      'adoptedPromptBindingId',
    ],
    numbers: ['durationSeconds'],
    orders: ['order', 'sourceRevision'],
    ids: ['previousSegmentIds', 'linkedAssetIds'],
    archives: [
      'firstFrameAssetId',
      'firstFrameVersionId',
      'lastFrameAssetId',
      'lastFrameVersionId',
    ],
    stringLists: ['plannedCharacters', 'plannedScenes', 'plannedProps'],
    enums: {
      state: states,
      productionMode: ['LINEAR', 'COVERAGE'],
    },
    optional: [
      'sourceSceneId',
      'sourceBeatId',
      'productionMode',
      'adoptedPromptBindingId',
      'previousSegmentIds',
      'linkedAssetIds',
      'firstFrameAssetId',
      'firstFrameVersionId',
      'lastFrameAssetId',
      'lastFrameVersionId',
      'plannedCharacters',
      'plannedScenes',
      'plannedProps',
    ],
  },
  promptBindings: {
    uuids: ['id', ...segment],
    archives: ['promptVariantId', 'promptVersionId'],
    flags: ['stale', 'needsRegeneration'],
    enums: { state: states },
    optional: ['state'],
    provenance: true,
  },
  characterBindings: {
    uuids: ['id', ...segment, 'characterId', 'stateId', 'workCharacterSnapshotId'],
    text: ['role', 'usage', 'relationshipNotes'],
    ids: ['selectedAssetIds', 'costumeAssetIds', 'propAssetIds'],
    enums: { state: states },
    optional: [
      'stateId',
      'workCharacterSnapshotId',
      'state',
      'costumeAssetIds',
      'propAssetIds',
      'relationshipNotes',
    ],
    provenance: true,
  },
  shots: {
    uuids: [
      ...shot,
      'directorRevisionId',
      'adoptedShotPromptBindingId',
      'blockingCameraSetupId',
    ],
    archives: [
      'coreShotId',
      'firstFrameAssetId',
      'firstFrameVersionId',
      'lastFrameAssetId',
      'lastFrameVersionId',
    ],
    orders: ['order'],
    text: ['label', 'notes', 'cameraSlot'],
    numbers: ['lensMm', 'coverageStartOffsetSec', 'coverageDurationSec'],
    ids: ['linkedAssetIds', 'targetCharacterIds'],
    flags: ['manualConfirmed'],
    enums: {
      state: states,
      coverageRole: ['MASTER', 'OTS', 'CU', 'MCU', 'WIDE', 'INSERT', 'REACTION', 'CUSTOM'],
      axisSide: ['LEFT', 'RIGHT', 'NEUTRAL'],
    },
    optional: [
      'coreShotId',
      'directorRevisionId',
      'adoptedShotPromptBindingId',
      'coverageRole',
      'cameraSlot',
      'blockingCameraSetupId',
      'lensMm',
      'axisSide',
      'targetCharacterIds',
      'coverageStartOffsetSec',
      'coverageDurationSec',
      'firstFrameAssetId',
      'firstFrameVersionId',
      'lastFrameAssetId',
      'lastFrameVersionId',
    ],
    provenance: true,
  },
  shotPromptBindings: {
    uuids: ['id', ...shot, 'promptBindingId'],
    text: ['setupSpecHash'],
    optional: ['setupSpecHash'],
    provenance: true,
  },
  generationSegments: {
    uuids: [
      ...generation,
      'promptBindingId',
      'adoptedPackageBindingId',
      'adoptedResultId',
      'generationPlanId',
    ],
    opaqueArchives: ['coreGenerationSegmentId'],
    orders: ['order'],
    numbers: ['durationSeconds', 'capabilityLimitSeconds'],
    text: ['targetModel', 'modelVersion', 'capabilityVersion', 'capabilitySource'],
    ids: ['assetIds'],
    enums: {
      generationMode: ['t2v', 'i2v', 'fl2v', 'r2v', 'v2v', 'rv2v'],
      status: ['PLANNED', 'READY', 'STALE', 'FAILED'],
    },
    optional: ['adoptedPackageBindingId', 'adoptedResultId', 'generationPlanId'],
    provenance: true,
  },
  packageBindings: {
    uuids: ['id', ...generation, 'promptBindingId'],
    archives: ['executionPackageId', 'promptVersionId'],
    text: ['targetModel', 'modelVersion', 'capabilityVersion'],
    dates: ['createdAt'],
    enums: { status: ['PREPARED', 'STALE', 'FAILED'] },
    provenance: true,
  },
  results: {
    uuids: ['resultId', ...generation, 'executionPackageBindingId', 'assetId', 'assetVersionId'],
    archives: ['executionPackageId'],
    nullableNumbers: ['durationSeconds'],
    text: ['failure'],
    dates: ['createdAt'],
    enums: { status: ['SUCCEEDED', 'FAILED', 'MISSING'] },
    optional: ['assetId', 'assetVersionId', 'failure'],
    provenance: true,
  },
};
export const PRODUCTION_COLLECTIONS = Object.keys(shapes);
function inspectStringList(value: unknown, maxItems = 64, maxLen = 128): void {
  if (!Array.isArray(value) || value.length > maxItems) invalid();
  const seen = new Set<string>();
  for (const entry of value) {
    if (typeof entry !== 'string' || !entry.trim() || entry.length > maxLen) invalid();
    if (seen.has(entry)) invalid();
    seen.add(entry);
  }
}
const snapshotFrameKeys = [
  'firstFrameAssetId',
  'firstFrameVersionId',
  'lastFrameAssetId',
  'lastFrameVersionId',
] as const;
function inspectSnapshotFrames(value: Record<string, unknown>): void {
  for (const key of snapshotFrameKeys) if (value[key] !== undefined) uuid(value[key]);
  if (
    (value['firstFrameVersionId'] !== undefined && value['firstFrameAssetId'] === undefined) ||
    (value['lastFrameVersionId'] !== undefined && value['lastFrameAssetId'] === undefined)
  )
    invalid();
}
function inspectSceneSnapshot(value: unknown): void {
  const snap = exact(value, [
    'id',
    'projectId',
    'workId',
    'actOrEpisodeId',
    'timelineId',
    'createdAt',
    'reason',
    'framesCaptured',
    'totalDurationSeconds',
    'nodes',
    'segments',
    'shots',
  ]);
  for (const key of ['id', 'projectId', 'workId', 'actOrEpisodeId', 'timelineId']) uuid(snap[key]);
  iso(snap['createdAt']);
  text(snap['reason'], 300);
  if (snap['framesCaptured'] !== undefined && snap['framesCaptured'] !== true) invalid();
  finite(snap['totalDurationSeconds'], 0);
  const nodes = snap['nodes'];
  if (!Array.isArray(nodes) || nodes.length > 4096) invalid();
  for (const item of nodes) {
    const node = exact(item, ['id', 'order', 'timeSeconds', 'label']);
    uuid(node['id']);
    order(node['order']);
    finite(node['timeSeconds'], 0);
    text(node['label'], 64, true);
  }
  const segments = snap['segments'];
  if (!Array.isArray(segments) || segments.length > 4096) invalid();
  for (const item of segments) {
    const seg = exact(item, [
      'id',
      'order',
      'durationSeconds',
      'adoptedPromptBindingId',
      'linkedAssetIds',
      'plannedCharacters',
      'plannedScenes',
      'plannedProps',
      ...snapshotFrameKeys,
    ]);
    uuid(seg['id']);
    order(seg['order']);
    finite(seg['durationSeconds'], Number.MIN_VALUE);
    inspectSnapshotFrames(seg);
    if (seg['adoptedPromptBindingId'] !== undefined) uuid(seg['adoptedPromptBindingId']);
    if (seg['linkedAssetIds'] !== undefined) {
      const ids = seg['linkedAssetIds'];
      if (!Array.isArray(ids) || ids.length > 4096 || new Set(ids).size !== ids.length) invalid();
      for (const assetId of ids) uuid(assetId);
    }
    for (const listKey of ['plannedCharacters', 'plannedScenes', 'plannedProps'] as const) {
      if (seg[listKey] !== undefined) inspectStringList(seg[listKey]);
    }
  }
  if (snap['shots'] !== undefined) {
    const shots = snap['shots'];
    if (!Array.isArray(shots) || shots.length > 4096) invalid();
    for (const item of shots) {
      const sh = exact(item, [
        'shotId',
        'segmentId',
        'order',
        'state',
        'adoptedShotPromptBindingId',
        'coreShotId',
        ...snapshotFrameKeys,
      ]);
      uuid(sh['shotId']);
      uuid(sh['segmentId']);
      order(sh['order']);
      if (sh['state'] !== 'ACTIVE' && sh['state'] !== 'ARCHIVED') invalid();
      if (sh['coreShotId'] !== undefined) archiveId(sh['coreShotId']);
      if (sh['adoptedShotPromptBindingId'] !== undefined) uuid(sh['adoptedShotPromptBindingId']);
      inspectSnapshotFrames(sh);
    }
  }
}
export function assertProductionShape(value: unknown): void {
  const root = exact(value, [
    'schemaVersion',
    'projectId',
    ...PRODUCTION_COLLECTIONS,
    'sceneSnapshots',
  ]);
  if (root['schemaVersion'] !== 'hairuibo-portfolio-production/1') invalid();
  uuid(root['projectId']);
  for (const [name, shape] of Object.entries(shapes)) {
    const rows = root[name];
    if (!Array.isArray(rows) || rows.length > 16384) invalid();
    for (const item of rows) inspectRow(item, shape);
  }
  if (root['sceneSnapshots'] !== undefined) {
    const snapshots = root['sceneSnapshots'];
    if (!Array.isArray(snapshots) || snapshots.length > 4096) invalid();
    for (const snapshot of snapshots) inspectSceneSnapshot(snapshot);
  }
  const nodes = root['nodes'];
  if (!Array.isArray(nodes)) invalid();
  for (const node of nodes) {
    const row = exact(node, fields(shapes['nodes'] ?? invalid()));
    if (typeof row['label'] !== 'string' || Array.from(row['label']).length > 12) invalid();
  }
}
function fields(shape: RowShape): string[] {
  return [
    ...shape.uuids,
    ...(shape.archives ?? []),
    ...(shape.opaqueArchives ?? []),
    ...(shape.text ?? []),
    ...(shape.numbers ?? []),
    ...(shape.orders ?? []),
    ...(shape.ids ?? []),
    ...(shape.stringLists ?? []),
    ...(shape.flags ?? []),
    ...(shape.dates ?? []),
    ...(shape.nullableNumbers ?? []),
    ...Object.keys(shape.enums ?? {}),
    ...(shape.provenance ? ['provenance'] : []),
  ];
}
function inspectRow(value: unknown, shape: RowShape): void {
  const row = exact(value, fields(shape));
  const present = (key: string): boolean =>
    !(shape.optional?.includes(key) && row[key] === undefined);
  for (const key of shape.uuids) if (present(key)) uuid(row[key]);
  for (const key of shape.archives ?? []) if (present(key)) archiveId(row[key]);
  for (const key of shape.opaqueArchives ?? []) if (present(key)) opaqueArchiveId(row[key]);
  for (const key of shape.text ?? []) if (present(key)) text(row[key], 2000, key === 'notes');
  for (const key of shape.numbers ?? [])
    if (present(key))
      finite(
        row[key],
        key === 'timeSeconds' ||
          key === 'totalDurationSeconds' ||
          key === 'coverageStartOffsetSec'
          ? 0
          : Number.MIN_VALUE,
      );
  for (const key of shape.orders ?? []) if (present(key)) order(row[key]);
  for (const key of shape.dates ?? []) if (present(key)) iso(row[key]);
  for (const key of shape.flags ?? []) if (present(key) && typeof row[key] !== 'boolean') invalid();
  for (const [key, options] of Object.entries(shape.enums ?? {}))
    if (present(key) && !options.some((option) => option === row[key])) invalid();
  for (const key of shape.nullableNumbers ?? [])
    if (row[key] !== null) finite(row[key], Number.MIN_VALUE);
  for (const key of shape.ids ?? []) {
    if (!present(key)) continue;
    const items = row[key];
    if (!Array.isArray(items) || items.length > 4096 || new Set(items).size !== items.length)
      invalid();
    for (const id of items) uuid(id);
  }
  for (const key of shape.stringLists ?? []) {
    if (present(key)) inspectStringList(row[key]);
  }
  if (shape.provenance) provenance(row['provenance']);
  if (
    row['capabilityLimitSeconds'] !== undefined &&
    typeof row['durationSeconds'] === 'number' &&
    typeof row['capabilityLimitSeconds'] === 'number' &&
    row['durationSeconds'] > row['capabilityLimitSeconds']
  )
    invalid();
}
