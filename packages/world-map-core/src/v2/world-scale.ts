import type {
  TerrainGenerationProvenance,
  TerrainSnapshot,
  TerrainV2Result,
  WorldMapScene,
} from '@hairuibo/shared-types';
import { validatedPreview } from './constraint-staging';
import { failure, finite, isRecord, validElevation } from './terrain-validation';
import { validateScene } from './scene-validation';

export interface WorldScaleOptions {
  readonly factor: number;
  readonly externalReferences: boolean;
}
export interface DisplayUnitOptions {
  readonly displayUnit: WorldMapScene['displayUnit'];
  readonly abstractUnitsPerMeter: number;
}
export function previewDisplayUnits(
  input: unknown,
  options: unknown,
): TerrainV2Result<TerrainSnapshot> {
  const valid = validatedPreview(input);
  if (!valid.ok) return valid;
  if (!isRecord(options))
    return failure('INVALID_CONTRACT', 'Explicit display-unit settings required');
  const scene = validateScene({
    ...(valid.value.scene ?? { schemaVersion: '2.3.0', layers: [], objects: [], assets: [] }),
    displayUnit: options['displayUnit'],
    abstractUnitsPerMeter: options['abstractUnitsPerMeter'],
  });
  return scene.ok ? { ok: true, value: { ...valid.value, scene: scene.value } } : scene;
}
function scaleParameters(
  p: TerrainGenerationProvenance,
  factor: number,
): TerrainGenerationProvenance {
  return {
    ...p,
    amplitude: p.amplitude * factor,
    wavelength: p.wavelength * factor,
    baseElevation: p.baseElevation * factor,
  };
}
/** Factor is applied to each local length once; dimensionless nested transform.scale is retained. */
export function previewWorldScale(
  input: unknown,
  options: unknown,
): TerrainV2Result<TerrainSnapshot> {
  if (
    !isRecord(options) ||
    !finite(options['factor']) ||
    options['factor'] <= 0 ||
    options['externalReferences'] !== false
  )
    return failure(
      'INVALID_CONTRACT',
      'Positive uniform factor and explicit absence of external Place/Location references required',
    );
  const valid = validatedPreview(input);
  if (!valid.ok) return valid;
  const snapshot = valid.value,
    factor = options['factor'];
  if (snapshot.scene?.layers.some((l) => l.locked))
    return failure('INVALID_COMMAND', 'Uniform rescaling affects locked layers');
  const c = snapshot.terrain.coordinates;
  const terrain = {
    ...snapshot.terrain,
    baseElevation: snapshot.terrain.baseElevation * factor,
    coordinates: {
      ...c,
      originEast: c.originEast * factor,
      originNorth: c.originNorth * factor,
      spacingEast: c.spacingEast * factor,
      spacingNorth: c.spacingNorth * factor,
    },
  };
  const samples = new Uint8Array(snapshot.samples),
    view = new DataView(samples.buffer);
  for (let offset = 0; offset < samples.length; offset += 5) {
    if (samples[offset + 4] !== 1) continue;
    const elevation = view.getFloat32(offset, true) * factor;
    if (!validElevation(elevation))
      return failure('INVALID_CONTRACT', 'Uniform scale exceeds finite Float32 elevation range');
    view.setFloat32(offset, elevation, true);
  }
  const sparse = snapshot.sparse
    ? {
        ...snapshot.sparse,
        ...(snapshot.sparse.provenance
          ? { provenance: scaleParameters(snapshot.sparse.provenance, factor) }
          : {}),
        ...(snapshot.sparse.continuation
          ? {
              continuation: {
                ...snapshot.sparse.continuation,
                boundary: snapshot.sparse.continuation.boundary.map((p) => ({
                  ...p,
                  elevation: p.valid ? Math.fround(p.elevation * factor) : 0,
                })),
                parameters: scaleParameters(snapshot.sparse.continuation.parameters, factor),
              },
            }
          : {}),
      }
    : undefined;
  const scene = snapshot.scene
    ? {
        ...snapshot.scene,
        objects: snapshot.scene.objects.map((o) => ({
          ...o,
          transform: {
            ...o.transform,
            east: o.transform.east * factor,
            north: o.transform.north * factor,
            up: o.transform.up * factor,
          },
          geometry: {
            ...o.geometry,
            width: o.geometry.width * factor,
            depth: o.geometry.depth * factor,
            height: o.geometry.height * factor,
            points: o.geometry.points.map((p) => ({
              east: p.east * factor,
              north: p.north * factor,
            })),
          },
        })),
      }
    : undefined;
  return validatedPreview({
    ...snapshot,
    terrain,
    samples,
    ...(sparse ? { sparse } : {}),
    ...(scene ? { scene } : {}),
  });
}
