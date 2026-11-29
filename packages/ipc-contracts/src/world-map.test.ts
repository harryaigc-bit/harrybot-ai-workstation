/**
 * World Map IPC contract tests (M08-B16)
 *
 * The channel registry is the IPC whitelist: these tests pin its shape.
 */

import { describe, it, expect } from 'vitest';
import {
  IPC_CHANNELS,
  WORLD_MAP_CHANNELS,
  WORLD_MAP_INTEGRATION_CHANNELS,
  WORLD_MAP_INTEGRATION_WRITE_CHANNELS,
  WORLD_MAP_PACKAGE_WRITE_CHANNELS,
  isAllowedChannel,
} from './channels';
import type { WorldMapIpcRequestMap, WorldMapIpcResponseMap } from './world-map';

/** Every World Map channel the contract promises (typed against the request map). */
const EXPECTED: ReadonlyArray<keyof WorldMapIpcRequestMap> = [
  'hairuibo:worldmap:list',
  'hairuibo:worldmap:get',
  'hairuibo:worldmap:create',
  'hairuibo:worldmap:limits',
  'hairuibo:worldmap:place-list',
  'hairuibo:worldmap:place-search',
  'hairuibo:worldmap:route-list',
  'hairuibo:worldmap:route-get',
  'hairuibo:worldmap:terrain-regions',
  'hairuibo:worldmap:transport-table',
  'hairuibo:worldmap:transport-set',
  'hairuibo:worldmap:transport-reset',
  'hairuibo:worldmap:edit-state',
  'hairuibo:worldmap:edit-apply',
  'hairuibo:worldmap:edit-undo',
  'hairuibo:worldmap:edit-redo',
  'hairuibo:worldmap:edit-reset',
  'hairuibo:worldmap:export',
  'hairuibo:worldmap:import-stage',
  'hairuibo:worldmap:import-confirm-overwrite',
  'hairuibo:worldmap:import-commit',
  'hairuibo:worldmap:import-cancel',
  // CR-08 L3: the backup of an overwritten map as a package file
  'hairuibo:worldmap:backup-save',
  'hairuibo:worldmap:place-copy-to-global',
  'hairuibo:worldmap:place-copy-from-global',
  // Pre-M14 integration reservation
  'hairuibo:worldmap:renderer-load',
  // CR-07 spatial scene
  'hairuibo:worldmap:spatial-load',
  'hairuibo:worldmap:spatial-save',
  'hairuibo:worldmap:terrain-get',
  'hairuibo:worldmap:terrain-validate',
  'hairuibo:worldmap:terrain-placement-set',
  'hairuibo:worldmap:feature-resolve',
  'hairuibo:worldmap:location-transform',
  'hairuibo:worldmap:work-link-set',
  'hairuibo:worldmap:work-link-clear',
  'hairuibo:worldmap:list-by-work',
  // Pre-M14 terrain binding bridge
  'hairuibo:worldmap:source-inspect',
  'hairuibo:worldmap:source-bind',
  'hairuibo:worldmap:source-unbind',
  'hairuibo:worldmap:source-list',
  'hairuibo:worldmap:terrain-normalize',
  'hairuibo:worldmap:elevation-mapping-get',
  'hairuibo:worldmap:elevation-mapping-set',
  'hairuibo:worldmap:elevation-mapping-clear',
  'hairuibo:worldmap:background-get',
  'hairuibo:worldmap:background-set',
  'hairuibo:worldmap:background-clear',
  'hairuibo:worldmap:reference-list',
  'hairuibo:worldmap:reference-add',
  'hairuibo:worldmap:reference-remove',
];

describe('WORLD_MAP_CHANNELS', () => {
  const values = Object.values(WORLD_MAP_CHANNELS) as string[];

  it('registers exactly the promised channels', () => {
    expect([...values].sort()).toEqual([...EXPECTED].sort());
    expect(values).toHaveLength(50); // 47 + CR-07 spatial-load / spatial-save + CR-08 backup-save
  });

  it('the integration subset is exactly 25 registered channels (23 Pre-M14 + 2 CR-07 spatial); 13 of them write', () => {
    const integration = Object.values(WORLD_MAP_INTEGRATION_CHANNELS) as string[];
    expect(integration).toHaveLength(25);
    for (const channel of integration) expect(values).toContain(channel);
    expect([...WORLD_MAP_INTEGRATION_WRITE_CHANNELS].sort()).toEqual(
      [
        'hairuibo:worldmap:terrain-placement-set',
        'hairuibo:worldmap:work-link-clear',
        'hairuibo:worldmap:work-link-set',
        'hairuibo:worldmap:source-bind',
        'hairuibo:worldmap:source-unbind',
        'hairuibo:worldmap:terrain-normalize',
        'hairuibo:worldmap:elevation-mapping-set',
        'hairuibo:worldmap:elevation-mapping-clear',
        'hairuibo:worldmap:background-set',
        'hairuibo:worldmap:background-clear',
        'hairuibo:worldmap:reference-add',
        'hairuibo:worldmap:reference-remove',
        'hairuibo:worldmap:spatial-save',
      ].sort(),
    );
    for (const channel of WORLD_MAP_INTEGRATION_WRITE_CHANNELS) {
      expect(integration).toContain(channel);
    }
  });

  it('CR-04 B14: the package write channels are exactly the import commit, registered and not an integration channel', () => {
    expect([...WORLD_MAP_PACKAGE_WRITE_CHANNELS]).toEqual(['hairuibo:worldmap:import-commit']);
    for (const channel of WORLD_MAP_PACKAGE_WRITE_CHANNELS) {
      expect(values).toContain(channel);
      expect(Object.values(WORLD_MAP_INTEGRATION_CHANNELS) as string[]).not.toContain(channel);
    }
  });

  it('follows the hairuibo:<domain>:<action> convention in the worldmap domain', () => {
    for (const channel of values) {
      expect(channel).toMatch(/^hairuibo:worldmap:[a-z-]+$/);
    }
  });

  it('has unique channel names and unique keys', () => {
    expect(new Set(values).size).toBe(values.length);
  });

  it('every channel is part of the global whitelist', () => {
    for (const channel of values) {
      expect(isAllowedChannel(channel)).toBe(true);
    }
    for (const key of Object.keys(WORLD_MAP_CHANNELS)) {
      expect(IPC_CHANNELS[key as keyof typeof IPC_CHANNELS]).toBe(
        WORLD_MAP_CHANNELS[key as keyof typeof WORLD_MAP_CHANNELS],
      );
    }
  });

  it('CR-08 L3: backup-save is a UI channel, not an integration channel and not a project write', () => {
    expect(values).toContain('hairuibo:worldmap:backup-save');
    expect(Object.values(WORLD_MAP_INTEGRATION_CHANNELS) as string[]).not.toContain(
      'hairuibo:worldmap:backup-save',
    );
    expect([...WORLD_MAP_INTEGRATION_WRITE_CHANNELS]).not.toContain(
      'hairuibo:worldmap:backup-save',
    );
    expect([...WORLD_MAP_PACKAGE_WRITE_CHANNELS]).not.toContain('hairuibo:worldmap:backup-save');
  });

  it('exposes no raw SQL, file-system, shell or arbitrary-eval channel', () => {
    for (const channel of values) {
      expect(channel).not.toMatch(/sql|query|exec|eval|shell|fs-|file|path|raw|script/);
    }
  });

  it('has no channel outside the whitelist that looks like a world map channel', () => {
    expect(isAllowedChannel('hairuibo:worldmap:sql')).toBe(false);
    expect(isAllowedChannel('hairuibo:worldmap:read-file')).toBe(false);
    expect(isAllowedChannel('hairuibo:worldmap:')).toBe(false);
  });

  it('request and response maps cover the same channels', () => {
    // compile-time: both maps are indexed by the same literal union
    const requestKeys: Array<keyof WorldMapIpcRequestMap> = [...EXPECTED];
    const responseKeys: Array<keyof WorldMapIpcResponseMap> = requestKeys;
    expect(responseKeys).toHaveLength(EXPECTED.length);
  });
});
