import { parentPort, workerData } from 'node:worker_threads';
import Database from 'better-sqlite3';
import { z } from 'zod';
import { ReferenceLibrary } from '../reference-library/reference-library';
import { AgentError } from './contracts';
import { executeCreativeRun } from './gemini-creative-run';
import type { CreativeAutoDriver } from '../../shared/gemini-creative-run';

const job = workerData as {
  filename: string; projectId: string; ownerId: string; readOnly: boolean;
  raw: Record<string, unknown>; libraryDirectory?: string; localDriver?: CreativeAutoDriver;
};
let db: Database.Database | undefined;
let library: ReferenceLibrary | undefined;
try {
  db = new Database(job.filename, { fileMustExist: true, readonly: job.readOnly });
  db.pragma('foreign_keys = ON');
  if (job.libraryDirectory) library = ReferenceLibrary.open(job.libraryDirectory);
  const result = executeCreativeRun(db, job.projectId, job.ownerId, job.readOnly, job.raw, library, job.localDriver);
  parentPort?.postMessage({ result });
} catch (error) {
  parentPort?.postMessage({ error: {
    message: error instanceof Error ? error.message : String(error),
    ...(error instanceof AgentError ? { code: error.code } : {}),
    ...(error instanceof z.ZodError ? { issues: error.issues } : {}),
  } });
} finally {
  library?.close();
  db?.close();
}
