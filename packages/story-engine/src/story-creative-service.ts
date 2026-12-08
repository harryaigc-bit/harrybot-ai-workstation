import { HairuiboError, STORY_ERROR_CODES } from '@hairuibo/error-codes';
import type { StoryAITaskType, AIProposal } from './types';
import type Database from 'better-sqlite3';
import { StoryService } from './story-service';
import { generateUuid, nowIso } from '@hairuibo/database';
export interface AICapabilityGateway {
  readonly name: string;
  readonly capabilities: readonly AIModelCapability[];
  generateText(
    taskType: StoryAITaskType,
    context: AIGenerationContext,
  ): Promise<AIGenerationResult>;
}
export type AIModelCapability = 'TEXT_GENERATION' | 'STRUCTURED_OUTPUT';
export interface AIGenerationContext {
  readonly projectId: string;
  readonly taskType: StoryAITaskType;
  readonly entityType: string;
  readonly entityId: string;
  readonly existingContent: string | null;
  readonly additionalContext?: string;
}
export interface AIGenerationResult {
  readonly text: string;
  readonly warnings: readonly string[];
  readonly providerTraceId: string | null;
  readonly modelProfileId: string | null;
  readonly providerMetadata: string | null;
}
export class MockAICapabilityGateway implements AICapabilityGateway {
  readonly name = 'MockAICapabilityGateway';
  readonly capabilities: readonly AIModelCapability[] = ['TEXT_GENERATION', 'STRUCTURED_OUTPUT'];
  async generateText(
    taskType: StoryAITaskType,
    context: AIGenerationContext,
  ): Promise<AIGenerationResult> {
    const mockText = this.generateMockText(taskType, context);
    return {
      text: mockText,
      warnings: ['Mock AI output — not real content'],
      providerTraceId: `mock-${generateUuid()}`,
      modelProfileId: 'mock-model-profile',
      providerMetadata: null,
    };
  }
  private generateMockText(taskType: StoryAITaskType, context: AIGenerationContext): string {
    switch (taskType) {
      case 'STORY_LOGLINE':
        return `[Mock Logline] A compelling story about ${context.entityType} ${context.entityId}`;
      case 'STORY_SYNOPSIS':
        return `[Mock Synopsis] This is a mock synopsis for ${context.entityType} ${context.entityId}. The story explores themes of conflict and resolution through carefully crafted scenes.`;
      case 'STORY_PREMISE':
        return `[Mock Premise] What if ${context.entityType} ${context.entityId} could change everything?`;
      case 'STORY_OUTLINE':
        return `[Mock Outline] Act I: Setup. Act II: Confrontation. Act III: Resolution.`;
      case 'SCENE_DESCRIPTION':
        return `[Mock Scene] A dramatic scene with tension and stakes.`;
      case 'BEAT_SUGGESTION':
        return `[Mock Beat] Character takes decisive action.`;
      case 'WORLD_BUILDING':
        return `[Mock World] A richly detailed world with its own rules and culture.`;
      default:
        return `[Mock] ${taskType} for ${context.entityType} ${context.entityId}`;
    }
  }
}
export class StoryCreativeService {
  private readonly storyService: StoryService;
  private readonly gateway: AICapabilityGateway;
  private readonly proposals: Map<string, AIProposal>;
  constructor(db: Database.Database, gateway?: AICapabilityGateway) {
    this.storyService = new StoryService(db);
    this.gateway = gateway ?? new MockAICapabilityGateway();
    this.proposals = new Map();
  }
  async generateLogline(storyId: string, projectId: string): Promise<AIProposal> {
    const story = this.storyService.getStory(storyId, projectId);
    return this.createProposal({
      projectId,
      taskType: 'STORY_LOGLINE',
      entityType: 'STORY',
      entityId: storyId,
      existingContent: story.logline,
    });
  }
  async generateSynopsis(storyId: string, projectId: string): Promise<AIProposal> {
    const story = this.storyService.getStory(storyId, projectId);
    return this.createProposal({
      projectId,
      taskType: 'STORY_SYNOPSIS',
      entityType: 'STORY',
      entityId: storyId,
      existingContent: story.synopsis,
    });
  }
  async generatePremise(storyId: string, projectId: string): Promise<AIProposal> {
    const story = this.storyService.getStory(storyId, projectId);
    return this.createProposal({
      projectId,
      taskType: 'STORY_PREMISE',
      entityType: 'STORY',
      entityId: storyId,
      existingContent: story.synopsis,
    });
  }
  async generateOutlineSuggestion(storyId: string, projectId: string): Promise<AIProposal> {
    this.storyService.getStory(storyId, projectId);
    return this.createProposal({
      projectId,
      taskType: 'STORY_OUTLINE',
      entityType: 'STORY',
      entityId: storyId,
      existingContent: null,
    });
  }
  async generateSceneSuggestion(sceneId: string, projectId: string): Promise<AIProposal> {
    const scene = this.storyService.getScene(sceneId, projectId);
    return this.createProposal({
      projectId,
      taskType: 'SCENE_DESCRIPTION',
      entityType: 'SCENE',
      entityId: sceneId,
      existingContent: scene.summary,
    });
  }
  async generateBeatSuggestion(sceneId: string, projectId: string): Promise<AIProposal> {
    this.storyService.getScene(sceneId, projectId);
    return this.createProposal({
      projectId,
      taskType: 'BEAT_SUGGESTION',
      entityType: 'SCENE',
      entityId: sceneId,
      existingContent: null,
    });
  }
  applyProposal(proposalId: string, projectId: string): void {
    const proposal = this.proposals.get(proposalId);
    if (!proposal) {
      throw new HairuiboError(
        STORY_ERROR_CODES.STORY_AI_PROPOSAL_INVALID_TARGET,
        `Proposal not found: ${proposalId}`,
        { proposalId },
      );
    }
    if (proposal.projectId !== projectId) {
      throw new HairuiboError(
        STORY_ERROR_CODES.STORY_CROSS_PROJECT_REFERENCE,
        `Proposal belongs to different project`,
        { proposalId, expectedProjectId: projectId, actualProjectId: proposal.projectId },
      );
    }
    if (proposal.status === 'STALE') {
      throw new HairuiboError(
        STORY_ERROR_CODES.STORY_AI_PROPOSAL_STALE,
        `Proposal is stale: ${proposalId}`,
        { proposalId },
      );
    }
    if (proposal.status !== 'PENDING') {
      throw new HairuiboError(
        STORY_ERROR_CODES.STORY_AI_PROPOSAL_INVALID_TARGET,
        `Proposal already ${proposal.status}: ${proposalId}`,
        { proposalId, status: proposal.status },
      );
    }
    this.applyProposalContent(proposal);
    const updated: AIProposal = { ...proposal, status: 'APPLIED' };
    this.proposals.set(proposalId, updated);
  }
  rejectProposal(proposalId: string): void {
    const proposal = this.proposals.get(proposalId);
    if (!proposal) {
      throw new HairuiboError(
        STORY_ERROR_CODES.STORY_AI_PROPOSAL_INVALID_TARGET,
        `Proposal not found: ${proposalId}`,
        { proposalId },
      );
    }
    const updated: AIProposal = { ...proposal, status: 'REJECTED' };
    this.proposals.set(proposalId, updated);
  }
  checkStale(proposalId: string): boolean {
    const proposal = this.proposals.get(proposalId);
    if (!proposal || proposal.status !== 'PENDING') return false;
    if (proposal.originalChecksum) {
      const currentContent = this.getCurrentContent(proposal);
      if (
        currentContent !== null &&
        this.simpleChecksum(currentContent) !== proposal.originalChecksum
      ) {
        const updated: AIProposal = { ...proposal, status: 'STALE' };
        this.proposals.set(proposalId, updated);
        return true;
      }
    }
    return false;
  }
  getProposal(proposalId: string): AIProposal | undefined {
    return this.proposals.get(proposalId);
  }
  private async createProposal(context: AIGenerationContext): Promise<AIProposal> {
    if (!this.gateway.capabilities.includes('TEXT_GENERATION')) {
      throw new HairuiboError(
        STORY_ERROR_CODES.STORY_AI_CAPABILITY_UNAVAILABLE,
        `Gateway does not support TEXT_GENERATION`,
        { gateway: this.gateway.name },
      );
    }
    const result = await this.gateway.generateText(context.taskType, context);
    const proposal: AIProposal = {
      id: generateUuid(),
      requestId: null,
      projectId: context.projectId,
      taskType: context.taskType,
      entityType: context.entityType,
      entityId: context.entityId,
      original: context.existingContent,
      originalChecksum: context.existingContent
        ? this.simpleChecksum(context.existingContent)
        : null,
      proposed: result.text,
      warnings: result.warnings,
      status: 'PENDING',
      providerTraceId: result.providerTraceId,
      modelProfileId: result.modelProfileId,
      providerMetadata: result.providerMetadata,
      createdAt: nowIso(),
    };
    this.proposals.set(proposal.id, proposal);
    return proposal;
  }
  private applyProposalContent(proposal: AIProposal): void {
    switch (proposal.entityType) {
      case 'STORY':
        this.storyService.updateStory(proposal.entityId, proposal.projectId, {
          logline: proposal.taskType === 'STORY_LOGLINE' ? proposal.proposed : undefined,
          synopsis: proposal.taskType === 'STORY_SYNOPSIS' ? proposal.proposed : undefined,
        });
        break;
      case 'SCENE':
        this.storyService.updateScene(proposal.entityId, proposal.projectId, {
          summary: proposal.proposed,
        });
        break;
      default:
        break;
    }
  }
  private getCurrentContent(proposal: AIProposal): string | null {
    try {
      switch (proposal.entityType) {
        case 'STORY': {
          const story = this.storyService.getStory(proposal.entityId, proposal.projectId);
          return story.logline ?? story.synopsis;
        }
        case 'SCENE': {
          const scene = this.storyService.getScene(proposal.entityId, proposal.projectId);
          return scene.summary;
        }
        default:
          return null;
      }
    } catch {
      return null;
    }
  }
  private simpleChecksum(text: string): string {
    let hash = 0;
    for (let i = 0; i < text.length; i++) {
      const char = text.charCodeAt(i);
      hash = (hash << 5) - hash + char;
      hash |= 0;
    }
    return hash.toString(36);
  }
}
