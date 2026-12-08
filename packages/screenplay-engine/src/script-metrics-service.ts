import type { ILogger } from '@hairuibo/logger';
import { ScriptBlockRepository } from './script-block-repository';
import type { ScriptBlock } from './types';
export interface ScriptMetrics {
  totalWordCount: number;
  currentSceneWordCount: number;
  dialogueWordCount: number;
  actionWordCount: number;
  dialogueRatio: number;
  actionRatio: number;
  characterDialogueCounts: Record<string, number>;
  pageEstimate: number;
  estimatedDuration: number;
}
export interface SceneMetrics {
  wordCount: number;
  dialogueWordCount: number;
  actionWordCount: number;
  characterDialogueCounts: Record<string, number>;
  estimatedDuration: number;
}
const WORDS_PER_PAGE = 250;
const MINUTES_PER_PAGE = 1;
export class ScriptMetricsService {
  constructor(
    private blockRepo: ScriptBlockRepository,
    private logger: ILogger,
  ) {}
  async getMetrics(documentId: string, currentSceneId?: string): Promise<ScriptMetrics> {
    this.logger.info('ScriptMetricsService.getMetrics', { documentId, currentSceneId });
    const blocks = this.blockRepo.listByDocument(documentId);
    const totalWordCount = this.countWordsInBlocks(blocks);
    const dialogueWordCount = this.countWordsByType(blocks, 'DIALOGUE');
    const actionWordCount = this.countWordsByType(blocks, 'ACTION');
    let currentSceneWordCount = 0;
    if (currentSceneId) {
      const sceneBlocks = blocks.filter((b) => b.sceneId === currentSceneId);
      currentSceneWordCount = this.countWordsInBlocks(sceneBlocks);
    }
    const characterDialogueCounts = this.computeCharacterDialogueCounts(blocks);
    const pageEstimate = totalWordCount / WORDS_PER_PAGE;
    const estimatedDuration = pageEstimate * MINUTES_PER_PAGE;
    const dialogueRatio = totalWordCount > 0 ? dialogueWordCount / totalWordCount : 0;
    const actionRatio = totalWordCount > 0 ? actionWordCount / totalWordCount : 0;
    return {
      totalWordCount,
      currentSceneWordCount,
      dialogueWordCount,
      actionWordCount,
      dialogueRatio,
      actionRatio,
      characterDialogueCounts,
      pageEstimate,
      estimatedDuration,
    };
  }
  async getSceneMetrics(documentId: string, sceneId: string): Promise<SceneMetrics> {
    this.logger.info('ScriptMetricsService.getSceneMetrics', { documentId, sceneId });
    const blocks = this.blockRepo.listByDocument(documentId);
    const sceneBlocks = blocks.filter((b) => b.sceneId === sceneId);
    const wordCount = this.countWordsInBlocks(sceneBlocks);
    const dialogueWordCount = this.countWordsByType(sceneBlocks, 'DIALOGUE');
    const actionWordCount = this.countWordsByType(sceneBlocks, 'ACTION');
    const characterDialogueCounts = this.computeCharacterDialogueCounts(sceneBlocks);
    const pageEstimate = wordCount / WORDS_PER_PAGE;
    const estimatedDuration = pageEstimate * MINUTES_PER_PAGE;
    return {
      wordCount,
      dialogueWordCount,
      actionWordCount,
      characterDialogueCounts,
      estimatedDuration,
    };
  }
  private countWords(text: string): number {
    if (!text || text.trim().length === 0) {
      return 0;
    }
    return text.trim().split(/\s+/).length;
  }
  private countWordsInBlocks(blocks: readonly ScriptBlock[]): number {
    let total = 0;
    for (const block of blocks) {
      total += this.countWords(block.text);
    }
    return total;
  }
  private countWordsByType(blocks: readonly ScriptBlock[], type: string): number {
    let total = 0;
    for (const block of blocks) {
      if (block.type === type) {
        total += this.countWords(block.text);
      }
    }
    return total;
  }
  private computeCharacterDialogueCounts(blocks: readonly ScriptBlock[]): Record<string, number> {
    const counts: Record<string, number> = {};
    let currentCharacterId: string | null = null;
    for (const block of blocks) {
      if (block.type === 'CHARACTER') {
        currentCharacterId = this.extractCharacterId(block);
      } else if (block.type === 'DIALOGUE' && currentCharacterId) {
        const wordCount = this.countWords(block.text);
        if (wordCount > 0) {
          counts[currentCharacterId] = (counts[currentCharacterId] ?? 0) + wordCount;
        }
      } else if (block.type === 'SCENE_HEADING' || block.type === 'ACTION') {
        // These block types break the character-dialogue pairing
        // (but parentheticals and notes don't break it)
        // Actually, only a new CHARACTER block changes the current character
        // Let's keep currentCharacterId until a new CHARACTER block appears
        // BUT: scene headings and actions typically break dialogue sequences
        // For simplicity, we keep currentCharacterId until a new CHARACTER block
        // This means parentheticals within dialogue still count for the character
      }
    }
    return counts;
  }
  private extractCharacterId(block: ScriptBlock): string | null {
    if (!block.attrsJson) {
      return null;
    }
    try {
      const attrs = JSON.parse(block.attrsJson) as Record<string, unknown>;
      // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
      return (attrs['characterId'] as string) ?? null;
    } catch {
      this.logger.warn('ScriptMetricsService: failed to parse attrs_json', { blockId: block.id });
      return null;
    }
  }
}
