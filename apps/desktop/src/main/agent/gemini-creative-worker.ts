import { parentPort, workerData } from 'node:worker_threads';
import Database from 'better-sqlite3';
import { z } from 'zod';
import { ReferenceLibrary } from '../reference-library/reference-library';
import { AgentError } from './contracts';
import { executeCreativeRun } from './gemini-creative-run';
import { invokeCreativeWork } from './creative-work';
import { loadDirectorCore } from '@hairuibo/prompt-engine';
import type { CreativeAutoDriver } from '../../shared/gemini-creative-run';

const job = workerData as {
  filename: string;
  projectId: string;
  ownerId: string;
  readOnly: boolean;
  raw: Record<string, unknown>;
  tool?: string;
  libraryDirectory?: string;
  localDriver?: CreativeAutoDriver;
};
async function execute(): Promise<void> {
  let db: Database.Database | undefined;
  let library: ReferenceLibrary | undefined;
  try {
    db = new Database(job.filename, { fileMustExist: true, readonly: job.readOnly });
    db.pragma('busy_timeout = 5000');
    if (!job.readOnly) db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');
    if (job.libraryDirectory) library = ReferenceLibrary.open(job.libraryDirectory);
    const patches = job.raw['patches'] as Record<string, unknown> | undefined;
    const segments = patches?.['segmentAndPromptPatches'];
    const directorCore =
      job.tool === 'save_creative_work' && Array.isArray(segments) && segments.length
        ? await loadDirectorCore()
        : undefined;
    const result = job.tool
      ? invokeCreativeWork(
          db,
          job.projectId,
          job.ownerId,
          job.readOnly,
          job.tool,
          job.raw,
          library,
          directorCore ? { directorCore } : undefined,
        )
      : executeCreativeRun(
          db,
          job.projectId,
          job.ownerId,
          job.readOnly,
          job.raw,
          library,
          job.localDriver,
        );
    parentPort?.postMessage({ result });
  } catch (error) {
    parentPort?.postMessage({
      error: {
        message: error instanceof Error ? error.message : String(error),
        ...(error instanceof AgentError ? { code: error.code } : {}),
        ...(error instanceof z.ZodError ? { issues: error.issues } : {}),
      },
    });
  } finally {
    library?.close();
    db?.close();
  }
}
void execute();
