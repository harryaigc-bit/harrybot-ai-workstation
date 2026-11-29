/**
 * WorldMap V2 production host contracts.
 *
 * The renderer never supplies a path, a storage root or an authority. Main derives the project, its
 * read-only state and the map identity from the open project session and from its own map catalog;
 * the engine's storage protocol (`connect` / `storage` / `paging` / `portability`) is carried over
 * these channels unchanged, with Main issuing every grant.
 */

export const WORLD_MAP_V2_CHANNELS = {
  STATUS: 'hairuibo:wmv2:status',
  CATALOG_LIST: 'hairuibo:wmv2:catalog-list',
  CATALOG_CREATE: 'hairuibo:wmv2:catalog-create',
  CATALOG_SAVED: 'hairuibo:wmv2:catalog-saved',
  TEMPLATE_LIST: 'hairuibo:wmv2:template-list',
  TEMPLATE_INSTANTIATE: 'hairuibo:wmv2:template-instantiate',
  PACKAGE_IMPORT: 'hairuibo:wmv2:package-import',
  CONNECT: 'hairuibo:wmv2:connect',
  DISCONNECT: 'hairuibo:wmv2:disconnect',
  STORAGE: 'hairuibo:wmv2:storage',
  PAGING: 'hairuibo:wmv2:paging',
  ARCHIVE_DRAFTS: 'hairuibo:wmv2:archive-drafts',
  PORTABILITY: 'hairuibo:wmv2:portability',
  DELIVER: 'hairuibo:wmv2:deliver',
  DIRTY_SET: 'hairuibo:wmv2:dirty-set',
  EXIT_DECISION: 'hairuibo:wmv2:exit-decision',
} as const;

/** Main → renderer push events (never invokable). */
export const WORLD_MAP_V2_EVENTS = {
  PORTABILITY_PROGRESS: 'hairuibo:wmv2:portability-progress',
  EXIT_REQUEST: 'hairuibo:wmv2:exit-request',
} as const;

/** Where a map came from (catalog metadata only; the saved document is the truth). */
export type WorldMapV2Origin =
  | 'BLANK'
  | 'GENERATED'
  | 'IMPORTED_HEIGHTMAP'
  | 'IMPORTED_MODEL'
  | 'TEMPLATE'
  | 'PACKAGE'
  | 'SCENE_GENERATION'
  | 'CONFLICT_COPY';

export const WORLD_MAP_V2_ORIGINS: readonly WorldMapV2Origin[] = [
  'BLANK',
  'GENERATED',
  'IMPORTED_HEIGHTMAP',
  'IMPORTED_MODEL',
  'TEMPLATE',
  'PACKAGE',
  'SCENE_GENERATION',
  'CONFLICT_COPY',
];

/** Facts the editor records after every successful Save so the entry page can show a card. */
export interface WorldMapV2SavedMeta {
  /** Edge length of the world in metres. */
  readonly widthMeters: number;
  readonly heightMeters: number;
  readonly objectCount: number;
}

export interface WorldMapV2StatusRequest {
  readonly projectId: string;
}

export interface WorldMapV2StatusView {
  /** False when the V2 storage of this project cannot be used; `reason` is user-readable. */
  readonly available: boolean;
  readonly reason: string | null;
  readonly readOnly: boolean;
  /** Offline deterministic scene generation is the only generator; live generation is not configured. */
  readonly generation: { readonly offline: true; readonly live: 'NOT_CONFIGURED' };
}

export interface WorldMapV2CatalogListRequest {
  readonly projectId: string;
  readonly workId: string;
}

export interface WorldMapV2CatalogMapView {
  readonly worldMapId: string;
  readonly documentId: string;
  readonly workId: string;
  readonly name: string;
  readonly note: string;
  readonly origin: WorldMapV2Origin;
  /** Latest saved revision; maps without a saved revision are not listed. */
  readonly headRevision: number;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly meta: WorldMapV2SavedMeta | null;
  /** PNG bytes of the card thumbnail, or null before the first Save finished it. */
  readonly thumbnail: Uint8Array | null;
}

export interface WorldMapV2CatalogListResponse {
  readonly maps: readonly WorldMapV2CatalogMapView[];
}

export interface WorldMapV2CatalogCreateRequest {
  readonly projectId: string;
  readonly workId: string;
  readonly name: string;
  readonly origin: WorldMapV2Origin;
  readonly note?: string;
}

export interface WorldMapV2CatalogCreateResponse {
  readonly worldMapId: string;
  readonly documentId: string;
}

export interface WorldMapV2CatalogSavedRequest {
  readonly projectId: string;
  readonly worldMapId: string;
  readonly revision: number;
  readonly meta: WorldMapV2SavedMeta;
  readonly thumbnailPng: Uint8Array | null;
}

export interface WorldMapV2TemplateView {
  readonly id: string;
  readonly name: string;
  readonly byteLength: number;
  /** True when the template carries only its newest saved state (history was not included). */
  readonly historyOmitted: boolean;
}

export interface WorldMapV2TemplateListRequest {
  readonly projectId: string;
}

export interface WorldMapV2TemplateListResponse {
  readonly templates: readonly WorldMapV2TemplateView[];
}

export interface WorldMapV2TemplateInstantiateRequest {
  readonly projectId: string;
  readonly workId: string;
  readonly templateId: string;
  readonly name: string;
}

export interface WorldMapV2PackageImportRequest {
  readonly projectId: string;
  readonly workId: string;
  readonly name: string;
  /** The .wmv2 archive bytes the user picked. Main validates it fully before anything is written. */
  readonly bytes: Uint8Array;
}

/** Result of creating a map from a template or a package: the new map and its saved head. */
export interface WorldMapV2ImportedMapResponse {
  readonly worldMapId: string;
  readonly documentId: string;
  readonly revision: number;
  readonly historyCount: number;
}

/** The engine's connect token; Main compares every field with its catalog and the open project. */
export interface WorldMapV2ConnectRequest {
  readonly token: unknown;
}

export interface WorldMapV2DeliverRequest {
  readonly projectId: string;
  /** The id Main returned from the verified publication of the export. */
  readonly artifactId: string;
  /** Names the folder Main creates for the files (the map name); sanitised by Main. */
  readonly label: string;
}

export type WorldMapV2DeliverResponse =
  | { readonly status: 'DELIVERED'; readonly files: readonly string[]; readonly folderName: string }
  | { readonly status: 'CANCELLED' };

export interface WorldMapV2DirtySetRequest {
  readonly dirty: boolean;
}

export type WorldMapV2ExitReason = 'WINDOW_CLOSE' | 'APP_QUIT';

export interface WorldMapV2ExitRequestEvent {
  readonly reason: WorldMapV2ExitReason;
}

export interface WorldMapV2ExitDecisionRequest {
  readonly allow: boolean;
}

/** The renderer-facing API (window.hairuiboAPI.worldMapV2). */
export interface WorldMapV2Api {
  status(request: WorldMapV2StatusRequest): Promise<WorldMapV2StatusView>;
  catalogList(request: WorldMapV2CatalogListRequest): Promise<WorldMapV2CatalogListResponse>;
  catalogCreate(request: WorldMapV2CatalogCreateRequest): Promise<WorldMapV2CatalogCreateResponse>;
  catalogSaved(request: WorldMapV2CatalogSavedRequest): Promise<true>;
  templateList(request: WorldMapV2TemplateListRequest): Promise<WorldMapV2TemplateListResponse>;
  templateInstantiate(
    request: WorldMapV2TemplateInstantiateRequest,
  ): Promise<WorldMapV2ImportedMapResponse>;
  packageImport(request: WorldMapV2PackageImportRequest): Promise<WorldMapV2ImportedMapResponse>;
  /** Engine storage protocol (PagedSaveHost / PagingHost / portability host). */
  connect(token: unknown): Promise<boolean>;
  disconnect(): Promise<true>;
  request(input: unknown): Promise<unknown>;
  paging(input: unknown): Promise<unknown>;
  archiveDrafts(request: WorldMapV2StatusRequest): Promise<{ archiveName: string }>;
  portability(input: unknown): Promise<unknown>;
  deliver(request: WorldMapV2DeliverRequest): Promise<WorldMapV2DeliverResponse>;
  onPortabilityProgress(handler: (value: unknown) => void): () => void;
  setDirty(request: WorldMapV2DirtySetRequest): Promise<true>;
  onExit(handler: (event: WorldMapV2ExitRequestEvent) => void): () => void;
  decideClose(request: WorldMapV2ExitDecisionRequest): Promise<boolean>;
}

export interface WorldMapV2IpcRequestMap {
  'hairuibo:wmv2:status': WorldMapV2StatusRequest;
  'hairuibo:wmv2:catalog-list': WorldMapV2CatalogListRequest;
  'hairuibo:wmv2:catalog-create': WorldMapV2CatalogCreateRequest;
  'hairuibo:wmv2:catalog-saved': WorldMapV2CatalogSavedRequest;
  'hairuibo:wmv2:template-list': WorldMapV2TemplateListRequest;
  'hairuibo:wmv2:template-instantiate': WorldMapV2TemplateInstantiateRequest;
  'hairuibo:wmv2:package-import': WorldMapV2PackageImportRequest;
  'hairuibo:wmv2:connect': WorldMapV2ConnectRequest;
  'hairuibo:wmv2:disconnect': Record<string, never>;
  'hairuibo:wmv2:storage': unknown;
  'hairuibo:wmv2:paging': unknown;
  'hairuibo:wmv2:archive-drafts': WorldMapV2StatusRequest;
  'hairuibo:wmv2:portability': unknown;
  'hairuibo:wmv2:deliver': WorldMapV2DeliverRequest;
  'hairuibo:wmv2:dirty-set': WorldMapV2DirtySetRequest;
  'hairuibo:wmv2:exit-decision': WorldMapV2ExitDecisionRequest;
}

export interface WorldMapV2IpcResponseMap {
  'hairuibo:wmv2:status': WorldMapV2StatusView;
  'hairuibo:wmv2:catalog-list': WorldMapV2CatalogListResponse;
  'hairuibo:wmv2:catalog-create': WorldMapV2CatalogCreateResponse;
  'hairuibo:wmv2:catalog-saved': true;
  'hairuibo:wmv2:template-list': WorldMapV2TemplateListResponse;
  'hairuibo:wmv2:template-instantiate': WorldMapV2ImportedMapResponse;
  'hairuibo:wmv2:package-import': WorldMapV2ImportedMapResponse;
  'hairuibo:wmv2:connect': boolean;
  'hairuibo:wmv2:disconnect': true;
  'hairuibo:wmv2:storage': unknown;
  'hairuibo:wmv2:paging': unknown;
  'hairuibo:wmv2:archive-drafts': { archiveName: string };
  'hairuibo:wmv2:portability': unknown;
  'hairuibo:wmv2:deliver': WorldMapV2DeliverResponse;
  'hairuibo:wmv2:dirty-set': true;
  'hairuibo:wmv2:exit-decision': boolean;
}
