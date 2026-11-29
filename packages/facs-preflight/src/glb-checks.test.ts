import { describe, expect, it } from 'vitest';

import { buildFixtureGlb, buildFixtureGltfJson, encodeGlb } from './fixtures/glb-fixture-builder';
import { runGlbChecks } from './glb-checks';
import type { CheckResult, GlbCheckReport } from './types';

function check(report: GlbCheckReport, id: string): CheckResult {
  const found = report.checks.find((c) => c.id === id);
  if (found === undefined) {
    throw new Error(`Missing check ${id}`);
  }
  return found;
}

function failedIds(report: GlbCheckReport): string[] {
  return report.checks.filter((c) => c.status === 'FAIL').map((c) => c.id);
}

describe('runGlbChecks', () => {
  it('passes a well-formed fixture and reports structural metadata', () => {
    const report = runGlbChecks(
      buildFixtureGlb({
        meshes: [
          { name: 'FixtureHead', vertexCount: 6, targetNames: ['fixtureMorphA', 'fixtureMorphB'] },
        ],
        materialCount: 2,
        textureCount: 1,
        nodeScale: [1, 1, 1],
        nodeRotation: [0, 0, 0, 1],
      }),
    );
    expect(failedIds(report)).toEqual([]);
    expect(report.checks.some((c) => c.status === 'WARN')).toBe(false);
    expect(report.document).toMatchObject({
      format: 'GLB',
      sceneCount: 1,
      meshCount: 1,
      morphTargetNames: ['fixtureMorphA', 'fixtureMorphB'],
      materialCount: 2,
      textureCount: 1,
      imageCount: 1,
      vertexCount: 6,
      triangleCount: 2,
    });
    expect(report.document?.nodeTransforms[0]).toMatchObject({
      scale: [1, 1, 1],
      rotation: [0, 0, 0, 1],
      hasMatrix: false,
    });
    expect(check(report, 'MORPH_TARGET_COUNT').details).toEqual({ morphTargetCount: 2 });
  });

  it('emits every required check id', () => {
    const ids = runGlbChecks(buildFixtureGlb()).checks.map((c) => c.id);
    expect(ids).toEqual([
      'FORMAT_VALID',
      'GLB_HEADER_VALID',
      'GLTF_PARSEABLE',
      'SCENE_PRESENT',
      'MESH_PRESENT',
      'GEOMETRY_PRESENT',
      'MORPH_TARGET_COUNT',
      'MESH_MORPH_CORRESPONDENCE',
      'MORPH_TARGET_NAMES',
      'MORPH_NAME_EMPTY',
      'MORPH_NAME_DUPLICATES',
      'MATERIAL_COUNT',
      'TEXTURE_COUNT',
      'FILE_SIZE',
      'VERTEX_COUNT',
      'TRIANGLE_COUNT',
      'NODE_SCALE',
      'NODE_ORIENTATION',
    ]);
  });

  it('never throws on garbage input and reports distinct parse-stage failures', () => {
    const garbage = runGlbChecks(new TextEncoder().encode('garbage'));
    expect(garbage.document).toBeNull();
    expect(check(garbage, 'FORMAT_VALID').status).toBe('FAIL');
    expect(check(garbage, 'GLB_HEADER_VALID').status).toBe('PASS');
    expect(check(garbage, 'GLTF_PARSEABLE').status).toBe('FAIL');

    const badHeader = encodeGlb(buildFixtureGltfJson());
    new DataView(badHeader.buffer).setUint32(4, 99, true);
    const header = runGlbChecks(badHeader);
    expect(check(header, 'FORMAT_VALID').status).toBe('PASS');
    expect(check(header, 'GLB_HEADER_VALID').status).toBe('FAIL');
    expect(check(header, 'GLTF_PARSEABLE').status).toBe('FAIL');
  });

  it('accepts a model without morph targets as structurally valid', () => {
    const report = runGlbChecks(buildFixtureGlb({ meshes: [{ targetNames: [] }] }));
    expect(failedIds(report)).toEqual([]);
    expect(report.document?.morphTargetNames).toEqual([]);
  });

  it('fails when there are no scenes, meshes, or geometry', () => {
    expect(failedIds(runGlbChecks(buildFixtureGlb({ omitScenes: true })))).toEqual([
      'SCENE_PRESENT',
    ]);
    expect(failedIds(runGlbChecks(buildFixtureGlb({ meshes: [] })))).toEqual([
      'MESH_PRESENT',
      'GEOMETRY_PRESENT',
    ]);
    expect(
      failedIds(
        runGlbChecks(buildFixtureGlb({ meshes: [{ withPosition: false, targetNames: [] }] })),
      ),
    ).toEqual(['GEOMETRY_PRESENT']);
  });

  it('fails when a default scene index points past the scene list', () => {
    const json = buildFixtureGltfJson();
    json['scene'] = 3;
    expect(failedIds(runGlbChecks(encodeGlb(json)))).toEqual(['SCENE_PRESENT']);
  });

  it('flags duplicate morph names across meshes', () => {
    const report = runGlbChecks(
      buildFixtureGlb({
        meshes: [
          { targetNames: ['fixtureMorphA'] },
          { targetNames: ['fixtureMorphA', 'fixtureMorphB'] },
        ],
      }),
    );
    expect(failedIds(report)).toEqual(['MORPH_NAME_DUPLICATES']);
    expect(check(report, 'MORPH_NAME_DUPLICATES').details).toEqual({
      duplicateNames: ['fixtureMorphA'],
    });
  });

  it('flags empty and non-string morph names', () => {
    const empty = runGlbChecks(
      buildFixtureGlb({ meshes: [{ targetNames: ['fixtureMorphA', '  '] }] }),
    );
    expect(failedIds(empty)).toEqual(['MORPH_TARGET_NAMES', 'MORPH_NAME_EMPTY']);

    const nonString = runGlbChecks(
      buildFixtureGlb({ meshes: [{ targetNames: ['fixtureMorphA', 7] }] }),
    );
    expect(failedIds(nonString)).toEqual(['MORPH_TARGET_NAMES']);
  });

  it('flags morph targets without matching extras.targetNames', () => {
    const missingNames = runGlbChecks(
      buildFixtureGlb({ meshes: [{ targetNames: null, targetCount: 2 }] }),
    );
    expect(failedIds(missingNames)).toEqual(['MESH_MORPH_CORRESPONDENCE']);

    const shortNames = runGlbChecks(
      buildFixtureGlb({ meshes: [{ targetNames: ['fixtureMorphA'], targetCount: 2 }] }),
    );
    expect(failedIds(shortNames)).toEqual(['MESH_MORPH_CORRESPONDENCE']);
  });

  it('warns but does not fail on suspicious transforms', () => {
    const report = runGlbChecks(buildFixtureGlb({ nodeScale: [1, 0, 1], nodeRotation: [0, 0, 1] }));
    expect(failedIds(report)).toEqual([]);
    expect(check(report, 'NODE_SCALE').status).toBe('WARN');
    expect(check(report, 'NODE_ORIENTATION').status).toBe('WARN');
  });

  it('parses a raw .gltf JSON document the same way as GLB', () => {
    const bytes = new TextEncoder().encode(JSON.stringify(buildFixtureGltfJson()));
    const report = runGlbChecks(bytes);
    expect(failedIds(report)).toEqual([]);
    expect(report.document?.format).toBe('GLTF');
  });
});
