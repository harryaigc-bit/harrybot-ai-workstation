import type { DatabaseEntry } from '@hairuibo/shared-types';
import type { DomainPayloadContributor } from './domain-payload-contributor';
export class DomainPayloadContributorRegistry {
  private readonly contributors: DomainPayloadContributor[] = [];
  register(contributor: DomainPayloadContributor): void {
    const existingIndex = this.contributors.findIndex((c) => c.key === contributor.key);
    if (existingIndex >= 0) {
      this.contributors[existingIndex] = contributor;
    } else {
      this.contributors.push(contributor);
    }
  }
  resolve(entry: DatabaseEntry): DomainPayloadContributor | null {
    for (const contributor of this.contributors) {
      if (contributor.supports(entry)) {
        return contributor;
      }
    }
    return null;
  }
  getAll(): readonly DomainPayloadContributor[] {
    return this.contributors;
  }
}
