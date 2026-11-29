import type {
  AsyncTerrainResource,
  AsyncTerrainResources,
  AsyncTerrainScope,
} from '@hairuibo/world-map-core';

export const RECOVERY_CHUNK_BYTES = 256 * 1024;
export const RECOVERY_TOTAL_BYTES = 64 * 1024 * 1024;
const MAX_CHUNKS = 4096;
export interface RecoveryResourceContext {
  readonly scope: AsyncTerrainScope;
  readonly resources: AsyncTerrainResources;
  readonly signal?: AbortSignal;
}
interface BlobReference {
  byteLength: number;
  hash: string;
  chunks: AsyncTerrainResource[];
}
export interface RecoveryBundle {
  version: 1;
  wire: BlobReference;
  buffers: BlobReference[];
}
export interface PreparedRecovery {
  bundle: RecoveryBundle;
  roots: AsyncTerrainResource[];
  bytes: Map<string, Uint8Array>;
  byteLength: number;
}
export async function recoveryHash(bytes: Uint8Array): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', Uint8Array.from(bytes));
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('');
}
function checkAbort(signal?: AbortSignal): void {
  if (signal?.aborted) throw new Error('UNIFIED_RECOVERY_ABORTED');
}
function record(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    throw new Error('INVALID_RECOVERY_BUNDLE');
  return value as Record<string, unknown>;
}
/** Prepare all descriptors and enforce the total budget before the first storage mutation. */
export async function prepareRecovery(value: unknown): Promise<PreparedRecovery> {
  const bytes = new Map<string, Uint8Array>();
  const buffers: BlobReference[] = [];
  const identities = new Map<Uint8Array, number>();
  const hashes = new Map<string, number>();
  let allocated = 0,
    chunkCount = 0;
  let nodes = 0;
  const blob = async (input: Uint8Array): Promise<BlobReference> => {
    allocated += input.byteLength;
    chunkCount += Math.ceil(input.byteLength / RECOVERY_CHUNK_BYTES);
    if (allocated > RECOVERY_TOTAL_BYTES || chunkCount > MAX_CHUNKS)
      throw new Error('UNIFIED_RECOVERY_RESOURCE_BUDGET');
    if (input.byteLength > RECOVERY_TOTAL_BYTES)
      throw new Error('UNIFIED_RECOVERY_RESOURCE_BUDGET');
    const chunks: AsyncTerrainResource[] = [];
    for (let i = 0; i < input.length; i += RECOVERY_CHUNK_BYTES) {
      const chunk = input.slice(i, i + RECOVERY_CHUNK_BYTES),
        hash = await recoveryHash(chunk);
      bytes.set(hash, chunk);
      chunks.push({ hash, byteLength: chunk.length });
    }
    return { byteLength: input.length, hash: await recoveryHash(input), chunks };
  };
  const visit = async (input: unknown, depth: number): Promise<unknown> => {
    if (++nodes > 500_000 || depth > 64) throw new Error('UNIFIED_RECOVERY_STRUCTURE_BUDGET');
    if (input instanceof Uint8Array) {
      let index = identities.get(input);
      if (index === undefined) {
        const hash = await recoveryHash(input);
        index = hashes.get(hash);
        if (index === undefined) {
          index = buffers.length;
          if (index >= MAX_CHUNKS) throw new Error('UNIFIED_RECOVERY_RESOURCE_BUDGET');
          buffers.push(await blob(input));
          hashes.set(hash, index);
        }
        identities.set(input, index);
      }
      return { $wmv2Bytes: index };
    }
    if (Array.isArray(input)) {
      const output: unknown[] = [];
      for (const item of input) output.push(await visit(item, depth + 1));
      return output;
    }
    if (input && typeof input === 'object') {
      const output: Record<string, unknown> = {};
      for (const [key, item] of Object.entries(input)) {
        if (key === '$wmv2Bytes' || key === '$wmv2Number' || key === '__proto__')
          throw new Error('INVALID_RECOVERY_KEY');
        if (item !== undefined) output[key] = await visit(item, depth + 1);
      }
      return output;
    }
    if (typeof input === 'number' && Object.is(input, -0)) return { $wmv2Number: '-0' };
    if (typeof input === 'number' && !Number.isFinite(input))
      throw new Error('INVALID_RECOVERY_NUMBER');
    return input;
  };
  const wireBytes = new TextEncoder().encode(JSON.stringify(await visit(value, 0)));
  const wire = await blob(wireBytes);
  const roots = [...bytes].map(([hash, value]) => ({ hash, byteLength: value.length }));
  const byteLength = roots.reduce((sum, r) => sum + r.byteLength, 0);
  if (roots.length > MAX_CHUNKS || byteLength > RECOVERY_TOTAL_BYTES)
    throw new Error('UNIFIED_RECOVERY_RESOURCE_BUDGET');
  return { bundle: { version: 1, wire, buffers }, roots, bytes, byteLength };
}
export async function publishRecovery(
  prepared: PreparedRecovery,
  context: RecoveryResourceContext,
): Promise<void> {
  for (const root of prepared.roots) {
    checkAbort(context.signal);
    const bytes = prepared.bytes.get(root.hash);
    if (!bytes) throw new Error('UNIFIED_RECOVERY_RESOURCE_MISSING');
    const result = await context.resources.put(context.scope, bytes, context.signal);
    if (result.hash !== root.hash || result.byteLength !== root.byteLength)
      throw new Error('UNIFIED_RECOVERY_RESOURCE_ACK');
  }
}
/** Validate every length/count before allocation; reads and full reassembly are independently hashed. */
export async function readRecovery(
  input: unknown,
  context: RecoveryResourceContext,
): Promise<unknown> {
  const bundle = record(input);
  if (
    bundle['version'] !== 1 ||
    !Array.isArray(bundle['buffers']) ||
    bundle['buffers'].length > MAX_CHUNKS
  )
    throw new Error('INVALID_RECOVERY_BUNDLE');
  let count = 0,
    total = 0,
    allocated = 0;
  const allocationHashes = new Set<string>();
  const unique = new Map<string, number>();
  const bufferInputs: unknown[] = bundle['buffers'];
  const references = [bundle['wire'], ...bufferInputs].map((value) => {
    const source = record(value),
      length = source['byteLength'],
      chunks = source['chunks'];
    if (
      !Number.isSafeInteger(length) ||
      (length as number) < 0 ||
      (length as number) > RECOVERY_TOTAL_BYTES ||
      typeof source['hash'] !== 'string' ||
      !/^[0-9a-f]{64}$/.test(source['hash']) ||
      !Array.isArray(chunks) ||
      chunks.length !== Math.ceil((length as number) / RECOVERY_CHUNK_BYTES)
    )
      throw new Error('INVALID_RECOVERY_BLOB');
    if (!allocationHashes.has(source['hash'])) {
      allocated += length as number;
      allocationHashes.add(source['hash']);
      if (allocated > RECOVERY_TOTAL_BYTES) throw new Error('UNIFIED_RECOVERY_RESOURCE_BUDGET');
    }
    for (let i = 0; i < chunks.length; i++) {
      const chunk = record(chunks[i]),
        n = Math.min(RECOVERY_CHUNK_BYTES, (length as number) - i * RECOVERY_CHUNK_BYTES);
      if (
        typeof chunk['hash'] !== 'string' ||
        !/^[0-9a-f]{64}$/.test(chunk['hash']) ||
        chunk['byteLength'] !== n
      )
        throw new Error('INVALID_RECOVERY_CHUNK');
      if (++count > MAX_CHUNKS) throw new Error('UNIFIED_RECOVERY_RESOURCE_BUDGET');
      const previous = unique.get(chunk['hash']);
      if (previous !== undefined && previous !== n) throw new Error('INVALID_RECOVERY_CHUNK');
      if (previous === undefined) {
        unique.set(chunk['hash'], n);
        total += n;
      }
    }
    if (total > RECOVERY_TOTAL_BYTES) throw new Error('UNIFIED_RECOVERY_RESOURCE_BUDGET');
    return source as unknown as BlobReference;
  });
  const cache = new Map<string, Uint8Array>();
  const read = async (reference: BlobReference): Promise<Uint8Array> => {
    const old = cache.get(reference.hash);
    if (old) {
      if (old.length !== reference.byteLength) throw new Error('UNIFIED_RECOVERY_HASH');
      return old;
    }
    const result = new Uint8Array(reference.byteLength);
    let offset = 0;
    for (const descriptor of reference.chunks) {
      checkAbort(context.signal);
      const chunk = await context.resources.load(context.scope, descriptor, context.signal);
      if (
        !(chunk instanceof Uint8Array) ||
        chunk.length !== descriptor.byteLength ||
        (await recoveryHash(chunk)) !== descriptor.hash
      )
        throw new Error('UNIFIED_RECOVERY_HASH');
      result.set(chunk, offset);
      offset += chunk.length;
    }
    if ((await recoveryHash(result)) !== reference.hash) throw new Error('UNIFIED_RECOVERY_HASH');
    cache.set(reference.hash, result);
    return result;
  };
  const wireReference = references[0];
  if (!wireReference) throw new Error('INVALID_RECOVERY_BUNDLE');
  const wire = await read(wireReference);
  const buffers: Uint8Array[] = [];
  for (const reference of references.slice(1)) buffers.push(await read(reference));
  let nodes = 0;
  const visit = (value: unknown, depth: number): unknown => {
    if (++nodes > 500_000 || depth > 64) throw new Error('UNIFIED_RECOVERY_STRUCTURE_BUDGET');
    if (Array.isArray(value)) return value.map((item) => visit(item, depth + 1));
    if (value && typeof value === 'object') {
      const source = record(value);
      if ('$wmv2Number' in source) {
        if (Object.keys(source).length !== 1 || source['$wmv2Number'] !== '-0')
          throw new Error('INVALID_RECOVERY_NUMBER');
        return -0;
      }
      if ('$wmv2Bytes' in source) {
        const index = source['$wmv2Bytes'];
        if (
          Object.keys(source).length !== 1 ||
          !Number.isSafeInteger(index) ||
          (index as number) < 0 ||
          (index as number) >= buffers.length
        )
          throw new Error('INVALID_RECOVERY_BUFFER');
        const buffer = buffers[index as number];
        if (!buffer) throw new Error('INVALID_RECOVERY_BUFFER');
        return buffer;
      }
      const output: Record<string, unknown> = {};
      for (const [key, item] of Object.entries(source)) {
        if (key === '__proto__') throw new Error('INVALID_RECOVERY_KEY');
        output[key] = visit(item, depth + 1);
      }
      return output;
    }
    return value;
  };
  return visit(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(wire)) as unknown, 0);
}
