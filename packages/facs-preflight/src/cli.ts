/**
 * CLI entry point for the FACS Head Asset Preflight Validator.
 *
 * Usage:
 *   pnpm --filter @hairuibo/facs-preflight run preflight --glb <path> --manifest <path> [--out <dir>]
 *
 * Exit code 0 when FACS_HEAD_PREFLIGHT=PASS, 1 otherwise. With --out, writes
 * facs-preflight-report.json and facs-preflight-report.md into that directory.
 *
 * Dev/acceptance tool: intended for Codex/engineers validating a candidate
 * Head Asset submission before F02 begins. Not wired into the desktop app.
 */

import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { renderPreflightReportJson, renderPreflightReportMarkdown } from './preflight-report';
import { runPreflight } from './run-preflight';

interface CliArgs {
  readonly glb: string;
  readonly manifest: string;
  readonly outDir: string | null;
}

function parseArgs(argv: readonly string[]): CliArgs {
  let glb: string | null = null;
  let manifest: string | null = null;
  let outDir: string | null = null;
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--glb') {
      glb = argv[index + 1] ?? null;
      index += 1;
    } else if (arg === '--manifest') {
      manifest = argv[index + 1] ?? null;
      index += 1;
    } else if (arg === '--out') {
      outDir = argv[index + 1] ?? null;
      index += 1;
    }
  }
  if (glb === null || manifest === null) {
    throw new Error('Usage: --glb <path> --manifest <path> [--out <dir>]');
  }
  return { glb, manifest, outDir };
}

async function main(): Promise<number> {
  const args = parseArgs(process.argv.slice(2));
  const report = await runPreflight(args.glb, args.manifest);
  const markdown = renderPreflightReportMarkdown(report);
  const json = renderPreflightReportJson(report);

  if (args.outDir !== null) {
    await mkdir(args.outDir, { recursive: true });
    await writeFile(join(args.outDir, 'facs-preflight-report.json'), json, 'utf-8');
    await writeFile(join(args.outDir, 'facs-preflight-report.md'), markdown, 'utf-8');
  }

  process.stdout.write(markdown);
  process.stdout.write('\n');

  return report.summary.FACS_HEAD_PREFLIGHT === 'PASS' ? 0 : 1;
}

main()
  .then((exitCode) => {
    process.exitCode = exitCode;
  })
  .catch((error: unknown) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
