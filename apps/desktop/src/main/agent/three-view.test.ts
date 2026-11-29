import { describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { ThreeViewService, type ThreeViewPorts } from './three-view';
import type { ThreeViewResult } from '../../shared/agent';

const input = () => ({
  projectId: randomUUID(),
  stateId: randomUUID(),
  requestId: randomUUID(),
  description: 'Asian neutral character',
});
function setup(fail = false) {
  const jobs = new Map<string, { fingerprint: string; result?: ThreeViewResult }>();
  const calls: string[] = [];
  let saves = 0;
  const ports: ThreeViewPorts = {
    check: () => undefined,
    reference: async () => Buffer.from('reference'),
    readJob: (id) => jobs.get(id) ?? null,
    writeJob: (id, job) => {
      jobs.set(id, job);
    },
    generate: async () => {
      calls.push('generate-one-sheet');
      return Buffer.from('single-sheet');
    },
    prepare: async (bytes) => {
      calls.push('crop-then-sr');
      expect(bytes.toString()).toBe('single-sheet');
      if (fail) throw Error('processing');
      return {
        images: [
          { view: 'sheet', bytes },
          ...(['closeup', 'front', 'side', 'back'] as const).map((view) => ({
            view,
            bytes: Buffer.from(view),
          })),
        ],
        upscale: { status: 'complete', model: 'SR-test' },
      };
    },
    save: async (request, prepared) => {
      calls.push('save');
      saves++;
      return {
        requestId: request.requestId,
        stateId: request.stateId,
        sheetAssetId: randomUUID(),
        upscale: prepared.upscale,
        views: prepared.images.flatMap((image) =>
          image.view === 'sheet'
            ? []
            : [{ view: image.view, assetId: randomUUID(), role: image.view }],
        ),
      };
    },
  };
  return { service: new ThreeViewService(), ports, calls, saves: () => saves };
}
describe('single-sheet orchestration', () => {
  it('generates exactly once, then crops and super-resolves, then saves; replay costs zero more calls', async () => {
    const f = setup(),
      request = input();
    const result = await f.service.generate(request, f.ports);
    expect(result.views).toHaveLength(4);
    expect(result.sheetAssetId).toBeTruthy();
    expect(f.calls).toEqual(['generate-one-sheet', 'crop-then-sr', 'save']);
    expect(await f.service.generate(request, f.ports)).toEqual(result);
    expect(f.calls).toHaveLength(3);
    expect(f.saves()).toBe(1);
  });
  it('does not attach any partial result or automatically charge again after processing failure', async () => {
    const f = setup(true),
      request = input();
    await expect(f.service.generate(request, f.ports)).rejects.toThrow();
    expect(f.saves()).toBe(0);
    await expect(f.service.generate(request, f.ports)).rejects.toMatchObject({
      code: 'THREE_VIEW_INTERRUPTED',
    });
    expect(f.calls).toEqual(['generate-one-sheet', 'crop-then-sr']);
  });
  it('rejects reusing an ID for different input', async () => {
    const f = setup(),
      r = input();
    await f.service.generate(r, f.ports);
    await expect(f.service.generate({ ...r, description: 'other' }, f.ports)).rejects.toMatchObject(
      { code: 'REQUEST_ID_CONFLICT' },
    );
  });
  it('automatically reads saved character profile and reference for the one sheet call', async () => {
    const f = setup(),
      r = { ...input(), description: undefined },
      id = randomUUID();
    f.ports.context = () => ({ description: 'saved profile', referenceAssetId: id });
    f.ports.reference = async (actual) => {
      expect(actual).toBe(id);
      return Buffer.from('reference');
    };
    const original = f.ports.generate;
    f.ports.generate = async (description, refs) => {
      expect(description).toBe('saved profile');
      expect(refs).toEqual([Buffer.from('reference')]);
      return original(description, refs);
    };
    await f.service.generate(r, f.ports);
    expect(f.calls.filter((c) => c === 'generate-one-sheet')).toHaveLength(1);
  });
  it('retains the saved profile but disables references when explicitly requested', async () => {
    const f = setup();
    f.ports.context = () => ({ description: 'saved profile', referenceAssetId: randomUUID() });
    f.ports.reference = async () => {
      throw Error('must not read');
    };
    const original = f.ports.generate;
    f.ports.generate = async (description, refs) => {
      expect(description).toContain('saved profile');
      expect(refs).toHaveLength(0);
      return original(description, refs);
    };
    await f.service.generate({ ...input(), useExistingReference: false }, f.ports);
  });
});
