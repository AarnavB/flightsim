import type { SceneryFeatureCollection } from "../providers/offline-geographic-provider";

interface WorkerScope {
  onmessage: ((event: MessageEvent<string>) => void) | null;
  postMessage(message: unknown): void;
}

const scope = self as unknown as WorkerScope;
scope.onmessage = (event) => {
  try {
    const collection = JSON.parse(event.data) as SceneryFeatureCollection;
    if (collection.type !== "FeatureCollection" || !Array.isArray(collection.features)) {
      throw new Error("Invalid GeoJSON FeatureCollection.");
    }
    scope.postMessage({ collection });
  } catch (error) {
    scope.postMessage({ error: error instanceof Error ? error.message : "Unable to parse local GeoJSON." });
  }
};
