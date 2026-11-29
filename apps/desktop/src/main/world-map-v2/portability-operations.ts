import { randomUUID } from 'node:crypto';
import type { openStandaloneWorldMapDatabase } from '../../../../../packages/database/src/world-map-v2/standalone-database';
import type { WorldMapStorageAuthority } from '@hairuibo/shared-types';
import type { RevisionStore } from '../../../../../packages/database/src/world-map-v2/revision-store';
import {
  exportNativePackage,
  importNativePackage,
} from '../../../../../packages/database/src/world-map-v2/native-package';
import { GlobalTemplateLibrary } from '../../../../../packages/database/src/world-map-v2/template-library';
import type { NativePackageOptions } from '../../../../../packages/database/src/world-map-v2/package-validation';
import { ArtifactPublisher } from './artifact-publisher';
/** A separate isolated-host capability; never registered by the production Main entry. */
export class PortabilityOperations {
  #authority: WorldMapStorageAuthority | null = null;
  readonly library: GlobalTemplateLibrary;
  readonly artifacts: ArtifactPublisher;
  constructor(
    private readonly db: ReturnType<typeof openStandaloneWorldMapDatabase>['db'],
    private readonly store: RevisionStore,
    libraryRoot: string,
    artifactRoot: string,
    private readonly options: NativePackageOptions = {},
  ) {
    this.library = new GlobalTemplateLibrary(libraryRoot);
    this.artifacts = new ArtifactPublisher(artifactRoot);
  }
  grant(authority: WorldMapStorageAuthority): void {
    this.#authority = authority;
  }
  dispatch(input: unknown): unknown {
    const a = this.#authority;
    if (
      !a ||
      !a.active() ||
      typeof input !== 'object' ||
      input === null ||
      !('sessionEpoch' in input) ||
      input.sessionEpoch !== a.sessionEpoch ||
      !('kind' in input)
    )
      throw new Error('STALE_PORTABILITY_AUTHORITY');
    const value = input as Record<string, unknown>,
      kind = value['kind'];
    const fields: Record<string, readonly string[]> = {
      PACKAGE_EXPORT: ['currentOnly'],
      PACKAGE_IMPORT: ['bytes'],
      TEMPLATE_ADD: ['name', 'currentOnly'],
      TEMPLATE_LIST: [],
      TEMPLATE_COPY: ['id'],
      PUBLISH: ['files'],
    };
    if (
      typeof kind !== 'string' ||
      !fields[kind] ||
      Object.keys(value).some((k) => !['kind', 'sessionEpoch', ...(fields[kind] ?? [])].includes(k))
    )
      throw new Error('INVALID_PORTABILITY_REQUEST');
    const authority: WorldMapStorageAuthority = {
      ...a,
      active: () => this.#authority === a && a.active(),
    };
    if (kind === 'TEMPLATE_LIST') return this.library.list();
    if (kind === 'PUBLISH') return this.artifacts.publish(value['files'], authority.active);
    if (kind === 'PACKAGE_EXPORT' || kind === 'TEMPLATE_ADD') {
      if (typeof value['currentOnly'] !== 'boolean')
        throw new Error('EXPLICIT_HISTORY_CHOICE_REQUIRED');
      const bytes = exportNativePackage(authority, this.store, {
        ...this.options,
        currentOnly: value['currentOnly'],
      });
      return kind === 'PACKAGE_EXPORT'
        ? bytes
        : this.library.add(value['name'] as string, bytes, this.options);
    }
    const target: WorldMapStorageAuthority = {
      projectId: randomUUID(),
      worldMapId: randomUUID(),
      documentId: randomUUID(),
      sessionEpoch: randomUUID(),
      writable: true,
      active: authority.active,
    };
    const acknowledgments =
      kind === 'PACKAGE_IMPORT'
        ? importNativePackage(
            this.db,
            this.store,
            target,
            value['bytes'] as Uint8Array,
            this.options,
          )
        : this.library.instantiate(
            value['id'] as string,
            this.db,
            this.store,
            target,
            this.options,
          );
    const latest = acknowledgments.at(-1);
    if (!latest) throw new Error('EMPTY_IMPORT');
    return {
      snapshot: this.store.load(target),
      revision: latest.revision,
      historyCount: acknowledgments.length,
    };
  }
}
