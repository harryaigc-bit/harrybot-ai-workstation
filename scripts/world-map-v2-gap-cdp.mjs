import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

/** Optional diagnostics run separately so profiler overhead cannot change acceptance timing. */
export async function startCpuProfiles(page, out) {
  const cdp = await page.context().newCDPSession(page);
  const workers = [],
    errors = [],
    pending = new Map();
  let requestId = 0;
  cdp.on('Target.receivedMessageFromTarget', ({ message }) => {
    const reply = JSON.parse(message),
      request = pending.get(reply.id);
    if (!request) return;
    clearTimeout(request.timer);
    pending.delete(reply.id);
    if (reply.error) request.reject(new Error(reply.error.message));
    else request.resolve(reply.result);
  });
  const sendWorker = (sessionId, method) =>
    new Promise((resolveRequest, reject) => {
      const id = ++requestId;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`${method} worker timeout`));
      }, 5000);
      pending.set(id, { resolve: resolveRequest, reject, timer });
      cdp
        .send('Target.sendMessageToTarget', { sessionId, message: JSON.stringify({ id, method }) })
        .catch((error) => {
          clearTimeout(timer);
          pending.delete(id);
          reject(error);
        });
    });
  await cdp.send('Profiler.enable');
  await cdp.send('Profiler.start');
  try {
    const targets = await cdp.send('Target.getTargets');
    for (const target of targets.targetInfos.filter((target) => target.type === 'worker')) {
      try {
        const { sessionId } = await cdp.send('Target.attachToTarget', {
          targetId: target.targetId,
          flatten: false,
        });
        await sendWorker(sessionId, 'Profiler.enable');
        await sendWorker(sessionId, 'Profiler.start');
        workers.push({ sessionId, url: target.url, targetId: target.targetId });
      } catch (error) {
        errors.push(`Worker profiling unavailable: ${String(error)}`);
      }
    }
  } catch (error) {
    errors.push(`Worker target discovery unavailable: ${String(error)}`);
  }
  return {
    stop: async () => {
      const renderer = await cdp.send('Profiler.stop');
      await writeFile(resolve(out, 'renderer-cpu-profile.json'), JSON.stringify(renderer));
      const captured = [];
      for (const [index, worker] of workers.entries()) {
        try {
          const result = await sendWorker(worker.sessionId, 'Profiler.stop');
          const file = `worker-${index}-cpu-profile.json`;
          await writeFile(resolve(out, file), JSON.stringify(result));
          captured.push({ url: worker.url, file });
          await cdp.send('Target.detachFromTarget', { sessionId: worker.sessionId });
        } catch (error) {
          errors.push(`Worker profile completion unavailable: ${String(error)}`);
        }
      }
      await cdp.detach();
      return {
        renderer: 'renderer-cpu-profile.json',
        workers: captured,
        errors,
        note: 'Profiler adds overhead; compare protocol timing only in the run without WMV2_CPU_PROFILE.',
      };
    },
  };
}
