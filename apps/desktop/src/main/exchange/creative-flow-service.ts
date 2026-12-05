import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadDirectorCoreSkills } from '@hairuibo/prompt-engine';
import {
  CREATIVE_CORE_VERSION, CREATIVE_KNOWLEDGE_VERSION, CREATIVE_STAGES,
  type CreativeFlowStatus, type CreativeStageId,
} from '../../shared/creative-flow';
import { creativeKnowledge } from './creative-knowledge';
import { fixtureCreativeRunner, type CreativeRunner } from './creative-runner';
import { exchangeRevision } from './exchange-review';
import type { ExchangeSnapshot } from './export-creative-pack';

type Checkpoint = Omit<CreativeFlowStatus, 'stale' | 'running'>;

function stageInputs(snapshot: ExchangeSnapshot): Partial<Record<CreativeStageId, readonly string[]>> {
  const acts = snapshot.outline.acts;
  const scenes = acts.flatMap((act) => act.sequences.flatMap((sequence) => sequence.scenes));
  const characters = snapshot.characters.formal.map((character) => character.characterId);
  return {
    C01: [snapshot.storyId],
    C04: characters,
    C08: acts.map((act) => act.actId),
    C09: characters,
    C10: snapshot.map.links.map((map) => map.id),
    C11: scenes.map((scene) => scene.sceneId),
    C12: snapshot.screenplay.documents.map((document) => document.documentId),
  };
}

function createCheckpoint(snapshot: ExchangeSnapshot): Checkpoint {
  const input = stageInputs(snapshot);
  return {
    baseRevision: exchangeRevision(snapshot), platform: snapshot.formatTrack,
    coreVersion: CREATIVE_CORE_VERSION, knowledgeVersion: CREATIVE_KNOWLEDGE_VERSION,
    stages: CREATIVE_STAGES.map(([id, , dependencies, , artifact]) => ({
      id, status: 'PENDING', artifact: null,
      inputs: [...dependencies, ...(input[id] ?? [])],
      knowledgeIds: creativeKnowledge([id], [snapshot.brief.genre, snapshot.brief.logline].join(' ')).map((atom) => atom.id),
      gaps: [artifact],
    })),
  };
}

function checkpointMatches(a: Checkpoint, b: Checkpoint): boolean {
  return a.baseRevision === b.baseRevision && a.platform === b.platform &&
    a.coreVersion === b.coreVersion && a.knowledgeVersion === b.knowledgeVersion &&
    a.stages.length === CREATIVE_STAGES.length &&
    a.stages.every((stage, index) => stage.id === CREATIVE_STAGES[index]?.[0]);
}

const fixtureGaps: Partial<Record<CreativeStageId, readonly string[]>> = {
  C10: ['实地尺度、3D 几何和视线检查待验证'],
  C13: ['需由作者审查真实剧本修订'],
  C15: ['未生成图片和音频，素材实物待验收'],
  C16: ['正式导演计划、空间和素材绑定待确认'],
  C17: ['未生成视频，未提交模型队列'],
  C18: ['缺成片、音频、3D 几何和实物验收'],
};

export class CreativeFlowService {
  private readonly active = new Map<string, { projectId: string; controller: AbortController }>();

  constructor(private readonly directory: string, private readonly runner: CreativeRunner = fixtureCreativeRunner,
    private readonly inspectDirector = loadDirectorCoreSkills) {}

  private key(projectRoot: string, snapshot: ExchangeSnapshot): string {
    return this.keyForIds(projectRoot, snapshot.projectId, snapshot.storyId);
  }

  private keyForIds(projectRoot: string, projectId: string, storyId: string): string {
    return createHash('sha256').update(JSON.stringify([projectRoot, projectId, storyId])).digest('hex');
  }

  private path(key: string): string {
    return join(this.directory, key + '.json');
  }

  private read(key: string): Checkpoint | null {
    try {
      const state = JSON.parse(readFileSync(this.path(key), 'utf8')) as Checkpoint;
      return Array.isArray(state.stages) ? state : null;
    } catch {
      return null;
    }
  }

  private save(key: string, checkpoint: Checkpoint): void {
    mkdirSync(this.directory, { recursive: true });
    const final = this.path(key);
    const temporary = final + '.' + randomUUID() + '.tmp';
    try {
      writeFileSync(temporary, JSON.stringify(checkpoint), { flag: 'wx', mode: 0o600 });
      renameSync(temporary, final);
    } finally {
      rmSync(temporary, { force: true });
    }
  }

  status(projectRoot: string, snapshot: ExchangeSnapshot): CreativeFlowStatus {
    const key = this.key(projectRoot, snapshot);
    const saved = this.read(key);
    const current = createCheckpoint(snapshot);
    return {
      ...(saved ?? current), stale: saved !== null && !checkpointMatches(saved, current),
      running: this.active.has(key),
    };
  }

  cancel(projectRoot: string, snapshot: ExchangeSnapshot): void {
    this.active.get(this.key(projectRoot, snapshot))?.controller.abort();
  }

  cancelByIds(projectRoot: string, projectId: string, storyId: string): void {
    this.active.get(this.keyForIds(projectRoot, projectId, storyId))?.controller.abort();
  }

  cancelAll(): void {
    for (const entry of this.active.values()) entry.controller.abort();
  }

  async run(projectRoot: string, snapshot: ExchangeSnapshot, target: CreativeStageId): Promise<CreativeFlowStatus> {
    const key = this.key(projectRoot, snapshot);
    if (this.active.has(key)) throw new Error('这个作品的空跑正在进行。');
    const controller = new AbortController();
    this.active.set(key, { projectId: snapshot.projectId, controller });
    try {
      const initial = createCheckpoint(snapshot);
      const stored = this.read(key);
      const previous = stored && checkpointMatches(stored, initial) ? stored : initial;
      const stages = [...previous.stages];
      const checkpoint = { ...previous, stages };
      const required = new Set<CreativeStageId>([target]);
      for (const [id, , dependsOn] of [...CREATIVE_STAGES].reverse()) {
        if (required.has(id)) for (const dependency of dependsOn) required.add(dependency);
      }
      for (const [index, definition] of CREATIVE_STAGES.entries()) {
        const [id, , , , label] = definition;
        const stage = stages[index]!;
        if (!required.has(id) || stage.status === 'SIMULATED') continue;
        try {
          controller.signal.throwIfAborted();
          if (id === 'C16' && !(await this.inspectDirector()).length) throw new Error('Director Core not ready');
          const result = await this.runner.run({
            ...stage, artifact: '占位 · ' + label, gaps: fixtureGaps[id] ?? ['仅验证调度与占位结构'],
          }, controller.signal);
          controller.signal.throwIfAborted();
          stages[index] = { ...stage, ...result, status: 'SIMULATED' };
        } catch {
          stages[index] = {
            ...stage, status: controller.signal.aborted ? 'CANCELLED' : 'FAILED', artifact: null,
            gaps: [controller.signal.aborted ? '运行已取消，可从此阶段恢复' : '阶段未完成，可从此阶段重试'],
          };
          this.save(key, checkpoint);
          break;
        }
        this.save(key, checkpoint);
      }
    } finally {
      this.active.delete(key);
    }
    return this.status(projectRoot, snapshot);
  }
}
