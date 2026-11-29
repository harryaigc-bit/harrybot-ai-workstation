/**
 * M08-B18 — World Map Test Matrix (B01–B17)
 *
 * B18 develops no feature. It makes the evidence for the whole World Map auditable:
 *
 *   1. MATRIX — every capability the M08 acceptance names (maps, 2D/3D import, scale,
 *      terrain, places, search, routes, passability, ETA, autosave, undo, export/import,
 *      overwrite confirmation, rollback, cross-project rejection, the B11–B17 integrations,
 *      the project-lifecycle operations and the security/boundary rules) is mapped to the
 *      concrete tests that prove it. This file checks, on every run, that each of those tests
 *      still EXISTS under that name and is NOT skipped / todo / only — so the matrix cannot
 *      silently rot, and an evidence test cannot be deleted or disabled to make a stage pass.
 *
 *   2. BOUNDARY — a structural scan of the repository sources proves the write-path rule that
 *      no test of a single feature can: AI Provider / gateway code never reaches a Map
 *      Repository or Map table, and Map tables are written only by the database package and the
 *      Project lifecycle contributors.
 *
 * The evidence tests themselves run in their own packages (the per-package regression); this
 * file only guarantees they are there.
 */

import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';

const ROOT = resolve(__dirname, '../../../..');

// ---- the matrix -----------------------------------------------------------------------------------

type Stage =
  | 'B01'
  | 'B02'
  | 'B03'
  | 'B04'
  | 'B05'
  | 'B06'
  | 'B07'
  | 'B08'
  | 'B09'
  | 'B10'
  | 'B11'
  | 'B12'
  | 'B13'
  | 'B14'
  | 'B15'
  | 'B16'
  | 'B17'
  | 'B18';

interface Evidence {
  /** Repository-relative path of the test file. */
  readonly file: string;
  /** A substring of an it() / describe() title in that file. */
  readonly title: string;
}

interface Row {
  readonly id: string;
  readonly stage: Stage;
  readonly requirement: string;
  readonly evidence: readonly Evidence[];
}

const DB = 'packages/database/src';
const CORE = 'packages/world-map-core/src';
const ASSET = 'packages/asset-core/src';
const LOC = 'packages/location-core/src/__tests__';
const DBE = 'packages/database-entry-core/src/__tests__';
const DESKTOP = 'apps/desktop/src';
const IPC = 'packages/ipc-contracts/src';

const MATRIX: readonly Row[] = [
  // ===== the named acceptance capabilities =====================================================
  {
    id: 'create-multiple-maps',
    stage: 'B01',
    requirement: 'create multiple maps',
    evidence: [
      {
        file: `${DB}/repositories/world-map-b01.test.ts`,
        title: 'should list WorldMaps for a project with pagination',
      },
      {
        file: `${DB}/services/world-map-app-b16.test.ts`,
        title: 'lists only the project’s maps; get enforces the project',
      },
    ],
  },
  {
    id: '2d-import',
    stage: 'B05',
    requirement: '2D map import',
    evidence: [
      { file: `${DB}/services/world-map-2d-import-b05.test.ts`, title: 'M08-B05: 2D Map Import' },
    ],
  },
  {
    id: 'scale-calculation',
    stage: 'B04',
    requirement: 'scale calculation',
    evidence: [
      {
        file: `${DB}/services/world-map-scale-b04.test.ts`,
        title: 'should calibrate scale from two reference points',
      },
    ],
  },
  {
    id: 'invalid-scale-rollback',
    stage: 'B04',
    requirement: 'invalid scale rollback',
    evidence: [
      {
        file: `${DB}/services/world-map-scale-b04.test.ts`,
        title: 'should throw WORLD_MAP_SCALE_INVALID for invalid scale',
      },
      {
        file: `${DB}/services/world-map-scale-b04.test.ts`,
        title: 'calibrateScale: failed update rollback retains old scale',
      },
    ],
  },
  {
    id: '3d-adapter-validation',
    stage: 'B06',
    requirement: '3D adapter validation',
    evidence: [
      {
        file: `${CORE}/b06-3d-import-adapters.test.ts`,
        title: 'registers exactly the six B06 adapters',
      },
      { file: `${CORE}/b06-3d-import-adapters.test.ts`, title: 'rejects truncated GLB' },
      {
        file: `${DB}/services/world-map-3d-import-b06.test.ts`,
        title: 'malformed source → SOURCE_INVALID and nothing is persisted',
      },
    ],
  },
  {
    id: 'terrain-normalization',
    stage: 'B07',
    requirement: 'terrain normalization',
    evidence: [
      { file: `${CORE}/b07-terrain-normalizer.test.ts`, title: 'normalizeTerrain' },
      { file: `${ASSET}/b07-terrain-lifecycle.test.ts`, title: 'M08-B07' },
    ],
  },
  {
    id: 'terrain-edits',
    stage: 'B08',
    requirement: 'terrain edits',
    evidence: [
      {
        file: `${DB}/services/terrain-editing-b08.test.ts`,
        title: 'createEditRegion creates a region with defaults',
      },
      {
        file: `${DB}/services/terrain-editing-b08.test.ts`,
        title: 'updateEditRegion updates name and type',
      },
      {
        file: `${DB}/services/terrain-editing-b08.test.ts`,
        title: 'deleteEditRegion soft-deletes region and cascades to operations and semantics',
      },
    ],
  },
  {
    id: 'place-crud',
    stage: 'B09',
    requirement: 'place CRUD',
    evidence: [
      {
        file: `${DB}/repositories/place-repository.test.ts`,
        title: 'should create a Place with all fields',
      },
      { file: `${DB}/repositories/place-repository.test.ts`, title: 'should update Place fields' },
      {
        file: `${DB}/repositories/place-repository.test.ts`,
        title: 'should soft delete and restore a Place',
      },
      {
        file: `${DB}/services/place-service-b13.test.ts`,
        title: 'creates a place with a UUID id, defaults and a trimmed name',
      },
    ],
  },
  {
    id: 'search',
    stage: 'B10',
    requirement: 'place search',
    evidence: [
      {
        file: `${DB}/services/place-search-service.test.ts`,
        title: 'should find prefix matches with matchKind=prefix',
      },
      {
        file: `${DB}/services/place-search-service.test.ts`,
        title: 'should find substring matches with matchKind=substring',
      },
      {
        file: `${DB}/services/place-search-service.test.ts`,
        title: 'should filter by multiple types with OR semantics',
      },
    ],
  },
  {
    id: 'route-auto',
    stage: 'B11',
    requirement: 'AUTO route planning',
    evidence: [
      {
        file: `${DB}/services/route-b11.test.ts`,
        title: 'detours around an IMPASSABLE terrain region',
      },
      { file: `${DB}/services/route-b11.test.ts`, title: 'AUTO planning is deterministic' },
      {
        file: `${CORE}/b11-route-planner.test.ts`,
        title: 'sealed target → UNREACHABLE, never a fake straight line',
      },
    ],
  },
  {
    id: 'route-hand-drawn',
    stage: 'B11',
    requirement: 'hand-drawn route',
    evidence: [
      { file: `${DB}/services/route-b11.test.ts`, title: 'A. HAND_DRAWN create' },
      {
        file: `${DB}/services/route-b11.test.ts`,
        title: 'AUTO waypoints cannot be edited; convertToHandDrawn unlocks editing',
      },
    ],
  },
  {
    id: 'passability',
    stage: 'B11',
    requirement: 'passability (truth from terrain, never copied onto the route)',
    evidence: [
      {
        file: `${DB}/services/route-b11.test.ts`,
        title: 'an endpoint inside an IMPASSABLE region is ROUTE_UNREACHABLE',
      },
      {
        file: `${DB}/services/route-b11.test.ts`,
        title: 'enforcePassability rejects an IMPASSABLE crossing and persists nothing',
      },
      {
        file: `${DB}/services/route-b11.test.ts`,
        title: 'the report follows terrain edits (passability is not copied onto the route)',
      },
      {
        file: `${CORE}/b11-route-planner.test.ts`,
        title: 'IMPASSABLE overrides a RESTRICTED region it overlaps',
      },
    ],
  },
  {
    id: 'transport-eta',
    stage: 'B12',
    requirement: 'transport ETA (derived, never stored)',
    evidence: [
      { file: `${DB}/services/transport-eta-b12.test.ts`, title: 'ETA = distance / default speed' },
      {
        file: `${DB}/services/transport-eta-b12.test.ts`,
        title: 'a Project speed overrides the default and is flagged PROJECT_PROFILE',
      },
      {
        file: `${DB}/services/world-map-performance-b17.test.ts`,
        title: 'ETA for the whole route list is a read-time derivation',
      },
    ],
  },
  {
    id: 'autosave',
    stage: 'B13',
    requirement: 'autosave (a commit is the autosave; no versions)',
    evidence: [
      {
        file: `${DB}/services/map-edit-b13.test.ts`,
        title: 'a valid commit is persisted immediately and reported by autosave',
      },
      {
        file: `${DB}/services/map-edit-b13.test.ts`,
        title: 'autosave is not a version: no extra rows are created by commits',
      },
      {
        file: `${CORE}/b13-map-edit-session.test.ts`,
        title: 'autosave: SAVED with a timestamp and a monotonically increasing revision',
      },
    ],
  },
  {
    id: 'undo',
    stage: 'B13',
    requirement: 'undo / redo',
    evidence: [
      {
        file: `${DB}/services/map-edit-b13.test.ts`,
        title: 'create → undo hides the place → redo restores the SAME id',
      },
      {
        file: `${DB}/services/map-edit-b13.test.ts`,
        title: 'update → undo restores the previous values exactly',
      },
      {
        file: `${CORE}/b13-map-edit-session.test.ts`,
        title: 'a failed undo keeps the entry on the undo stack and flags autosave FAILED',
      },
    ],
  },
  {
    id: 'export-import',
    stage: 'B14',
    requirement: 'export / import',
    evidence: [
      {
        file: `${DB}/services/map-import-export-b14.test.ts`,
        title: 'covers terrain, features (places), places, routes, scale, unit and metadata',
      },
      {
        file: `${DB}/services/map-import-export-b14.test.ts`,
        title: 'the integrity block verifies against the content',
      },
      {
        file: `${DB}/services/world-map-performance-b17.test.ts`,
        title: 'round-trips with identical counts, no orphans and no foreign-key violations',
      },
    ],
  },
  {
    id: 'overwrite-confirmation',
    stage: 'B14',
    requirement: 'overwrite confirmation contract',
    evidence: [
      {
        file: `${DB}/services/map-import-export-b14.test.ts`,
        title: 'OVERWRITE without a prior confirmation is refused and changes nothing',
      },
      {
        file: `${DB}/services/map-import-export-b14.test.ts`,
        title: 'a token from one staging is useless for another',
      },
      {
        file: `${DESKTOP}/renderer/world-map/worldMapStore.test.ts`,
        title:
          'OVERWRITE needs the explicit two-step confirmation: nothing is replaced until the token is used',
      },
    ],
  },
  {
    id: 'import-rollback',
    stage: 'B14',
    requirement: 'import rollback',
    evidence: [
      {
        file: `${DB}/services/map-import-export-b14.test.ts`,
        title: 'a failure during OVERWRITE restores the old map content',
      },
      {
        file: `${DB}/services/map-import-export-b14.test.ts`,
        title:
          'after a failed commit the staging survives so the user can retry with a fresh decision',
      },
    ],
  },
  {
    id: 'cross-project-rejection',
    stage: 'B01',
    requirement: 'cross-project rejection (data layer, services, IPC)',
    evidence: [
      {
        file: `${DB}/repositories/world-map-b01.test.ts`,
        title: 'should return null for cross-project access',
      },
      {
        file: `${DB}/services/place-service-b13.test.ts`,
        title: 'cannot read / update / delete / restore another project’s place',
      },
      {
        file: `${DB}/services/route-b11.test.ts`,
        title: 'cannot read / edit / delete another project’s route',
      },
      {
        file: `${DB}/services/transport-eta-b12.test.ts`,
        title: 'cannot read an ETA through another project',
      },
      {
        file: `${DB}/services/map-import-export-b14.test.ts`,
        title: 'unknown staging ids and another project’s staging are rejected',
      },
      {
        file: `${DESKTOP}/main/ipc/world-map-ipc-guard.test.ts`,
        title: 'rejects a request for another project (cross-project)',
      },
    ],
  },

  // ===== B11–B17 integrations ==================================================================
  {
    id: 'waypoint-order',
    stage: 'B11',
    requirement: 'waypoint order',
    evidence: [
      {
        file: `${DB}/services/route-b11.test.ts`,
        title: 'preserves waypoint order exactly as given (no sorting by coordinates)',
      },
      {
        file: `${DB}/services/route-b11.test.ts`,
        title: 'reorders waypoints, keeps ids, recomputes distance',
      },
    ],
  },
  {
    id: 'route-place-map-relation',
    stage: 'B11',
    requirement: 'Route / Place / Map relation',
    evidence: [
      { file: `${DB}/services/route-b11.test.ts`, title: 'I. place relations' },
      {
        file: `${DB}/services/route-b11.test.ts`,
        title: 'plans between Places and links the end waypoints to them',
      },
      {
        file: `${DB}/services/route-b11.test.ts`,
        title: 'cannot reference another project’s place from a waypoint',
      },
    ],
  },
  {
    id: 'route-project-isolation',
    stage: 'B11',
    requirement: 'Route project isolation',
    evidence: [
      { file: `${DB}/services/route-b11.test.ts`, title: 'C. project isolation' },
      {
        file: `${DB}/services/route-b11.test.ts`,
        title: 'lists only the project’s own routes; foreign map listing is rejected',
      },
    ],
  },
  {
    id: 'speed-profile-project-isolation',
    stage: 'B12',
    requirement: 'transport speed profile project isolation',
    evidence: [
      { file: `${DB}/services/transport-eta-b12.test.ts`, title: 'D. project isolation' },
      {
        file: `${DB}/services/transport-eta-b12.test.ts`,
        title: 'one project’s profile does not leak into another project',
      },
    ],
  },
  {
    id: 'custom-speed',
    stage: 'B12',
    requirement: 'CUSTOM transport speed',
    evidence: [
      { file: `${DB}/services/transport-eta-b12.test.ts`, title: 'B. CUSTOM speed' },
      {
        file: `${DB}/services/transport-eta-b12.test.ts`,
        title: 'resetting CUSTOM makes ETA fail again (no silent default)',
      },
    ],
  },
  {
    id: 'undo-redo-after-route-edit',
    stage: 'B13',
    requirement: 'undo / redo after a route edit',
    evidence: [
      {
        file: `${DB}/services/map-edit-b13.test.ts`,
        title: 'D. route / waypoint edits (stable ids)',
      },
      {
        file: `${DB}/services/map-edit-b13.test.ts`,
        title: 'create route → undo soft-deletes → redo restores same route and waypoint ids',
      },
      {
        file: `${DB}/services/map-edit-b13.test.ts`,
        title: 'reorder → undo restores the original order',
      },
    ],
  },
  {
    id: 'import-route-waypoint-remap',
    stage: 'B14',
    requirement: 'import Route / Waypoint remap',
    evidence: [
      {
        file: `${DB}/services/map-import-export-b14.test.ts`,
        title:
          'route order, transport mode and place links survive; route distance matches the waypoints',
      },
      {
        file: `${DB}/services/map-import-export-b14.test.ts`,
        title: 'waypoint sequences are renumbered contiguously, preserving order',
      },
      {
        file: `${ASSET}/b11-route-lifecycle.test.ts`,
        title: 'B. Import-as-copy remaps Route/Waypoint ids and relations with zero source-id leak',
      },
    ],
  },
  {
    id: 'global-copy-no-auto-sync',
    stage: 'B15',
    requirement: 'Global Location copy: explicit, one-time, no automatic sync',
    evidence: [
      {
        file: `${DBE}/b15-place-location-copy.test.ts`,
        title: 'E. no automatic sync, in either direction',
      },
      {
        file: `${DBE}/b15-place-location-copy.test.ts`,
        title: 'each copy is independent (COPY_ONCE): two copies, two different global identities',
      },
      {
        file: `${DESKTOP}/renderer/world-map/worldMapStore.test.ts`,
        title: 'asking to copy a place to Global copies NOTHING until the user confirms',
      },
    ],
  },
  {
    id: 'global-copy-data-fidelity',
    stage: 'B15',
    requirement:
      'A26 / A27 scene copy keeps every contract field (architecture, dimensions, scale, visual traits, base environment, anchors, generic blocking, reference assets), strips project/Global-scope data, and round-trips',
    evidence: [
      {
        file: `${DBE}/scene-copy-fidelity.test.ts`,
        title:
          'every live anchor with position, orientation, dimensions, fixed, description and order',
      },
      {
        file: `${DBE}/scene-copy-fidelity.test.ts`,
        title:
          'generic blocking: presets with participant slots, marks, paths, axes, cameras, interaction and impact points',
      },
      {
        file: `${DBE}/scene-copy-fidelity.test.ts`,
        title: 'every template anchor, readable through the CANONICAL anchor repository',
      },
      {
        file: `${DBE}/scene-copy-fidelity.test.ts`,
        title:
          'generic blocking with all seven child tables, readable through the CANONICAL preset repository',
      },
      {
        file: `${DBE}/scene-copy-fidelity.test.ts`,
        title:
          'reusable reference assets the Project already has linked become Location asset references',
      },
      {
        file: `${DBE}/scene-copy-fidelity.test.ts`,
        title:
          'Project -> Global -> Project keeps everything the contract keeps, and clears everything it clears',
      },
      {
        file: `${DBE}/scene-copy-fidelity.test.ts`,
        title:
          'through the Place adapter (B15): Place -> Global -> Place keeps the Location content',
      },
      {
        file: `${LOC}/b18-world-map-lifecycle.test.ts`,
        title:
          'B. Import-as-copy: complete, independent, no orphan, no source id, bystander untouched, Global untouched',
      },
    ],
  },
  {
    id: 'ui-typed-ipc-contract',
    stage: 'B16',
    requirement: 'UI typed IPC contract',
    evidence: [
      { file: `${IPC}/world-map.test.ts`, title: 'registers exactly the promised channels' },
      {
        file: `${DESKTOP}/main/ipc/world-map-handlers.test.ts`,
        title:
          'registers exactly the 50 whitelisted World Map channels (25 UI + 23 Pre-M14 + 2 CR-07 spatial)',
      },
      {
        file: `${DESKTOP}/preload/world-map-preload.test.ts`,
        title: 'every method targets a whitelisted World Map channel, 1:1',
      },
      {
        file: `${DESKTOP}/preload/world-map-preload.test.ts`,
        title:
          'the Renderer UI API surface (WORLD_MAP_API_METHODS) is exactly what the preload exposes',
      },
    ],
  },
  {
    id: 'resource-dispose',
    stage: 'B17',
    requirement: 'resource dispose (sessions, staged imports, object URLs, listeners)',
    evidence: [
      {
        file: `${DB}/services/world-map-performance-b17.test.ts`,
        title: 'G. repeated open / close and map switch release their resources',
      },
      {
        file: `${DB}/services/world-map-performance-b17.test.ts`,
        title: 'merely looking at maps (state, undo, redo with no edits) creates no session',
      },
      {
        file: `${DESKTOP}/renderer/world-map/fileTransfer.test.ts`,
        title: 'releases the object URL even when starting the download fails',
      },
      {
        file: `${DESKTOP}/renderer/world-map/worldMapStore.test.ts`,
        title: 'switching maps releases the edit session of the map being left',
      },
    ],
  },
  {
    id: 'large-file-guard',
    stage: 'B17',
    requirement:
      'large-file guard (main process enforces; the Renderer never reads an oversize file)',
    evidence: [
      {
        file: `${DB}/services/map-import-export-b14.test.ts`,
        title: 'enforces the package size guard (MAP_IMPORT_TOO_LARGE) before parsing',
      },
      {
        file: `${DB}/services/world-map-performance-b17.test.ts`,
        title: 'an oversize package is rejected BEFORE parsing and leaves nothing behind',
      },
      {
        file: `${DB}/services/world-map-performance-b17.test.ts`,
        title:
          'audit: the package limit is the repository’s existing 256 MiB source limit (no new magic number)',
      },
      {
        file: `${DESKTOP}/renderer/world-map/worldMapStore.test.ts`,
        title: 'refuses an oversize file WITHOUT reading it into memory',
      },
    ],
  },
  {
    id: 'search-performance-contract',
    stage: 'B17',
    requirement: 'search performance contract (NO_NEW_INDEX_REQUIRED)',
    evidence: [
      {
        file: `${DB}/services/world-map-performance-b17.test.ts`,
        title: 'scope filters use an index: the search never full-scans t_place unfiltered',
      },
      { file: `${DB}/services/world-map-performance-b17.test.ts`, title: 'NO_NEW_INDEX_REQUIRED' },
    ],
  },
  {
    id: 'render-budget',
    stage: 'B17',
    // The V1 page (memoized layers, capped place list) was retired with the V1 UI; the V2 viewport keeps its
    // visible work bounded by a tile budget that the engine reports honestly.
    requirement: 'Renderer render budget (bounded visible tiles, honest overflow)',
    evidence: [
      {
        file: `${DESKTOP}/renderer/world-map-v2/unified-coverage-budget.test.ts`,
        title: 'reports a wider budget overflow honestly',
      },
    ],
  },
  {
    id: 'project-lifecycle-route-remap',
    stage: 'B11',
    requirement: 'Project lifecycle route remap',
    evidence: [
      {
        file: `${ASSET}/b11-route-lifecycle.test.ts`,
        title: 'A. Clone remaps Route/Waypoint ids and relations with zero source-id leak',
      },
      {
        file: `${LOC}/b18-world-map-lifecycle.test.ts`,
        title:
          'A. Clone: complete, independent, no orphan, no source id, bystander untouched, Global untouched',
      },
    ],
  },

  // ===== project lifecycle (Clone / Backup / Restore / Export / Import / Relocate) ============
  {
    id: 'lifecycle-clone',
    stage: 'B18',
    requirement:
      'Clone: no orphan, no cross-project leak, no source id leak, refs valid, foreign_key_check = 0',
    evidence: [
      {
        file: `${LOC}/b18-world-map-lifecycle.test.ts`,
        title:
          'A. Clone: complete, independent, no orphan, no source id, bystander untouched, Global untouched',
      },
      {
        file: `${LOC}/b18-world-map-lifecycle.test.ts`,
        title: 'A2. Clone in the reverse contributor order',
      },
    ],
  },
  {
    id: 'lifecycle-backup-restore',
    stage: 'B18',
    requirement: 'Backup + Restore: stable ids, Global untouched by a Project restore',
    evidence: [
      {
        file: `${LOC}/b18-world-map-lifecycle.test.ts`,
        title:
          'C. Backup then restore recovers every world-map row with stable ids; Global untouched',
      },
    ],
  },
  {
    id: 'lifecycle-export',
    stage: 'B18',
    requirement: 'Export: exact, valid copy; the Project is unchanged',
    evidence: [
      {
        file: `${LOC}/b18-world-map-lifecycle.test.ts`,
        title:
          'D. Export: the staged package validates and the exported database is an exact, valid copy',
      },
    ],
  },
  {
    id: 'lifecycle-import',
    stage: 'B18',
    requirement: 'Import as copy: independent, Global untouched by a Project import',
    evidence: [
      {
        file: `${LOC}/b18-world-map-lifecycle.test.ts`,
        title:
          'B. Import-as-copy: complete, independent, no orphan, no source id, bystander untouched, Global untouched',
      },
    ],
  },
  {
    id: 'lifecycle-relocate',
    stage: 'B18',
    requirement: 'Relocate: path only, every row byte-identical',
    evidence: [
      {
        file: `${LOC}/b18-world-map-lifecycle.test.ts`,
        title: 'E. Relocate changes the path only',
      },
      {
        file: `${ASSET}/b11-route-lifecycle.test.ts`,
        title: 'D. Relocate leaves route/waypoint rows byte-identical',
      },
    ],
  },
  {
    id: 'lifecycle-delete',
    stage: 'B18',
    requirement: 'Delete: nothing dangling, the other project untouched',
    evidence: [
      {
        file: `${LOC}/b18-world-map-lifecycle.test.ts`,
        title:
          'F1. Deleting a world map removes its places, routes and waypoints and leaves nothing dangling',
      },
      {
        file: `${LOC}/b18-world-map-lifecycle.test.ts`,
        title: 'F2. Deleting the project removes all of its world-map data',
      },
    ],
  },

  // ===== security / boundary ===================================================================
  {
    id: 'sec-cross-project-ids',
    stage: 'B16',
    requirement: 'cross-project ids rejected at the IPC boundary before any service call',
    evidence: [
      {
        file: `${DESKTOP}/main/ipc/world-map-handlers.test.ts`,
        title: 'rejects every channel for a project that is not the active one',
      },
      {
        file: `${DESKTOP}/main/ipc/world-map-handlers.test.ts`,
        title: 'rejects every channel when no project is open',
      },
      {
        file: `${DB}/services/world-map-app-b16.test.ts`,
        title: 'edits cannot cross projects or maps',
      },
      {
        file: `${DB}/services/world-map-app-b16.test.ts`,
        title: 'imports into another project through its own facade without leaking',
      },
    ],
  },
  {
    id: 'sec-typed-ipc-validation',
    stage: 'B16',
    requirement: 'typed IPC request validation',
    evidence: [
      {
        file: `${DESKTOP}/main/ipc/world-map-handlers.test.ts`,
        title: 'rejects malformed requests with a typed error before any service call',
      },
      {
        file: `${DESKTOP}/main/ipc/world-map-ipc-guard.test.ts`,
        title: 'import channels validate package text, staging ids and decisions',
      },
      {
        file: `${DESKTOP}/main/ipc/world-map-ipc-guard.test.ts`,
        title: 'transport channels validate mode and speed type',
      },
    ],
  },
  {
    id: 'sec-no-raw-sql-channel',
    stage: 'B16',
    requirement: 'no raw SQL / shell / eval channel for the Renderer',
    evidence: [
      {
        file: `${IPC}/world-map.test.ts`,
        title: 'exposes no raw SQL, file-system, shell or arbitrary-eval channel',
      },
      {
        file: `${DESKTOP}/main/ipc/world-map-handlers.test.ts`,
        title: 'registers no raw SQL / file-system / eval handler',
      },
      {
        file: `${DESKTOP}/renderer/worldmap/rendererBoundary.test.ts`,
        title: 'no UI source uses ${label}',
      },
    ],
  },
  {
    id: 'sec-no-arbitrary-fs-path',
    stage: 'B16',
    requirement: 'no arbitrary file-system path across the IPC boundary',
    evidence: [
      {
        file: `${DESKTOP}/preload/world-map-preload.test.ts`,
        title: 'the export / import methods carry text, not paths (request type contract)',
      },
      {
        file: `${DESKTOP}/renderer/worldmap/rendererBoundary.test.ts`,
        title: 'files are read through File.arrayBuffer and never through a path',
      },
      {
        file: `${DESKTOP}/renderer/worldmap/rendererBoundary.test.ts`,
        title: 'window.hairuiboAPI is reached in exactly two places',
      },
    ],
  },
  {
    id: 'sec-import-staging',
    stage: 'B14',
    requirement: 'import staging: bounded, project-scoped, nothing written before the decision',
    evidence: [
      {
        file: `${DB}/services/map-import-export-b14.test.ts`,
        title: 'C. staging: schema check, integrity, size, plan',
      },
      {
        file: `${DB}/services/map-import-export-b14.test.ts`,
        title: 'staging is bounded: the oldest staged package is evicted',
      },
      {
        file: `${DB}/services/world-map-performance-b17.test.ts`,
        title: 'staged packages are capped; the oldest is evicted and its memory is released',
      },
    ],
  },
  {
    id: 'sec-integrity-failure-rollback',
    stage: 'B14',
    requirement: 'integrity failure: nothing staged, nothing written',
    evidence: [
      {
        file: `${DB}/services/map-import-export-b14.test.ts`,
        title: 'detects tampering with content (MAP_IMPORT_INTEGRITY_FAILED) and names the section',
      },
      {
        file: `${DB}/services/world-map-performance-b17.test.ts`,
        title:
          'invalid JSON, wrong schema and a tampered package all fail cleanly (nothing staged, nothing written)',
      },
      {
        file: `${DB}/services/world-map-performance-b17.test.ts`,
        title: 'a failed commit rolls back completely and releases its staging',
      },
    ],
  },
  {
    id: 'sec-provider-no-map-repository-write',
    stage: 'B18',
    requirement: 'an AI Provider can never write a Map Repository directly',
    evidence: [
      {
        file: `${DB}/services/world-map-test-matrix-b18.test.ts`,
        title:
          'AI Provider / gateway / proposal code never touches a Map Repository, Map service or Map table',
      },
      {
        file: `${DB}/services/world-map-test-matrix-b18.test.ts`,
        title:
          'Map tables are written only by the database package and the Project lifecycle contributors',
      },
    ],
  },

  // ===== stages that are evidence for the rest (schema / contracts / migrations) ==========
  {
    id: 'b02-spatial-binding',
    stage: 'B02',
    requirement: 'Location ↔ SpatialArea binding is project-scoped',
    evidence: [
      {
        file: `${DB}/services/location-spatial-service.test.ts`,
        title: 'should throw LOCATION_NOT_FOUND if Location belongs to different project',
      },
    ],
  },
  {
    id: 'b03-public-contracts',
    stage: 'B03',
    requirement: 'public contracts are exported and stable',
    evidence: [
      {
        file: `${CORE}/b03-contract-gap-closure.test.ts`,
        title: 'B03: Public entry point imports',
      },
      { file: `${CORE}/b03-contract-gap-closure.test.ts`, title: 'B03: Stable ID contracts' },
    ],
  },
  {
    id: 'migrations-append-only',
    stage: 'B11',
    requirement: 'B09/B11/B12 migrations are append-only and registered in order',
    evidence: [
      {
        file: `${DB}/migrations/m08b-b11-route-waypoint-migration.test.ts`,
        title: 'is registered in PROJECT scope after the B09 place migration',
      },
      {
        file: `${DB}/migrations/m08b-b12-transport-speed-profile-migration.test.ts`,
        title: 'M08-B12 migration',
      },
    ],
  },
];

// ---- scanning helpers ---------------------------------------------------------------------------

interface TitleHit {
  readonly call: string;
  readonly modifier: string | undefined;
  readonly title: string;
}

const TITLE_RE =
  /\b(it|test|describe)(?:\.(skip|todo|only|each|concurrent|sequential))?\(\s*(['"`])((?:\\.|(?!\3).)*)\3/g;

function titlesOf(file: string): TitleHit[] {
  const text = readFileSync(join(ROOT, file), 'utf8');
  const hits: TitleHit[] = [];
  for (const m of text.matchAll(TITLE_RE)) {
    hits.push({ call: m[1] as string, modifier: m[2], title: m[4] as string });
  }
  return hits;
}

const titleCache = new Map<string, TitleHit[]>();
function cachedTitles(file: string): TitleHit[] {
  let hits = titleCache.get(file);
  if (hits === undefined) {
    hits = titlesOf(file);
    titleCache.set(file, hits);
  }
  return hits;
}

const DISABLING = new Set(['skip', 'todo', 'only']);

// ---- 1. the matrix is complete and every piece of evidence is live ------------------------------------------

describe('M08-B18 test matrix: every capability has live evidence', () => {
  it('names each capability exactly once', () => {
    const ids = MATRIX.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const row of MATRIX) {
      expect(row.requirement.length, row.id).toBeGreaterThan(5);
      expect(row.evidence.length, row.id).toBeGreaterThan(0);
    }
  });

  it('covers every capability the M08 acceptance names (cannot be shrunk silently)', () => {
    const REQUIRED = [
      // core acceptance
      'create-multiple-maps',
      '2d-import',
      'scale-calculation',
      'invalid-scale-rollback',
      '3d-adapter-validation',
      'terrain-normalization',
      'terrain-edits',
      'place-crud',
      'search',
      'route-auto',
      'route-hand-drawn',
      'passability',
      'transport-eta',
      'autosave',
      'undo',
      'export-import',
      'overwrite-confirmation',
      'import-rollback',
      'cross-project-rejection',
      // B11–B17 integrations
      'waypoint-order',
      'route-place-map-relation',
      'route-project-isolation',
      'speed-profile-project-isolation',
      'custom-speed',
      'undo-redo-after-route-edit',
      'import-route-waypoint-remap',
      'global-copy-no-auto-sync',
      'ui-typed-ipc-contract',
      'resource-dispose',
      'large-file-guard',
      'search-performance-contract',
      'project-lifecycle-route-remap',
      // lifecycle
      'lifecycle-clone',
      'lifecycle-backup-restore',
      'lifecycle-export',
      'lifecycle-import',
      'lifecycle-relocate',
      // security / boundary
      'sec-cross-project-ids',
      'sec-typed-ipc-validation',
      'sec-no-raw-sql-channel',
      'sec-no-arbitrary-fs-path',
      'sec-import-staging',
      'sec-integrity-failure-rollback',
      'sec-provider-no-map-repository-write',
      // scene copy fidelity (A26 / A27 / B15)
      'global-copy-data-fidelity',
    ];
    const have = new Set(MATRIX.map((r) => r.id));
    expect(REQUIRED.filter((id) => !have.has(id))).toEqual([]);
  });

  it('has at least one row for every stage B01 … B18', () => {
    const stages = new Set(MATRIX.map((r) => r.stage));
    const all: Stage[] = [
      'B01',
      'B02',
      'B03',
      'B04',
      'B05',
      'B06',
      'B07',
      'B08',
      'B09',
      'B10',
      'B11',
      'B12',
      'B13',
      'B14',
      'B15',
      'B16',
      'B17',
      'B18',
    ];
    expect(all.filter((s) => !stages.has(s))).toEqual([]);
  });

  for (const row of MATRIX) {
    it(`${row.id} (${row.stage}): ${row.requirement}`, () => {
      for (const ev of row.evidence) {
        expect(existsSync(join(ROOT, ev.file)), `missing test file ${ev.file}`).toBe(true);
        const hits = cachedTitles(ev.file).filter((h) => h.title.includes(ev.title));
        expect(hits.length, `no test titled "${ev.title}" in ${ev.file}`).toBeGreaterThan(0);
        const disabled = hits.filter((h) => h.modifier !== undefined && DISABLING.has(h.modifier));
        expect(
          disabled.map((h) => `${h.call}.${h.modifier}: ${h.title}`),
          `evidence is disabled in ${ev.file}`,
        ).toEqual([]);
      }
    });
  }

  it('no World Map test file in the repository is skipped, todo or focused (.only)', () => {
    const offenders: string[] = [];
    for (const file of worldMapTestFiles()) {
      for (const hit of cachedTitles(file)) {
        if (hit.modifier !== undefined && DISABLING.has(hit.modifier)) {
          offenders.push(`${file}: ${hit.call}.${hit.modifier}: ${hit.title}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });
});

/** Every test file that belongs to the World Map (by name or by being a B11–B18 file). */
function worldMapTestFiles(): string[] {
  const out: string[] = [];
  const NAME =
    /(world-map|worldmap|route|waypoint|transport|terrain|place|map-edit|map-import|b0[1-9]|b1[0-8])/i;
  const visit = (dir: string): void => {
    for (const name of readdirSync(dir)) {
      if (['node_modules', 'dist', '.turbo', '.tmp', 'out', 'release'].includes(name)) continue;
      const full = join(dir, name);
      if (statSync(full).isDirectory()) visit(full);
      else if (/\.test\.tsx?$/.test(name) && NAME.test(name)) {
        out.push(relative(ROOT, full).split(sep).join('/'));
      }
    }
  };
  for (const top of ['packages', 'apps']) {
    for (const pkg of readdirSync(join(ROOT, top))) {
      const src = join(ROOT, top, pkg, 'src');
      if (existsSync(src)) visit(src);
    }
  }
  return out;
}

// ---- 2. Provider / write-path boundary ----------------------------------------------------------------------------

const MAP_TABLES =
  't_world_map|t_region|t_spatial_area|t_spatial_relation|t_terrain|t_terrain_source|t_terrain_edit_region|t_terrain_edit_operation|t_terrain_region_semantics|t_place|t_route|t_waypoint|t_transport_speed_profile';
const MAP_REPOSITORIES =
  /\b(WorldMapRepository|RegionRepository|SpatialAreaRepository|SpatialRelationRepository|PlaceRepository|RouteRepository|WaypointRepository|TransportSpeedProfileRepository|TerrainRepository)\b/;
const MAP_SERVICES =
  /\b(WorldMapAppService|WorldMapService|PlaceService|PlaceSearchService|RouteService|RouteEtaService|MapEditService|WorldMapImportService|WorldMapExportService|TerrainEditingService|TransportSpeedProfileService)\b/;
const MAP_TABLE_WRITE = new RegExp(
  '\\b(?:INSERT\\s+(?:OR\\s+\\w+\\s+)?INTO|UPDATE|DELETE\\s+FROM)\\s+(?:' + MAP_TABLES + ')\\b',
  'i',
);
const MAP_TABLE_ANY = new RegExp('\\b(?:' + MAP_TABLES + ')\\b');

/** Project lifecycle contributors rewrite ids / clean up rows when a Project is cloned, imported or restored. */
const LIFECYCLE_WRITERS = new Set([
  'packages/asset-core/src/asset-project-lifecycle-contributor.ts',
  'packages/asset-core/src/world-map-route-lifecycle.ts',
  'packages/location-core/src/location-project-lifecycle-contributor.ts',
]);

function productionSources(): Array<{ file: string; text: string }> {
  const out: Array<{ file: string; text: string }> = [];
  const visit = (dir: string): void => {
    for (const name of readdirSync(dir)) {
      if (
        [
          'node_modules',
          'dist',
          '.turbo',
          '.tmp',
          'out',
          'release',
          '__tests__',
          'test-helpers',
          'testing',
        ].includes(name)
      )
        continue;
      const full = join(dir, name);
      if (statSync(full).isDirectory()) visit(full);
      else if (/\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) && !/\.d\.ts$/.test(name)) {
        out.push({
          file: relative(ROOT, full).split(sep).join('/'),
          text: readFileSync(full, 'utf8'),
        });
      }
    }
  };
  for (const top of ['packages', 'apps']) {
    for (const pkg of readdirSync(join(ROOT, top))) {
      const src = join(ROOT, top, pkg, 'src');
      if (existsSync(src)) visit(src);
    }
  }
  return out;
}

/** Strip comments so prose that names a table is not a reference. */
function code(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

describe('M08-B18 boundary: the write path to the Map', () => {
  const sources = productionSources();

  it('scans a meaningful part of the repository', () => {
    expect(sources.length).toBeGreaterThan(200);
    expect(sources.some((s) => s.file === 'packages/database/src/services/place-service.ts')).toBe(
      true,
    );
    expect(sources.some((s) => s.file === 'apps/desktop/src/main/ipc/world-map-handlers.ts')).toBe(
      true,
    );
  });

  it('AI Provider / gateway / proposal code never touches a Map Repository, Map service or Map table', () => {
    const providerFiles = sources.filter(
      (s) =>
        /provider|gateway|proposal/i.test(s.file) &&
        !s.file.startsWith('packages/database/src/migrations/') &&
        // WorldMap V2 engine: its "proposal" is a deterministic geometry plan, not an AI provider
        !s.file.startsWith('apps/desktop/src/renderer/world-map-v2/'),
    );
    // the scan really sees the AI-facing code of this repository
    expect(providerFiles.map((s) => s.file)).toEqual(
      expect.arrayContaining([
        'packages/character-core/src/character-ai-proposal-service.ts',
        'packages/database-entry-core/src/dialogue-analysis-gateway.ts',
      ]),
    );
    const offenders = providerFiles
      .filter((s) => {
        const text = code(s.text);
        return (
          MAP_REPOSITORIES.test(text) ||
          MAP_SERVICES.test(text) ||
          MAP_TABLE_ANY.test(text) ||
          /world-map-core/.test(text)
        );
      })
      .map((s) => s.file);
    expect(offenders).toEqual([]);
  });

  it('no package outside the database package imports a Map Repository', () => {
    const offenders = sources
      .filter((s) => !s.file.startsWith('packages/database/src/'))
      .filter((s) => MAP_REPOSITORIES.test(code(s.text)))
      .map((s) => s.file);
    expect(offenders).toEqual([]);
  });

  it('Map tables are written only by the database package and the Project lifecycle contributors', () => {
    const writers = sources
      .filter((s) => !s.file.startsWith('packages/database/src/'))
      .filter((s) => MAP_TABLE_WRITE.test(code(s.text)))
      .map((s) => s.file)
      .sort();
    expect(writers.filter((f) => !LIFECYCLE_WRITERS.has(f))).toEqual([]);
    // the allow-list is not stale: every listed contributor really exists
    for (const f of LIFECYCLE_WRITERS) expect(existsSync(join(ROOT, f)), f).toBe(true);
  });

  it('the Renderer and the preload write the Map only through typed edit / import / copy requests', () => {
    const rendererAndPreload = sources.filter(
      (s) =>
        s.file.startsWith('apps/desktop/src/renderer/') ||
        s.file.startsWith('apps/desktop/src/preload/'),
    );
    expect(rendererAndPreload.length).toBeGreaterThan(10);
    const offenders = rendererAndPreload
      .filter(
        (s) =>
          MAP_TABLE_ANY.test(code(s.text)) ||
          MAP_REPOSITORIES.test(code(s.text)) ||
          MAP_SERVICES.test(code(s.text)),
      )
      .map((s) => s.file);
    expect(offenders).toEqual([]);
  });
});
