export const SERIES_BIBLE_CHANNELS = {
  LIST: 'hairuibo:series:list',
  GET: 'hairuibo:series:get',
  SAVE: 'hairuibo:series:save',
  MATERIALIZE_PARTS: 'hairuibo:series:materialize-parts',
} as const;

export const SERIES_BIBLE_WRITE_CHANNELS: readonly string[] = [
  SERIES_BIBLE_CHANNELS.SAVE,
  SERIES_BIBLE_CHANNELS.MATERIALIZE_PARTS,
];

export type SeriesPlatform = 'MOVIE' | 'SHORT_DRAMA';

export interface SeriesArcPlan {
  readonly arcId: string;
  readonly title: string;
  readonly startOrdinal: number;
  readonly endOrdinal: number;
  readonly coreTheme: string;
}

export interface SeriesPartPlan {
  readonly ordinal: number;
  readonly subtitle: string;
  readonly targetMinutes: number | null;
  readonly targetEpisodes: number | null;
  readonly synopsis: string;
  readonly hookNote: string;
  readonly boundStoryId: string | null;
}

export interface SeriesCastPartBinding {
  readonly ordinal: number;
  readonly lookName: string;
}

export interface SeriesCastAssignment {
  readonly characterKey: string;
  readonly characterName: string;
  readonly roleLabel: string;
  readonly partBindings: readonly SeriesCastPartBinding[];
}

export type SeriesSharedWorld = Readonly<Record<string, Readonly<Record<string, string>>>>;

export interface WorkSeriesBibleDto {
  readonly id: string;
  readonly projectId: string;
  readonly platform: SeriesPlatform;
  readonly seriesName: string;
  readonly targetPartsCount: number;
  readonly totalTargetMinutes: number | null;
  readonly genre: string;
  readonly tone: string;
  readonly seriesPremise: string;
  readonly arcs: readonly SeriesArcPlan[];
  readonly partsPlan: readonly SeriesPartPlan[];
  readonly sharedWorld: SeriesSharedWorld;
  readonly sharedAssetIds: readonly string[];
  readonly castMatrix: readonly SeriesCastAssignment[];
  readonly revision: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface WorkSeriesSummaryDto {
  readonly id: string | null;
  readonly projectId: string;
  readonly platform: SeriesPlatform;
  readonly seriesName: string;
  readonly targetPartsCount: number;
  readonly materializedCount: number;
  readonly totalTargetMinutes: number | null;
  readonly genre: string;
  readonly tone: string;
  readonly revision: number;
  readonly hasExplicitBible: boolean;
}

export interface SeriesBibleListRequest {
  readonly projectId: string;
  readonly platform?: SeriesPlatform;
}

export interface SeriesBibleListResponse {
  readonly records: readonly WorkSeriesSummaryDto[];
}

export interface SeriesBibleGetRequest {
  readonly projectId: string;
  readonly platform: SeriesPlatform;
  readonly seriesName: string;
}

export interface SeriesBibleGetResponse {
  readonly record: WorkSeriesBibleDto;
}

export interface SeriesBibleSaveRequest {
  readonly projectId: string;
  readonly platform: SeriesPlatform;
  readonly seriesName: string;
  readonly previousSeriesName?: string;
  readonly targetPartsCount: number;
  readonly totalTargetMinutes?: number | null;
  readonly genre?: string;
  readonly tone?: string;
  readonly seriesPremise?: string;
  readonly arcs?: readonly SeriesArcPlan[];
  readonly partsPlan?: readonly SeriesPartPlan[];
  readonly sharedWorld?: SeriesSharedWorld;
  readonly sharedAssetIds?: readonly string[];
  readonly castMatrix?: readonly SeriesCastAssignment[];
  readonly expectedRevision?: number;
}

export interface SeriesBibleSaveResponse {
  readonly record: WorkSeriesBibleDto;
}

export interface SeriesBibleMaterializePartsRequest {
  readonly projectId: string;
  readonly platform: SeriesPlatform;
  readonly seriesName: string;
  readonly ordinals?: readonly number[];
}

export interface SeriesBibleMaterializePartsResponse {
  readonly record: WorkSeriesBibleDto;
  readonly createdStoryIds: readonly string[];
  readonly updatedStoryIds: readonly string[];
}

export interface SeriesBibleIpcRequestMap {
  'hairuibo:series:list': SeriesBibleListRequest;
  'hairuibo:series:get': SeriesBibleGetRequest;
  'hairuibo:series:save': SeriesBibleSaveRequest;
  'hairuibo:series:materialize-parts': SeriesBibleMaterializePartsRequest;
}

export interface SeriesBibleIpcResponseMap {
  'hairuibo:series:list': SeriesBibleListResponse;
  'hairuibo:series:get': SeriesBibleGetResponse;
  'hairuibo:series:save': SeriesBibleSaveResponse;
  'hairuibo:series:materialize-parts': SeriesBibleMaterializePartsResponse;
}

export interface SeriesBibleApi {
  LIST: (req: SeriesBibleListRequest) => Promise<SeriesBibleListResponse>;
  GET: (req: SeriesBibleGetRequest) => Promise<SeriesBibleGetResponse>;
  SAVE: (req: SeriesBibleSaveRequest) => Promise<SeriesBibleSaveResponse>;
  MATERIALIZE_PARTS: (
    req: SeriesBibleMaterializePartsRequest,
  ) => Promise<SeriesBibleMaterializePartsResponse>;
}
