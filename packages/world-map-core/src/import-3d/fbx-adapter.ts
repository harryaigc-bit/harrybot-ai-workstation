/**
 * FBX Adapter — M08-B06
 *
 * Binary FBX: "Kaydara FBX Binary  \0\x1a\0" + uint32 version, followed by
 *   node records (32-bit offsets before 7500, 64-bit from 7500). Every record
 *   is walked and bounds-checked; array properties are skipped by their
 *   declared length (never decompressed). GlobalSettings.Properties70 gives
 *   UpAxis/UpAxisSign/UnitScaleFactor when present.
 * ASCII FBX: header comment / FBXHeaderExtension, FBXVersion, balanced braces.
 *
 * External file names (Video/Texture FileName/RelativeFilename) are never
 * followed; they commonly hold authoring-machine absolute paths, so they are
 * counted and reported as FBX_EXTERNAL_REFERENCES_IGNORED instead of rejected.
 *
 * Supported: FBX 7.x; 6.x accepted with FBX_LEGACY_VERSION warning.
 */

import { HairuiboError, WORLD_MAP_ERROR_CODES } from '@hairuibo/error-codes';
import type {
  Map3DAdapterId,
  Map3DSourceAxis,
  Map3DSourceType,
  Map3DSourceUnit,
  Map3DValidationWarning,
} from '../schema/map-3d-import-schema';
import {
  AXIS_UNSPECIFIED,
  BaseMap3DImportAdapter,
  UNIT_UNSPECIFIED,
  type Map3DInspection,
  type Map3DSourceInput,
} from './map-3d-import-adapter';
import {
  ByteReader,
  decodeUtf8,
  headText,
  invalidSource,
  looksLikeText,
  startsWithBytes,
} from './map-3d-binary';

// ---- Constants ----

/** "Kaydara FBX Binary  " + 0x00 0x1A 0x00 */
const FBX_BINARY_MAGIC = [
  0x4b, 0x61, 0x79, 0x64, 0x61, 0x72, 0x61, 0x20, 0x46, 0x42, 0x58, 0x20, 0x42, 0x69, 0x6e, 0x61,
  0x72, 0x79, 0x20, 0x20, 0x00, 0x1a, 0x00,
];
const FBX_VERSION_OFFSET = 23;
const FBX_FIRST_RECORD_OFFSET = 27;
const FBX_MAX_DEPTH = 64;
const FBX_MAX_NODES = 2_000_000;
const FBX_MAX_STRING = 4096;

const EXTERNAL_FILE_NODE_NAMES = new Set(['FileName', 'Filename', 'RelativeFilename']);

// ---- Binary node model ----

interface FbxArrayProp {
  readonly arrayLength: number;
}

type FbxProp = number | string | boolean | FbxArrayProp;

interface FbxNode {
  readonly name: string;
  readonly props: readonly FbxProp[];
  readonly children: readonly FbxNode[];
}

const ARRAY_ELEMENT_SIZE: Readonly<Record<string, number>> = { f: 4, d: 8, l: 8, i: 4, b: 1 };

class FbxBinaryParser {
  private nodeCount = 0;
  private readonly r: ByteReader;
  private readonly is64: boolean;

  constructor(bytes: Uint8Array, version: number) {
    this.r = new ByteReader(bytes, 'FBX');
    this.is64 = version >= 7500;
  }

  /** Parse the top-level record list (terminated by a null record) */
  parseTopLevel(): FbxNode[] {
    const { nodes, terminated } = this.parseList(FBX_FIRST_RECORD_OFFSET, this.r.length, 0);
    if (!terminated) invalidSource('FBX', 'top-level node list is not terminated');
    return nodes;
  }

  private parseList(
    start: number,
    end: number,
    depth: number,
  ): { nodes: FbxNode[]; terminated: boolean } {
    if (depth > FBX_MAX_DEPTH) invalidSource('FBX', 'node nesting too deep');
    const nodes: FbxNode[] = [];
    let offset = start;
    const headerSize = this.is64 ? 25 : 13;

    while (offset < end) {
      if (offset + headerSize > end) invalidSource('FBX', `truncated node record at ${offset}`);
      const endOffset = this.is64 ? this.r.u64le(offset) : this.r.u32le(offset);
      const numProps = this.is64 ? this.r.u64le(offset + 8) : this.r.u32le(offset + 4);
      const propListLen = this.is64 ? this.r.u64le(offset + 16) : this.r.u32le(offset + 8);
      const nameLen = this.r.u8(offset + headerSize - 1);

      if (endOffset === 0 && numProps === 0 && propListLen === 0 && nameLen === 0) {
        return { nodes, terminated: true };
      }
      if (endOffset <= offset || endOffset > end) {
        invalidSource('FBX', `node record at ${offset} has an out-of-range end offset`);
      }
      if (++this.nodeCount > FBX_MAX_NODES) invalidSource('FBX', 'too many node records');

      const nameStart = offset + headerSize;
      const name = this.r.ascii(nameStart, nameLen);
      const propsStart = nameStart + nameLen;
      const propsEnd = propsStart + propListLen;
      if (propsEnd > endOffset) invalidSource('FBX', `node "${name}" properties exceed its record`);

      if (numProps > propListLen || numProps > 1_000_000) invalidSource('FBX', 'too many node properties');
      const props: FbxProp[] = [];
      let p = propsStart;
      for (let k = 0; k < numProps; k++) {
        const parsed = this.parseProp(p, propsEnd);
        props.push(parsed.value);
        p = parsed.next;
      }
      if (p !== propsEnd) invalidSource('FBX', `node "${name}" property list length mismatch`);

      let children: FbxNode[] = [];
      if (propsEnd < endOffset) {
        const nested = this.parseList(propsEnd, endOffset, depth + 1);
        if (!nested.terminated) invalidSource('FBX', `node "${name}" child list is not terminated`);
        children = nested.nodes;
      }

      nodes.push({ name, props, children });
      offset = endOffset;
    }
    return { nodes, terminated: false };
  }

  private parseProp(p: number, limit: number): { value: FbxProp; next: number } {
    const type = String.fromCharCode(this.r.u8(p));
    const q = p + 1;
    const guard = (next: number): number => {
      if (next > limit) invalidSource('FBX', `property at ${p} exceeds its property list`);
      return next;
    };
    switch (type) {
      case 'Y':
        return { value: this.r.i16le(q), next: guard(q + 2) };
      case 'C':
        return { value: this.r.u8(q) !== 0, next: guard(q + 1) };
      case 'I':
        return { value: this.r.i32le(q), next: guard(q + 4) };
      case 'F':
        return { value: this.r.f32le(q), next: guard(q + 4) };
      case 'D':
        return { value: this.r.f64le(q), next: guard(q + 8) };
      case 'L':
        return { value: this.r.i64le(q), next: guard(q + 8) };
      case 'S':
      case 'R': {
        const len = this.r.u32le(q);
        const next = guard(q + 4 + len);
        const value = type === 'S' ? this.r.ascii(q + 4, Math.min(len, FBX_MAX_STRING)) : '';
        return { value, next };
      }
      case 'f':
      case 'd':
      case 'l':
      case 'i':
      case 'b': {
        const arrayLength = this.r.u32le(q);
        const encoding = this.r.u32le(q + 4);
        const compressedLength = this.r.u32le(q + 8);
        if (encoding !== 0 && encoding !== 1) {
          invalidSource('FBX', `array property at ${p} has unknown encoding ${encoding}`);
        }
        if (encoding === 0 && compressedLength !== arrayLength * (ARRAY_ELEMENT_SIZE[type] ?? 0)) {
          invalidSource('FBX', `array property at ${p} has inconsistent length`);
        }
        return { value: { arrayLength }, next: guard(q + 12 + compressedLength) };
      }
      default:
        return invalidSource('FBX', `unknown property type "${type}" at ${p}`);
    }
  }
}

// ---- Fact extraction (binary) ----

function child(node: FbxNode | undefined, name: string): FbxNode | undefined {
  return node?.children.find((c) => c.name === name);
}

/** Read a Properties70 P-value by property name */
function p70Value(globalSettings: FbxNode | undefined, propName: string): FbxProp | undefined {
  const p70 = child(globalSettings, 'Properties70');
  const p = p70?.children.find((c) => c.name === 'P' && c.props[0] === propName);
  return p?.props[4];
}

function countExternalFileNodes(node: FbxNode): number {
  let count = 0;
  const stack: FbxNode[] = [node];
  while (stack.length > 0) {
    const current = stack.pop() as FbxNode;
    const first = current.props[0];
    if (EXTERNAL_FILE_NODE_NAMES.has(current.name) && typeof first === 'string' && first !== '') {
      count++;
    }
    stack.push(...current.children);
  }
  return count;
}

function unitFromScaleFactor(scale: number | null): Map3DSourceUnit {
  if (scale === null || !Number.isFinite(scale) || scale <= 0) return UNIT_UNSPECIFIED;
  const known: ReadonlyArray<[number, string]> = [
    [0.1, 'MILLIMETER'],
    [1, 'CENTIMETER'],
    [2.54, 'INCH'],
    [30.48, 'FOOT'],
    [91.44, 'YARD'],
    [100, 'METER'],
    [100000, 'KILOMETER'],
  ];
  const match = known.find(([factor]) => Math.abs(factor - scale) < 1e-9);
  // FBX UnitScaleFactor is centimeters per unit
  return {
    name: match ? match[1] : 'CUSTOM',
    metersPerSourceUnit: scale / 100,
    basis: 'FILE_METADATA',
  };
}

function axisFromUpAxis(upAxis: number | null, sign: number | null): Map3DSourceAxis {
  if (upAxis === null || ![0, 1, 2].includes(upAxis)) return AXIS_UNSPECIFIED;
  return {
    upAxis: (['X', 'Y', 'Z'] as const)[upAxis] ?? null,
    upAxisSign: sign === 1 || sign === -1 ? sign : null,
    basis: 'FILE_METADATA',
  };
}

function asNumber(value: FbxProp | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

// ---- Adapter ----

export class FbxMap3DImportAdapter extends BaseMap3DImportAdapter {
  readonly adapterId: Map3DAdapterId = 'FBX';
  readonly sourceType: Map3DSourceType = 'MODEL';

  detect(bytes: Uint8Array): boolean {
    if (startsWithBytes(bytes, FBX_BINARY_MAGIC)) return true;
    if (!looksLikeText(bytes)) return false;
    const head = headText(bytes, 4096);
    return /^\s*;\s*FBX\b/.test(head) || head.includes('FBXHeaderExtension:');
  }

  inspect(input: Map3DSourceInput): Map3DInspection {
    return startsWithBytes(input.bytes, FBX_BINARY_MAGIC)
      ? inspectBinary(input.bytes)
      : inspectAscii(input.bytes);
  }
}

function checkVersion(version: number, warnings: Map3DValidationWarning[]): void {
  if (version >= 7000 && version <= 7999) return;
  if (version >= 6000 && version <= 6999) {
    warnings.push({
      code: 'FBX_LEGACY_VERSION',
      message: `FBX ${version} is a legacy 6.x file; metadata may be incomplete`,
    });
    return;
  }
  throw new HairuiboError(
    WORLD_MAP_ERROR_CODES.WORLD_MAP_3D_SOURCE_UNSUPPORTED,
    `Unsupported FBX version ${version}; supported: 7.x (6.x with warning)`,
    { format: 'FBX', version },
  );
}

function inspectBinary(bytes: Uint8Array): Map3DInspection {
  const warnings: Map3DValidationWarning[] = [];
  const version = new ByteReader(bytes, 'FBX').u32le(FBX_VERSION_OFFSET);
  checkVersion(version, warnings);

  const top = new FbxBinaryParser(bytes, version).parseTopLevel();
  const byName = (name: string): FbxNode | undefined => top.find((n) => n.name === name);

  if (!byName('FBXHeaderExtension')) invalidSource('FBX', 'missing FBXHeaderExtension node');
  const objects = byName('Objects');
  if (!objects) invalidSource('FBX', 'missing Objects node');

  let meshCount = 0;
  let vertexCount = 0;
  let modelCount = 0;
  let materialCount = 0;
  for (const obj of objects.children) {
    if (obj.name === 'Geometry' && obj.props[2] === 'Mesh') {
      meshCount++;
      const vertices = child(obj, 'Vertices')?.props[0];
      if (typeof vertices === 'object') vertexCount += Math.floor(vertices.arrayLength / 3);
    } else if (obj.name === 'Model') {
      modelCount++;
    } else if (obj.name === 'Material') {
      materialCount++;
    }
  }
  if (meshCount === 0) invalidSource('FBX', 'Objects contains no mesh geometry');

  const externalRefs = countExternalFileNodes(objects);
  if (externalRefs > 0) {
    warnings.push({
      code: 'FBX_EXTERNAL_REFERENCES_IGNORED',
      message: `${externalRefs} external file reference(s) ignored; B06 never follows file paths`,
    });
  }

  const globalSettings = byName('GlobalSettings');
  return {
    sourceFormat: 'FBX',
    unit: unitFromScaleFactor(asNumber(p70Value(globalSettings, 'UnitScaleFactor'))),
    axis: axisFromUpAxis(
      asNumber(p70Value(globalSettings, 'UpAxis')),
      asNumber(p70Value(globalSettings, 'UpAxisSign')),
    ),
    bounds: null,
    model: {
      encoding: 'BINARY',
      meshCount,
      primitiveCount: null,
      vertexCount,
      triangleCount: null,
      materialCount,
      nodeCount: modelCount,
      externalResourceCount: externalRefs,
    },
    heightmap: null,
    metadata: { fbxVersion: version },
    warnings: [
      ...warnings,
      { code: 'BOUNDS_UNAVAILABLE', message: 'FBX bounds are not computed by B06' },
    ],
  };
}

function inspectAscii(bytes: Uint8Array): Map3DInspection {
  const warnings: Map3DValidationWarning[] = [];
  if (bytes.length > 256 * 1024 * 1024) invalidSource('FBX', 'text file exceeds parser limit');
  const text = decodeUtf8(bytes, 'FBX', false);
  if (text.includes('\0')) invalidSource('FBX', 'ASCII FBX contains NUL bytes');
  if (!text.includes('FBXHeaderExtension:')) invalidSource('FBX', 'missing FBXHeaderExtension');

  const versionMatch = /FBXVersion:\s*(\d+)/.exec(text);
  if (!versionMatch) invalidSource('FBX', 'missing FBXVersion');
  const version = Number(versionMatch[1]);
  checkVersion(version, warnings);

  checkBalancedBraces(text);
  if (!/(^|\n)\s*Objects:\s*\{/.test(text)) invalidSource('FBX', 'missing Objects section');

  const count = (re: RegExp): number => (text.match(re) ?? []).length;
  const meshCount = count(/Geometry:\s*-?\d+\s*,\s*"[^"]*"\s*,\s*"Mesh"/g);
  if (meshCount === 0) invalidSource('FBX', 'Objects contains no mesh geometry');

  let vertexCount = 0;
  for (const m of text.matchAll(/Vertices:\s*\*(\d+)/g)) {
    vertexCount += Math.floor(Number(m[1]) / 3);
  }

  let externalRefs = 0;
  for (const m of text.matchAll(/(?:RelativeFilename|FileName|Filename):\s*"([^"]*)"/g)) {
    if (m[1] !== '') externalRefs++;
  }
  if (externalRefs > 0) {
    warnings.push({
      code: 'FBX_EXTERNAL_REFERENCES_IGNORED',
      message: `${externalRefs} external file reference(s) ignored; B06 never follows file paths`,
    });
  }

  const p70 = (name: string): number | null => {
    const re = new RegExp(
      `P:\\s*"${name}"\\s*,\\s*"[^"]*"\\s*,\\s*"[^"]*"\\s*,\\s*"[^"]*"\\s*,\\s*(-?[\\d.eE+-]+)`,
    );
    const m = re.exec(text);
    return m ? asNumber(Number(m[1])) : null;
  };

  return {
    sourceFormat: 'FBX',
    unit: unitFromScaleFactor(p70('UnitScaleFactor')),
    axis: axisFromUpAxis(p70('UpAxis'), p70('UpAxisSign')),
    bounds: null,
    model: {
      encoding: 'TEXT',
      meshCount,
      primitiveCount: null,
      vertexCount,
      triangleCount: null,
      materialCount: count(/(^|\n)\s*Material:\s*-?\d+\s*,/g),
      nodeCount: count(/(^|\n)\s*Model:\s*-?\d+\s*,/g),
      externalResourceCount: externalRefs,
    },
    heightmap: null,
    metadata: { fbxVersion: version },
    warnings: [
      ...warnings,
      { code: 'BOUNDS_UNAVAILABLE', message: 'FBX bounds are not computed by B06' },
    ],
  };
}

/** Verify `{` / `}` nesting, ignoring quoted strings and `;` comment lines */
function checkBalancedBraces(text: string): void {
  let depth = 0;
  let inString = false;
  let inComment = false;
  for (const ch of text) {
    if (inComment) {
      if (ch === '\n') inComment = false;
      continue;
    }
    if (inString) {
      if (ch === '"') inString = false;
      continue;
    }
    if (ch === ';') inComment = true;
    else if (ch === '"') inString = true;
    else if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth < 0) invalidSource('FBX', 'unbalanced closing brace');
    }
  }
  if (depth !== 0) invalidSource('FBX', 'unbalanced braces');
}
