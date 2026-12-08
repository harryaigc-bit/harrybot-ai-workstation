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
type GlobalDb = ReturnType<DatabaseClient['getDb']>;
export interface FacsKnowledgeRuntimeDeps {
  readonly createPackSource: () => PackFileSource;
  readonly getGlobalDb: () => Promise<GlobalDb>;
  readonly log?: (message: string, detail?: unknown) => void;
  readonly createLoader?: () => KnowledgePackLoader;
}
export interface PackServices {
  readonly repository: FACSKnowledgeRepository;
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
  get packLoadCount(): number {
    return this.loadCount;
  }
  getState(): FacsKnowledgeRuntimeState {
    return this.state;
  }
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
  async getResolver(scope: 'SYSTEM' | 'USER' | 'PROJECT'): Promise<FacialPerformanceResolver> {
    const pack = await this.getPackServices();
    if (scope !== 'USER') return pack.systemResolver;
    return (await this.getUserServices(pack)).resolver;
  }
  private async initialize(): Promise<void> {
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
