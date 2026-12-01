import { buildTerrainPayload } from "./terrain-geometry";
import type { TerrainRequest } from "../types";

interface WorkerScope {
  onmessage: ((event: MessageEvent<TerrainRequest>) => void) | null;
  postMessage(message: unknown, transfer?: Transferable[]): void;
}

const workerScope = self as unknown as WorkerScope;
workerScope.onmessage = (event) => {
  try {
    const payload = buildTerrainPayload(event.data);
    const transfer: Transferable[] = [
      payload.positions.buffer as ArrayBuffer,
      payload.uvs.buffer as ArrayBuffer,
      payload.indices.buffer as ArrayBuffer
    ];
    if (payload.colors) transfer.push(payload.colors.buffer as ArrayBuffer);
    workerScope.postMessage(payload, transfer);
  } catch (error) {
    workerScope.postMessage({
      tileId: event.data.tileId,
      error: error instanceof Error ? error.message : "Terrain worker failed."
    });
  }
};
