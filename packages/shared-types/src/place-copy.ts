// ============================================================================
// M08-B15: Global Location Copy — Place <-> Global Location Template
//
// Frozen semantics:
//   - The user triggers a ONE-TIME copy. There is NO automatic sync, in either
//     direction, ever.
//   - World Map / Place belongs to the Project (work) domain; the Global Database
//     is the shared template source.
//   - A Place relates to a Project Location through Place.locationId (+ provenance);
//     no second Project Location truth is created and no cross-database foreign key exists.
//   - Copy to Global  : Place's linked Project Location -> new Global scene template
//                       (existing A27 "save as template" pattern, new global identity)
//   - Copy from Global: Global scene template -> new Project Location (existing A26
//                       pattern) linked to a Place with provenance COPIED
//   - Later edits on either side never silently change the other side.
//
// BOUNDARY: Contract/type only.
// ============================================================================

import type {
  PlaceType,
  ProjectLocationSaveProvenance,
  SceneTemplateCopyProvenance,
  SpatialPosition,
} from './index';

/** Input for copying a Place's Location to the Global database as a template. */
export interface CopyPlaceToGlobalInput {
  readonly projectId: string;
  readonly placeId: string;
  /** Name of the new Global template (default: the Project Location's name). */
  readonly name?: string;
  readonly category?: string;
}

/** Result of Place -> Global copy. The Place and the Project Location are NOT modified. */
export interface CopyPlaceToGlobalResult {
  readonly placeId: string;
  /** The Project Location that was copied (source, unchanged). */
  readonly locationId: string;
  /** The new Global DatabaseEntry / template identities (independent of the source). */
  readonly globalEntryId: string;
  readonly templateId: string;
  readonly provenance: ProjectLocationSaveProvenance;
  readonly anchorCount: number;
  readonly presetCount: number;
}

/** Where the copied Location should be attached on the map. */
export type CopyGlobalToPlaceTarget =
  | {
      readonly kind: 'NEW_PLACE';
      /** Default: the copied Location's name. */
      readonly name?: string;
      readonly type?: PlaceType;
      readonly position?: SpatialPosition | null;
      readonly regionId?: string | null;
      readonly description?: string | null;
    }
  | {
      readonly kind: 'EXISTING_PLACE';
      readonly placeId: string;
      /** Allow replacing a Place's existing Location link (default false). */
      readonly replaceLink?: boolean;
    };

/** Input for copying a Global scene template onto the map as a Place + Location. */
export interface CopyGlobalToPlaceInput {
  readonly projectId: string;
  readonly worldMapId: string;
  /** GlobalSceneTemplate id in the Global database. */
  readonly templateId: string;
  readonly target: CopyGlobalToPlaceTarget;
}

/** Result of Global -> Place copy. The Global template is NOT modified. */
export interface CopyGlobalToPlaceResult {
  readonly placeId: string;
  readonly placeCreated: boolean;
  /** The NEW Project Location (new id, independent of the Global template). */
  readonly locationId: string;
  readonly provenance: SceneTemplateCopyProvenance;
  readonly anchorCount: number;
  readonly presetCount: number;
  /** Template reference assets attached to the new Location (already linked in this Project). */
  readonly referenceAssetCount?: number;
  /** Template reference assets this Project does not have linked (not carried). */
  readonly unresolvedReferenceAssetCount?: number;
}
