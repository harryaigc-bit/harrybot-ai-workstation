/**
 * File-system orchestrator: reads a GLB/GLTF file and a Morph Manifest JSON
 * file from disk, runs every check, and produces the aggregate preflight
 * report. Pure check logic lives in glb-checks / manifest-checks /
 * cross-check — this module only owns I/O.
 */

import { readFile } from 'node:fs/promises';

import { runCrossCheck } from './cross-check';
import { runGlbChecks } from './glb-checks';
import { runManifestChecks } from './manifest-checks';
import { buildPreflightReport } from './preflight-report';
import type {
  CheckResult,
  GlbCheckReport,
  ManifestCheckOptions,
  ManifestCheckReport,
  PreflightReport,
} from './types';

async function readGlbCheckReport(glbPath: string): Promise<GlbCheckReport> {
  let bytes: Buffer;
  try {
    bytes = await readFile(glbPath);
  } catch {
    const existsCheck: CheckResult = {
      id: 'GLB_FILE_EXISTS',
      status: 'FAIL',
      message: `File not found: ${glbPath}`,
    };
    return { checks: [existsCheck], document: null };
  }
  const existsCheck: CheckResult = {
    id: 'GLB_FILE_EXISTS',
    status: 'PASS',
    message: `File found: ${glbPath}`,
  };
  const report = runGlbChecks(bytes);
  return { checks: [existsCheck, ...report.checks], document: report.document };
}

async function readManifestCheckReport(
  manifestPath: string,
  options: ManifestCheckOptions,
): Promise<ManifestCheckReport> {
  let text: string;
  try {
    text = await readFile(manifestPath, 'utf-8');
  } catch {
    const existsCheck: CheckResult = {
      id: 'MANIFEST_FILE_EXISTS',
      status: 'FAIL',
      message: `File not found: ${manifestPath}`,
    };
    return { checks: [existsCheck], document: null };
  }
  const existsCheck: CheckResult = {
    id: 'MANIFEST_FILE_EXISTS',
    status: 'PASS',
    message: `File found: ${manifestPath}`,
  };
  const report = runManifestChecks(text, options);
  return { checks: [existsCheck, ...report.checks], document: report.document };
}

export type RunPreflightOptions = ManifestCheckOptions;

/** Run the full FACS Head Asset preflight against a GLB/GLTF file and a Morph Manifest file. */
export async function runPreflight(
  glbPath: string,
  manifestPath: string,
  options: RunPreflightOptions = {},
): Promise<PreflightReport> {
  const [glb, manifest] = await Promise.all([
    readGlbCheckReport(glbPath),
    readManifestCheckReport(manifestPath, options),
  ]);

  const glbNames = glb.document?.morphTargetNames ?? [];
  const manifestNames =
    manifest.document?.morphs
      .map((entry) => entry.morphName)
      .filter((name) => name.trim() !== '') ?? [];
  const crossCheck = runCrossCheck(glbNames, manifestNames);

  return buildPreflightReport({ glbPath, manifestPath, glb, manifest, crossCheck });
}
