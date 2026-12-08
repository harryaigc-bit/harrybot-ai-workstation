import {
  BufferGeometry,
  Line,
  LoadingManager,
  Material,
  Mesh,
  Object3D,
  Points,
  ShaderMaterial,
  Skeleton,
  SkinnedMesh,
  Sprite,
  Texture,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { ModelAssetContent } from '@hairuibo/ipc-contracts';
export type ModelLoadErrorKind =
  'invalid-model' | 'parse-failure' | 'missing-resource' | 'rejected-resource';
export class ModelLoadError extends Error {
  constructor(
    readonly kind: ModelLoadErrorKind,
    message: string,
  ) {
    super(message);
    this.name = 'ModelLoadError';
  }
}
const EMBEDDED_DATA_URI =
  /^data:(application\/(octet-stream|gltf-buffer)|image\/(png|jpeg|webp|ktx2));base64,/i;
interface Disposable {
  dispose(): void;
}
export class ModelResources {
  private readonly items = new Set<Disposable>();
  private readonly urls = new Set<string>();
  private disposed = false;
  get isDisposed(): boolean {
    return this.disposed;
  }
  track(target: Object3D | BufferGeometry | Material | Texture | Skeleton): void {
    if (target instanceof Object3D) {
      target.traverse((node) => {
        this.trackNode(node);
      });
      return;
    }
    if (target instanceof Material) {
      this.trackMaterial(target);
      return;
    }
    this.add(target);
  }
  trackUrl(url: string): void {
    if (this.disposed) {
      URL.revokeObjectURL(url);
      return;
    }
    this.urls.add(url);
  }
  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    for (const item of this.items) {
      disposeItem(item);
    }
    this.items.clear();
    for (const url of this.urls) {
      URL.revokeObjectURL(url);
    }
    this.urls.clear();
  }
  private trackNode(node: Object3D): void {
    if (node instanceof Mesh || node instanceof Points || node instanceof Line) {
      this.add(node.geometry as BufferGeometry);
      this.trackMaterials(node.material as Material | Material[]);
    } else if (node instanceof Sprite) {
      this.trackMaterial(node.material);
    }
    if (node instanceof SkinnedMesh) {
      this.add(node.skeleton);
    }
  }
  private trackMaterials(material: Material | Material[]): void {
    for (const entry of Array.isArray(material) ? material : [material]) {
      this.trackMaterial(entry);
    }
  }
  private trackMaterial(material: Material): void {
    this.add(material);
    for (const value of Object.values(material) as unknown[]) {
      if (value instanceof Texture) {
        this.add(value);
      }
    }
    if (material instanceof ShaderMaterial) {
      for (const uniform of Object.values(material.uniforms)) {
        if (uniform.value instanceof Texture) {
          this.add(uniform.value);
        }
      }
    }
  }
  private add(item: Disposable): void {
    if (this.disposed) {
      disposeItem(item);
      return;
    }
    this.items.add(item);
  }
}
function disposeItem(item: Disposable): void {
  item.dispose();
  if (item instanceof Texture) {
    const image: unknown = item.image;
    if (typeof ImageBitmap !== 'undefined' && image instanceof ImageBitmap) {
      image.close();
    }
  }
}
export interface LoadedPreviewModel {
  readonly scene: Object3D;
  dispose(): void;
}
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function readDocument(bytes: ArrayBuffer): Record<string, unknown> {
  let json = new Uint8Array(bytes);
  const view = new DataView(bytes);
  if (bytes.byteLength >= 4 && view.getUint32(0, true) === 0x46546c67) {
    if (
      bytes.byteLength < 20 ||
      view.getUint32(4, true) !== 2 ||
      view.getUint32(8, true) !== bytes.byteLength ||
      view.getUint32(16, true) !== 0x4e4f534a ||
      view.getUint32(12, true) > bytes.byteLength - 20
    ) {
      throw new ModelLoadError('invalid-model', 'The model is not a valid GLB 2.0 container.');
    }
    json = new Uint8Array(bytes, 20, view.getUint32(12, true));
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(json));
  } catch {
    throw new ModelLoadError('invalid-model', 'The model is not a valid glTF 2.0 document.');
  }
  if (!isRecord(parsed) || !isRecord(parsed['asset']) || parsed['asset']['version'] !== '2.0') {
    throw new ModelLoadError('invalid-model', 'The model is not a valid glTF 2.0 document.');
  }
  return parsed;
}
function assertResourcesAvailable(
  document: Record<string, unknown>,
  supplied: ReadonlyMap<string, ArrayBuffer>,
): void {
  for (const key of ['buffers', 'images']) {
    const entries: unknown = document[key];
    if (entries === undefined) {
      continue;
    }
    if (!Array.isArray(entries)) {
      throw new ModelLoadError('invalid-model', 'The model declares malformed resources.');
    }
    for (const entry of entries as unknown[]) {
      const uri = isRecord(entry) ? entry['uri'] : undefined;
      if (uri === undefined || (typeof uri === 'string' && EMBEDDED_DATA_URI.test(uri))) {
        continue;
      }
      if (typeof uri !== 'string') {
        throw new ModelLoadError('invalid-model', 'The model declares malformed resources.');
      }
      if (!supplied.has(uri)) {
        const external = /^[a-z][a-z\d+.-]*:|^[\\/]|(^|[\\/])\.\.([\\/]|$)/i.test(uri);
        throw external
          ? new ModelLoadError('rejected-resource', 'The model references an external resource.')
          : new ModelLoadError('missing-resource', 'A relative model resource is missing.');
      }
    }
  }
}
function dataUriToBlob(uri: string): Blob {
  const comma = uri.indexOf(',');
  const mime = uri.slice(5, uri.indexOf(';'));
  const binary = atob(uri.slice(comma + 1));
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) {
    bytes[index] = binary.charCodeAt(index);
  }
  return new Blob([bytes], { type: mime });
}
export async function loadPreviewModel(content: ModelAssetContent): Promise<LoadedPreviewModel> {
  const document = readDocument(content.bytes);
  const supplied = new Map(content.resources.map((resource) => [resource.uri, resource.bytes]));
  assertResourcesAvailable(document, supplied);
  const resources = new ModelResources();
  const urlFor = new Map<string, string>();
  const objectUrl = (blob: Blob): string => {
    const url = URL.createObjectURL(blob);
    resources.trackUrl(url);
    return url;
  };
  const manager = new LoadingManager();
  manager.setURLModifier((url) => {
    const known = urlFor.get(url);
    if (known !== undefined) {
      return known;
    }
    const bytes = supplied.get(url);
    if (bytes !== undefined) {
      const mapped = objectUrl(new Blob([bytes]));
      urlFor.set(url, mapped);
      return mapped;
    }
    if (EMBEDDED_DATA_URI.test(url)) {
      const mapped = objectUrl(dataUriToBlob(url));
      urlFor.set(url, mapped);
      return mapped;
    }
    if (url.startsWith('blob:')) {
      return url;
    }
    throw new ModelLoadError('rejected-resource', 'The model references an external resource.');
  });
  try {
    const gltf = await new GLTFLoader(manager).parseAsync(content.bytes, '');
    for (const scene of gltf.scenes) {
      resources.track(scene);
    }
    resources.track(gltf.scene);
    return {
      scene: gltf.scene,
      dispose: () => {
        resources.dispose();
      },
    };
  } catch (error) {
    resources.dispose();
    if (error instanceof ModelLoadError) {
      throw error;
    }
    throw new ModelLoadError('parse-failure', 'The model could not be parsed by the glTF loader.');
  }
}
