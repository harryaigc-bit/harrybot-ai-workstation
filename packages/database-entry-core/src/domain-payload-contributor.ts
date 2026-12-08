import type { DatabaseEntry } from '@hairuibo/shared-types';
export interface DomainPayload {
  readonly key: string;
  readonly payload: unknown;
}
export interface DomainPayloadContributor {
  readonly key: string;
  supports(entry: DatabaseEntry): boolean;
  getCanonicalPayload(entry: DatabaseEntry): DomainPayload | null;
}
