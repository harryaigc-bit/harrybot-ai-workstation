import { describe, expect, it } from 'vitest';

import { buildFixtureGltfJson, encodeGlb } from './fixtures/glb-fixture-builder';
import { GlbParseError, parseGlbEnvelope } from './glb-parser';

function expectParseError(bytes: Uint8Array, stage: string): void {
  try {
    parseGlbEnvelope(bytes);
  } catch (error) {
    expect(error).toBeInstanceOf(GlbParseError);
    expect((error as GlbParseError).stage).toBe(stage);
    return;
  }
  throw new Error('Expected parseGlbEnvelope to throw.');
}

describe('parseGlbEnvelope', () => {
  it('parses a GLB container', () => {
    const envelope = parseGlbEnvelope(encodeGlb(buildFixtureGltfJson()));
    expect(envelope.format).toBe('GLB');
    expect(envelope.assetVersion).toBe('2.0');
    expect(Array.isArray(envelope.json['meshes'])).toBe(true);
  });

  it('parses a raw .gltf JSON document', () => {
    const bytes = new TextEncoder().encode(JSON.stringify(buildFixtureGltfJson()));
    const envelope = parseGlbEnvelope(bytes);
    expect(envelope.format).toBe('GLTF');
    expect(envelope.fileSizeBytes).toBe(bytes.byteLength);
  });

  it('rejects bytes that are neither GLB nor JSON at the format stage', () => {
    expectParseError(new TextEncoder().encode('not a model'), 'format');
    expectParseError(new Uint8Array(0), 'format');
  });

  it('rejects a GLB whose length field disagrees with the file size at the header stage', () => {
    const bytes = encodeGlb(buildFixtureGltfJson());
    new DataView(bytes.buffer).setUint32(8, bytes.byteLength + 4, true);
    expectParseError(bytes, 'header');
  });

  it('rejects an unsupported GLB version at the header stage', () => {
    const bytes = encodeGlb(buildFixtureGltfJson());
    new DataView(bytes.buffer).setUint32(4, 1, true);
    expectParseError(bytes, 'header');
  });

  it('rejects a GLB whose first chunk is not JSON at the header stage', () => {
    const bytes = encodeGlb(buildFixtureGltfJson());
    new DataView(bytes.buffer).setUint32(16, 0x004e4942, true);
    expectParseError(bytes, 'header');
  });

  it('rejects a truncated GLB header', () => {
    const bytes = encodeGlb(buildFixtureGltfJson()).slice(0, 8);
    expectParseError(bytes, 'header');
  });

  it('rejects a document without asset.version at the content stage', () => {
    expectParseError(encodeGlb({ meshes: [] }), 'content');
    expectParseError(new TextEncoder().encode('{"meshes":[]}'), 'content');
  });
});
