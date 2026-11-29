import { buildTile, type TileSnapshot } from './tile-projection';
const scope = globalThis as unknown as {
  onmessage: ((event: MessageEvent<TileSnapshot>) => void) | null;
  postMessage: (value: unknown, transfer?: Transferable[]) => void;
};
scope.onmessage = (event) => {
  try {
    const result = buildTile(event.data);
    scope.postMessage(result, [
      result.positions.buffer,
      result.normals.buffer,
      result.colors.buffer,
      result.indices.buffer,
      result.contours.buffer,
    ]);
  } catch (error) {
    scope.postMessage({ tag: event.data.tag, id: event.data.id, error: String(error) });
  }
};
