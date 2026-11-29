import type Database from 'better-sqlite3';
import type { DatabaseEntry } from '@hairuibo/shared-types';
import type { DomainPayload, DomainPayloadContributor } from './domain-payload-contributor';
import { ExpressionRepository } from './expression-repository';
import { ExpressionResolverService } from './expression-resolver-service';

/** Uses the existing canonical resolver and existing portable binding store. */
export class ExpressionDomainPayloadContributor implements DomainPayloadContributor {
  readonly key = 'EXPRESSION';
  private readonly expressions: ExpressionRepository;
  private readonly resolver: ExpressionResolverService;
  constructor(db: Database.Database) {
    this.expressions = new ExpressionRepository(db);
    this.resolver = new ExpressionResolverService(db);
  }
  supports(entry: DatabaseEntry): boolean {
    return entry.entryType === 'EXPRESSION';
  }
  getCanonicalPayload(entry: DatabaseEntry): DomainPayload | null {
    const expressions = this.expressions.findByEntryId(entry.id);
    if (!expressions.length) return null;
    return {
      key: 'expressionPayload',
      payload: {
        schemaVersion: 'hairuibo-expression-portable/1',
        expressions: expressions.map((expression) => ({
          expression,
          performance: this.resolver.resolve(expression.id),
        })),
      },
    };
  }
}
