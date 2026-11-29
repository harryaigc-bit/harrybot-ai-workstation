/**
 * FACS Knowledge Main runtime — composition root and lifecycle.
 *
 *   PackFileSource (Main-decided)
 *     → KnowledgePackLoader → FACSKnowledgeRepository      (once per app run)
 *     → ExpressionKnowledgeService (SYSTEM) + PerformanceKnowledgeService
 *     → FacialPerformanceResolver (SYSTEM)
 *   USER wiring (lazy, only when a USER expression is requested):
 *     existing Global database → ExpressionService + ExpressionResolverService
 *     → ExpressionKnowledgeService(USER) + FacialPerformanceResolver(USER)
 *
 * Startup strategy: lazy first-use initialization. The pack load is synchronous
 * and validates the whole bundle, so it is not done on the app-ready path; the
 * app (and every other IPC domain) works without the pack, and a pack failure
 * is isolated to this domain. The first call initializes, concurrent callers
 * share the same attempt, and the validated snapshot is reused for the whole
 * run — nothing is rescanned or revalidated per IPC call.
 *
 * States: UNINITIALIZED → INITIALIZING → READY | DEGRADED | ERROR. ERROR is
 * sticky for the run (no reload is exposed).
 */

import type { DatabaseClient } from '@hairuibo/database';
import { ExpressionResolverService, ExpressionService } from '@hairuibo/database-entry-core';
import { FACS_KNOWLEDGE_ERROR_CODES, HairuiboError } from '@hairuibo/error-codes';
import {
  ExpressionKnowledgeService,
  FacialPerformanceResolver,
  KnowledgePackLoader,
  PerformanceKnowledgeService,
  createRepositoryFromLoader,
} from '@hairuibo/facs-knowledge-core';
import type {
  FACSKnowledgeRepository,
  KnowledgePackLoaderStatus,
  PackFileSource,
} from '@hairuibo/facs-knowledge-core';
import type { FacsKnowledgeRuntimeState } from '@hairuibo/ipc-contracts';

const E = FACS_KNOWLEDGE_ERROR_CODES;

/** The app's Global database handle type (same as the dbentry handlers use). */
type GlobalDb = ReturnType<DatabaseClient['getDb']>;

export interface FacsKnowledgeRuntimeDeps {
  /** Main-decided pack source. Called at most once. */
  readonly createPackSource: () => PackFileSource;
  /** The app's existing Global database (no second connection system). */
  readonly getGlobalDb: () => Promise<GlobalDb>;
  /** Internal diagnostics only; never sent to the Renderer. */
  readonly log?: (message: string, detail?: unknown) => void;
  /** Loader construction hook (tests inject fixture-trusted packs). */
  readonly createLoader?: () => KnowledgePackLoader;
}

export interface PackServices {
  readonly repository: FACSKnowledgeRepository;
  /** Null when the optional performance module is absent (DEGRADED). */
  readonly performance: PerformanceKnowledgeService | null;
  readonly systemExpressions: ExpressionKnowledgeService;
  readonly systemResolver: FacialPerformanceResolver;
}

interface UserServices {
  readonly db: GlobalDb;
  readonly resolver: FacialPerformanceResolver;
}

export interface RuntimeSnapshot {
  readonly state: FacsKnowledgeRuntimeState;
  readonly loader: KnowledgePackLoaderStatus | null;
  readonly availableDomains: readonly string[];
  readonly errorCode: string | null;
}

export class FacsKnowledgeRuntime {
  private state: FacsKnowledgeRuntimeState = 'UNINITIALIZED';
  private initPromise: Promise<void> | null = null;
  private services: PackServices | null = null;
  private loader: KnowledgePackLoader | null = null;
  private userServices: UserServices | null = null;
  private errorCode: string | null = null;
  private loadCount = 0;

  constructor(private readonly deps: FacsKnowledgeRuntimeDeps) {}

  /** Number of pack load attempts performed (always 0 or 1). */
  get packLoadCount(): number {
    return this.loadCount;
  }

  getState(): FacsKnowledgeRuntimeState {
    return this.state;
  }

  /** Idempotent: every caller awaits the same single initialization. */
  ensureInitialized(): Promise<void> {
    if (this.initPromise === null) {
      this.state = 'INITIALIZING';
      this.initPromise = this.initialize();
    }
    return this.initPromise;
  }

  async getSnapshot(): Promise<RuntimeSnapshot> {
    await this.ensureInitialized();
    return {
      state: this.state,
      loader: this.loader?.getStatus() ?? null,
      availableDomains: this.services?.repository.getAvailableDomains() ?? [],
      errorCode: this.errorCode,
    };
  }

  /** Pack-backed services; throws a standard error unless READY/DEGRADED. */
  async getPackServices(): Promise<PackServices> {
    await this.ensureInitialized();
    if (this.services === null) {
      throw new HairuiboError(
        E.KNOWLEDGE_REPOSITORY_NOT_READY,
        'FACS knowledge is not available in this session',
      );
    }
    return this.services;
  }

  /** Resolver for a scope; USER wires the existing Global database on first use. */
  async getResolver(scope: 'SYSTEM' | 'USER' | 'PROJECT'): Promise<FacialPerformanceResolver> {
    const pack = await this.getPackServices();
    if (scope !== 'USER') return pack.systemResolver;
    return (await this.getUserServices(pack)).resolver;
  }

  private async initialize(): Promise<void> {
    // Yield once so concurrent status reads can observe INITIALIZING.
    await Promise.resolve();
    try {
      const loader = this.deps.createLoader?.() ?? new KnowledgePackLoader();
      this.loadCount += 1;
      const result = loader.load(this.deps.createPackSource());
      this.loader = loader;
      if (!result.ok) {
        this.errorCode = result.error.code;
        this.state = 'ERROR';
        this.deps.log?.('knowledge pack rejected', result.error);
        return;
      }
      const repository = createRepositoryFromLoader(loader);
      const performance = repository.isDomainAvailable('performance')
        ? new PerformanceKnowledgeService(repository)
        : null;
      const systemExpressions = new ExpressionKnowledgeService({ repository });
      this.services = {
        repository,
        performance,
        systemExpressions,
        systemResolver: new FacialPerformanceResolver({
          expressions: systemExpressions,
          ...(performance ? { performance } : {}),
        }),
      };
      this.state = result.state;
    } catch (error) {
      this.errorCode = error instanceof HairuiboError ? error.code : E.KNOWLEDGE_INTERNAL_ERROR;
      this.state = 'ERROR';
      this.services = null;
      this.deps.log?.('knowledge initialization failed', error);
    }
  }

  private async getUserServices(pack: PackServices): Promise<UserServices> {
    let db: GlobalDb;
    try {
      db = await this.deps.getGlobalDb();
    } catch (error) {
      this.deps.log?.('user expression database unavailable', error);
      throw new HairuiboError(
        E.KNOWLEDGE_DOMAIN_UNAVAILABLE,
        'User expression store is not available',
        { scope: 'USER' },
      );
    }
    const cached = this.userServices;
    if (cached?.db === db) return cached;
    // Same Global database handle as the rest of the app; rebuilt only if it was replaced.
    const expressions = new ExpressionKnowledgeService({
      repository: pack.repository,
      userExpressions: new ExpressionService(db),
    });
    const resolver = new FacialPerformanceResolver({
      expressions,
      ...(pack.performance ? { performance: pack.performance } : {}),
      userResolution: new ExpressionResolverService(db),
    });
    const created: UserServices = { db, resolver };
    this.userServices = created;
    return created;
  }
}
