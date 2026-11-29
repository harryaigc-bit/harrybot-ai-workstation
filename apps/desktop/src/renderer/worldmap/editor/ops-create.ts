/**
 * Creating a map: blank terrain, procedurally generated terrain (the engine's seeded value-noise
 * generator), a calibrated heightmap, or a model converted to a height field. Each of them yields a
 * proposal or a blank input; the map becomes a document only when the user opens it, and it enters the
 * work's list only after its first manual Save.
 */
import { generateTerrain, proposeMeshConversion } from '@hairuibo/world-map-core';
import type {
  BlankTerrainInput,
  TerrainIdentity,
  TerrainSnapshot,
  TerrainV2Result,
} from '@hairuibo/shared-types';
import {
  importPngHeightmap,
  parseModelImport,
  type IndependentModelPreview,
} from '../../world-map-v2/model-import';
import { decodePngHeightSamples } from '../../world-map-3d/png-height-decoder';
import type { WorldMapHost } from './host';
import { openBlankWorld, type MapIdentity, type OpenedWorld } from './open';
import type { DisplayUnit } from './types';

export const RESOLUTIONS: readonly { value: number; label: string }[] = [
  { value: 96, label: '96 × 96（草图）' },
  { value: 128, label: '128 × 128（紧凑场景）' },
  { value: 160, label: '160 × 160（街区推荐）' },
  { value: 192, label: '192 × 192（默认）' },
  { value: 256, label: '256 × 256（精细）' },
  { value: 384, label: '384 × 384' },
];

export const MIN_SIZE_METERS = 60;
export const MAX_SIZE_METERS = 40000;

export interface ScalePreset {
  readonly id: 'courtyard' | 'street' | 'town' | 'world';
  readonly label: string;
  readonly sizeMeters: number;
  readonly resolution: number;
  readonly desc: string;
}

export const SCALE_PRESETS: readonly ScalePreset[] = [
  {
    id: 'courtyard',
    label: '院落 / 建筑群',
    sizeMeters: 160,
    resolution: 128,
    desc: '四合院、老宅、门楼与室内空间（160m）',
  },
  {
    id: 'street',
    label: '老街 / 村落',
    sizeMeters: 320,
    resolution: 160,
    desc: '完整街道、商铺、巷弄与庭院（320m · 推荐）',
  },
  {
    id: 'town',
    label: '城镇 / 河谷',
    sizeMeters: 1200,
    resolution: 192,
    desc: '多地点连片街区、河道与山坡（1.2km）',
  },
  {
    id: 'world',
    label: '宏观世界',
    sizeMeters: 4000,
    resolution: 192,
    desc: '大尺度地貌与跨区域路线（4km）',
  },
];

export interface BlankSpec {
  /** Edge length of the square map, metres. */
  readonly sizeMeters: number;
  /** Number of lattice points per edge (cells = points − 1). */
  readonly resolution: number;
  readonly baseElevation: number;
}

export function blankTerrainInput(identity: MapIdentity, spec: BlankSpec): BlankTerrainInput {
  const cells = spec.resolution - 1;
  const spacing = spec.sizeMeters / cells;
  return {
    schemaVersion: '2.0.0',
    identity: identityOf(identity),
    regionId: crypto.randomUUID(),
    coordinates: {
      frame: 'EAST_NORTH_UP',
      unit: 'METER',
      originEast: 0,
      originNorth: 0,
      spacingEast: spacing,
      spacingNorth: spacing,
    },
    bounds: { minX: 0, minY: 0, maxX: cells, maxY: cells },
    baseElevation: spec.baseElevation,
  };
}

function identityOf(identity: MapIdentity): TerrainIdentity {
  return {
    projectId: identity.projectId,
    worldMapId: identity.worldMapId,
    documentId: identity.documentId,
  };
}

/** Why a spec cannot be created, or null. */
export function validateBlankSpec(spec: BlankSpec): string | null {
  if (
    !Number.isFinite(spec.sizeMeters) ||
    spec.sizeMeters < MIN_SIZE_METERS ||
    spec.sizeMeters > MAX_SIZE_METERS
  )
    return `地图尺寸需要在 ${MIN_SIZE_METERS} 到 ${MAX_SIZE_METERS} 米之间`;
  if (!Number.isFinite(spec.baseElevation) || Math.abs(spec.baseElevation) > 100000)
    return '基准高程需要是数字';
  if (!Number.isSafeInteger(spec.resolution) || spec.resolution < 8) return '分辨率无效';
  return null;
}

export interface GeneratedSpec extends BlankSpec {
  readonly relief: number;
  readonly mountainDensity: number;
  readonly seed: number;
}

/** The engine generator takes a seed, an amplitude and a wavelength; the two design sliders map onto them. */
export function generatedProposal(
  identity: MapIdentity,
  spec: GeneratedSpec,
): TerrainV2Result<TerrainSnapshot> {
  const input = blankTerrainInput(identity, spec);
  return generateTerrain(input, {
    seed: `wm-${spec.seed}`,
    amplitude: spec.relief * 3,
    wavelength: spec.sizeMeters / (2.5 + spec.mountainDensity / 20),
    baseElevation: spec.baseElevation,
  });
}

export interface HeightmapInfo {
  readonly width: number;
  readonly height: number;
  readonly bitDepth: 8 | 16;
}

/** Reads only the header facts of an unsigned gray8 / gray16 PNG; anything else is refused with the reason. */
export async function inspectHeightmap(file: File): Promise<HeightmapInfo> {
  if (file.size > 4 * 1024 * 1024) throw new Error('PNG 文件超过 4 MB 上限');
  const decoded = await decodePngHeightSamples(await file.arrayBuffer());
  return { width: decoded.width, height: decoded.height, bitDepth: decoded.bitDepth };
}

export interface HeightmapSpec {
  readonly sizeMeters: number;
  readonly minElevation: number;
  readonly maxElevation: number;
  readonly info: HeightmapInfo;
}

export async function heightmapProposal(
  identity: MapIdentity,
  file: File,
  spec: HeightmapSpec,
): Promise<TerrainV2Result<TerrainSnapshot>> {
  const cellsX = spec.info.width - 1,
    cellsY = spec.info.height - 1;
  const spacing = spec.sizeMeters / Math.max(cellsX, cellsY);
  const terrain: BlankTerrainInput = {
    ...blankTerrainInput(identity, {
      sizeMeters: spec.sizeMeters,
      resolution: Math.max(spec.info.width, spec.info.height),
      baseElevation: 0,
    }),
    coordinates: {
      frame: 'EAST_NORTH_UP',
      unit: 'METER',
      originEast: 0,
      originNorth: 0,
      spacingEast: spacing,
      spacingNorth: spacing,
    },
    bounds: { minX: 0, minY: 0, maxX: cellsX, maxY: cellsY },
  };
  const maxRaw = spec.info.bitDepth === 16 ? 65535 : 255;
  return importPngHeightmap(new Uint8Array(await file.arrayBuffer()), {
    terrain,
    sourceUnit: 'METER',
    axis: 'EAST_SOUTH',
    elevationOffset: spec.minElevation,
    elevationScale: (spec.maxElevation - spec.minElevation) / maxRaw,
    noData: null,
  });
}

export interface ModelConversionSpec extends BlankSpec {
  readonly axis: 'Y_UP' | 'Z_UP';
  readonly sourceUnit: 'METER' | 'CENTIMETER' | 'FOOT';
  readonly intersection: 'HIGHEST' | 'LOWEST' | 'REJECT_MULTIPLE';
}

export interface ModelConversion {
  readonly snapshot: TerrainSnapshot;
  readonly warnings: readonly string[];
  readonly facts: readonly string[];
}

/** Converts a self-contained model to a height field (a proposal; the model itself is not kept as terrain). */
export async function modelToTerrain(
  identity: MapIdentity,
  file: File,
  spec: ModelConversionSpec,
): Promise<ModelConversion> {
  const format = file.name.split('.').at(-1)?.toUpperCase();
  if (format !== 'GLB' && format !== 'GLTF' && format !== 'OBJ')
    throw new Error('不支持的模型格式：请选择 GLB、glTF 或 OBJ');
  if (file.size > 8 * 1024 * 1024) throw new Error('模型文件超过 8 MB 上限');
  let preview: IndependentModelPreview | null = null;
  try {
    preview = await parseModelImport({
      format,
      bytes: new Uint8Array(await file.arrayBuffer()),
      assetVersionId: crypto.randomUUID(),
    });
    const proposal = proposeMeshConversion(preview.triangles(), {
      terrain: blankTerrainInput(identity, spec),
      sourceUnit: spec.sourceUnit,
      axis: spec.axis,
      intersection: spec.intersection,
      transform: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
    });
    if (!proposal.ok) throw new Error(proposal.error.message);
    const d = proposal.value.diagnostics;
    const facts = [
      `覆盖率 ${(d.coverage * 100).toFixed(0)}%`,
      d.holes ? `${d.holes} 个孔洞` : '没有孔洞',
      d.multipleIntersections ? `${d.multipleIntersections} 处多重相交` : '没有多重相交',
      d.verticalFaces ? `${d.verticalFaces} 个垂直面` : '没有垂直面',
      '已重采样为高度场：细节会有精度损失',
    ];
    if (d.overhangOrCavePotential)
      facts.push('可能存在悬挑或洞穴：高度场无法表示，下方空间会被填实');
    return { snapshot: proposal.value.snapshot, warnings: d.warnings, facts };
  } finally {
    preview?.dispose();
  }
}

/** Opens a new paged world for a catalogued identity, optionally seeding it from a terrain proposal. */
export async function createWorld(
  host: WorldMapHost,
  input: BlankTerrainInput,
  options: { unit: DisplayUnit; proposal?: TerrainSnapshot },
): Promise<OpenedWorld> {
  const opened = await openBlankWorld(host, input, options.unit);
  if (options.proposal) {
    const scene = opened.session.scene();
    const result = await opened.session.restore(opened.session.token(), {
      ...options.proposal,
      ...(scene ? { scene } : {}),
    });
    if (!result.ok) {
      opened.session.dispose();
      throw new Error(result.error.message);
    }
  }
  return opened;
}
