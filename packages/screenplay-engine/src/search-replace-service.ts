/**
 * Search/Replace Service (M07-14)
 *
 * Text search and replace within script documents.
 *
 * Architecture:
 * - Constructor takes (blockRepo, logger) via dependency injection
 * - Search operates on ScriptBlock.text fields loaded from repository
 * - Replace updates individual block text via repository
 * - No ProseMirror transaction involvement at this layer (that's Editor layer)
 * - No direct DOM manipulation
 *
 * Features:
 * - Scope: CURRENT_SCENE, CURRENT_SCRIPT, ALL_SCRIPTS
 * - Options: caseSensitive, wholeWord
 * - Navigation: searchNext, searchPrevious
 * - Replace: single replace, replaceAll
 */

import type { ILogger } from '@hairuibo/logger';
import { ScriptBlockRepository } from './script-block-repository';
import type { ScriptBlock, ScriptBlockType } from './types';
import { assertDefined } from '@hairuibo/shared-types';

// ============================================================================
// Types
// ============================================================================

/** Search scope options */
export type SearchScope = 'CURRENT_SCENE' | 'CURRENT_SCRIPT' | 'ALL_SCRIPTS';

/** Options for search operations */
export interface SearchOptions {
  text: string;
  caseSensitive?: boolean;
  wholeWord?: boolean;
  scope: SearchScope;
  sceneId?: string; // for CURRENT_SCENE scope
}

/** A single search match */
export interface SearchResult {
  blockId: string;
  blockType: ScriptBlockType;
  matchStart: number;
  matchEnd: number;
  matchedText: string;
  sceneId?: string;
}

/** Options for replace operations (extends search options) */
export interface ReplaceOptions extends SearchOptions {
  replacementText: string;
}

// ============================================================================
// Service
// ============================================================================

export class SearchReplaceService {
  constructor(
    private blockRepo: ScriptBlockRepository,
    private logger: ILogger,
  ) {}

  // ========================================================================
  // Search
  // ========================================================================

  /**
   * Search for all occurrences of text within the specified scope.
   */
  async search(documentId: string, options: SearchOptions): Promise<SearchResult[]> {
    this.logger.info('SearchReplaceService.search', {
      documentId,
      scope: options.scope,
      text: options.text,
    });

    if (!options.text) {
      return [];
    }

    const blocks = this.getBlocksForScope(documentId, options);
    const results: SearchResult[] = [];

    for (const block of blocks) {
      const matches = this.findMatchesInText(block.text, options);
      for (const match of matches) {
        results.push({
          blockId: block.id,
          blockType: block.type,
          matchStart: match.start,
          matchEnd: match.end,
          matchedText: match.text,
          sceneId: block.sceneId ?? undefined,
        });
      }
    }

    return results;
  }

  /**
   * Find the next match after the given position.
   */
  async searchNext(
    documentId: string,
    options: SearchOptions,
    currentBlockId: string,
    currentOffset: number,
  ): Promise<SearchResult | null> {
    this.logger.info('SearchReplaceService.searchNext', {
      documentId,
      currentBlockId,
      currentOffset,
    });

    if (!options.text) {
      return null;
    }

    const blocks = this.getBlocksForScope(documentId, options);
    let foundCurrentBlock = false;

    for (const block of blocks) {
      const matches = this.findMatchesInText(block.text, options);

      if (!foundCurrentBlock) {
        if (block.id === currentBlockId) {
          foundCurrentBlock = true;
          // Find first match after currentOffset in the current block
          const nextMatch = matches.find((m) => m.start > currentOffset);
          if (nextMatch) {
            return {
              blockId: block.id,
              blockType: block.type,
              matchStart: nextMatch.start,
              matchEnd: nextMatch.end,
              matchedText: nextMatch.text,
              sceneId: block.sceneId ?? undefined,
            };
          }
        }
        continue;
      }

      // Return first match in subsequent blocks
      if (matches.length > 0) {
        const firstMatch = assertDefined(
          matches[0],
          'Expected defined value (matches[0]) in search-replace-service.ts',
        );
        return {
          blockId: block.id,
          blockType: block.type,
          matchStart: firstMatch.start,
          matchEnd: firstMatch.end,
          matchedText: firstMatch.text,
          sceneId: block.sceneId ?? undefined,
        };
      }
    }

    // Wrap around: search from beginning
    for (const block of blocks) {
      if (block.id === currentBlockId) {
        // Only search before currentOffset in the current block
        const matches = this.findMatchesInText(block.text, options);
        const beforeMatch = matches.find((m) => m.start < currentOffset);
        if (beforeMatch) {
          return {
            blockId: block.id,
            blockType: block.type,
            matchStart: beforeMatch.start,
            matchEnd: beforeMatch.end,
            matchedText: beforeMatch.text,
            sceneId: block.sceneId ?? undefined,
          };
        }
        break;
      }

      const matches = this.findMatchesInText(block.text, options);
      if (matches.length > 0) {
        const firstMatch = assertDefined(
          matches[0],
          'Expected defined value (matches[0]) in search-replace-service.ts',
        );
        return {
          blockId: block.id,
          blockType: block.type,
          matchStart: firstMatch.start,
          matchEnd: firstMatch.end,
          matchedText: firstMatch.text,
          sceneId: block.sceneId ?? undefined,
        };
      }
    }

    return null;
  }

  /**
   * Find the previous match before the given position.
   */
  async searchPrevious(
    documentId: string,
    options: SearchOptions,
    currentBlockId: string,
    currentOffset: number,
  ): Promise<SearchResult | null> {
    this.logger.info('SearchReplaceService.searchPrevious', {
      documentId,
      currentBlockId,
      currentOffset,
    });

    if (!options.text) {
      return null;
    }

    const blocks = this.getBlocksForScope(documentId, options);
    let foundCurrentBlock = false;
    let lastMatchBeforeCurrent: SearchResult | null = null;

    // First pass: find match before current position
    for (const block of blocks) {
      if (block.id === currentBlockId) {
        foundCurrentBlock = true;
        const matches = this.findMatchesInText(block.text, options);
        // Find last match before currentOffset in the current block
        const beforeMatch = matches.filter((m) => m.start < currentOffset);
        if (beforeMatch.length > 0) {
          const match = assertDefined(
            beforeMatch[beforeMatch.length - 1],
            'Expected defined value (beforeMatch[beforeMatch.length - 1]) in search-replace-service.ts',
          );
          return {
            blockId: block.id,
            blockType: block.type,
            matchStart: match.start,
            matchEnd: match.end,
            matchedText: match.text,
            sceneId: block.sceneId ?? undefined,
          };
        }
        continue;
      }

      if (!foundCurrentBlock) {
        // Collect matches from blocks before current block
        const matches = this.findMatchesInText(block.text, options);
        if (matches.length > 0) {
          const lastMatch = assertDefined(
            matches[matches.length - 1],
            'Expected defined value (matches[matches.length - 1]) in search-replace-service.ts',
          );
          lastMatchBeforeCurrent = {
            blockId: block.id,
            blockType: block.type,
            matchStart: lastMatch.start,
            matchEnd: lastMatch.end,
            matchedText: lastMatch.text,
            sceneId: block.sceneId ?? undefined,
          };
        }
        continue;
      }
    }

    if (lastMatchBeforeCurrent) {
      return lastMatchBeforeCurrent;
    }

    // Wrap around: search from end
    for (let i = blocks.length - 1; i >= 0; i--) {
      const block = assertDefined(
        blocks[i],
        'Expected defined value (blocks[i]) in search-replace-service.ts',
      );
      const matches = this.findMatchesInText(block.text, options);
      if (matches.length > 0) {
        const lastMatch = assertDefined(
          matches[matches.length - 1],
          'Expected defined value (matches[matches.length - 1]) in search-replace-service.ts',
        );
        return {
          blockId: block.id,
          blockType: block.type,
          matchStart: lastMatch.start,
          matchEnd: lastMatch.end,
          matchedText: lastMatch.text,
          sceneId: block.sceneId ?? undefined,
        };
      }
    }

    return null;
  }

  // ========================================================================
  // Replace
  // ========================================================================

  /**
   * Replace a single match in a block.
   * Returns the updated block.
   */
  async replace(
    documentId: string,
    blockId: string,
    matchStart: number,
    matchEnd: number,
    replacementText: string,
  ): Promise<ScriptBlock> {
    this.logger.info('SearchReplaceService.replace', { documentId, blockId, matchStart, matchEnd });

    const blocks = this.blockRepo.listByDocument(documentId);
    const block = blocks.find((b) => b.id === blockId) ??
      this.blockRepo.listForDocumentProject(documentId).find((b) => b.id === blockId);

    if (!block) {
      throw new Error(`Block not found: ${blockId} in document ${documentId}`);
    }

    const originalText = block.text;
    const newText =
      originalText.substring(0, matchStart) + replacementText + originalText.substring(matchEnd);

    const updated = this.blockRepo.update(blockId, { text: newText });
    return updated;
  }

  /**
   * Replace all occurrences in the specified scope.
   * Returns count of replacements and affected block IDs.
   */
  async replaceAll(
    documentId: string,
    options: ReplaceOptions,
  ): Promise<{ count: number; affectedBlockIds: string[] }> {
    this.logger.info('SearchReplaceService.replaceAll', {
      documentId,
      scope: options.scope,
      text: options.text,
    });

    if (!options.text) {
      return { count: 0, affectedBlockIds: [] };
    }

    const blocks = this.getBlocksForScope(documentId, options);
    let totalCount = 0;
    const affectedBlockIds: string[] = [];

    for (const block of blocks) {
      const { newText, count } = this.replaceAllInText(block.text, options);

      if (count > 0) {
        this.blockRepo.update(block.id, { text: newText });
        totalCount += count;
        affectedBlockIds.push(block.id);
      }
    }

    return { count: totalCount, affectedBlockIds };
  }

  // ========================================================================
  // Internal Helpers
  // ========================================================================

  /**
   * Get blocks filtered by search scope.
   */
  private getBlocksForScope(documentId: string, options: SearchOptions): ScriptBlock[] {
    const allBlocks = this.blockRepo.listByDocument(documentId);

    switch (options.scope) {
      case 'CURRENT_SCENE':
        if (!options.sceneId) {
          return allBlocks;
        }
        return allBlocks.filter((b) => b.sceneId === options.sceneId);

      case 'CURRENT_SCRIPT':
        return allBlocks;

      case 'ALL_SCRIPTS':
        return this.blockRepo.listForDocumentProject(documentId);

      default:
        return allBlocks;
    }
  }

  /**
   * Find all matches of the search text in a string.
   */
  private findMatchesInText(
    text: string,
    options: SearchOptions,
  ): Array<{ start: number; end: number; text: string }> {
    const matches: Array<{ start: number; end: number; text: string }> = [];
    const searchText = options.text;

    if (!searchText) {
      return matches;
    }

    let flags = 'g';
    if (!options.caseSensitive) {
      flags += 'i';
    }

    const pattern = this.escapeRegex(searchText);
    const boundaries = new Set<number>();
    if (options.wholeWord) {
      for (const part of new Intl.Segmenter('zh', { granularity: 'word' }).segment(text)) {
        boundaries.add(part.index);
      }
      boundaries.add(text.length);
    }
    try {
      const regex = new RegExp(pattern, flags);
      let match: RegExpExecArray | null;

      while ((match = regex.exec(text)) !== null) {
        if (options.wholeWord && (!boundaries.has(match.index) || !boundaries.has(match.index + match[0].length))) {
          regex.lastIndex = match.index + 1;
          continue;
        }
        matches.push({
          start: match.index,
          end: match.index + match[0].length,
          text: match[0],
        });

        // Prevent infinite loop for zero-length matches
        if (match[0].length === 0) {
          regex.lastIndex++;
        }
      }
    } catch {
      // Invalid regex pattern — return no matches
      this.logger.warn('SearchReplaceService: invalid regex pattern', { pattern });
    }

    return matches;
  }

  /**
   * Replace all occurrences in a text string.
   */
  private replaceAllInText(
    text: string,
    options: ReplaceOptions,
  ): { newText: string; count: number } {
    const matches = this.findMatchesInText(text, options);

    if (matches.length === 0) {
      return { newText: text, count: 0 };
    }

    // Replace from end to start to preserve offsets
    let result = text;
    for (let i = matches.length - 1; i >= 0; i--) {
      const match = assertDefined(
        matches[i],
        'Expected defined value (matches[i]) in search-replace-service.ts',
      );
      result =
        result.substring(0, match.start) + options.replacementText + result.substring(match.end);
    }

    return { newText: result, count: matches.length };
  }

  /**
   * Escape special regex characters in a string.
   */
  private escapeRegex(str: string): string {
    return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
}
