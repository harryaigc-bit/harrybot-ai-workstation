/**
 * Heightmap Adapter — M08-B06
 *
 * Accepts exactly one raster form: PNG, single-channel grayscale
 * (color type 0), bit depth 8 or 16, dimensions within
 * [HEIGHTMAP_MIN_DIMENSION, HEIGHTMAP_MAX_DIMENSION].
 *
 * Validation: signature, IHDR first, CRC-32 of every chunk, at least one
 * IDAT, IEND present, IHDR field legality, and agreement with any
 * width/height the Asset Engine recorded.
 *
 * BOUNDARY: metadata only. Pixel data is not decoded; no elevation values
 * are read, edited, flattened or interpreted (B07+).
 */

import { HairuiboError, WORLD_MAP_ERROR_CODES } from '@hairuibo/error-codes';
import {
  HEIGHTMAP_MAX_DIMENSION,
  HEIGHTMAP_MIN_DIMENSION,
  HEIGHTMAP_SUPPORTED_BIT_DEPTHS,
  type HeightmapBitDepth,
  type Map3DAdapterId,
  type Map3DSourceType,
  type Map3DValidationWarning,
} from '../schema/map-3d-import-schema';
import {
  AXIS_UNSPECIFIED,
  BaseMap3DImportAdapter,
  UNIT_UNSPECIFIED,
  type Map3DInspection,
  type Map3DSourceInput,
} from './map-3d-import-adapter';
import { ByteReader, crc32, startsWithBytes } from './map-3d-binary';

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const PNG_COLOR_TYPE_GRAYSCALE = 0;
const PNG_MAX_CHUNK_LENGTH = 0x7fffffff;

function heightmapInvalid(reason: string, context: Record<string, unknown> = {}): never {
  throw new HairuiboError(
    WORLD_MAP_ERROR_CODES.WORLD_MAP_3D_HEIGHTMAP_INVALID,
    `Invalid heightmap: ${reason}`,
    { format: 'PNG', reason, ...context },
  );
}

export class HeightmapMap3DImportAdapter extends BaseMap3DImportAdapter {
  readonly adapterId: Map3DAdapterId = 'HEIGHTMAP';
  readonly sourceType: Map3DSourceType = 'HEIGHTMAP';

  detect(bytes: Uint8Array): boolean {
    return startsWithBytes(bytes, PNG_SIGNATURE);
  }

  inspect(input: Map3DSourceInput): Map3DInspection {
    const bytes = input.bytes;
    if (!startsWithBytes(bytes, PNG_SIGNATURE)) heightmapInvalid('missing PNG signature');
    const r = new ByteReader(bytes, 'PNG');

    let offset = PNG_SIGNATURE.length;
    let ihdr: Uint8Array | null = null;
    let idatCount = 0;
    let sawIend = false;
    let index = 0;

    while (offset < bytes.length) {
      if (offset + 12 > bytes.length) heightmapInvalid(`truncated chunk header at ${offset}`);
      const length = r.u32be(offset);
      const type = r.ascii(offset + 4, 4);
      if (!/^[A-Za-z]{4}$/.test(type)) heightmapInvalid(`invalid chunk type at ${offset}`);
      if (length > PNG_MAX_CHUNK_LENGTH || offset + 12 + length > bytes.length) {
        heightmapInvalid(`chunk ${type} exceeds file size`);
      }
      const expectedCrc = r.u32be(offset + 8 + length);
      if (crc32(bytes.subarray(offset + 4, offset + 8 + length)) !== expectedCrc) {
        heightmapInvalid(`CRC mismatch in chunk ${type}`);
      }

      if (index === 0) {
        if (type !== 'IHDR' || length !== 13)
          heightmapInvalid('first chunk must be a 13-byte IHDR');
        ihdr = bytes.subarray(offset + 8, offset + 8 + 13);
      } else if (type === 'IHDR') {
        heightmapInvalid('duplicate IHDR chunk');
      } else if (type === 'IDAT') {
        idatCount++;
      }

      offset += 12 + length;
      index++;
      if (type === 'IEND') {
        sawIend = true;
        break;
      }
    }

    if (ihdr === null) heightmapInvalid('missing IHDR chunk');
    if (idatCount === 0) heightmapInvalid('missing IDAT image data');
    if (!sawIend) heightmapInvalid('missing IEND chunk (truncated file)');

    const h = new ByteReader(ihdr, 'PNG');
    const width = h.u32be(0);
    const height = h.u32be(4);
    const bitDepth = h.u8(8);
    const colorType = h.u8(9);
    const compression = h.u8(10);
    const filter = h.u8(11);
    const interlace = h.u8(12);

    if (compression !== 0 || filter !== 0 || (interlace !== 0 && interlace !== 1)) {
      heightmapInvalid('IHDR compression/filter/interlace method is not valid PNG');
    }
    if (colorType !== PNG_COLOR_TYPE_GRAYSCALE) {
      heightmapInvalid(
        `color type ${colorType} is not supported; heightmaps must be single-channel grayscale`,
        { colorType },
      );
    }
    if (!(HEIGHTMAP_SUPPORTED_BIT_DEPTHS as readonly number[]).includes(bitDepth)) {
      heightmapInvalid(
        `bit depth ${bitDepth} is not supported; supported: ${HEIGHTMAP_SUPPORTED_BIT_DEPTHS.join(', ')}`,
        { bitDepth },
      );
    }
    for (const [label, value] of [
      ['width', width],
      ['height', height],
    ] as const) {
      if (value < HEIGHTMAP_MIN_DIMENSION || value > HEIGHTMAP_MAX_DIMENSION) {
        heightmapInvalid(
          `${label} ${value} is outside ${HEIGHTMAP_MIN_DIMENSION}..${HEIGHTMAP_MAX_DIMENSION}`,
          { width, height },
        );
      }
    }
    if (
      (input.declaredWidth !== null && input.declaredWidth !== width) ||
      (input.declaredHeight !== null && input.declaredHeight !== height)
    ) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.WORLD_MAP_3D_VALIDATION_FAILED,
        `Asset dimensions ${String(input.declaredWidth)}x${String(input.declaredHeight)} conflict with PNG header ${width}x${height}`,
        { width, height, declaredWidth: input.declaredWidth, declaredHeight: input.declaredHeight },
      );
    }

    const warnings: Map3DValidationWarning[] = [];
    if (interlace === 1) {
      warnings.push({ code: 'HEIGHTMAP_INTERLACED', message: 'PNG uses Adam7 interlacing' });
    }
    if (offset < bytes.length) {
      warnings.push({
        code: 'TRAILING_DATA',
        message: `${bytes.length - offset} byte(s) after IEND ignored`,
      });
    }

    return {
      sourceFormat: 'PNG',
      unit: UNIT_UNSPECIFIED,
      axis: AXIS_UNSPECIFIED,
      bounds: null,
      model: null,
      heightmap: {
        rasterFormat: 'PNG',
        width,
        height,
        bitDepth: bitDepth as HeightmapBitDepth,
        channels: 1,
        colorModel: 'GRAYSCALE',
        interlaced: interlace === 1,
        sampleCount: width * height,
      },
      metadata: {},
      warnings,
    };
  }
}
