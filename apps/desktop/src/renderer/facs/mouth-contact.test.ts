import { beforeAll, afterAll, beforeEach, afterEach, describe, it, expect, vi } from 'vitest';
import { resolve } from 'node:path';
import type { Mesh } from 'three';
import { readProductionHead } from '../../main/ipc/production-head';
import { loadPreviewModel } from './model-loader';
import type { LoadedPreviewModel } from './model-loader';
import type { FacsRuntimeContract } from '@hairuibo/ipc-contracts';
import { FacsRuntimeController } from './facs-runtime-controller';
import { auditMouthContact } from './test-utils/mouth-contact';

let model: LoadedPreviewModel, contract: FacsRuntimeContract, runtime: FacsRuntimeController;
beforeAll(async () => {
  vi.stubGlobal('self', globalThis);
  vi.stubGlobal('createImageBitmap', async () => ({ width: 1, height: 1, close() {} }));
  const response = await readProductionHead(resolve('resources/facs-head'));
  if (response.status !== 'loaded' || !response.facsRuntime)
    throw Error('Production input missing');
  contract = response.facsRuntime;
  model = await loadPreviewModel(response);
});
beforeEach(async () => {
  await new Promise((resolve) => setTimeout(resolve, 0));
  runtime = new FacsRuntimeController();
  runtime.setSimulationOptions({ secondaryCoupling: false, symmetryLocked: true });
  runtime.loadHead(model.scene, contract);
  model.scene.updateMatrixWorld(true);
});
afterEach(async () => {
  runtime.unloadHead();
  await new Promise((resolve) => setTimeout(resolve, 10));
});
afterAll(() => {
  model.dispose();
  vi.unstubAllGlobals();
});

describe('actual GLB oral contact (separate surfaces, not triangle inversion)', () => {
  it.each(['AU26', 'AU27'])(
    '%s also clears the lip with default physiological coupling',
    async (au) => {
      runtime.setSimulationOptions({ secondaryCoupling: true, symmetryLocked: false });
      for (const value of [0.5, 1]) {
        await new Promise((resolve) => setTimeout(resolve, 0));
        runtime.setAU(au, value);
        const audit = auditMouthContact(
          model.scene.getObjectByName('Head') as Mesh,
          model.scene.getObjectByName('GEO-Teeth') as Mesh,
        );
        console.info('default', au, value, JSON.stringify(audit));
        expect(audit.anteriorLip, au).toBe(0);
        expect(audit.visible, au).toEqual([]);
      }
    },
    60000,
  );
  it.each(['AU26', 'AU27'])(
    '%s clears the lip at every quarter step and five viewing directions',
    async (au) => {
      for (const value of [0, 0.25, 0.5, 0.75, 1]) {
        await new Promise((resolve) => setTimeout(resolve, 0));
        runtime.setAU(au, value);
        const audit = auditMouthContact(
          model.scene.getObjectByName('Head') as Mesh,
          model.scene.getObjectByName('GEO-Teeth') as Mesh,
        );
        console.info(au, value, JSON.stringify(audit));
        expect(audit.anteriorLip, `${au}=${value}: dental/tongue penetration through lip`).toBe(0);
        expect(audit.visible, `${au}=${value}: exposed oral intersections`).toEqual([]);
      }
    },
    60000,
  );
  it('clears the lip during the open smile with default physiological coupling', async () => {
    runtime.setSimulationOptions({ secondaryCoupling: true, symmetryLocked: false });
    runtime.setAU('AU12', 1);
    for (const au of ['AU26', 'AU27']) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      runtime.setAU(au, 1);
      const audit = auditMouthContact(
        model.scene.getObjectByName('Head') as Mesh,
        model.scene.getObjectByName('GEO-Teeth') as Mesh,
      );
      console.info('smile', au, JSON.stringify(audit));
      expect(audit.anteriorLip, au).toBe(0);
      expect(audit.visible, au).toEqual([]);
      runtime.setAU(au, 0);
    }
  }, 60000);
});
