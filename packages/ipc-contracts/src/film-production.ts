export const FILM_PRODUCTION_CHANNELS = {
  DP_LOCK_GET: 'hairuibo:film:dp-lock-get',
  DP_LOCK_UPSERT: 'hairuibo:film:dp-lock-upsert',
  DP_LOCK_COPY: 'hairuibo:film:dp-lock-copy',
  DP_LOCK_SYNC_FROM_SCENE: 'hairuibo:film:dp-lock-sync-from-scene',
  DAILIES_LIST: 'hairuibo:film:dailies-list',
  DAILIES_CREATE: 'hairuibo:film:dailies-create',
  DAILIES_SET_CIRCLE: 'hairuibo:film:dailies-set-circle',
  DAILIES_UPDATE_REVIEW: 'hairuibo:film:dailies-update-review',
  DAILIES_ARCHIVE: 'hairuibo:film:dailies-archive',
  DAILIES_MIGRATE_LEGACY: 'hairuibo:film:dailies-migrate-legacy',
  NLE_EXPORT_PREVIEW: 'hairuibo:film:nle-export-preview',
  NLE_EXPORT_RUN: 'hairuibo:film:nle-export-run',
  ASSEMBLY_CUT_LIST: 'hairuibo:film:assembly-cut-list',
  ASSEMBLY_CUT_GET: 'hairuibo:film:assembly-cut-get',
  ASSEMBLY_CUT_CREATE: 'hairuibo:film:assembly-cut-create',
  ASSEMBLY_CUT_INIT_FROM_DAILIES: 'hairuibo:film:assembly-cut-init-from-dailies',
  ASSEMBLY_CUT_UPDATE: 'hairuibo:film:assembly-cut-update',
  ASSEMBLY_CUT_REPLACE_CLIPS: 'hairuibo:film:assembly-cut-replace-clips',
  ASSEMBLY_CUT_ARCHIVE: 'hairuibo:film:assembly-cut-archive',
  LUT_LIST: 'hairuibo:film:lut-list',
  LUT_IMPORT_CUSTOM: 'hairuibo:film:lut-import-custom',
  FFMPEG_STATUS: 'hairuibo:film:ffmpeg-status',
  ASSEMBLY_CUT_RENDER: 'hairuibo:film:assembly-cut-render',
  ASSEMBLY_CUT_CANCEL_RENDER: 'hairuibo:film:assembly-cut-cancel-render',
  AUDIO_FIRST_SYNTHESIZE: 'hairuibo:film:audio-first-synthesize',
  AUDIO_SCENE_INSPECT: 'hairuibo:film:audio-scene-inspect',
  AUDIO_RESYNTHESIZE_LINE: 'hairuibo:film:audio-resynthesize-line',
  AUDIO_REPLACE_LINE_ASSET: 'hairuibo:film:audio-replace-line-asset',
  FFMPEG_INSTALL: 'hairuibo:film:ffmpeg-install',
  SCENE_COMPOSE_VIDEO: 'hairuibo:film:scene-compose-video',
  CONCAT_SCENES_PREVIEW: 'hairuibo:film:concat-scenes-preview',
  CONCAT_SCENES_EXPORT: 'hairuibo:film:concat-scenes-export',
} as const;

export const FILM_PRODUCTION_EVENTS = {
  RENDER_PROGRESS: 'hairuibo:film:render-progress',
} as const;

export const FILM_PRODUCTION_WRITE_CHANNELS: readonly string[] = [
  FILM_PRODUCTION_CHANNELS.DP_LOCK_UPSERT,
  FILM_PRODUCTION_CHANNELS.DP_LOCK_COPY,
  FILM_PRODUCTION_CHANNELS.DP_LOCK_SYNC_FROM_SCENE,
  FILM_PRODUCTION_CHANNELS.DAILIES_CREATE,
  FILM_PRODUCTION_CHANNELS.DAILIES_SET_CIRCLE,
  FILM_PRODUCTION_CHANNELS.DAILIES_UPDATE_REVIEW,
  FILM_PRODUCTION_CHANNELS.DAILIES_ARCHIVE,
  FILM_PRODUCTION_CHANNELS.DAILIES_MIGRATE_LEGACY,
  FILM_PRODUCTION_CHANNELS.ASSEMBLY_CUT_CREATE,
  FILM_PRODUCTION_CHANNELS.ASSEMBLY_CUT_INIT_FROM_DAILIES,
  FILM_PRODUCTION_CHANNELS.ASSEMBLY_CUT_UPDATE,
  FILM_PRODUCTION_CHANNELS.ASSEMBLY_CUT_REPLACE_CLIPS,
  FILM_PRODUCTION_CHANNELS.ASSEMBLY_CUT_ARCHIVE,
  FILM_PRODUCTION_CHANNELS.LUT_IMPORT_CUSTOM,
  FILM_PRODUCTION_CHANNELS.AUDIO_FIRST_SYNTHESIZE,
  FILM_PRODUCTION_CHANNELS.AUDIO_RESYNTHESIZE_LINE,
  FILM_PRODUCTION_CHANNELS.AUDIO_REPLACE_LINE_ASSET,
  FILM_PRODUCTION_CHANNELS.FFMPEG_INSTALL,
  FILM_PRODUCTION_CHANNELS.SCENE_COMPOSE_VIDEO,
  FILM_PRODUCTION_CHANNELS.CONCAT_SCENES_EXPORT,
];

export type SceneDpLockDofStyle = 'SHALLOW' | 'MEDIUM' | 'DEEP';
export type SceneDpLockAspectRatio = '21:9' | '2.39:1' | '1.85:1' | '16:9' | '9:16';

export interface SceneDpLockDto {
  readonly id: string;
  readonly projectId: string;
  readonly sceneId: string;
  readonly enabled: boolean;
  readonly keyLightDirection: string | null;
  readonly contrastRatio: string | null;
  readonly colorTempKelvin: number | null;
  readonly lutPresetId: string | null;
  readonly colorPaletteNotes: string | null;
  readonly defaultFocalMm: number | null;
  readonly dofStyle: SceneDpLockDofStyle | null;
  readonly aspectRatio: SceneDpLockAspectRatio;
  readonly blockingPresetId: string | null;
  readonly axisRuleNote: string | null;
  readonly spatialAnchorAssetIds: readonly string[];
  readonly createdAt: string;
  readonly updatedAt: string;
}

export type DailiesTakeScope = 'SETUP' | 'SEGMENT' | 'RANGE' | 'SCENE';
export type DailiesTakeSourceKind = 'GENERATED' | 'IMPORTED' | 'COMPOSED';
export type DailiesIssueMarkerSeverity = 'NOTE' | 'ARTIFACT' | 'BLOCKER';
export type DailiesIssueMarkerCategory =
  | 'HAND'
  | 'FACE'
  | 'PHYSICS'
  | 'CONTINUITY'
  | 'AUDIO'
  | 'OTHER';

export interface DailiesIssueMarkerDto {
  readonly id: string;
  readonly timeMs: number;
  readonly endMs?: number;
  readonly severity: DailiesIssueMarkerSeverity;
  readonly category: DailiesIssueMarkerCategory;
  readonly note: string;
}

export interface DailiesTakeDto {
  readonly id: string;
  readonly projectId: string;
  readonly workId: string;
  readonly divisionId: string;
  readonly segmentId: string | null;
  readonly segmentIds: readonly string[];
  readonly shotId: string | null;
  readonly scope: DailiesTakeScope;
  readonly resultId: string | null;
  readonly assetId: string;
  readonly assetVersionId: string | null;
  readonly takeNumber: number;
  readonly label: string;
  readonly sourceKind: DailiesTakeSourceKind;
  readonly modelId: string | null;
  readonly mimeType: string;
  readonly durationMs: number | null;
  readonly fps: number | null;
  readonly width: number | null;
  readonly height: number | null;
  readonly hasAudio: boolean | null;
  readonly isCircleTake: boolean;
  readonly rating: number;
  readonly slateNote: string;
  readonly issueMarkers: readonly DailiesIssueMarkerDto[];
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly archivedAt: string | null;
}

export interface GetSceneDpLockRequest {
  readonly projectId: string;
  readonly sceneId: string;
}

export interface GetSceneDpLockResponse {
  readonly dpLock: SceneDpLockDto | null;
}

export interface UpsertSceneDpLockRequest {
  readonly projectId: string;
  readonly sceneId: string;
  readonly enabled?: boolean;
  readonly keyLightDirection?: string | null;
  readonly contrastRatio?: string | null;
  readonly colorTempKelvin?: number | null;
  readonly lutPresetId?: string | null;
  readonly colorPaletteNotes?: string | null;
  readonly defaultFocalMm?: number | null;
  readonly dofStyle?: SceneDpLockDofStyle | null;
  readonly aspectRatio?: SceneDpLockAspectRatio | null;
  readonly blockingPresetId?: string | null;
  readonly axisRuleNote?: string | null;
  readonly spatialAnchorAssetIds?: readonly string[];
}

export interface CopySceneDpLockRequest {
  readonly projectId: string;
  readonly fromSceneId: string;
  readonly toSceneId: string;
  readonly includeSpatialAnchors?: boolean;
}

export interface SyncSceneDpLockFromSceneRequest {
  readonly projectId: string;
  readonly sceneId: string;
}

export interface SceneDpLockMutationResponse {
  readonly dpLock: SceneDpLockDto;
}

export interface ListDailiesTakesRequest {
  readonly projectId: string;
  readonly workId?: string;
  readonly divisionId?: string;
  readonly segmentId?: string;
  readonly shotId?: string | null;
  readonly includeArchived?: boolean;
}

export interface ListDailiesTakesResponse {
  readonly takes: readonly DailiesTakeDto[];
}

export interface CreateDailiesTakeRequest {
  readonly projectId: string;
  readonly workId: string;
  readonly divisionId: string;
  readonly segmentId?: string | null;
  readonly segmentIds?: readonly string[];
  readonly shotId?: string | null;
  readonly scope: DailiesTakeScope;
  readonly resultId?: string | null;
  readonly assetId: string;
  readonly assetVersionId?: string | null;
  readonly takeNumber?: number;
  readonly label: string;
  readonly sourceKind: DailiesTakeSourceKind;
  readonly modelId?: string | null;
  readonly mimeType?: string;
  readonly durationMs?: number | null;
  readonly fps?: number | null;
  readonly width?: number | null;
  readonly height?: number | null;
  readonly hasAudio?: boolean | null;
  readonly isCircleTake?: boolean;
  readonly autoCircleIfFirst?: boolean;
  readonly rating?: number;
  readonly slateNote?: string;
  readonly issueMarkers?: readonly DailiesIssueMarkerDto[];
}

export interface SetCircleTakeRequest {
  readonly projectId: string;
  readonly takeId: string;
}

export interface UpdateDailiesReviewRequest {
  readonly projectId: string;
  readonly takeId: string;
  readonly rating?: number;
  readonly slateNote?: string;
  readonly issueMarkers?: readonly DailiesIssueMarkerDto[];
  readonly label?: string;
}

export interface ArchiveDailiesTakeRequest {
  readonly projectId: string;
  readonly takeId: string;
}

export interface DailiesTakeMutationResponse {
  readonly take: DailiesTakeDto;
}

export interface LegacyVideoClipDto {
  readonly id?: string;
  readonly scope: 'SEGMENT' | 'RANGE' | 'SCENE';
  readonly segmentIds: readonly string[];
  readonly shotId?: string | null;
  readonly label: string;
  readonly assetId: string;
  readonly assetVersionId?: string;
  readonly mimeType: string;
  readonly source: 'IMPORTED' | 'GENERATED' | 'COMPOSED';
  readonly isCircleTake?: boolean;
  readonly createdAt: string;
}

export interface MigrateLegacyDailiesRequest {
  readonly projectId: string;
  readonly workId: string;
  readonly divisionId: string;
  readonly clips: readonly LegacyVideoClipDto[];
}

export interface MigrateLegacyDailiesResponse {
  readonly importedCount: number;
  readonly skippedInvalidAssets: number;
  readonly takes: readonly DailiesTakeDto[];
}

export type NleExportFormat = 'FCPXML' | 'OTIO';
export type NleMediaTransferMode = 'copy' | 'hardlink' | 'reference';
export type NleExportScope = 'WORK' | 'SCENE';
export type NleExportFrameRate = 24 | 23.976 | 25 | 30;

export interface NleExportPreviewRequest {
  readonly projectId: string;
  readonly workId: string;
  readonly scope?: NleExportScope;
  readonly divisionId?: string;
  readonly fps?: NleExportFrameRate;
  readonly aspectRatio?: SceneDpLockAspectRatio;
  readonly includeAllCoverageSetups?: boolean;
  readonly includeAlternateTakes?: boolean;
  readonly fallbackToLatestTake?: boolean;
}

export interface NleExportPreviewResponse {
  readonly workTitle: string;
  readonly sequenceName: string;
  readonly fps: NleExportFrameRate;
  readonly aspectRatio: SceneDpLockAspectRatio;
  readonly width: number;
  readonly height: number;
  readonly sceneCount: number;
  readonly segmentCount: number;
  readonly primaryClipCount: number;
  readonly overlayClipCount: number;
  readonly missingSegmentCount: number;
  readonly totalMarkerCount: number;
  readonly estimatedDurationMs: number;
  readonly missingMediaCount: number;
  readonly warnings: readonly string[];
}

export interface NleExportRunRequest extends NleExportPreviewRequest {
  readonly formats: readonly NleExportFormat[];
  readonly mediaTransferMode: NleMediaTransferMode;
  readonly openFolderAfterExport?: boolean;
}

export interface NleExportRunResponse {
  readonly cancelled: boolean;
  readonly outputDirName?: string;
  readonly fcpxmlFileName?: string | null;
  readonly otioFileName?: string | null;
  readonly manifestFileName?: string;
  readonly primaryClipCount: number;
  readonly overlayClipCount: number;
  readonly copiedCount: number;
  readonly hardlinkedCount: number;
  readonly fallbackCopiedCount: number;
  readonly referencedCount: number;
  readonly missingMediaCount: number;
  readonly warnings: readonly string[];
}

export type AssemblyTrackIdDto = 'V1' | 'V2' | 'A1' | 'A2';
export type AssemblyTransitionKindDto = 'cut' | 'fade' | 'black';

export interface AssemblyDiPresetDto {
  readonly lutPresetId?: string | null;
  readonly customLutPath?: string | null;
  readonly lutIntensity?: number;
  readonly exposure?: number;
  readonly contrast?: number;
  readonly saturation?: number;
  readonly targetLufs?: number;
  readonly letterboxTo16x9?: boolean;
  readonly filmGrain?: number;
  readonly muteSourceVideoAudio?: boolean;
  readonly sourceVideoVolumeRatio?: number;
  readonly bgmDucking?: boolean;
  readonly bgmDuckingDb?: number;
}

export interface AssemblyCutDto {
  readonly id: string;
  readonly projectId: string;
  readonly workId: string;
  readonly divisionId: string | null;
  readonly name: string;
  readonly fps: NleExportFrameRate;
  readonly aspectRatio: SceneDpLockAspectRatio;
  readonly width: number;
  readonly height: number;
  readonly diPreset: AssemblyDiPresetDto;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly archivedAt: string | null;
}

export interface AssemblyClipDto {
  readonly id: string;
  readonly projectId: string;
  readonly cutId: string;
  readonly trackId: AssemblyTrackIdDto;
  readonly clipOrder: number;
  readonly sourceTakeId: string | null;
  readonly assetId: string;
  readonly assetVersionId: string | null;
  readonly divisionId: string | null;
  readonly segmentId: string | null;
  readonly shotId: string | null;
  readonly label: string;
  readonly timelineStartMs: number;
  readonly sourceInMs: number;
  readonly sourceOutMs: number;
  readonly audioInMs: number | null;
  readonly audioOutMs: number | null;
  readonly audioUnlinked: boolean;
  readonly muted: boolean;
  readonly volumeDb: number;
  readonly fadeInMs: number;
  readonly fadeOutMs: number;
  readonly transitionIn: AssemblyTransitionKindDto;
  readonly transitionMs: number;
  readonly hasAudio: boolean;
  readonly metadata: Readonly<Record<string, unknown>>;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface AssemblyCutWithClipsDto {
  readonly cut: AssemblyCutDto;
  readonly clips: readonly AssemblyClipDto[];
}

export interface ListAssemblyCutsRequest {
  readonly projectId: string;
  readonly workId: string;
  readonly includeArchived?: boolean;
}

export interface ListAssemblyCutsResponse {
  readonly cuts: readonly AssemblyCutDto[];
}

export interface GetAssemblyCutRequest {
  readonly projectId: string;
  readonly cutId: string;
}

export interface GetAssemblyCutResponse {
  readonly cut: AssemblyCutDto | null;
  readonly clips: readonly AssemblyClipDto[];
}

export interface CreateAssemblyCutRequest {
  readonly projectId: string;
  readonly workId: string;
  readonly divisionId?: string | null;
  readonly name: string;
  readonly fps?: NleExportFrameRate;
  readonly aspectRatio?: SceneDpLockAspectRatio;
  readonly highRes2K?: boolean;
  readonly diPreset?: AssemblyDiPresetDto;
}

export interface CreateAssemblyCutResponse {
  readonly cut: AssemblyCutDto;
}

export interface InitAssemblyCutFromDailiesRequest {
  readonly projectId: string;
  readonly cutId: string;
  readonly divisionId?: string | null;
  readonly fallbackToLatest?: boolean;
}

export interface UpdateAssemblyCutRequest {
  readonly projectId: string;
  readonly cutId: string;
  readonly name?: string;
  readonly fps?: NleExportFrameRate;
  readonly aspectRatio?: SceneDpLockAspectRatio;
  readonly diPreset?: AssemblyDiPresetDto;
}

export interface ReplaceAssemblyClipInputDto {
  readonly id?: string;
  readonly trackId: AssemblyTrackIdDto;
  readonly clipOrder?: number;
  readonly sourceTakeId?: string | null;
  readonly assetId: string;
  readonly assetVersionId?: string | null;
  readonly divisionId?: string | null;
  readonly segmentId?: string | null;
  readonly shotId?: string | null;
  readonly label?: string;
  readonly timelineStartMs: number;
  readonly sourceInMs: number;
  readonly sourceOutMs: number;
  readonly audioInMs?: number | null;
  readonly audioOutMs?: number | null;
  readonly audioUnlinked?: boolean;
  readonly muted?: boolean;
  readonly volumeDb?: number;
  readonly fadeInMs?: number;
  readonly fadeOutMs?: number;
  readonly transitionIn?: AssemblyTransitionKindDto;
  readonly transitionMs?: number;
  readonly hasAudio?: boolean;
  readonly metadata?: Readonly<Record<string, unknown>>;
}

export interface ReplaceAssemblyClipsRequest {
  readonly projectId: string;
  readonly cutId: string;
  readonly clips: readonly ReplaceAssemblyClipInputDto[];
}

export interface ArchiveAssemblyCutRequest {
  readonly projectId: string;
  readonly cutId: string;
}

export interface ArchiveAssemblyCutResponse {
  readonly cut: AssemblyCutDto;
}

export interface BuiltinLutDto {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly isBuiltin: boolean;
}

export interface ListLutsRequest {
  readonly projectId: string;
}

export interface ListLutsResponse {
  readonly luts: readonly BuiltinLutDto[];
}

export interface ImportCustomLutRequest {
  readonly projectId: string;
}

export interface ImportCustomLutResponse {
  readonly cancelled: boolean;
  readonly lut?: BuiltinLutDto;
}

export interface GetFfmpegStatusRequest {
  readonly projectId: string;
  readonly customPath?: string | null;
}

export interface FfmpegRuntimeStatusDto {
  readonly found: boolean;
  readonly source: 'custom' | 'env' | 'bundled' | 'path' | 'missing';
}

export interface RenderAssemblyCutRequest {
  readonly projectId: string;
  readonly cutId: string;
  readonly renderKey?: string;
  readonly customFfmpegPath?: string | null;
  readonly openFolderAfterRender?: boolean;
}

export interface RenderAssemblyCutResponse {
  readonly cancelled: boolean;
  readonly fileName?: string;
  readonly durationMs: number;
  readonly width: number;
  readonly height: number;
  readonly activeAudioStreamCount: number;
}

export interface CancelAssemblyRenderRequest {
  readonly projectId: string;
  readonly renderKey: string;
}

export interface CancelAssemblyRenderResponse {
  readonly cancelled: boolean;
}

export interface AudioFirstSynthesizeIpcRequest {
  readonly projectId: string;
  readonly workId: string;
  readonly divisionId: string;
  readonly cutId?: string;
  readonly pauseMs?: number;
  readonly speechRate?: 'slow' | 'medium' | 'fast';
  readonly syncBeatDurations?: boolean;
}

export interface AudioFirstSynthesizeIpcResponse {
  readonly cutId: string;
  readonly lineCount: number;
  readonly totalDialogueDurationMs: number;
  readonly clips: readonly {
    readonly lineIndex: number;
    readonly speakerName: string;
    readonly assetId: string;
    readonly durationMs: number;
    readonly timelineStartMs: number;
  }[];
  readonly updatedSegmentCount: number;
  readonly shortfallBeats: readonly {
    readonly segmentId: string;
    readonly order: number;
    readonly currentSeconds: number;
    readonly neededSeconds: number;
  }[];
}

export interface InspectSceneDialogueRequest {
  readonly projectId: string;
  readonly workId: string;
  readonly divisionId: string;
}

export interface SceneDialogueLineStatusDto {
  readonly lineIndex: number;
  readonly blockId: string;
  readonly speakerName: string;
  readonly text: string;
  readonly emotionInstruction: string | null;
  readonly characterId: string | null;
  readonly hasLockedVoice: boolean;
  readonly voiceProvider: string | null;
  readonly speakerLabel: string | null;
  readonly clipId: string | null;
  readonly assetId: string | null;
  readonly durationMs: number | null;
  readonly timelineStartMs: number | null;
}

export interface InspectSceneDialogueResponse {
  readonly sceneId: string;
  readonly cutId: string | null;
  readonly lineCount: number;
  readonly totalDurationMs: number;
  readonly recommendedShotCount: number;
  readonly lines: readonly SceneDialogueLineStatusDto[];
}

export interface ResynthesizeDialogueLineIpcRequest {
  readonly projectId: string;
  readonly workId: string;
  readonly divisionId: string;
  readonly cutId: string;
  readonly clipId: string;
  readonly text?: string;
  readonly emotionInstruction?: string | null;
  readonly speedRatio?: number;
  readonly pitchShiftSemitones?: number;
  readonly pauseMs?: number;
}

export interface ResynthesizeDialogueLineIpcResponse {
  readonly cutId: string;
  readonly clipId: string;
  readonly assetId: string;
  readonly durationMs: number;
  readonly totalDialogueDurationMs: number;
  readonly provider: string;
  readonly speakerLabel: string;
}

export interface ReplaceDialogueLineAssetIpcRequest {
  readonly projectId: string;
  readonly workId: string;
  readonly divisionId: string;
  readonly cutId: string;
  readonly clipId: string;
  readonly audioAssetId: string;
  readonly pauseMs?: number;
}

export interface ReplaceDialogueLineAssetIpcResponse {
  readonly cutId: string;
  readonly clipId: string;
  readonly assetId: string;
  readonly durationMs: number;
  readonly totalDialogueDurationMs: number;
}

export interface InstallFfmpegRequest {
  readonly projectId: string;
  readonly downloadUrl?: string;
}

export interface InstallFfmpegResponse {
  readonly found: boolean;
  readonly path: string | null;
  readonly source: 'custom' | 'bundled' | 'env' | 'path' | 'missing';
  readonly installedNow: boolean;
  readonly message: string;
}

export interface ConcatScenesPreviewRequest {
  readonly projectId: string;
  readonly workId: string;
}

export interface ConcatSceneEntryStatusDto {
  readonly sceneId: string;
  readonly title: string;
  readonly orderIndex: number;
  readonly ready: boolean;
  readonly assetId: string | null;
  readonly assetVersionId: string | null;
  readonly durationMs: number | null;
}

export interface ConcatScenesPreviewResponse {
  readonly workId: string;
  readonly totalScenes: number;
  readonly readyScenes: number;
  readonly missingSceneIds: readonly string[];
  readonly totalDurationMs: number;
  readonly scenes: readonly ConcatSceneEntryStatusDto[];
}

export interface ConcatScenesExportRequest {
  readonly projectId: string;
  readonly workId: string;
  readonly title?: string;
  readonly sceneIds?: readonly string[];
  readonly openFolderAfterExport?: boolean;
}

export interface ConcatScenesExportResponse {
  readonly assetId: string;
  readonly storagePath: string;
  readonly durationMs: number;
  readonly sceneCount: number;
}

export interface ComposeSceneVideoIpcRequest {
  readonly projectId: string;
  readonly workId: string;
  readonly divisionId: string;
  readonly renderKey?: string;
  readonly name?: string;
  readonly transition: AssemblyTransitionKindDto;
  readonly quality: 'source' | '1080p';
  readonly clips: readonly {
    readonly assetId: string;
    readonly assetVersionId?: string | null;
    readonly label: string;
    readonly durationMs?: number;
  }[];
  readonly diPreset?: AssemblyDiPresetDto;
}

export interface ComposeSceneVideoIpcResponse {
  readonly cutId: string;
  readonly assetId: string;
  readonly assetVersionId: string | null;
  readonly takeId: string;
  readonly durationMs: number;
  readonly width: number;
  readonly height: number;
}

export interface FilmRenderProgressEvent {
  readonly renderKey: string;
  readonly pct: number;
  readonly outTimeMs: number;
  readonly totalDurationMs: number;
  readonly speed: string | null;
  readonly phase: 'preparing' | 'rendering' | 'done' | 'cancelled' | 'error';
  readonly message: string;
}

export interface FilmProductionIpcRequestMap {
  'hairuibo:film:dp-lock-get': GetSceneDpLockRequest;
  'hairuibo:film:dp-lock-upsert': UpsertSceneDpLockRequest;
  'hairuibo:film:dp-lock-copy': CopySceneDpLockRequest;
  'hairuibo:film:dp-lock-sync-from-scene': SyncSceneDpLockFromSceneRequest;
  'hairuibo:film:dailies-list': ListDailiesTakesRequest;
  'hairuibo:film:dailies-create': CreateDailiesTakeRequest;
  'hairuibo:film:dailies-set-circle': SetCircleTakeRequest;
  'hairuibo:film:dailies-update-review': UpdateDailiesReviewRequest;
  'hairuibo:film:dailies-archive': ArchiveDailiesTakeRequest;
  'hairuibo:film:dailies-migrate-legacy': MigrateLegacyDailiesRequest;
  'hairuibo:film:nle-export-preview': NleExportPreviewRequest;
  'hairuibo:film:nle-export-run': NleExportRunRequest;
  'hairuibo:film:assembly-cut-list': ListAssemblyCutsRequest;
  'hairuibo:film:assembly-cut-get': GetAssemblyCutRequest;
  'hairuibo:film:assembly-cut-create': CreateAssemblyCutRequest;
  'hairuibo:film:assembly-cut-init-from-dailies': InitAssemblyCutFromDailiesRequest;
  'hairuibo:film:assembly-cut-update': UpdateAssemblyCutRequest;
  'hairuibo:film:assembly-cut-replace-clips': ReplaceAssemblyClipsRequest;
  'hairuibo:film:assembly-cut-archive': ArchiveAssemblyCutRequest;
  'hairuibo:film:lut-list': ListLutsRequest;
  'hairuibo:film:lut-import-custom': ImportCustomLutRequest;
  'hairuibo:film:ffmpeg-status': GetFfmpegStatusRequest;
  'hairuibo:film:assembly-cut-render': RenderAssemblyCutRequest;
  'hairuibo:film:assembly-cut-cancel-render': CancelAssemblyRenderRequest;
  'hairuibo:film:audio-first-synthesize': AudioFirstSynthesizeIpcRequest;
  'hairuibo:film:audio-scene-inspect': InspectSceneDialogueRequest;
  'hairuibo:film:audio-resynthesize-line': ResynthesizeDialogueLineIpcRequest;
  'hairuibo:film:audio-replace-line-asset': ReplaceDialogueLineAssetIpcRequest;
  'hairuibo:film:ffmpeg-install': InstallFfmpegRequest;
  'hairuibo:film:scene-compose-video': ComposeSceneVideoIpcRequest;
  'hairuibo:film:concat-scenes-preview': ConcatScenesPreviewRequest;
  'hairuibo:film:concat-scenes-export': ConcatScenesExportRequest;
}

export interface FilmProductionIpcResponseMap {
  'hairuibo:film:dp-lock-get': GetSceneDpLockResponse;
  'hairuibo:film:dp-lock-upsert': SceneDpLockMutationResponse;
  'hairuibo:film:dp-lock-copy': SceneDpLockMutationResponse;
  'hairuibo:film:dp-lock-sync-from-scene': SceneDpLockMutationResponse;
  'hairuibo:film:dailies-list': ListDailiesTakesResponse;
  'hairuibo:film:dailies-create': DailiesTakeMutationResponse;
  'hairuibo:film:dailies-set-circle': DailiesTakeMutationResponse;
  'hairuibo:film:dailies-update-review': DailiesTakeMutationResponse;
  'hairuibo:film:dailies-archive': DailiesTakeMutationResponse;
  'hairuibo:film:dailies-migrate-legacy': MigrateLegacyDailiesResponse;
  'hairuibo:film:nle-export-preview': NleExportPreviewResponse;
  'hairuibo:film:nle-export-run': NleExportRunResponse;
  'hairuibo:film:assembly-cut-list': ListAssemblyCutsResponse;
  'hairuibo:film:assembly-cut-get': GetAssemblyCutResponse;
  'hairuibo:film:assembly-cut-create': CreateAssemblyCutResponse;
  'hairuibo:film:assembly-cut-init-from-dailies': AssemblyCutWithClipsDto;
  'hairuibo:film:assembly-cut-update': CreateAssemblyCutResponse;
  'hairuibo:film:assembly-cut-replace-clips': AssemblyCutWithClipsDto;
  'hairuibo:film:assembly-cut-archive': ArchiveAssemblyCutResponse;
  'hairuibo:film:lut-list': ListLutsResponse;
  'hairuibo:film:lut-import-custom': ImportCustomLutResponse;
  'hairuibo:film:ffmpeg-status': FfmpegRuntimeStatusDto;
  'hairuibo:film:assembly-cut-render': RenderAssemblyCutResponse;
  'hairuibo:film:assembly-cut-cancel-render': CancelAssemblyRenderResponse;
  'hairuibo:film:audio-first-synthesize': AudioFirstSynthesizeIpcResponse;
  'hairuibo:film:audio-scene-inspect': InspectSceneDialogueResponse;
  'hairuibo:film:audio-resynthesize-line': ResynthesizeDialogueLineIpcResponse;
  'hairuibo:film:audio-replace-line-asset': ReplaceDialogueLineAssetIpcResponse;
  'hairuibo:film:ffmpeg-install': InstallFfmpegResponse;
  'hairuibo:film:scene-compose-video': ComposeSceneVideoIpcResponse;
  'hairuibo:film:concat-scenes-preview': ConcatScenesPreviewResponse;
  'hairuibo:film:concat-scenes-export': ConcatScenesExportResponse;
}

export interface FilmProductionApi {
  getDpLock(request: GetSceneDpLockRequest): Promise<GetSceneDpLockResponse>;
  upsertDpLock(request: UpsertSceneDpLockRequest): Promise<SceneDpLockMutationResponse>;
  copyDpLock(request: CopySceneDpLockRequest): Promise<SceneDpLockMutationResponse>;
  syncDpLockFromScene(
    request: SyncSceneDpLockFromSceneRequest,
  ): Promise<SceneDpLockMutationResponse>;
  listDailies(request: ListDailiesTakesRequest): Promise<ListDailiesTakesResponse>;
  createDailiesTake(request: CreateDailiesTakeRequest): Promise<DailiesTakeMutationResponse>;
  setCircleTake(request: SetCircleTakeRequest): Promise<DailiesTakeMutationResponse>;
  updateDailiesReview(request: UpdateDailiesReviewRequest): Promise<DailiesTakeMutationResponse>;
  archiveDailiesTake(request: ArchiveDailiesTakeRequest): Promise<DailiesTakeMutationResponse>;
  migrateLegacyDailies(
    request: MigrateLegacyDailiesRequest,
  ): Promise<MigrateLegacyDailiesResponse>;
  previewNleExport(request: NleExportPreviewRequest): Promise<NleExportPreviewResponse>;
  runNleExport(request: NleExportRunRequest): Promise<NleExportRunResponse>;
  listAssemblyCuts(request: ListAssemblyCutsRequest): Promise<ListAssemblyCutsResponse>;
  getAssemblyCut(request: GetAssemblyCutRequest): Promise<GetAssemblyCutResponse>;
  createAssemblyCut(request: CreateAssemblyCutRequest): Promise<CreateAssemblyCutResponse>;
  initAssemblyCutFromDailies(
    request: InitAssemblyCutFromDailiesRequest,
  ): Promise<AssemblyCutWithClipsDto>;
  updateAssemblyCut(request: UpdateAssemblyCutRequest): Promise<CreateAssemblyCutResponse>;
  replaceAssemblyClips(request: ReplaceAssemblyClipsRequest): Promise<AssemblyCutWithClipsDto>;
  archiveAssemblyCut(request: ArchiveAssemblyCutRequest): Promise<ArchiveAssemblyCutResponse>;
  listLuts(request: ListLutsRequest): Promise<ListLutsResponse>;
  importCustomLut(request: ImportCustomLutRequest): Promise<ImportCustomLutResponse>;
  getFfmpegStatus(request: GetFfmpegStatusRequest): Promise<FfmpegRuntimeStatusDto>;
  renderAssemblyCut(request: RenderAssemblyCutRequest): Promise<RenderAssemblyCutResponse>;
  cancelAssemblyRender(request: CancelAssemblyRenderRequest): Promise<CancelAssemblyRenderResponse>;
  synthesizeAudioFirst(
    request: AudioFirstSynthesizeIpcRequest,
  ): Promise<AudioFirstSynthesizeIpcResponse>;
  inspectSceneDialogue(
    request: InspectSceneDialogueRequest,
  ): Promise<InspectSceneDialogueResponse>;
  resynthesizeDialogueLine(
    request: ResynthesizeDialogueLineIpcRequest,
  ): Promise<ResynthesizeDialogueLineIpcResponse>;
  replaceDialogueLineAsset(
    request: ReplaceDialogueLineAssetIpcRequest,
  ): Promise<ReplaceDialogueLineAssetIpcResponse>;
  installFfmpeg(request: InstallFfmpegRequest): Promise<InstallFfmpegResponse>;
  composeSceneVideo(
    request: ComposeSceneVideoIpcRequest,
  ): Promise<ComposeSceneVideoIpcResponse>;
  previewConcatScenes(
    request: ConcatScenesPreviewRequest,
  ): Promise<ConcatScenesPreviewResponse>;
  exportConcatScenes(
    request: ConcatScenesExportRequest,
  ): Promise<ConcatScenesExportResponse>;
  onRenderProgress(listener: (event: FilmRenderProgressEvent) => void): () => void;
}
