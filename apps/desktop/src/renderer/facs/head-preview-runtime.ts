/**
 * Browser runtime for the Head Preview controller (F01).
 *
 * Kept separate from the controller so lifecycle tests can inject fakes without WebGL.
 */

import {
  ACESFilmicToneMapping,
  Color,
  DoubleSide,
  Mesh,
  MeshBasicMaterial,
  PCFShadowMap,
  PlaneGeometry,
  PMREMGenerator,
  Scene,
  SRGBColorSpace,
  WebGLRenderer,
} from 'three';
import type { Texture, WebGLRenderTarget } from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { PreviewDependencies } from './head-preview-controller';
import { loadPreviewModel } from './model-loader';
import { configurePortraitMaterials } from './portrait-materials';

export function createBrowserPreviewDependencies(): PreviewDependencies {
  // A broad room reflection washes across the iris like a gray band. The wet
  // eye surface uses compact window reflections; the diffuse portrait fill stays
  // unchanged. Each preview owns both PMREM targets for its entire lifetime.
  let eyeReflection: Texture | null = null;
  return {
    createRenderer: () => {
      const renderer = new WebGLRenderer({ antialias: true, powerPreference: 'low-power' });
      renderer.outputColorSpace = SRGBColorSpace;
      renderer.toneMapping = ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1;
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = PCFShadowMap;
      renderer.domElement.className = 'head-preview-canvas';
      return renderer;
    },
    createEnvironment: (renderer) => {
      if (!(renderer instanceof WebGLRenderer)) throw new Error('WebGL renderer required');
      const generator = new PMREMGenerator(renderer);
      const room = new RoomEnvironment();
      const windows = new Scene();
      windows.background = new Color(0.025, 0.025, 0.025);
      // One small soft catchlight high in each iris, as in the reference (the larger pair read as hard squares).
      const boxes = [
        { position: [-1, 1.3, 5], size: [0.5, 0.65], power: 55 },
        { position: [2, 1.2, 4], size: [0.3, 0.45], power: 9 },
      ];
      const panels = boxes.map(({ position, size, power }) => {
        const panel = new Mesh(
          new PlaneGeometry(size[0], size[1]),
          new MeshBasicMaterial({ color: new Color(power, power, power), side: DoubleSide }),
        );
        panel.position.set(position[0]!, position[1]!, position[2]!);
        panel.lookAt(0, 0, 0);
        windows.add(panel);
        return panel;
      });
      let target: WebGLRenderTarget | undefined;
      let eyes: WebGLRenderTarget | undefined;
      try {
        target = generator.fromScene(room, 0.04);
        eyes = generator.fromScene(windows, 0.01);
        eyeReflection = eyes.texture;
        return {
          texture: target.texture,
          dispose: () => {
            eyeReflection = null;
            eyes?.dispose();
            target?.dispose();
          },
        };
      } catch (error) {
        eyes?.dispose();
        target?.dispose();
        throw error;
      } finally {
        room.dispose();
        for (const panel of panels) {
          panel.geometry.dispose();
          panel.material.dispose();
        }
        generator.dispose();
      }
    },
    createControls: (camera, domElement) => {
      const controls = new OrbitControls(camera, domElement);
      controls.enableDamping = true;
      controls.dampingFactor = 0.12;
      controls.enablePan = false; // F01: orbit + zoom + reset only
      return controls;
    },
    readModel: (assetId) => window.hairuiboAPI.readModelAsset({ assetId }),
    parseModel: async (content) => {
      const model = await loadPreviewModel(content);
      try {
        const releasePortrait = configurePortraitMaterials(model.scene, eyeReflection);
        return {
          scene: model.scene,
          dispose: () => {
            releasePortrait();
            model.dispose();
          },
        };
      } catch (error) {
        model.dispose();
        throw error;
      }
    },
    requestFrame: (callback) => window.requestAnimationFrame(callback),
    cancelFrame: (handle) => {
      window.cancelAnimationFrame(handle);
    },
    observeResize: (container, onResize) => {
      const observer = new ResizeObserver((entries) => {
        const rect = entries[entries.length - 1]?.contentRect;
        if (rect) {
          onResize(Math.round(rect.width), Math.round(rect.height));
        }
      });
      observer.observe(container as unknown as Element);
      return () => {
        observer.disconnect();
      };
    },
    pixelRatio: Math.min(window.devicePixelRatio || 1, 2),
  };
}
