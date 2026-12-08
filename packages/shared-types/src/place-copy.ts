import type {
  PlaceType,
  ProjectLocationSaveProvenance,
  SceneTemplateCopyProvenance,
  SpatialPosition,
} from './index';
export interface CopyPlaceToGlobalInput {
  readonly projectId: string;
  readonly placeId: string;
  readonly name?: string;
  readonly category?: string;
}
export interface CopyPlaceToGlobalResult {
  readonly placeId: string;
  readonly locationId: string;
  readonly globalEntryId: string;
  readonly templateId: string;
  readonly provenance: ProjectLocationSaveProvenance;
  readonly anchorCount: number;
  readonly presetCount: number;
}
export type CopyGlobalToPlaceTarget =
  | {
      readonly kind: 'NEW_PLACE';
      readonly name?: string;
      readonly type?: PlaceType;
      readonly position?: SpatialPosition | null;
      readonly regionId?: string | null;
      readonly description?: string | null;
    }
  | {
      readonly kind: 'EXISTING_PLACE';
      readonly placeId: string;
      readonly replaceLink?: boolean;
    };
export interface CopyGlobalToPlaceInput {
  readonly projectId: string;
  readonly worldMapId: string;
  readonly templateId: string;
  readonly target: CopyGlobalToPlaceTarget;
}
export interface CopyGlobalToPlaceResult {
  readonly placeId: string;
  readonly placeCreated: boolean;
  readonly locationId: string;
  readonly provenance: SceneTemplateCopyProvenance;
  readonly anchorCount: number;
  readonly presetCount: number;
  readonly referenceAssetCount?: number;
  readonly unresolvedReferenceAssetCount?: number;
}
