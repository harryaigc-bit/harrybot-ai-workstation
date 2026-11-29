/** Read-only transport for an existing Asset; never persisted as a new domain. */
export interface AssetReadModelRequest {
  readonly assetId: string;
}

export interface ModelAssetContent {
  readonly bytes: ArrayBuffer;
  readonly resources: readonly { readonly uri: string; readonly bytes: ArrayBuffer }[];
  readonly facsRuntime?: import('./facs-runtime').FacsRuntimeContract;
}

/**
 * Failure states of the model read boundary. They never carry filesystem paths.
 *
 * - missing-asset: asset absent, not ACTIVE, not in the current project, or its model file is missing
 * - unsupported-asset: the asset is not a .glb/.gltf model
 * - invalid-model: the model file is not a valid glTF 2.0 / GLB document
 * - missing-resource: a relative glTF resource (buffer/image) does not exist
 * - rejected-resource: a path or URI escapes the allowed asset directory (traversal, link, external URL)
 */
export type AssetReadModelFailure =
  | 'missing-asset'
  | 'unsupported-asset'
  | 'invalid-model'
  | 'missing-resource'
  | 'rejected-resource';

export type AssetReadModelResponse =
  ({ readonly status: 'loaded' } & ModelAssetContent) | { readonly status: AssetReadModelFailure };
