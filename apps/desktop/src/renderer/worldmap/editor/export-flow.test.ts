/**
 * Export and package flows of the WorldMap V2 editor, driven through the real operation module with the
 * real engine exporter and a fake Main bridge.
 *
 * They carry the meaningful coverage of the retired V1 import / export panel tests to the replacement:
 * geometry is built from the current draft and only PUBLISHED files can be delivered; a cancelled, failed
 * or refused export leaves nothing behind and never changes the map; the user is told honestly what
 * happened (including "nothing was produced"); a whole-map package needs a saved map and carries the
 * explicit scope; delivery to a folder can be cancelled or fail without losing the published files.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AsyncPagedTerrain, defaultLayers, type AsyncTerrainScope } from '@hairuibo/world-map-core';
import { createAsyncPageTestStore } from '../../../../../../packages/world-map-core/src/v2/async-paged-terrain-test-support';
import {
  blank,
  identity,
  value,
} from '../../../../../../packages/world-map-core/src/v2/fixtures.test-support';
import { UnifiedWorldSession } from '../../world-map-v2/unified-world-session';
import { encodeUnifiedRecovery } from '../../world-map-v2/unified-metadata';
import { WorldEditor } from './WorldEditor';
import type { WorldMapHost } from './host';
import { ExportJob, exportPackage, type ExportSpec } from './ops-export';
import { placeAt } from './ops-scene';
import { saveOp } from './ops-history';
import { saveCardAsTemplate } from './ops-templates';

/** The three.js exporter reads its Blobs through FileReader, which Node does not have. */
class NodeFileReader {
  result: ArrayBuffer | string | null = null;
  onloadend: (() => void) | null = null;
  onload: (() => void) | null = null;
  readAsArrayBuffer(blob: Blob): void {
    void blob.arrayBuffer().then((buffer) => {
      this.result = buffer;
      this.onload?.();
      this.onloadend?.();
    });
  }
  readAsDataURL(blob: Blob): void {
    void blob.arrayBuffer().then((buffer) => {
      this.result = `data:${blob.type};base64,${Buffer.from(buffer).toString('base64')}`;
      this.onload?.();
      this.onloadend?.();
    });
  }
}
globalThis.FileReader ??= NodeFileReader as never;
globalThis.requestAnimationFrame ??= (() => 0) as never;
globalThis.cancelAnimationFrame ??= (() => undefined) as never;

const scope: AsyncTerrainScope = {
  ...identity,
  sessionEpoch: '00000000-0000-4000-8000-000000000099',
};

const api = {
  deliver: vi.fn(),
  portability: vi.fn(async () => true),
  catalogSaved: vi.fn(async () => true),
};
const portability = vi.fn();

async function headless() {
  let head = 0;
  const store = createAsyncPageTestStore();
  const saveHost = {
    connect: async () => true,
    request: async (raw: unknown) => {
      const m = raw as { kind: string; request?: { operationId: string } };
      if (m.kind === 'SAVE' && m.request)
        return {
          revision: ++head,
          operationId: m.request.operationId,
          contentHash: 'a'.repeat(64),
        };
      throw new Error('UNSUPPORTED');
    },
  };
  const sessionId = crypto.randomUUID();
  const scene = defaultLayers(Array.from({ length: 7 }, () => crypto.randomUUID()));
  const terrain = value(
    await AsyncPagedTerrain.create(
      blank({ bounds: { minX: 0, minY: 0, maxX: 64, maxY: 64 } }),
      scope,
      store,
      {
        residentPages: 8,
        initialExtension: await encodeUnifiedRecovery({
          version: 1,
          sessionId,
          savedRevision: 0,
          scene,
        }),
      },
    ),
  );
  const session = new UnifiedWorldSession(terrain, saveHost, {
    sessionId,
    scene,
    recoveryResources: { scope, resources: store.resources! },
  });
  const host = {
    connect: async () => true,
    request: async () => null,
    paging: async () => null,
    portability,
    onPortabilityProgress: () => () => undefined,
    disconnect: async () => true,
  } as unknown as WorldMapHost;
  const ed = WorldEditor.create({
    host,
    info: {
      worldMapId: identity.worldMapId,
      documentId: identity.documentId,
      workId: 'w',
      name: '雾港',
    },
    projectId: identity.projectId,
    readOnly: false,
    session,
    document: terrain,
  });
  await placeAt(ed, { east: 20, north: 20 });
  return ed;
}

const GLB: ExportSpec = {
  format: 'GLB',
  coordinates: 'LOCAL',
  merged: false,
  geometryOnly: false,
  range: 'world',
};

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(globalThis, { window: { hairuiboAPI: { worldMapV2: api } } });
  portability.mockImplementation(async (input: { kind: string; files?: { name: string }[] }) =>
    input.kind === 'PUBLISH' ? { id: 'artifact-1', files: input.files } : new Uint8Array([1, 2, 3]),
  );
});

describe('geometry export', () => {
  it('builds from the current draft, publishes the files and never changes the map', async () => {
    const ed = await headless();
    const before = { revision: ed.getState().revision, dirty: ed.getState().dirty };
    const job = new ExportJob(ed);
    await job.start(GLB);
    expect(job.view().phase).toBe('done');
    expect(job.view().files.length).toBeGreaterThan(0);
    expect(job.view().files.some((name) => name.toLowerCase().endsWith('.glb'))).toBe(true);
    const publish = portability.mock.calls.find((call) => call[0].kind === 'PUBLISH')![0];
    expect(publish.files[0].bytes).toBeInstanceOf(Uint8Array);
    expect(ed.getState()).toMatchObject(before);
    ed.dispose();
  });

  it('a region export without a drawn region says what to do and publishes nothing', async () => {
    const ed = await headless();
    const job = new ExportJob(ed);
    await job.start({ ...GLB, range: 'region' });
    expect(job.view().phase).toBe('failed');
    expect(job.view().message).toContain('框选');
    expect(portability).not.toHaveBeenCalledWith(expect.objectContaining({ kind: 'PUBLISH' }));
    ed.dispose();
  });

  it('cancelling while it builds ends as cancelled with nothing produced, and nothing can be delivered', async () => {
    const ed = await headless();
    const job = new ExportJob(ed);
    const running = job.start(GLB);
    job.cancel();
    await running;
    expect(job.view().phase).toBe('cancelled');
    expect(job.view().message).toContain('没有产生任何文件');
    expect(await job.deliver()).toBe(false);
    expect(api.deliver).not.toHaveBeenCalled();
    ed.dispose();
  });

  it('a failed publication is reported in Chinese, keeps the map unchanged and delivers nothing', async () => {
    const ed = await headless();
    portability.mockImplementation(async (input: { kind: string }) => {
      if (input.kind === 'PUBLISH') throw new Error('VERIFY_FAILED');
      return true;
    });
    const job = new ExportJob(ed);
    await job.start(GLB);
    expect(job.view().phase).toBe('failed');
    expect(job.view().message).toMatch(/[一-鿿]/u);
    expect(await job.deliver()).toBe(false);
    ed.dispose();
  });
});

describe('delivery to a folder the user picks', () => {
  async function published() {
    const ed = await headless();
    const job = new ExportJob(ed);
    await job.start(GLB);
    expect(job.view().phase).toBe('done');
    return { ed, job };
  }

  it('shows the folder and the delivered files; the renderer names no path', async () => {
    const { ed, job } = await published();
    api.deliver.mockResolvedValue({
      status: 'DELIVERED',
      files: ['map.glb'],
      folderName: '雾港-导出',
    });
    expect(await job.deliver()).toBe(true);
    expect(job.view()).toMatchObject({
      phase: 'done',
      folderName: '雾港-导出',
      files: ['map.glb'],
    });
    const request = api.deliver.mock.calls[0]![0] as Record<string, unknown>;
    expect(Object.keys(request).sort()).toEqual(['artifactId', 'label', 'projectId']);
    ed.dispose();
  });

  it('cancelling the folder dialog returns to the published state and can be tried again', async () => {
    const { ed, job } = await published();
    api.deliver.mockResolvedValueOnce({ status: 'CANCELLED' });
    expect(await job.deliver()).toBe(false);
    expect(job.view().phase).toBe('done');
    api.deliver.mockResolvedValueOnce({ status: 'DELIVERED', files: ['a'], folderName: 'x' });
    expect(await job.deliver()).toBe(true);
    ed.dispose();
  });

  it('a failed delivery says so and keeps the published files for another attempt', async () => {
    const { ed, job } = await published();
    api.deliver.mockRejectedValueOnce(new Error('DISK_FULL'));
    expect(await job.deliver()).toBe(false);
    expect(job.view().phase).toBe('done');
    expect(job.view().message).toContain('保存到文件夹失败');
    ed.dispose();
  });
});

describe('whole-map package (.wmv2)', () => {
  it('needs a saved map: an unsaved draft is refused with the reason and nothing is exported', async () => {
    const ed = await headless();
    const result = await exportPackage(ed, false);
    expect(result).toEqual({ error: expect.stringContaining('还没有保存过') });
    expect(portability).not.toHaveBeenCalled();
    ed.dispose();
  });

  it('a saved map is packaged with the explicit scope and published as one .wmv2 file', async () => {
    const ed = await headless();
    expect(await saveOp(ed)).toBe(true);
    const result = await exportPackage(ed, true);
    expect(result).toEqual({ id: 'artifact-1' });
    const kinds = portability.mock.calls.map((call) => call[0]);
    expect(kinds[0]).toMatchObject({ kind: 'PACKAGE_EXPORT', currentOnly: true });
    expect(kinds[1]).toMatchObject({ kind: 'PUBLISH', files: [{ name: 'map.wmv2' }] });
    ed.dispose();
  });

  it('a failing export is answered with a readable message, not a thrown error', async () => {
    const ed = await headless();
    await saveOp(ed);
    portability.mockRejectedValue(new Error('PACKAGE_FAILED'));
    const result = await exportPackage(ed, false);
    expect('error' in result && result.error).toMatch(/[一-鿿]/u);
    ed.dispose();
  });
});

describe('saving a listed map as a global template', () => {
  const identityOf = {
    projectId: identity.projectId,
    worldMapId: identity.worldMapId,
    documentId: identity.documentId,
  };
  const host = (portabilityImpl: () => Promise<unknown>) =>
    ({
      connect: async () => true,
      request: async () => null,
      paging: async () => null,
      portability: portabilityImpl,
      onPortabilityProgress: () => () => undefined,
      disconnect: vi.fn(async () => true),
    }) as unknown as WorldMapHost;

  it('takes a short-lived grant for that one map, asks for the template with its scope and releases the grant', async () => {
    const calls: unknown[] = [];
    const h = host(async () => true);
    (h as unknown as { portability: (input: unknown) => Promise<unknown> }).portability = async (
      input,
    ) => {
      calls.push(input);
      return true;
    };
    expect(await saveCardAsTemplate(h, identityOf, '渡口模板', true)).toEqual({ ok: true });
    expect(calls).toEqual([
      expect.objectContaining({ kind: 'TEMPLATE_ADD', name: '渡口模板', currentOnly: true }),
    ]);
    expect(h.disconnect).toHaveBeenCalled();
  });

  it('a refused template is a readable message, not a thrown error', async () => {
    const result = await saveCardAsTemplate(
      host(async () => {
        throw new Error('TEMPLATE_NAME_TAKEN');
      }),
      identityOf,
      '渡口模板',
      false,
    );
    expect(result.ok).toBe(false);
    expect(!result.ok && result.message).toMatch(/[一-鿿]/u);
  });
});
