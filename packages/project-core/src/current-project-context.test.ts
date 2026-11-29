/**
 * Current Project Context / Session State Tests
 *
 * Tests session state management: establish, clear, isOpen, updateContext.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { HairuiboError, PROJECT_ERROR_CODES } from '@hairuibo/error-codes';
import { ProjectSessionState, type CurrentProjectContext } from './current-project-context';

// Mock DatabaseClient — just needs getDb() for type compatibility
function createMockDbClient(): { getDb: () => object } {
  return { getDb: () => ({ prepare: () => ({ run: () => {} }) }) };
}

let state: ProjectSessionState;

const mockContext: CurrentProjectContext = {
  projectId: '550e8400-e29b-41d4-a716-446655440000',
  projectRoot: '/tmp/test-project',
  projectDbPath: '/tmp/test-project/project.db',
  openedAt: '2025-01-01T00:00:00.000Z',
  projectFormatVersion: 1,
  sessionId: 'session-test-123',
  readOnly: false,
};

beforeEach(() => {
  state = new ProjectSessionState();
});

describe('ProjectSessionState', () => {
  describe('initial state', () => {
    it('should have no context initially', () => {
      expect(state.context).toBeNull();
    });

    it('should have no dbClient initially', () => {
      expect(state.dbClient).toBeNull();
    });

    it('should not be open initially', () => {
      expect(state.isOpen).toBe(false);
    });

    it('should not be read-only initially', () => {
      expect(state.isReadOnly).toBe(false);
    });

    it('should throw when getting DB without session', () => {
      expect(() => state.getDb()).toThrow('not open');
    });

    it('throws a typed PROJECT_NOT_OPEN HairuiboError when getting DB without session (F01)', () => {
      try {
        state.getDb();
        throw new Error('expected getDb() to throw');
      } catch (error) {
        expect(error).toBeInstanceOf(HairuiboError);
        expect((error as HairuiboError).code).toBe(PROJECT_ERROR_CODES.PROJECT_NOT_OPEN);
        // Must not leak an absolute path / SQL in this boundary error
        expect((error as Error).message).not.toMatch(/[A-Za-z]:[\\/]|\.db|SQL/i);
      }
    });
  });

  describe('establish', () => {
    it('should establish a session', () => {
      const dbClient = createMockDbClient();
      state.establish(mockContext, dbClient as any);

      expect(state.isOpen).toBe(true);
      expect(state.context).toBe(mockContext);
      expect(state.dbClient).toBe(dbClient);
    });

    it('should throw when establishing while already open', () => {
      const dbClient = createMockDbClient();
      state.establish(mockContext, dbClient as any);

      let caught: unknown;
      try {
        state.establish(mockContext, dbClient as any);
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(HairuiboError);
      expect((caught as Error).message).toContain('already open');
      expect((caught as HairuiboError).code).toBe(PROJECT_ERROR_CODES.PROJECT_ALREADY_OPEN);
    });

    it('should reflect readOnly from context', () => {
      const readOnlyContext: CurrentProjectContext = {
        ...mockContext,
        readOnly: true,
      };
      state.establish(readOnlyContext, createMockDbClient() as any);

      expect(state.isReadOnly).toBe(true);
    });
  });

  describe('clear', () => {
    it('should clear the session state', () => {
      state.establish(mockContext, createMockDbClient() as any);
      expect(state.isOpen).toBe(true);

      const previous = state.clear();

      expect(state.isOpen).toBe(false);
      expect(state.context).toBeNull();
      expect(state.dbClient).toBeNull();
      expect(previous).toBe(mockContext);
    });

    it('should return null when clearing with no session', () => {
      const previous = state.clear();
      expect(previous).toBeNull();
    });

    it('should allow establishing after clear', () => {
      state.establish(mockContext, createMockDbClient() as any);
      state.clear();

      // Should be able to establish again
      const newContext: CurrentProjectContext = {
        ...mockContext,
        projectId: '11111111-2222-3333-4444-555555555555',
        sessionId: 'session-new-456',
      };
      expect(() => state.establish(newContext, createMockDbClient() as any)).not.toThrow();
      expect(state.context?.projectId).toBe('11111111-2222-3333-4444-555555555555');
    });
  });

  describe('updateContext', () => {
    it('should update context fields', () => {
      state.establish(mockContext, createMockDbClient() as any);

      state.updateContext({ projectFormatVersion: 2 });

      expect(state.context?.projectFormatVersion).toBe(2);
      // Other fields should remain unchanged
      expect(state.context?.projectId).toBe(mockContext.projectId);
      expect(state.context?.sessionId).toBe(mockContext.sessionId);
    });

    it('should throw when updating context without session', () => {
      expect(() => state.updateContext({ projectFormatVersion: 2 })).toThrow('no project session');
      try {
        state.updateContext({ projectFormatVersion: 2 });
      } catch (error) {
        expect(error).toBeInstanceOf(HairuiboError);
        expect((error as HairuiboError).code).toBe(PROJECT_ERROR_CODES.PROJECT_NOT_OPEN);
      }
    });

    it('should allow updating readOnly flag', () => {
      state.establish(mockContext, createMockDbClient() as any);
      expect(state.isReadOnly).toBe(false);

      state.updateContext({ readOnly: true });
      expect(state.isReadOnly).toBe(true);
    });
  });

  describe('getDb', () => {
    it('should return DB instance when session is open', () => {
      const mockDb = { prepare: () => ({ run: () => {} }) };
      const dbClient = { getDb: () => mockDb };
      state.establish(mockContext, dbClient as any);

      expect(state.getDb()).toBe(mockDb);
    });
  });
});
