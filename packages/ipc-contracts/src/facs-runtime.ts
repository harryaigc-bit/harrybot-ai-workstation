/** Transport for the existing preview. AU facts are supplied by the sealed Canonical source. */
export const CF01_PRODUCTION_ASSET_ID = 'cf01-production-head';
export const CF01_PRODUCTION_SHA256 =
  '4df0f5f8cab6012e7472817b03d614fac1a5fd3ffb83f53aa6ba4d81e1f0b5bb';

export interface FacsRuntimeAU {
  readonly driver?: 'PROCEDURAL';
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly facialRegion: string;
  readonly sideSupport: string;
  readonly shapeKeyNames: readonly string[];
  readonly eyeClosureMappings: readonly {
    readonly side: string;
    readonly coreMorphId: string;
    readonly behaviorType: string;
  }[];
}
export interface FacsCorrectiveRule {
  readonly target: string;
  readonly multiply: readonly [string, string];
}
export interface FacsRuntimeContract {
  readonly assetSha256: string;
  readonly aus: readonly FacsRuntimeAU[];
  /** Authoring extensions, separate from the sealed canonical GLB inventory. */
  readonly proceduralAus?: readonly FacsRuntimeAU[];
  readonly physicalEyeMorphs: readonly {
    readonly morphId: string;
    readonly shapeKeyName: string;
    readonly side: string;
  }[];
  readonly correctives: readonly FacsCorrectiveRule[];
}
