export interface AssetReadModelRequest {
  readonly assetId: string;
}
export interface ModelAssetContent {
  readonly bytes: ArrayBuffer;
  readonly resources: readonly { readonly uri: string; readonly bytes: ArrayBuffer }[];
  readonly facsRuntime?: import('./facs-runtime').FacsRuntimeContract;
}
export type AssetReadModelFailure =
  | 'missing-asset'
  | 'unsupported-asset'
  | 'invalid-model'
  | 'missing-resource'
  | 'rejected-resource';
export type AssetReadModelResponse =
  ({ readonly status: 'loaded' } & ModelAssetContent) | { readonly status: AssetReadModelFailure };
