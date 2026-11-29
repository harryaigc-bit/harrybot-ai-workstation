/**
 * Structural GLB / glTF checks for the FACS Head Asset Preflight Validator.
 *
 * Every check here is purely structural: container validity, mesh/geometry
 * presence, morph target bookkeeping, material/texture/vertex/triangle
 * counts, and basic node transform metadata. None of this inspects or
 * requires Canonical FACS / AU data — an asset with zero morph targets is
 * still a structurally valid GLB and must not fail these checks.
 */

import { GlbParseError, parseGlbEnvelope } from './glb-parser';
import type {
  CheckResult,
  GlbCheckReport,
  NodeTransformInfo,
  ParsedGlbDocument,
  ParsedMeshMorphInfo,
} from './types';

const MAX_SANE_FILE_SIZE_BYTES = 512 * 1024 * 1024; // 512MB — sanity bound, not a product limit

function pass(id: string, message: string, details?: Record<string, unknown>): CheckResult {
  return { id, status: 'PASS', message, details };
}

function warn(id: string, message: string, details?: Record<string, unknown>): CheckResult {
  return { id, status: 'WARN', message, details };
}

function fail(id: string, message: string, details?: Record<string, unknown>): CheckResult {
  return { id, status: 'FAIL', message, details };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function asArray(value: unknown): readonly unknown[] {
  return Array.isArray(value) ? value : [];
}

interface AccessorInfo {
  readonly count: number;
}

function extractAccessors(json: Record<string, unknown>): readonly AccessorInfo[] {
  return asArray(json['accessors']).map((entry) => ({
    count: isRecord(entry) && isFiniteNumber(entry['count']) ? entry['count'] : 0,
  }));
}

interface PrimitiveGeometry {
  readonly hasPosition: boolean;
  readonly vertexCount: number;
  readonly triangleCount: number;
  readonly targetCount: number;
}

function extractPrimitiveGeometry(
  primitive: unknown,
  accessors: readonly AccessorInfo[],
): PrimitiveGeometry {
  if (!isRecord(primitive)) {
    return { hasPosition: false, vertexCount: 0, triangleCount: 0, targetCount: 0 };
  }
  const attributes = primitive['attributes'];
  const positionAccessor = isRecord(attributes) ? attributes['POSITION'] : undefined;
  let hasPosition = false;
  let vertexCount = 0;
  if (isFiniteNumber(positionAccessor)) {
    hasPosition = true;
    vertexCount = accessors[positionAccessor]?.count ?? 0;
  }

  const mode = isFiniteNumber(primitive['mode']) ? primitive['mode'] : 4; // default TRIANGLES
  let triangleCount = 0;
  if (mode === 4) {
    const indicesAccessor = primitive['indices'];
    if (isFiniteNumber(indicesAccessor)) {
      triangleCount = Math.floor((accessors[indicesAccessor]?.count ?? 0) / 3);
    } else {
      triangleCount = Math.floor(vertexCount / 3);
    }
  }

  const targetCount = asArray(primitive['targets']).length;
  return { hasPosition, vertexCount, triangleCount, targetCount };
}

interface MeshExtraction {
  readonly info: ParsedMeshMorphInfo;
  readonly hasGeometry: boolean;
  readonly vertexCount: number;
  readonly triangleCount: number;
  /** true when a primitive declares morph targets without a matching extras.targetNames entry. */
  readonly correspondenceMismatch: boolean;
  readonly emptyNameCount: number;
  readonly invalidNameCount: number;
}

function extractMesh(
  meshIndex: number,
  mesh: unknown,
  accessors: readonly AccessorInfo[],
): MeshExtraction {
  const empty: MeshExtraction = {
    info: { meshIndex, meshName: null, primitiveCount: 0, morphNames: [] },
    hasGeometry: false,
    vertexCount: 0,
    triangleCount: 0,
    correspondenceMismatch: false,
    emptyNameCount: 0,
    invalidNameCount: 0,
  };
  if (!isRecord(mesh)) {
    return empty;
  }

  const meshName = typeof mesh['name'] === 'string' ? mesh['name'] : null;
  const primitives = asArray(mesh['primitives']);
  const extras = mesh['extras'];
  const rawTargetNames =
    isRecord(extras) && Array.isArray(extras['targetNames']) ? extras['targetNames'] : null;

  let hasGeometry = false;
  let vertexCount = 0;
  let triangleCount = 0;
  let declaredTargetCount = 0;
  let correspondenceMismatch = false;

  for (const primitive of primitives) {
    const geo = extractPrimitiveGeometry(primitive, accessors);
    if (geo.hasPosition) {
      hasGeometry = true;
    }
    vertexCount += geo.vertexCount;
    triangleCount += geo.triangleCount;
    if (geo.targetCount > 0) {
      declaredTargetCount = Math.max(declaredTargetCount, geo.targetCount);
      if (rawTargetNames === null || rawTargetNames.length !== geo.targetCount) {
        correspondenceMismatch = true;
      }
    }
  }

  const names: string[] = [];
  let emptyNameCount = 0;
  let invalidNameCount = 0;
  if (declaredTargetCount > 0 && rawTargetNames !== null) {
    for (const entry of rawTargetNames) {
      if (typeof entry !== 'string') {
        invalidNameCount += 1;
        continue;
      }
      if (entry.trim() === '') {
        emptyNameCount += 1;
        continue;
      }
      names.push(entry);
    }
  }

  return {
    info: { meshIndex, meshName, primitiveCount: primitives.length, morphNames: names },
    hasGeometry,
    vertexCount,
    triangleCount,
    correspondenceMismatch,
    emptyNameCount,
    invalidNameCount,
  };
}

function toFiniteNumberArray(value: unknown, length: number): readonly number[] | null {
  if (!Array.isArray(value) || value.length !== length) {
    return null;
  }
  const numbers: number[] = [];
  for (const item of value) {
    if (!isFiniteNumber(item)) {
      return null;
    }
    numbers.push(item);
  }
  return numbers;
}

function extractNodeTransforms(json: Record<string, unknown>): readonly NodeTransformInfo[] {
  return asArray(json['nodes']).map((node, nodeIndex): NodeTransformInfo => {
    if (!isRecord(node)) {
      return { nodeIndex, nodeName: null, scale: null, rotation: null, hasMatrix: false };
    }
    const nodeName = typeof node['name'] === 'string' ? node['name'] : null;
    const hasMatrix = Array.isArray(node['matrix']) && node['matrix'].length === 16;
    const scale = toFiniteNumberArray(node['scale'], 3);
    const rotation = toFiniteNumberArray(node['rotation'], 4);
    return { nodeIndex, nodeName, scale, rotation, hasMatrix };
  });
}

/** Run every structural GLB/glTF check against raw file bytes. Never throws. */
export function runGlbChecks(bytes: Uint8Array): GlbCheckReport {
  const checks: CheckResult[] = [];

  let envelope;
  try {
    envelope = parseGlbEnvelope(bytes);
  } catch (error) {
    const kind = error instanceof GlbParseError ? error.stage : 'format';
    const message = error instanceof Error ? error.message : 'Unknown parse failure.';
    checks.push(
      kind === 'format'
        ? fail('FORMAT_VALID', message)
        : pass('FORMAT_VALID', 'Recognized as a GLB container.'),
    );
    checks.push(
      kind === 'header'
        ? fail('GLB_HEADER_VALID', message)
        : pass('GLB_HEADER_VALID', 'Not applicable or header parsed.'),
    );
    checks.push(fail('GLTF_PARSEABLE', message));
    return { checks, document: null };
  }

  checks.push(pass('FORMAT_VALID', `Recognized as a ${envelope.format} container.`));
  checks.push(
    pass(
      'GLB_HEADER_VALID',
      envelope.format === 'GLB'
        ? 'GLB header and JSON chunk are well-formed.'
        : 'Not applicable to a .gltf JSON document.',
    ),
  );
  checks.push(
    pass('GLTF_PARSEABLE', `Parsed a valid glTF ${envelope.assetVersion} document.`, {
      assetVersion: envelope.assetVersion,
    }),
  );

  const json = envelope.json;
  const accessors = extractAccessors(json);

  const scenesRaw = asArray(json['scenes']);
  const defaultSceneIndex = isFiniteNumber(json['scene']) ? json['scene'] : null;
  const sceneExists =
    scenesRaw.length > 0 && (defaultSceneIndex === null || defaultSceneIndex < scenesRaw.length);
  checks.push(
    sceneExists
      ? pass('SCENE_PRESENT', `${scenesRaw.length} scene(s) declared.`, {
          sceneCount: scenesRaw.length,
        })
      : fail('SCENE_PRESENT', 'The document declares no valid scene.', {
          sceneCount: scenesRaw.length,
        }),
  );

  const meshesRaw = asArray(json['meshes']);
  checks.push(
    meshesRaw.length > 0
      ? pass('MESH_PRESENT', `${meshesRaw.length} mesh(es) declared.`, {
          meshCount: meshesRaw.length,
        })
      : fail('MESH_PRESENT', 'The document declares no meshes.', { meshCount: meshesRaw.length }),
  );

  const meshExtractions = meshesRaw.map((mesh, index) => extractMesh(index, mesh, accessors));
  const hasGeometry = meshExtractions.some((m) => m.hasGeometry);
  checks.push(
    hasGeometry
      ? pass('GEOMETRY_PRESENT', 'At least one mesh primitive has POSITION geometry.')
      : fail('GEOMETRY_PRESENT', 'No mesh primitive declares POSITION geometry.'),
  );

  const morphTargetNames = meshExtractions.flatMap((m) => m.info.morphNames);
  checks.push(
    pass('MORPH_TARGET_COUNT', `${morphTargetNames.length} named morph target(s) found.`, {
      morphTargetCount: morphTargetNames.length,
    }),
  );

  const correspondenceMismatches = meshExtractions.filter((m) => m.correspondenceMismatch);
  checks.push(
    correspondenceMismatches.length === 0
      ? pass('MESH_MORPH_CORRESPONDENCE', 'Every declared morph target has a matching name entry.')
      : fail(
          'MESH_MORPH_CORRESPONDENCE',
          'Some meshes declare morph targets without a matching extras.targetNames entry.',
          { meshIndexes: correspondenceMismatches.map((m) => m.info.meshIndex) },
        ),
  );

  const invalidNameCount = meshExtractions.reduce((sum, m) => sum + m.invalidNameCount, 0);
  const emptyNameCount = meshExtractions.reduce((sum, m) => sum + m.emptyNameCount, 0);
  checks.push(
    invalidNameCount === 0 && emptyNameCount === 0
      ? pass('MORPH_TARGET_NAMES', 'All morph target name entries are non-empty strings.')
      : fail(
          'MORPH_TARGET_NAMES',
          'Some morph target name entries are missing, empty, or non-string.',
          {
            invalidNameCount,
            emptyNameCount,
          },
        ),
  );

  checks.push(
    emptyNameCount === 0
      ? pass('MORPH_NAME_EMPTY', 'No empty morph target names found.')
      : fail('MORPH_NAME_EMPTY', `${emptyNameCount} empty morph target name(s) found.`, {
          emptyNameCount,
        }),
  );

  const nameFrequency = new Map<string, number>();
  for (const name of morphTargetNames) {
    nameFrequency.set(name, (nameFrequency.get(name) ?? 0) + 1);
  }
  const duplicateNames = [...nameFrequency.entries()]
    .filter(([, count]) => count > 1)
    .map(([name]) => name);
  checks.push(
    duplicateNames.length === 0
      ? pass('MORPH_NAME_DUPLICATES', 'No duplicate morph target names found.')
      : fail(
          'MORPH_NAME_DUPLICATES',
          `Duplicate morph target name(s): ${duplicateNames.join(', ')}.`,
          {
            duplicateNames,
          },
        ),
  );

  const materialCount = asArray(json['materials']).length;
  checks.push(pass('MATERIAL_COUNT', `${materialCount} material(s) declared.`, { materialCount }));

  const textureCount = asArray(json['textures']).length;
  checks.push(pass('TEXTURE_COUNT', `${textureCount} texture(s) declared.`, { textureCount }));

  const imageCount = asArray(json['images']).length;

  checks.push(
    envelope.fileSizeBytes > MAX_SANE_FILE_SIZE_BYTES
      ? warn('FILE_SIZE', `File is unusually large (${envelope.fileSizeBytes} bytes).`, {
          fileSizeBytes: envelope.fileSizeBytes,
        })
      : pass('FILE_SIZE', `${envelope.fileSizeBytes} bytes.`, {
          fileSizeBytes: envelope.fileSizeBytes,
        }),
  );

  const vertexCount = meshExtractions.reduce((sum, m) => sum + m.vertexCount, 0);
  checks.push(pass('VERTEX_COUNT', `${vertexCount} vertices across all meshes.`, { vertexCount }));

  const triangleCount = meshExtractions.reduce((sum, m) => sum + m.triangleCount, 0);
  checks.push(
    pass('TRIANGLE_COUNT', `${triangleCount} triangle(s) across all meshes.`, { triangleCount }),
  );

  const nodeTransforms = extractNodeTransforms(json);
  const invalidScaleNodes = nodeTransforms.filter(
    (n) => n.scale !== null && n.scale.some((component) => component === 0),
  );
  checks.push(
    invalidScaleNodes.length === 0
      ? pass('NODE_SCALE', 'No zero-length node scale components found.')
      : warn('NODE_SCALE', 'Some nodes declare a zero-length scale component.', {
          nodeIndexes: invalidScaleNodes.map((n) => n.nodeIndex),
        }),
  );
  const malformedRotationNodes = asArray(json['nodes']).filter((node, index) => {
    if (!isRecord(node) || node['rotation'] === undefined) {
      return false;
    }
    return nodeTransforms[index]?.rotation === null;
  });
  checks.push(
    malformedRotationNodes.length === 0
      ? pass('NODE_ORIENTATION', 'Node rotation/orientation metadata is well-formed.')
      : warn('NODE_ORIENTATION', 'Some nodes declare a malformed rotation quaternion.', {
          malformedCount: malformedRotationNodes.length,
        }),
  );

  const document: ParsedGlbDocument = {
    format: envelope.format,
    assetVersion: envelope.assetVersion,
    fileSizeBytes: envelope.fileSizeBytes,
    sceneCount: scenesRaw.length,
    defaultSceneIndex,
    meshCount: meshesRaw.length,
    meshes: meshExtractions.map((m) => m.info),
    morphTargetNames,
    materialCount,
    textureCount,
    imageCount,
    vertexCount,
    triangleCount,
    nodeTransforms,
  };

  return { checks, document };
}
