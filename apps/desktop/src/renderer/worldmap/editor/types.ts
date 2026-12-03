/**
 * View-model of the WorldMap V2 editor. The editor class owns every engine object; React only ever sees
 * these plain, immutable snapshots and calls the editor's commands.
 */
import type {
  SceneLayer,
  SceneObject,
  SceneObjectKind,
  TerrainIndexBounds,
  WorldMapSavedRevision,
} from '@hairuibo/shared-types';
import type { AtmospherePreset } from '../../world-map-v2/terrain-map-3d';

export type { AtmospherePreset };
export type ViewMode = '2d' | '3d';
export type Shade2D = 'shaded' | 'contour';
export type PanelId = 'terrain' | 'prec' | 'water' | 'road' | 'build' | 'object' | 'expand';
export type DockTab = 'layers' | 'hier' | 'props' | 'assets';

/** Every pointer tool; the active panel decides which of them are offered. */
export type ToolId =
  | 'select'
  | 'pan'
  | 'move'
  | 'region'
  | 'brush'
  | 'prec-pick'
  | 'slope-a'
  | 'draw-river'
  | 'draw-lake'
  | 'draw-road'
  | 'draw-fp'
  | 'draw-rect'
  | 'place-building'
  | 'place'
  | 'draw-area'
  | 'draw-path';

export type BrushKind = 'RAISE' | 'LOWER' | 'FLATTEN' | 'SMOOTH';

export type StatusKind =
  'ready' | 'editing' | 'applying' | 'completed' | 'rejected' | 'invalid' | 'overbudget';

export type SyncState = 'synced' | 'applying' | 'failed';

/** What the entry or the editor knows about the open map. */
export interface MapInfo {
  readonly worldMapId: string;
  readonly documentId: string;
  readonly workId: string;
  name: string;
}

export type LayerKey = 'terrain' | 'water' | 'road' | 'building' | 'veg' | 'obstacle' | 'furn';

export const LAYER_KEYS: readonly LayerKey[] = [
  'terrain',
  'water',
  'road',
  'building',
  'veg',
  'obstacle',
  'furn',
];

export const LAYER_NAME: Readonly<Record<LayerKey, string>> = {
  terrain: '地形',
  water: '水系',
  road: '道路',
  building: '建筑',
  veg: '植被',
  obstacle: '障碍物与围栏',
  furn: '家具',
};

export const LAYER_CATEGORY: Readonly<Record<LayerKey, SceneLayer['category']>> = {
  terrain: 'TERRAIN',
  water: 'WATER',
  road: 'ROADS',
  building: 'BUILDINGS',
  veg: 'VEGETATION',
  obstacle: 'OBSTACLES',
  furn: 'FURNITURE',
};

export const KIND_LAYER: Readonly<Record<SceneObjectKind, LayerKey>> = {
  ROAD: 'road',
  RIVER: 'water',
  LAKE: 'water',
  BUILDING: 'building',
  FLOOR: 'building',
  ROOM: 'building',
  FURNITURE: 'furn',
  TREE: 'veg',
  FENCE: 'obstacle',
  OBSTACLE: 'obstacle',
  MODEL: 'obstacle',
};

export const KIND_NAME: Readonly<Record<SceneObjectKind, string>> = {
  ROAD: '道路',
  RIVER: '河流',
  LAKE: '湖泊',
  BUILDING: '建筑',
  FLOOR: '楼层',
  ROOM: '房间',
  FURNITURE: '家具',
  TREE: '树',
  FENCE: '围栏',
  OBSTACLE: '障碍物',
  MODEL: '导入模型',
};

export interface LayerView {
  readonly key: LayerKey;
  readonly id: string | null;
  readonly name: string;
  readonly visible: boolean;
  readonly locked: boolean;
  readonly count: number;
}

export interface ObjectView {
  readonly id: string;
  readonly name: string;
  readonly kind: SceneObjectKind;
  readonly layer: LayerKey;
  readonly parentId: string | null;
}

export type HierarchyLevel = 'world' | 'building' | 'floor' | 'room' | 'furn';

export interface HierarchyState {
  readonly level: HierarchyLevel;
  readonly buildingId: string | null;
  readonly floorId: string | null;
  readonly roomId: string | null;
  readonly furnitureId: string | null;
}

export interface PrecisionPoint {
  east: number;
  north: number;
  elevation: number;
  radius: number;
}

export interface SlopeLine {
  a: { east: number; north: number } | null;
  b: { east: number; north: number } | null;
  percent: number;
}

export interface DraftView {
  readonly kind: string;
  readonly points: number;
  readonly done: boolean;
  readonly length: number;
  readonly error: string | null;
}

export interface Cursor {
  readonly east: number;
  readonly north: number;
  readonly elevation: number | null;
}

export type ObjectMode = 'place' | 'area' | 'path';

export interface ExpandState {
  dirs: ('n' | 'e' | 's' | 'w')[];
  extent: number;
  strategy: 'natural' | 'flat';
}

export interface DisplayUnit {
  readonly unit: 'METER' | 'KILOMETER' | 'ABSTRACT';
  readonly abstractUnitsPerMeter: number;
}

export interface SelectionView {
  readonly kind: 'object' | 'terrain' | null;
  readonly id: string | null;
}

export interface CoverageView {
  readonly loading: boolean;
  readonly current: boolean;
  readonly displayBudgetLimited: boolean;
  readonly twoRevision: number | null;
  readonly threeRevision: number | null;
  readonly error: string | null;
}

export interface EditorState {
  readonly phase: 'LOADING' | 'READY' | 'FAILED' | 'CLOSED';
  readonly failure: string | null;
  readonly info: MapInfo;
  readonly readOnly: boolean;
  readonly threeAvailable: boolean;
  /** Same document, two derived views. */
  readonly view: ViewMode;
  readonly shade: Shade2D;
  readonly atmosphere: AtmospherePreset;
  readonly showLabels: boolean;
  readonly grid: boolean;
  readonly interval: number;
  readonly verticalExaggeration: number;
  readonly tilt: number;
  readonly dockOpen: boolean;
  readonly dockTab: DockTab;
  readonly panel: PanelId | null;
  readonly tool: ToolId;
  readonly brush: {
    kind: BrushKind;
    radius: number;
    strength: number;
    target: number;
  };
  readonly water: {
    mode: 'layer' | 'carve';
    width: number;
    elevation: number;
    depth: number;
    /** The user typed a lake surface level (otherwise the engine chooses it). */
    elevationUser: boolean;
  };
  readonly road: { mode: 'follow' | 'grade'; width: number; curve: number };
  readonly build: { presetId: string; height: number; floors: number; rotation: number };
  readonly object: { mode: ObjectMode; assetId: string; density: number; follow: boolean };
  readonly movePreview: { id: string; east: number; north: number } | null;
  readonly expand: ExpandState;
  readonly precision: { points: PrecisionPoint[]; selected: number; slope: SlopeLine | null };
  readonly draft: DraftView | null;
  readonly region: { points: number; widthMeters: number; heightMeters: number } | null;
  readonly cursor: Cursor | null;
  readonly status: { kind: StatusKind; text: string };
  readonly sync: SyncState;
  readonly coverage: CoverageView;
  readonly world: {
    bounds: TerrainIndexBounds;
    widthMeters: number;
    heightMeters: number;
    spacing: number;
    cells: { x: number; y: number };
    unit: DisplayUnit;
  };
  readonly revision: number;
  readonly savedRevision: number;
  readonly dirty: boolean;
  readonly saving: boolean;
  readonly saveError: string | null;
  readonly saveConflict: boolean;
  readonly retryPending: boolean;
  readonly recoveryWarning: string | null;
  readonly historicalDraft: boolean;
  readonly busy: boolean;
  readonly undoDepth: number;
  readonly redoDepth: number;
  readonly layers: readonly LayerView[];
  readonly activeLayer: LayerKey | null;
  readonly layersInitialized: boolean;
  readonly objects: readonly ObjectView[];
  readonly selection: SelectionView;
  readonly hierarchy: HierarchyState;
  readonly cutaway: boolean;
  readonly hiddenFloors: readonly string[];
  readonly lastCursor: Cursor | null;
  readonly edgePrompt: boolean;
  readonly generation: { offline: true; live: 'NOT_CONFIGURED' };
}

export interface SelectedObject {
  readonly object: SceneObject;
  readonly layerLocked: boolean;
  readonly layerHidden: boolean;
  readonly world: { east: number; north: number; up: number; rotation: number; scale: number };
  readonly lengthMeters: number | null;
  readonly areaSquareMeters: number | null;
  readonly floorCount: number | null;
  readonly childCount: number;
}

export interface HistoryEntry extends WorldMapSavedRevision {
  readonly label: string;
}

export type CommandResult<T = undefined> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly message: string };

export const ok = <T = undefined>(value?: T): CommandResult<T> => ({
  ok: true,
  value: value as T,
});
export const fail = (message: string): CommandResult<never> => ({ ok: false, message });
