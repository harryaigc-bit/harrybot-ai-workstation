/** Templates of the entry page: saving a listed (not open) map as a global template. */
import type { WorldMapHost } from './host';
import { connectProbe, type MapIdentity } from './open';
import { explain } from './explain';

/** Only valid while no editor is open: it takes a short-lived grant for that one map. */
export async function saveCardAsTemplate(
  host: WorldMapHost,
  identity: MapIdentity,
  name: string,
  currentOnly: boolean,
): Promise<{ ok: true } | { ok: false; message: string }> {
  try {
    const epoch = await connectProbe(host, identity);
    await host.portability({ kind: 'TEMPLATE_ADD', sessionEpoch: epoch, name, currentOnly });
    await host.disconnect().catch(() => undefined);
    return { ok: true };
  } catch (error) {
    return { ok: false, message: explain(error, '保存模板失败') };
  }
}
