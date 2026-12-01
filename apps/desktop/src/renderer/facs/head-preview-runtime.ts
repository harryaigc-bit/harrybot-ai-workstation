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
import type { PreviewDependencies } from './head-preview-controller';
import { loadPreviewModel } from './model-loader';
import { configurePortraitMaterials } from './portrait-materials';

export function createBrowserPreviewDependencies(): PreviewDependencies {
  // Custom portrait studio softbox reflections give skin and hair cohesive wrap
  // without RoomEnvironment's harsh industrial bands; eyes keep compact softbox catchlights.
  let eyeReflection: Texture | null = null;
  return {
    createRenderer: () => {
      const renderer = new WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: 'high-performance',
      });
      renderer.outputColorSpace = SRGBColorSpace;
      renderer.toneMapping = ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.05;
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = PCFShadowMap;
      renderer.domElement.className = 'head-preview-canvas';
      return renderer;
    },
    createEnvironment: (renderer) => {
      if (!(renderer instanceof WebGLRenderer)) throw new Error('WebGL renderer required');
      const generator = new PMREMGenerator(renderer);
      const studio = new Scene();
      studio.background = new Color(0x161a21);
      const studioLightPanels = [
        { position: [-2.2, 2.0, 3.6], size: [3.2, 3.2], color: new Color(2.6, 2.58, 2.54) },
        { position: [3.0, 1.0, 2.8], size: [3.4, 3.0], color: new Color(1.55, 1.58, 1.66) },
        { position: [0.0, 3.6, 1.4], size: [2.8, 2.0], color: new Color(1.4, 1.42, 1.46) },
        { position: [1.8, 2.0, -3.4], size: [2.0, 2.0], color: new Color(1.6, 1.72, 1.92) },
      ];
      const studioPanels = studioLightPanels.map(({ position, size, color }) => {
        const panel = new Mesh(
          new PlaneGeometry(size[0], size[1]),
          new MeshBasicMaterial({ color, side: DoubleSide }),
        );
        panel.position.set(position[0]!, position[1]!, position[2]!);
        panel.lookAt(0, 0, 0);
        studio.add(panel);
        return panel;
      });
      const windows = new Scene();
      windows.background = new Color(0.02, 0.022, 0.026);
      const boxes = [
        { position: [-1.0, 1.35, 4.8], size: [0.55, 0.68], color: new Color(62, 62, 62) },
        { position: [2.0, -0.25, 4.4], size: [0.26, 0.32], color: new Color(10, 10.5, 11.5) },
      ];
      const panels = boxes.map(({ position, size, color }) => {
        const panel = new Mesh(
          new PlaneGeometry(size[0], size[1]),
          new MeshBasicMaterial({ color, side: DoubleSide }),
        );
        panel.position.set(position[0]!, position[1]!, position[2]!);
        panel.lookAt(0, 0, 0);
        windows.add(panel);
        return panel;
      });
      let target: WebGLRenderTarget | undefined;
      let eyes: WebGLRenderTarget | undefined;
      try {
        target = generator.fromScene(studio, 0.06);
        eyes = generator.fromScene(windows, 0.012);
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
        for (const panel of [...studioPanels, ...panels]) {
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
