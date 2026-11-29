/**
 * Expression Authoring IPC handlers (FACS AUTHORING-A) — hairuibo:dbentry:expression-authoring-*
 *
 * Atomic load / save of a whole expression draft for the FACS Authoring Workspace.
 * Main is the trust boundary: the request is re-validated with the shared contract
 * validator, a clean object is rebuilt from the validated values, and the write goes
 * through ExpressionAuthoringService → ExpressionService on the app's existing Global
 * database (so the built-in write guard and every domain validation apply unchanged).
 *
 * Responses are a stable envelope; internal details (paths, stacks, SQL) never reach the
 * Renderer — they are logged in Main only.
 */

import type { DatabaseClient } from '@hairuibo/database';
import { ExpressionAuthoringService } from '@hairuibo/database-entry-core';
import { DB_ERROR_CODES, DATABASE_ENTRY_ERROR_CODES, HairuiboError } from '@hairuibo/error-codes';
import { DATABASE_ENTRY_CHANNELS, validateExpressionDraftContent } from '@hairuibo/ipc-contracts';
import type {
  ExpressionAuthoringErrorCategory,
  ExpressionAuthoringErrorDto,
  ExpressionAuthoringResponse,
  ExpressionDraftContentDto,
  ExpressionDraftRecordDto,
} from '@hairuibo/ipc-contracts';
import { getSharedGlobalDb } from './database-entry-handlers';
import { guardedIpcMain } from './legacy-ipc-boundary';
import { scrubText } from '../facs-knowledge/dto';

type GlobalDb = ReturnType<DatabaseClient['getDb']>;

const MAX_ID_LENGTH = 128;

export interface ExpressionAuthoringDeps {
  readonly getDb: () => Promise<GlobalDb>;
  readonly log?: (message: string, detail?: unknown) => void;
}

function plainObject(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null ? (value as Record<string, unknown>) : null;
}

function invalid(message: string): HairuiboError {
  return new HairuiboError(DATABASE_ENTRY_ERROR_CODES.EXPRESSION_DRAFT_INVALID, message);
}

function readId(value: unknown, what: string): string {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.length > MAX_ID_LENGTH ||
    value.trim() !== value
  )
    throw invalid(`Invalid ${what}`);
  return value;
}

function classify(code: string): ExpressionAuthoringErrorCategory {
  switch (code) {
    case DATABASE_ENTRY_ERROR_CODES.EXPRESSION_DRAFT_INVALID:
      return 'INVALID_INPUT';
    case DATABASE_ENTRY_ERROR_CODES.EXPRESSION_NOT_FOUND:
      return 'NOT_FOUND';
    case DATABASE_ENTRY_ERROR_CODES.EXPRESSION_BUILTIN_READ_ONLY:
    case DATABASE_ENTRY_ERROR_CODES.DELETE_GUARD_BUILTIN_PROTECTED:
      return 'FORBIDDEN';
    default:
      return 'INTERNAL';
  }
}

/** Stable, path-free error DTO for any thrown value. */
export function toAuthoringError(error: unknown): ExpressionAuthoringErrorDto {
  if (error instanceof HairuiboError && error.code.startsWith('HAIRUIBO_DBENTRY_E_')) {
    const category = classify(error.code);
    // Domain validation / guard messages are written for users; other DBENTRY failures stay generic.
    const message =
      category === 'INTERNAL' ? 'Expression operation failed' : scrubText(error.message);
    return { code: error.code, message, category };
  }
  return {
    code: DB_ERROR_CODES.TRANSACTION_FAILED,
    message: 'Expression operation failed',
    category: 'INTERNAL',
  };
}

function ok<T>(data: T): ExpressionAuthoringResponse<T> {
  return { ok: true, data };
}

export class ExpressionAuthoringIpcService {
  constructor(private readonly deps: ExpressionAuthoringDeps) {}

  async load(request: unknown): Promise<ExpressionAuthoringResponse<ExpressionDraftRecordDto>> {
    try {
      const body = plainObject(request);
      if (body === null || Object.keys(body).some((key) => key !== 'expressionId'))
        throw invalid('Invalid load request');
      const id = readId(body['expressionId'], 'expression id');
      const service = new ExpressionAuthoringService(await this.deps.getDb());
      return ok(service.load(id));
    } catch (error) {
      return this.fail('load', error);
    }
  }

  async save(request: unknown): Promise<ExpressionAuthoringResponse<ExpressionDraftRecordDto>> {
    try {
      const body = plainObject(request);
      if (
        body === null ||
        Object.keys(body).some((key) => key !== 'expressionId' && key !== 'content')
      )
        throw invalid('Invalid save request');
      const expressionId =
        body['expressionId'] === null ? null : readId(body['expressionId'], 'expression id');
      const checked = validateExpressionDraftContent(body['content']);
      if (!checked.ok) {
        const first = checked.issues[0];
        return {
          ok: false,
          error: {
            code: DATABASE_ENTRY_ERROR_CODES.EXPRESSION_DRAFT_INVALID,
            message: first ? `${first.path || 'draft'}: ${first.message}` : 'Invalid draft',
            category: 'INVALID_INPUT',
            issues: checked.issues,
          },
        };
      }
      const content: ExpressionDraftContentDto = checked.value;
      const service = new ExpressionAuthoringService(await this.deps.getDb());
      return ok(service.save(expressionId, content));
    } catch (error) {
      return this.fail('save', error);
    }
  }

  private fail(
    operation: string,
    error: unknown,
  ): { ok: false; error: ExpressionAuthoringErrorDto } {
    this.deps.log?.(`expression authoring ${operation} failed`, error);
    return { ok: false, error: toAuthoringError(error) };
  }
}

let service: ExpressionAuthoringIpcService | null = null;

function log(message: string, detail?: unknown): void {
  console.error(`[ExpressionAuthoring] ${message}`, detail);
}

export function getExpressionAuthoringService(): ExpressionAuthoringIpcService {
  service ??= new ExpressionAuthoringIpcService({ getDb: getSharedGlobalDb, log });
  return service;
}

/** Register the two authoring handlers. Safe to call more than once. */
export function registerExpressionAuthoringHandlers(
  target: ExpressionAuthoringIpcService = getExpressionAuthoringService(),
): void {
  const channels = DATABASE_ENTRY_CHANNELS;
  guardedIpcMain.removeHandler(channels.EXPRESSION_AUTHORING_LOAD);
  guardedIpcMain.handle(channels.EXPRESSION_AUTHORING_LOAD, (_event, request: unknown) =>
    target.load(request),
  );
  guardedIpcMain.removeHandler(channels.EXPRESSION_AUTHORING_SAVE);
  guardedIpcMain.handle(channels.EXPRESSION_AUTHORING_SAVE, (_event, request: unknown) =>
    target.save(request),
  );
}
