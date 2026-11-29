import {
  ClampToEdgeWrapping,
  LinearFilter,
  LinearMipmapLinearFilter,
  LinearMipmapNearestFilter,
  LoadingManager,
  MirroredRepeatWrapping,
  NearestFilter,
  NearestMipmapLinearFilter,
  NearestMipmapNearestFilter,
  RepeatWrapping,
  Texture,
  type MagnificationTextureFilter,
  type MinificationTextureFilter,
  type Wrapping,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { at, prepareModel } from './model-input';
import { imageDimensions } from './image-dimensions';
import { ModelResourceOwner, type LoadedModel } from './model-resource-adapter';
import type { ModelInput, ModelLimits } from './model-types';
export interface ModelLoaderOptions {
  readonly limits?: Partial<ModelLimits>;
  readonly signal?: AbortSignal;
  /** Module-internal decode seam for CPU tests. */ readonly decodeImage?: (
    blob: Blob,
  ) => Promise<ImageBitmap>;
}
export async function loadModel(
  input: ModelInput,
  options: ModelLoaderOptions = {},
): Promise<LoadedModel> {
  const owner = new ModelResourceOwner();
  const cancelled = (): void => {
    if (options.signal?.aborted) throw new Error('CANCELLED: model load');
  };
  const onAbort = (): void => owner.dispose();
  options.signal?.addEventListener('abort', onAbort, { once: true });
  try {
    cancelled();
    const prepared = prepareModel(input, options.limits);
    cancelled();
    const bitmaps: ImageBitmap[] = [];
    let pixels = 0;
    const decode =
      options.decodeImage ??
      ((blob: Blob) =>
        createImageBitmap(blob, {
          imageOrientation: 'none',
          premultiplyAlpha: 'none',
          colorSpaceConversion: 'none',
        }));
    // Decode before parsing: failures cannot be swallowed by GLTFLoader's image fallback.
    for (const image of prepared.images) {
      cancelled();
      {
        const dimensions = imageDimensions(image.bytes, image.mime);
        const estimated = dimensions.width * dimensions.height;
        if (
          estimated < 1 ||
          estimated > prepared.limits.maxImagePixels ||
          estimated + pixels > prepared.limits.maxTotalImagePixels
        )
          throw new Error('LIMIT: image pixels');
      }
      const bitmap = owner.bitmap(await decode(new Blob([image.bytes], { type: image.mime })));
      cancelled();
      pixels += bitmap.width * bitmap.height;
      if (
        bitmap.width < 1 ||
        bitmap.height < 1 ||
        bitmap.width * bitmap.height > prepared.limits.maxImagePixels ||
        pixels > prepared.limits.maxTotalImagePixels
      )
        throw new Error('LIMIT: decoded image pixels');
      bitmaps.push(bitmap);
    }
    const manager = new LoadingManager();
    manager.setURLModifier(() => {
      throw new Error('UNSAFE_URI: loader IO forbidden');
    });
    const loader = new GLTFLoader(manager);
    loader.register((parser) => {
      // Version-pinned parser adapter: buffer and texture dependencies use owned memory only.
      parser.loadBuffer = async (index) => {
        cancelled();
        const buffer = prepared.buffers[index];
        if (!buffer) throw new Error('INVALID_MODEL: buffer');
        return buffer;
      };
      parser.loadTexture = async (index) => {
        cancelled();
        const def = at(prepared.json.textures, index);
        const bitmap = bitmaps[def.source];
        if (!bitmap) throw new Error('INVALID_MODEL: image');
        const texture = owner.own(new Texture(bitmap));
        texture.flipY = false;
        texture.needsUpdate = true;
        const sampler = def.sampler === undefined ? {} : at(prepared.json.samplers, def.sampler);
        const mag: Record<number, MagnificationTextureFilter> = {
          9728: NearestFilter,
          9729: LinearFilter,
        };
        const min: Record<number, MinificationTextureFilter> = {
          ...mag,
          9984: NearestMipmapNearestFilter,
          9985: LinearMipmapNearestFilter,
          9986: NearestMipmapLinearFilter,
          9987: LinearMipmapLinearFilter,
        };
        const wrap: Record<number, Wrapping> = {
          33071: ClampToEdgeWrapping,
          33648: MirroredRepeatWrapping,
          10497: RepeatWrapping,
        };
        texture.magFilter =
          sampler.magFilter === undefined ? LinearFilter : (mag[sampler.magFilter] ?? LinearFilter);
        texture.minFilter =
          sampler.minFilter === undefined
            ? LinearMipmapLinearFilter
            : (min[sampler.minFilter] ?? LinearMipmapLinearFilter);
        texture.wrapS =
          sampler.wrapS === undefined ? RepeatWrapping : (wrap[sampler.wrapS] ?? RepeatWrapping);
        texture.wrapT =
          sampler.wrapT === undefined ? RepeatWrapping : (wrap[sampler.wrapT] ?? RepeatWrapping);
        return texture;
      };
      const geometry = parser.loadGeometries.bind(parser);
      parser.loadGeometries = async (primitives) =>
        (await geometry(primitives)).map((value) => owner.own(value));
      const material = parser.loadMaterial.bind(parser);
      parser.loadMaterial = async (index) => owner.own(await material(index));
      const finalMaterial = parser.assignFinalMaterial.bind(parser);
      parser.assignFinalMaterial = (mesh) => {
        finalMaterial(mesh);
        owner.collect(mesh);
      };
      return { name: 'WM_CONTROLLED_BYTES' };
    });
    const result = await loader.parseAsync(JSON.stringify(prepared.json), '');
    result.scenes.forEach((root) => owner.collect(root));
    cancelled();
    return owner.finish(result.scene);
  } catch (error) {
    owner.dispose();
    throw error;
  } finally {
    options.signal?.removeEventListener('abort', onAbort);
  }
}
