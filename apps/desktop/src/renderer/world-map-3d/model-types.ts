/** Display-module inputs only; future AssetVersion adapter supplies authorized bytes. */
export interface ModelInput {
  readonly data: ArrayBuffer;
  readonly resources?: ReadonlyMap<string, ArrayBuffer>;
}
export interface ModelBounds {
  readonly min: readonly [number, number, number];
  readonly max: readonly [number, number, number];
  readonly size: readonly [number, number, number];
  readonly center: readonly [number, number, number];
}
export interface ModelLimits {
  maxFileBytes: number;
  maxTotalBytes: number;
  maxResources: number;
  maxNodes: number;
  maxAccessors: number;
  maxElements: number;
  maxImagePixels: number;
  maxTotalImagePixels: number;
}
export const DEFAULT_MODEL_LIMITS: Readonly<ModelLimits> = Object.freeze({
  maxFileBytes: 64 * 1024 * 1024,
  maxTotalBytes: 128 * 1024 * 1024,
  maxResources: 128,
  maxNodes: 4096,
  maxAccessors: 4096,
  maxElements: 2_000_000,
  maxImagePixels: 16_777_216,
  maxTotalImagePixels: 33_554_432,
});
export interface ModelStatus {
  readonly state: 'idle' | 'loading' | 'ready' | 'failed' | 'cancelled';
  readonly error: string | null;
  readonly bounds: ModelBounds | null;
}
export type ModelLoadResult =
  | { readonly state: 'ready'; readonly bounds: ModelBounds }
  | { readonly state: 'failed' | 'cancelled'; readonly error: string };
