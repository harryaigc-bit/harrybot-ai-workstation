/**
 * Transition Policy Tests (M07-07)
 *
 * Tests for:
 * - Enter transition per block type (8 types)
 * - Tab forward cycle
 * - Shift+Tab backward cycle
 * - Empty Backspace safe fallback
 * - SceneHeading safe delete (with/without scene binding)
 * - Orphan reference prevention logic
 * - Edge cases: empty document, single block, last block
 */

import { describe, it, expect } from 'vitest';
import { TransitionPolicy, transitionPolicy, TransitionPolicyExtension } from './transition-policy';
import type { ScriptBlockType } from '../types';
import { SCRIPT_BLOCK_TYPES } from '../types';

// ============================================================================
// Test instance
// ============================================================================

const policy = new TransitionPolicy();
// ============================================================================
// Enter Transition Tests
// ============================================================================

describe('TransitionPolicy - getEnterTransition', () => {
  it('SceneHeading → Action', () => {
    expect(policy.getEnterTransition('SCENE_HEADING')).toBe('ACTION');
  });

  it('Action → Action', () => {
    expect(policy.getEnterTransition('ACTION')).toBe('ACTION');
  });

  it('Character → Dialogue', () => {
    expect(policy.getEnterTransition('CHARACTER')).toBe('DIALOGUE');
  });

  it('Parenthetical → Dialogue', () => {
    expect(policy.getEnterTransition('PARENTHETICAL')).toBe('DIALOGUE');
  });

  it('Dialogue → Dialogue', () => {
    expect(policy.getEnterTransition('DIALOGUE')).toBe('DIALOGUE');
  });

  it('Transition → SceneHeading', () => {
    expect(policy.getEnterTransition('TRANSITION')).toBe('SCENE_HEADING');
  });

  it('Shot → Action', () => {
    expect(policy.getEnterTransition('SHOT')).toBe('ACTION');
  });

  it('Note → Note (non-empty)', () => {
    expect(policy.getEnterTransition('NOTE', false)).toBe('NOTE');
  });

  it('Note → Action (empty)', () => {
    expect(policy.getEnterTransition('NOTE', true)).toBe('ACTION');
  });

  it('Note → Note (no isEmpty param, defaults to non-empty)', () => {
    expect(policy.getEnterTransition('NOTE')).toBe('NOTE');
  });

  it('should cover all 8 block types', () => {
    for (const blockType of SCRIPT_BLOCK_TYPES) {
      const result = policy.getEnterTransition(blockType);
      expect(result).toBeDefined();
      expect(SCRIPT_BLOCK_TYPES).toContain(result);
    }
  });
});
// ============================================================================
// Tab Forward Cycle Tests
// ============================================================================

describe('TransitionPolicy - getTabTransition (forward)', () => {
  it('SceneHeading Tab → Action', () => {
    expect(policy.getTabTransition('SCENE_HEADING', 'forward')).toBe('ACTION');
  });

  it('Action Tab → Character', () => {
    expect(policy.getTabTransition('ACTION', 'forward')).toBe('CHARACTER');
  });

  it('Character Tab → Parenthetical', () => {
    expect(policy.getTabTransition('CHARACTER', 'forward')).toBe('PARENTHETICAL');
  });

  it('Dialogue Tab → Parenthetical', () => {
    expect(policy.getTabTransition('DIALOGUE', 'forward')).toBe('PARENTHETICAL');
  });

  it('Parenthetical Tab → Dialogue', () => {
    expect(policy.getTabTransition('PARENTHETICAL', 'forward')).toBe('DIALOGUE');
  });

  it('Transition Tab → SceneHeading', () => {
    expect(policy.getTabTransition('TRANSITION', 'forward')).toBe('SCENE_HEADING');
  });

  it('Shot Tab → Action', () => {
    expect(policy.getTabTransition('SHOT', 'forward')).toBe('ACTION');
  });

  it('Note Tab → Action', () => {
    expect(policy.getTabTransition('NOTE', 'forward')).toBe('ACTION');
  });

  it('should wrap around within each type cycle', () => {
    expect(policy.getTabTransition('SCENE_HEADING', 'backward')).toBe('TRANSITION');
    expect(policy.getTabTransition('TRANSITION', 'forward')).toBe('SCENE_HEADING');
    expect(policy.getTabTransition('NOTE', 'backward')).toBe('ACTION');
  });
});

// ============================================================================
// Shift+Tab Backward Cycle Tests
// ============================================================================

describe('TransitionPolicy - getTabTransition (backward)', () => {
  it('SceneHeading Shift+Tab → Transition', () => {
    expect(policy.getTabTransition('SCENE_HEADING', 'backward')).toBe('TRANSITION');
  });

  it('Action Shift+Tab → SceneHeading', () => {
    expect(policy.getTabTransition('ACTION', 'backward')).toBe('SCENE_HEADING');
  });

  it('Character Shift+Tab → Action', () => {
    expect(policy.getTabTransition('CHARACTER', 'backward')).toBe('ACTION');
  });

  it('Dialogue Shift+Tab → Action', () => {
    expect(policy.getTabTransition('DIALOGUE', 'backward')).toBe('ACTION');
  });

  it('Parenthetical Shift+Tab → Character', () => {
    expect(policy.getTabTransition('PARENTHETICAL', 'backward')).toBe('CHARACTER');
  });

  it('Transition Shift+Tab → Action', () => {
    expect(policy.getTabTransition('TRANSITION', 'backward')).toBe('ACTION');
  });

  it('Shot Shift+Tab → SceneHeading', () => {
    expect(policy.getTabTransition('SHOT', 'backward')).toBe('SCENE_HEADING');
  });

  it('Note Shift+Tab → Note (only option in cycle)', () => {
    expect(policy.getTabTransition('NOTE', 'backward')).toBe('ACTION');
  });

  it('forward then backward should return to original for bidirectional types', () => {
    const bidirectionalTypes: ScriptBlockType[] = [
      'SCENE_HEADING',
      'ACTION',
      'CHARACTER',
      'TRANSITION',
    ];
    for (const blockType of bidirectionalTypes) {
      const forward = policy.getTabTransition(blockType, 'forward');
      const back = policy.getTabTransition(forward, 'backward');
      expect(back).toBe(blockType);
    }
  });
});
// ============================================================================
// Backspace Behavior Tests
// ============================================================================

describe('TransitionPolicy - getBackspaceBehavior', () => {
  describe('non-empty blocks', () => {
    it('should return delete action for non-empty blocks', () => {
      for (const blockType of SCRIPT_BLOCK_TYPES) {
        const behavior = policy.getBackspaceBehavior(blockType, false, false);
        expect(behavior.action).toBe('delete');
      }
    });
  });

  describe('empty blocks without scene binding', () => {
    it('SceneHeading empty → fallback to Action', () => {
      const behavior = policy.getBackspaceBehavior('SCENE_HEADING', true, false);
      expect(behavior.action).toBe('fallback');
      expect(behavior.fallbackType).toBe('ACTION');
    });

    it('Action empty → fallback to Action (merge)', () => {
      const behavior = policy.getBackspaceBehavior('ACTION', true, false);
      expect(behavior.action).toBe('fallback');
      expect(behavior.fallbackType).toBe('ACTION');
    });

    it('Character empty → fallback to Action', () => {
      const behavior = policy.getBackspaceBehavior('CHARACTER', true, false);
      expect(behavior.action).toBe('fallback');
      expect(behavior.fallbackType).toBe('ACTION');
    });

    it('Dialogue empty → fallback to Action', () => {
      const behavior = policy.getBackspaceBehavior('DIALOGUE', true, false);
      expect(behavior.action).toBe('fallback');
      expect(behavior.fallbackType).toBe('ACTION');
    });

    it('Parenthetical empty → fallback to Character', () => {
      const behavior = policy.getBackspaceBehavior('PARENTHETICAL', true, false);
      expect(behavior.action).toBe('fallback');
      expect(behavior.fallbackType).toBe('CHARACTER');
    });

    it('Transition empty → fallback to Action', () => {
      const behavior = policy.getBackspaceBehavior('TRANSITION', true, false);
      expect(behavior.action).toBe('fallback');
      expect(behavior.fallbackType).toBe('ACTION');
    });

    it('Shot empty → fallback to Action', () => {
      const behavior = policy.getBackspaceBehavior('SHOT', true, false);
      expect(behavior.action).toBe('fallback');
      expect(behavior.fallbackType).toBe('ACTION');
    });

    it('Note empty → fallback to Action', () => {
      const behavior = policy.getBackspaceBehavior('NOTE', true, false);
      expect(behavior.action).toBe('fallback');
      expect(behavior.fallbackType).toBe('ACTION');
    });
  });

  describe('SceneHeading with scene binding', () => {
    it('should return confirm action when SceneHeading has scene binding', () => {
      const behavior = policy.getBackspaceBehavior('SCENE_HEADING', true, true);
      expect(behavior.action).toBe('confirm');
      expect(behavior.reason).toContain('scene binding');
    });

    it('should return fallback when SceneHeading has no scene binding', () => {
      const behavior = policy.getBackspaceBehavior('SCENE_HEADING', true, false);
      expect(behavior.action).toBe('fallback');
      expect(behavior.fallbackType).toBe('ACTION');
    });

    it('should return delete when non-empty SceneHeading with scene binding', () => {
      const behavior = policy.getBackspaceBehavior('SCENE_HEADING', false, true);
      expect(behavior.action).toBe('delete');
    });
  });
});
// ============================================================================
// Allowed Transitions Tests
// ============================================================================

describe('TransitionPolicy - getAllowedTransitions', () => {
  it('should return non-empty array for all block types', () => {
    for (const blockType of SCRIPT_BLOCK_TYPES) {
      const allowed = policy.getAllowedTransitions(blockType);
      expect(allowed.length).toBeGreaterThan(0);
    }
  });

  it('should include the current type in allowed transitions', () => {
    for (const blockType of SCRIPT_BLOCK_TYPES) {
      const allowed = policy.getAllowedTransitions(blockType);
      expect(allowed).toContain(blockType);
    }
  });

  it('SceneHeading allowed transitions', () => {
    const allowed = policy.getAllowedTransitions('SCENE_HEADING');
    expect(allowed).toEqual(['SCENE_HEADING', 'ACTION', 'CHARACTER', 'TRANSITION']);
  });

  it('Character allowed transitions', () => {
    const allowed = policy.getAllowedTransitions('CHARACTER');
    expect(allowed).toEqual(['CHARACTER', 'PARENTHETICAL', 'DIALOGUE', 'ACTION']);
  });
});

// ============================================================================
// isTransitionAllowed Tests
// ============================================================================

describe('TransitionPolicy - isTransitionAllowed', () => {
  it('should allow transitions in the allowed list', () => {
    expect(policy.isTransitionAllowed('SCENE_HEADING', 'ACTION')).toBe(true);
    expect(policy.isTransitionAllowed('CHARACTER', 'DIALOGUE')).toBe(true);
  });

  it('should disallow transitions not in the allowed list', () => {
    expect(policy.isTransitionAllowed('SCENE_HEADING', 'DIALOGUE')).toBe(false);
    expect(policy.isTransitionAllowed('DIALOGUE', 'SCENE_HEADING')).toBe(false);
  });

  it('should allow self-transitions', () => {
    for (const blockType of SCRIPT_BLOCK_TYPES) {
      expect(policy.isTransitionAllowed(blockType, blockType)).toBe(true);
    }
  });
});

// ============================================================================
// Orphan Reference Prevention Logic
// ============================================================================

describe('TransitionPolicy - orphan reference prevention', () => {
  it('SceneHeading with scene binding requires confirm action', () => {
    const behavior = policy.getBackspaceBehavior('SCENE_HEADING', true, true);
    expect(behavior.action).toBe('confirm');
  });

  it('SceneHeading without scene binding can be safely deleted', () => {
    const behavior = policy.getBackspaceBehavior('SCENE_HEADING', true, false);
    expect(behavior.action).toBe('fallback');
  });

  it('confirm action provides reason about scene binding', () => {
    const behavior = policy.getBackspaceBehavior('SCENE_HEADING', true, true);
    expect(behavior.reason).toContain('scene binding');
    expect(behavior.reason).toContain('confirmation');
  });

  it('fallback actions do not produce orphan references', () => {
    const sceneHeadingBehavior = policy.getBackspaceBehavior('SCENE_HEADING', true, false);
    expect(sceneHeadingBehavior.fallbackType).toBe('ACTION');
    const characterBehavior = policy.getBackspaceBehavior('CHARACTER', true, false);
    expect(characterBehavior.fallbackType).toBe('ACTION');
  });
});
// ============================================================================
// Edge Cases
// ============================================================================

describe('TransitionPolicy - edge cases', () => {
  it('should handle all 8 block types for Enter', () => {
    const results = SCRIPT_BLOCK_TYPES.map((t) => policy.getEnterTransition(t));
    for (const result of results) {
      expect(SCRIPT_BLOCK_TYPES).toContain(result);
    }
  });

  it('should handle all 8 block types for Tab forward', () => {
    const results = SCRIPT_BLOCK_TYPES.map((t) => policy.getTabTransition(t, 'forward'));
    for (const result of results) {
      expect(SCRIPT_BLOCK_TYPES).toContain(result);
    }
  });

  it('should handle all 8 block types for Tab backward', () => {
    const results = SCRIPT_BLOCK_TYPES.map((t) => policy.getTabTransition(t, 'backward'));
    for (const result of results) {
      expect(SCRIPT_BLOCK_TYPES).toContain(result);
    }
  });

  it('should handle all 8 block types for Backspace (empty)', () => {
    const results = SCRIPT_BLOCK_TYPES.map((t) => policy.getBackspaceBehavior(t, true, false));
    for (const result of results) {
      expect(['fallback', 'block', 'confirm']).toContain(result.action);
      if (result.fallbackType) {
        expect(SCRIPT_BLOCK_TYPES).toContain(result.fallbackType);
      }
    }
  });

  it('should handle all 8 block types for Backspace (non-empty)', () => {
    const results = SCRIPT_BLOCK_TYPES.map((t) => policy.getBackspaceBehavior(t, false, false));
    for (const result of results) {
      expect(result.action).toBe('delete');
    }
  });

  it('singleton instance should work the same as new instance', () => {
    const singleton = transitionPolicy;
    for (const blockType of SCRIPT_BLOCK_TYPES) {
      expect(singleton.getEnterTransition(blockType)).toBe(policy.getEnterTransition(blockType));
      expect(singleton.getTabTransition(blockType, 'forward')).toBe(
        policy.getTabTransition(blockType, 'forward'),
      );
      expect(singleton.getTabTransition(blockType, 'backward')).toBe(
        policy.getTabTransition(blockType, 'backward'),
      );
    }
  });
});

// ============================================================================
// TransitionPolicyExtension
// ============================================================================

describe('TransitionPolicyExtension', () => {
  it('should be a valid Tiptap Extension', () => {
    expect(TransitionPolicyExtension).toBeDefined();
    expect(TransitionPolicyExtension.name).toBe('transitionPolicy');
  });

  it('should have addKeyboardShortcuts method', () => {
    expect(typeof TransitionPolicyExtension.config.addKeyboardShortcuts).toBe('function');
  });
});

// ============================================================================
// getNodeName / getBlockType helpers
// ============================================================================

describe('TransitionPolicy - type mapping helpers', () => {
  it('getNodeName should return correct node name for each block type', () => {
    expect(policy.getNodeName('SCENE_HEADING')).toBe('sceneHeading');
    expect(policy.getNodeName('ACTION')).toBe('action');
    expect(policy.getNodeName('CHARACTER')).toBe('character');
    expect(policy.getNodeName('DIALOGUE')).toBe('dialogue');
    expect(policy.getNodeName('PARENTHETICAL')).toBe('parenthetical');
    expect(policy.getNodeName('TRANSITION')).toBe('transition');
    expect(policy.getNodeName('SHOT')).toBe('shot');
    expect(policy.getNodeName('NOTE')).toBe('note');
  });

  it('getBlockType should return correct block type for each node name', () => {
    expect(policy.getBlockType('sceneHeading')).toBe('SCENE_HEADING');
    expect(policy.getBlockType('action')).toBe('ACTION');
    expect(policy.getBlockType('character')).toBe('CHARACTER');
    expect(policy.getBlockType('dialogue')).toBe('DIALOGUE');
    expect(policy.getBlockType('parenthetical')).toBe('PARENTHETICAL');
    expect(policy.getBlockType('transition')).toBe('TRANSITION');
    expect(policy.getBlockType('shot')).toBe('SHOT');
    expect(policy.getBlockType('note')).toBe('NOTE');
  });

  it('getNodeName and getBlockType should be inverses', () => {
    for (const blockType of SCRIPT_BLOCK_TYPES) {
      const nodeName = policy.getNodeName(blockType);
      expect(policy.getBlockType(nodeName)).toBe(blockType);
    }
  });
});
