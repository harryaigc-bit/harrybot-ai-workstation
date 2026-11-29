/** Private rendering seam: Three.js never crosses a business Domain port. */
import { SRGBColorSpace, WebGLRenderer, type Camera, type Scene } from 'three';

export interface RenderBackend {
  readonly canvas: HTMLCanvasElement;
  setPixelRatio(ratio: number): void;
  setSize(width: number, height: number): void;
  render(scene: Scene, camera: Camera): void;
  dispose(): void;
  forceContextLoss(): void;
  memory(): { geometries: number; textures: number };
}
export interface RendererEnvironment {
  createBackend(): RenderBackend;
  requestFrame(callback: FrameRequestCallback): number;
  cancelFrame(id: number): void;
  observeSize(host: HTMLElement, callback: () => void): () => void;
  pixelRatio(): number;
}
export const browserEnvironment: RendererEnvironment = {
  createBackend: () => {
    const renderer = new WebGLRenderer({ antialias: true, alpha: false });
    renderer.outputColorSpace = SRGBColorSpace;
    return {
      canvas: renderer.domElement,
      setPixelRatio: (ratio) => renderer.setPixelRatio(ratio),
      setSize: (width, height) => renderer.setSize(width, height, false),
      render: (scene, camera) => renderer.render(scene, camera),
      dispose: () => renderer.dispose(),
      forceContextLoss: () => renderer.forceContextLoss(),
      memory: () => ({ ...renderer.info.memory }),
    };
  },
  requestFrame: (callback) => requestAnimationFrame(callback),
  cancelFrame: (id) => cancelAnimationFrame(id),
  observeSize: (host, callback) => {
    const observer = new ResizeObserver(callback);
    observer.observe(host);
    window.addEventListener('resize', callback);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', callback);
    };
  },
  pixelRatio: () => window.devicePixelRatio || 1,
};
