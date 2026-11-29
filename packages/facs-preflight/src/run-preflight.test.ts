/**
 * End-to-end preflight over the ten required fixture scenarios. Fixtures are
 * generated into a temp directory per test and never committed — none of
 * them is, or may be mistaken for, a production FACS Head Asset.
 */

import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { buildFixtureGlb, FIXTURE_GENERATOR } from './fixtures/glb-fixture-builder';
import type { FixtureGltfSpec } from './fixtures/glb-fixture-builder';
import { buildFixtureManifest } from './fixtures/manifest-fixture-builder';
import { renderPreflightReportJson, renderPreflightReportMarkdown } from './preflight-report';
import { runPreflight } from './run-preflight';
import type { CrossCheckStatus, PreflightReport, PreflightSummary } from './types';

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'facs-preflight-'));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

async function writeGlb(bytes: Uint8Array): Promise<string> {
  const path = join(dir, 'fixture-head.glb');
  await writeFile(path, bytes);
  return path;
}

async function writeManifest(content: unknown): Promise<string> {
  const path = join(dir, 'fixture-manifest.json');
  await writeFile(path, typeof content === 'string' ? content : JSON.stringify(content), 'utf-8');
  return path;
}

async function preflight(
  glb: FixtureGltfSpec | Uint8Array,
  manifest: unknown,
): Promise<PreflightReport> {
  const glbPath = await writeGlb(glb instanceof Uint8Array ? glb : buildFixtureGlb(glb));
  return runPreflight(glbPath, await writeManifest(manifest));
}

function statusOf(report: PreflightReport, morphName: string): CrossCheckStatus | undefined {
  return report.crossCheck.entries.find((e) => e.morphName === morphName)?.status;
}

const ALL_PASS: PreflightSummary = {
  FACS_HEAD_PREFLIGHT: 'PASS',
  GLB_PARSE: 'PASS',
  MORPH_NAMES: 'PASS',
  MANIFEST_SCHEMA: 'PASS',
  GLB_MANIFEST_MATCH: 'PASS',
};

const TWO_MORPHS = ['fixtureMorphA', 'fixtureMorphB'];

describe('runPreflight fixtures', () => {
  it('1. valid GLB + valid manifest passes every gate', async () => {
    const report = await preflight(
      { meshes: [{ targetNames: TWO_MORPHS }] },
      buildFixtureManifest(TWO_MORPHS),
    );
    expect(report.summary).toEqual(ALL_PASS);
    expect(report.failures).toEqual([]);
    expect(statusOf(report, 'fixtureMorphA')).toBe('MATCHED');
    expect(statusOf(report, 'fixtureMorphB')).toBe('MATCHED');
  });

  it('2. invalid GLB fails GLB_PARSE', async () => {
    const report = await preflight(
      new TextEncoder().encode('not a glb'),
      buildFixtureManifest(TWO_MORPHS),
    );
    expect(report.summary).toMatchObject({
      FACS_HEAD_PREFLIGHT: 'FAIL',
      GLB_PARSE: 'FAIL',
      MANIFEST_SCHEMA: 'PASS',
    });
    expect(report.glb.document).toBeNull();
    expect(report.failures.map((f) => f.id)).toContain('FORMAT_VALID');
  });

  it('3. manifest morph missing from GLB', async () => {
    const report = await preflight(
      { meshes: [{ targetNames: ['fixtureMorphA'] }] },
      buildFixtureManifest(TWO_MORPHS),
    );
    expect(report.summary).toMatchObject({
      FACS_HEAD_PREFLIGHT: 'FAIL',
      GLB_PARSE: 'PASS',
      MORPH_NAMES: 'PASS',
      MANIFEST_SCHEMA: 'PASS',
      GLB_MANIFEST_MATCH: 'FAIL',
    });
    expect(statusOf(report, 'fixtureMorphB')).toBe('MISSING_IN_GLB');
  });

  it('4. extra GLB morph not registered in manifest', async () => {
    const report = await preflight(
      { meshes: [{ targetNames: [...TWO_MORPHS, 'fixtureExtra'] }] },
      buildFixtureManifest(TWO_MORPHS),
    );
    expect(report.summary).toMatchObject({
      FACS_HEAD_PREFLIGHT: 'FAIL',
      GLB_MANIFEST_MATCH: 'FAIL',
    });
    expect(statusOf(report, 'fixtureExtra')).toBe('MISSING_IN_MANIFEST');
  });

  it('5. duplicate morph name', async () => {
    const glbDuplicate = await preflight(
      { meshes: [{ targetNames: ['fixtureMorphA', 'fixtureMorphA'] }] },
      buildFixtureManifest(['fixtureMorphA']),
    );
    expect(glbDuplicate.summary).toMatchObject({ MORPH_NAMES: 'FAIL', GLB_MANIFEST_MATCH: 'FAIL' });
    expect(statusOf(glbDuplicate, 'fixtureMorphA')).toBe('DUPLICATE');

    const manifestDuplicate = await preflight(
      { meshes: [{ targetNames: ['fixtureMorphA'] }] },
      buildFixtureManifest(['fixtureMorphA', 'fixtureMorphA']),
    );
    expect(manifestDuplicate.summary).toMatchObject({
      MANIFEST_SCHEMA: 'FAIL',
      GLB_MANIFEST_MATCH: 'FAIL',
    });
  });

  it('6. malformed manifest', async () => {
    const report = await preflight(
      { meshes: [{ targetNames: TWO_MORPHS }] },
      '{"morphs": [ {"morphName": ',
    );
    expect(report.summary).toMatchObject({
      FACS_HEAD_PREFLIGHT: 'FAIL',
      GLB_PARSE: 'PASS',
      MANIFEST_SCHEMA: 'FAIL',
    });
    expect(report.manifest.document).toBeNull();
    expect(report.failures.map((f) => f.id)).toContain('MANIFEST_JSON_VALID');
  });

  it('7. invalid side', async () => {
    const report = await preflight(
      { meshes: [{ targetNames: TWO_MORPHS }] },
      buildFixtureManifest(TWO_MORPHS, { side: 'SIDEWAYS' }),
    );
    expect(report.summary).toEqual({
      ...ALL_PASS,
      FACS_HEAD_PREFLIGHT: 'FAIL',
      MANIFEST_SCHEMA: 'FAIL',
    });
    expect(report.failures.map((f) => f.id)).toEqual(['SIDE_CONTROLLED']);
  });

  it('accepts the final BILATERAL side spelling and rejects the provisional BOTH alias', async () => {
    const bilateral = await preflight(
      { meshes: [{ targetNames: TWO_MORPHS }] },
      buildFixtureManifest(TWO_MORPHS, { side: 'BILATERAL' }),
    );
    const provisionalAlias = await preflight(
      { meshes: [{ targetNames: TWO_MORPHS }] },
      buildFixtureManifest(TWO_MORPHS, { side: 'BOTH' }),
    );

    expect(bilateral.summary.MANIFEST_SCHEMA).toBe('PASS');
    expect(provisionalAlias.summary.MANIFEST_SCHEMA).toBe('FAIL');
  });

  it('8. invalid intensity range', async () => {
    const report = await preflight(
      { meshes: [{ targetNames: TWO_MORPHS }] },
      buildFixtureManifest(TWO_MORPHS, { supportedIntensityRange: [1, 0] }),
    );
    expect(report.summary).toEqual({
      ...ALL_PASS,
      FACS_HEAD_PREFLIGHT: 'FAIL',
      MANIFEST_SCHEMA: 'FAIL',
    });
    expect(report.failures.map((f) => f.id)).toEqual(['INTENSITY_RANGE_VALID']);
  });

  it('9. empty morph name', async () => {
    const glbEmpty = await preflight(
      { meshes: [{ targetNames: ['fixtureMorphA', ''] }] },
      buildFixtureManifest(['fixtureMorphA']),
    );
    expect(glbEmpty.summary).toEqual({
      ...ALL_PASS,
      FACS_HEAD_PREFLIGHT: 'FAIL',
      MORPH_NAMES: 'FAIL',
    });

    const manifestEmpty = await preflight(
      { meshes: [{ targetNames: ['fixtureMorphA'] }] },
      buildFixtureManifest(['fixtureMorphA', '']),
    );
    expect(manifestEmpty.summary).toMatchObject({
      FACS_HEAD_PREFLIGHT: 'FAIL',
      MANIFEST_SCHEMA: 'FAIL',
    });
  });

  it('10. model without morph targets is structurally valid but cannot satisfy a morph manifest', async () => {
    const noMorphs = { meshes: [{ targetNames: [] }] };

    const withManifest = await preflight(noMorphs, buildFixtureManifest(TWO_MORPHS));
    expect(withManifest.summary).toMatchObject({
      FACS_HEAD_PREFLIGHT: 'FAIL',
      GLB_PARSE: 'PASS',
      MORPH_NAMES: 'PASS',
      MANIFEST_SCHEMA: 'PASS',
      GLB_MANIFEST_MATCH: 'FAIL',
    });
    expect(withManifest.glb.document?.morphTargetNames).toEqual([]);

    const withEmptyManifest = await preflight(noMorphs, buildFixtureManifest([]));
    expect(withEmptyManifest.summary).toEqual(ALL_PASS);
  });
});

describe('runPreflight I/O', () => {
  it('fails missing files without throwing', async () => {
    const report = await runPreflight(join(dir, 'absent.glb'), join(dir, 'absent.json'));
    expect(report.summary).toMatchObject({
      FACS_HEAD_PREFLIGHT: 'FAIL',
      GLB_PARSE: 'FAIL',
      MANIFEST_SCHEMA: 'FAIL',
    });
    expect(report.failures.map((f) => f.id)).toEqual(['GLB_FILE_EXISTS', 'MANIFEST_FILE_EXISTS']);
  });

  it('fixtures are tagged as non-production test assets', async () => {
    const report = await preflight({}, buildFixtureManifest(['fixtureMorphA']));
    expect(report.summary).toEqual(ALL_PASS);
    const bytes = buildFixtureGlb();
    expect(new TextDecoder().decode(bytes)).toContain(FIXTURE_GENERATOR);
  });
});

describe('report rendering', () => {
  it('renders machine-readable JSON and a human-readable Markdown summary', async () => {
    const report = await preflight(
      { meshes: [{ targetNames: ['fixtureMorphA'] }] },
      buildFixtureManifest(TWO_MORPHS),
    );

    const json = JSON.parse(renderPreflightReportJson(report)) as PreflightReport;
    expect(json.summary).toEqual(report.summary);
    expect(json.failures.map((f) => f.id)).toEqual([
      'MORPH_COUNT_COMPARISON',
      'MANIFEST_MORPHS_IN_GLB',
    ]);

    const markdown = renderPreflightReportMarkdown(report);
    expect(markdown).toContain('FACS_HEAD_PREFLIGHT=FAIL');
    expect(markdown).toContain('GLB_PARSE=PASS');
    expect(markdown).toContain('MORPH_NAMES=PASS');
    expect(markdown).toContain('MANIFEST_SCHEMA=PASS');
    expect(markdown).toContain('GLB_MANIFEST_MATCH=FAIL');
    expect(markdown).toContain('`MANIFEST_MORPHS_IN_GLB`');
    expect(markdown).toContain('| fixtureMorphB | MISSING_IN_GLB |');
  });
});
