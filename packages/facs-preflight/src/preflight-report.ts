/**
 * Aggregates GLB, Manifest, and cross-check results into the top-level
 * FACS Head Preflight report (gate summary + JSON + Markdown rendering).
 */

import type {
  CheckResult,
  CrossCheckReport,
  GateStatus,
  GlbCheckReport,
  ManifestCheckReport,
  PreflightReport,
  PreflightSummary,
} from './types';

const GLB_PARSE_CHECK_IDS = [
  'GLB_FILE_EXISTS',
  'FORMAT_VALID',
  'GLB_HEADER_VALID',
  'GLTF_PARSEABLE',
  'SCENE_PRESENT',
  'MESH_PRESENT',
  'GEOMETRY_PRESENT',
];

const MORPH_NAMES_CHECK_IDS = [
  'MORPH_TARGET_NAMES',
  'MORPH_NAME_EMPTY',
  'MORPH_NAME_DUPLICATES',
  'MESH_MORPH_CORRESPONDENCE',
];

function gateStatus(checks: readonly CheckResult[], ids: readonly string[]): GateStatus {
  const relevant = checks.filter((c) => ids.includes(c.id));
  return relevant.some((c) => c.status === 'FAIL') ? 'FAIL' : 'PASS';
}

function allPass(checks: readonly CheckResult[]): GateStatus {
  return checks.some((c) => c.status === 'FAIL') ? 'FAIL' : 'PASS';
}

export interface BuildPreflightReportInput {
  readonly glbPath: string;
  readonly manifestPath: string;
  readonly glb: GlbCheckReport;
  readonly manifest: ManifestCheckReport;
  readonly crossCheck: CrossCheckReport;
}

export function buildPreflightReport(input: BuildPreflightReportInput): PreflightReport {
  const glbParse = gateStatus(input.glb.checks, GLB_PARSE_CHECK_IDS);
  const morphNames = gateStatus(input.glb.checks, MORPH_NAMES_CHECK_IDS);
  const manifestSchema = allPass(input.manifest.checks);
  const glbManifestMatch = allPass(input.crossCheck.checks);

  const summary: PreflightSummary = {
    FACS_HEAD_PREFLIGHT:
      glbParse === 'PASS' &&
      morphNames === 'PASS' &&
      manifestSchema === 'PASS' &&
      glbManifestMatch === 'PASS'
        ? 'PASS'
        : 'FAIL',
    GLB_PARSE: glbParse,
    MORPH_NAMES: morphNames,
    MANIFEST_SCHEMA: manifestSchema,
    GLB_MANIFEST_MATCH: glbManifestMatch,
  };

  const failures = [
    ...input.glb.checks,
    ...input.manifest.checks,
    ...input.crossCheck.checks,
  ].filter((c) => c.status === 'FAIL');

  return {
    generatedAt: new Date().toISOString(),
    input: { glbPath: input.glbPath, manifestPath: input.manifestPath },
    summary,
    glb: input.glb,
    manifest: input.manifest,
    crossCheck: input.crossCheck,
    failures,
  };
}

function renderCheckList(title: string, checks: readonly CheckResult[]): string {
  const lines = [`## ${title}`, ''];
  for (const check of checks) {
    lines.push(`- [${check.status}] \`${check.id}\`: ${check.message}`);
  }
  return lines.join('\n');
}

function escapeCell(text: string): string {
  return text.replace(/\|/g, '\\|');
}

function renderMorphTable(report: PreflightReport): string {
  const lines = ['## Morph Cross-Check', ''];
  if (report.crossCheck.entries.length === 0) {
    lines.push('No morph names declared in either source.');
    return lines.join('\n');
  }
  lines.push('| Morph | Status | Note |', '| --- | --- | --- |');
  for (const entry of report.crossCheck.entries) {
    lines.push(
      `| ${escapeCell(entry.morphName)} | ${entry.status} | ${escapeCell(entry.note ?? '')} |`,
    );
  }
  return lines.join('\n');
}

export function renderPreflightReportMarkdown(report: PreflightReport): string {
  const lines: string[] = [];
  lines.push('# FACS Head Asset Preflight Report');
  lines.push('');
  lines.push(`Generated: ${report.generatedAt}`);
  lines.push(`GLB: \`${report.input.glbPath}\``);
  lines.push(`Manifest: \`${report.input.manifestPath}\``);
  lines.push('');
  lines.push('## Summary');
  lines.push('');
  lines.push(`FACS_HEAD_PREFLIGHT=${report.summary.FACS_HEAD_PREFLIGHT}`);
  lines.push(`GLB_PARSE=${report.summary.GLB_PARSE}`);
  lines.push(`MORPH_NAMES=${report.summary.MORPH_NAMES}`);
  lines.push(`MANIFEST_SCHEMA=${report.summary.MANIFEST_SCHEMA}`);
  lines.push(`GLB_MANIFEST_MATCH=${report.summary.GLB_MANIFEST_MATCH}`);
  lines.push('');
  lines.push(renderCheckList('GLB Checks', report.glb.checks));
  lines.push('');
  lines.push(renderCheckList('Manifest Checks', report.manifest.checks));
  lines.push('');
  lines.push(renderCheckList('Cross-Check', report.crossCheck.checks));
  lines.push('');
  lines.push(renderMorphTable(report));
  lines.push('');
  const doc = report.glb.document;
  if (doc !== null) {
    lines.push('## GLB Metadata');
    lines.push('');
    lines.push(`- format: ${doc.format} (glTF ${doc.assetVersion}), ${doc.fileSizeBytes} bytes`);
    lines.push(`- scenes: ${doc.sceneCount}, meshes: ${doc.meshCount}`);
    lines.push(`- morph targets: ${doc.morphTargetNames.length}`);
    lines.push(
      `- materials: ${doc.materialCount}, textures: ${doc.textureCount}, images: ${doc.imageCount}`,
    );
    lines.push(`- vertices: ${doc.vertexCount}, triangles: ${doc.triangleCount}`);
    for (const node of doc.nodeTransforms) {
      const scale = node.scale === null ? 'default' : `[${node.scale.join(', ')}]`;
      const rotation = node.rotation === null ? 'default' : `[${node.rotation.join(', ')}]`;
      lines.push(
        `- node ${node.nodeIndex} (${node.nodeName ?? 'unnamed'}): scale ${scale}, rotation ${rotation}, matrix ${node.hasMatrix ? 'yes' : 'no'}`,
      );
    }
    lines.push('');
  }
  if (report.failures.length > 0) {
    lines.push('## Failures');
    lines.push('');
    for (const failure of report.failures) {
      lines.push(`- \`${failure.id}\`: ${failure.message}`);
    }
  } else {
    lines.push('## Failures');
    lines.push('');
    lines.push('None.');
  }
  lines.push('');
  return lines.join('\n');
}

export function renderPreflightReportJson(report: PreflightReport): string {
  return JSON.stringify(report, null, 2);
}
