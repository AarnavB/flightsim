import type { LocalTangentFrame } from "@flightsim/geography";
import type { TileBounds } from "@flightsim/shared-types";
import type { TerrainPayload, TerrainProvider, TerrainRequest } from "../types";
import { TerrainWorkerClient } from "../procedural/worker-client";
import { sampleProceduralElevation } from "../procedural/terrain-geometry";

export interface OfflineSceneryManifest {
  schemaVersion: 1;
  id: string;
  description: string;
  bounds: { south: number; west: number; north: number; east: number };
  width: number;
  height: number;
  /** GDAL north-up affine transform; first pixel center is offset by half a pixel. */
  geoTransform: [number, number, number, number, number, number];
  /** Ellipsoidal WGS84 height at the current scene origin, in metres. */
  originElevationMeters: number;
  /** Scene-relative height of sea level, in metres. */
  seaLevelRelativeMeters: number;
  elevationNoData: number;
  elevationUnits: "metres";
  elevationFile: string;
  landCoverFile: string;
  featuresFile: string;
  sources: Array<{ name: string; version: string; license: string; attribution: string; url: string }>;
}

export interface SceneryFeatureCollection {
  type: "FeatureCollection";
  features: Array<{
    type: "Feature";
    id?: string | number;
    properties?: Record<string, string | number | null>;
    geometry: { type: string; coordinates: unknown };
  }>;
}

export type OfflineSceneryStatus = "checking" | "installed" | "synthetic-fallback" | "error";

/** Local-only DEM, land-cover and OSM provider. It never contacts a third-party host. */
export class OfflineGeographicTerrainProvider implements TerrainProvider {
  private readonly worker = new TerrainWorkerClient();
  private manifestPromise: Promise<OfflineSceneryManifest | null> | null = null;
  private featuresPromise: Promise<SceneryFeatureCollection | null> | null = null;
  private manifest: OfflineSceneryManifest | null = null;
  private elevation: Int16Array | null = null;
  private landCover: Uint8Array | null = null;
  private status: OfflineSceneryStatus = "checking";
  private loadError: string | null = null;
  private readonly basePath: string;

  constructor(private readonly frame: LocalTangentFrame, basePath = "/scenery/sf-bay") {
    this.basePath = basePath.replace(/\/$/, "");
  }

  getSceneryStatus(): OfflineSceneryStatus { return this.status; }
  getSceneryError(): string | null { return this.loadError; }
  getManifest(): OfflineSceneryManifest | null { return this.manifest; }

  async ready(): Promise<boolean> {
    return Boolean(await this.ensureLoaded());
  }

  async getFeatures(): Promise<SceneryFeatureCollection | null> {
    if (!await this.ensureLoaded()) return null;
    if (!this.featuresPromise) {
      this.featuresPromise = fetch(this.assetUrl(this.manifest!.featuresFile))
        .then(async response => {
          if (!response.ok) throw new Error("Local OSM feature file is unavailable (" + response.status + ").");
          const sourceText = await response.text();
          const collection = await this.parseFeaturesOffThread(sourceText);
          if (collection.type !== "FeatureCollection" || !Array.isArray(collection.features)) {
            throw new Error("Local OSM feature data is not a valid GeoJSON FeatureCollection.");
          }
          return collection;
        })
        .catch(error => {
          this.featuresPromise = null;
          throw error;
        });
    }
    return this.featuresPromise;
  }

  /** Terrain height relative to the scene origin, or null outside installed DEM coverage. */
  sampleElevation(latitude: number, longitude: number): number | null {
    if (!this.manifest || !this.elevation || !this.isInside(latitude, longitude)) return null;
    const value = this.sampleGrid(this.elevation, latitude, longitude, true);
    if (value === null) return null;
    return value - this.manifest.originElevationMeters;
  }

  async generate(request: TerrainRequest, signal: AbortSignal): Promise<TerrainPayload> {
    const manifest = await this.ensureLoaded();
    if (signal.aborted) throw new DOMException("Request cancelled.", "AbortError");
    if (!manifest || !this.elevation || !this.landCover) {
      return this.worker.generate({ ...request, origin: this.frame.origin }, signal);
    }

    const side = Math.max(4, Math.min(48, Math.floor(request.segments))) + 1;
    const count = side * side;
    const heightSamples = new Float32Array(count);
    heightSamples.fill(manifest.elevationNoData);
    const landCoverSamples = new Uint8Array(count);
    const bounds = request.bounds as TileBounds;

    const syntheticOrigin = sampleProceduralElevation(this.frame.origin.latitude, this.frame.origin.longitude);
    const fallbackHeight = (latitude: number, longitude: number): number => {
      // Continue the installed DEM from its nearest valid regional boundary.
      // This makes height continuous at the pack edge instead of restarting the
      // unrelated global synthetic function at an arbitrary datum.
      const edgeLatitude = Math.max(manifest.bounds.south, Math.min(manifest.bounds.north, latitude));
      const edgeLongitude = Math.max(manifest.bounds.west, Math.min(manifest.bounds.east, longitude));
      const edgeElevation = this.sampleGrid(this.elevation!, edgeLatitude, edgeLongitude, true);
      const edgeRelative = edgeElevation !== null
        ? edgeElevation - manifest.originElevationMeters
        : sampleProceduralElevation(edgeLatitude, edgeLongitude) - syntheticOrigin;
      return edgeRelative +
        sampleProceduralElevation(latitude, longitude) -
        sampleProceduralElevation(edgeLatitude, edgeLongitude);
    };

    for (let row = 0; row < side; row += 1) {
      const latitude = bounds.south + (bounds.north - bounds.south) * row / (side - 1);
      for (let column = 0; column < side; column += 1) {
        const longitude = bounds.west + (bounds.east - bounds.west) * column / (side - 1);
        const index = row * side + column;
        const inside = this.isInside(latitude, longitude);
        const elevation = inside ? this.sampleGrid(this.elevation, latitude, longitude, true) : null;
        const landCover = inside ? this.sampleGrid(this.landCover, latitude, longitude, false) : null;
        if (landCover !== null) landCoverSamples[index] = Math.max(0, Math.min(255, Math.round(landCover)));
        if (elevation !== null) {
          heightSamples[index] = elevation - manifest.originElevationMeters;
        } else if (landCover === 11) {
          heightSamples[index] = manifest.seaLevelRelativeMeters;
        } else {
          heightSamples[index] = fallbackHeight(latitude, longitude);
        }
      }
    }

    return this.worker.generate({
      ...request,
      origin: this.frame.origin,
      heightSamples,
      landCoverSamples,
      seaLevelRelativeMeters: manifest.seaLevelRelativeMeters
    }, signal);
  }

  activeWorkers(): number { return this.worker.activeWorkers(); }
  dispose(): void { this.worker.dispose(); }

  private parseFeaturesOffThread(sourceText: string): Promise<SceneryFeatureCollection> {
    if (typeof Worker === "undefined") {
      return Promise.resolve(JSON.parse(sourceText) as SceneryFeatureCollection);
    }
    return new Promise((resolve, reject) => {
      const worker = new Worker(new URL("../procedural/geojson.worker.ts", import.meta.url), { type: "module" });
      let complete = false;
      const finish = () => {
        if (complete) return;
        complete = true;
        worker.terminate();
      };
      worker.onmessage = (event: MessageEvent<{ collection?: SceneryFeatureCollection; error?: string }>) => {
        finish();
        if (event.data.error) reject(new Error(event.data.error));
        else if (event.data.collection) resolve(event.data.collection);
        else reject(new Error("GeoJSON worker returned an empty response."));
      };
      worker.onerror = (event) => {
        finish();
        reject(new Error(event.message || "GeoJSON worker failed."));
      };
      worker.postMessage(sourceText);
    });
  }

  private assetUrl(file: string): string {
    if (!file || file.startsWith("/") || file.includes("..") || file.includes("\\")) {
      throw new Error("Scenery manifest contains an unsafe asset path.");
    }
    return this.basePath + "/" + file;
  }

  private ensureLoaded(): Promise<OfflineSceneryManifest | null> {
    if (!this.manifestPromise) {
      this.manifestPromise = this.loadLocalAssets().catch(error => {
        this.status = "error";
        this.loadError = error instanceof Error ? error.message : String(error);
        return null;
      });
    }
    return this.manifestPromise;
  }

  private async loadLocalAssets(): Promise<OfflineSceneryManifest | null> {
    const response = await fetch(this.basePath + "/manifest.json");
    if (response.status === 404) {
      this.status = "synthetic-fallback";
      this.loadError = null;
      return null;
    }
    if (!response.ok) throw new Error("Local scenery manifest returned HTTP " + response.status + ".");
    const manifest = await response.json() as OfflineSceneryManifest;
    if (
      manifest.schemaVersion !== 1 ||
      !Number.isInteger(manifest.width) || !Number.isInteger(manifest.height) ||
      manifest.width < 2 || manifest.height < 2 ||
      !Array.isArray(manifest.geoTransform) || manifest.geoTransform.length !== 6 ||
      !Number.isFinite(manifest.originElevationMeters) ||
      !Number.isFinite(manifest.seaLevelRelativeMeters) ||
      manifest.elevationNoData !== -32768
    ) throw new Error("Local scenery manifest failed schema validation.");

    const [elevationResponse, landCoverResponse] = await Promise.all([
      fetch(this.assetUrl(manifest.elevationFile)),
      fetch(this.assetUrl(manifest.landCoverFile))
    ]);
    if (!elevationResponse.ok || !landCoverResponse.ok) {
      throw new Error("One or more local scenery raster assets are missing.");
    }
    const [elevationBuffer, landCoverBuffer] = await Promise.all([
      elevationResponse.arrayBuffer(), landCoverResponse.arrayBuffer()
    ]);
    const pixels = manifest.width * manifest.height;
    if (elevationBuffer.byteLength !== pixels * Int16Array.BYTES_PER_ELEMENT ||
        landCoverBuffer.byteLength !== pixels * Uint8Array.BYTES_PER_ELEMENT) {
      throw new Error("Local scenery raster dimensions do not match the manifest.");
    }

    // The import script writes little-endian Int16 data. Create a view over the
    // fetched buffer rather than copying and decoding every sample on the main thread.
    const elevation = new Int16Array(elevationBuffer);
    this.manifest = manifest;
    this.elevation = elevation;
    this.landCover = new Uint8Array(landCoverBuffer);
    this.status = "installed";
    this.loadError = null;
    return manifest;
  }

  private isInside(latitude: number, longitude: number): boolean {
    const bounds = this.manifest!.bounds;
    return latitude >= bounds.south && latitude <= bounds.north &&
      longitude >= bounds.west && longitude <= bounds.east;
  }

  private sampleGrid(
    grid: Int16Array | Uint8Array,
    latitude: number,
    longitude: number,
    interpolate: boolean
  ): number | null {
    const manifest = this.manifest!;
    const [originX, pixelWidth, , originY, , pixelHeight] = manifest.geoTransform;
    const x = (longitude - (originX + pixelWidth * 0.5)) / pixelWidth;
    const y = (latitude - (originY + pixelHeight * 0.5)) / pixelHeight;
    if (x < -0.5 || y < -0.5 || x > manifest.width - 0.5 || y > manifest.height - 0.5) return null;

    if (!interpolate) {
      const column = Math.max(0, Math.min(manifest.width - 1, Math.round(x)));
      const row = Math.max(0, Math.min(manifest.height - 1, Math.round(y)));
      const value = grid[row * manifest.width + column];
      return grid instanceof Int16Array && value === manifest.elevationNoData ? null : value;
    }

    const safeX = Math.max(0, Math.min(manifest.width - 1, x));
    const safeY = Math.max(0, Math.min(manifest.height - 1, y));
    const x0 = Math.floor(safeX), y0 = Math.floor(safeY);
    const x1 = Math.min(manifest.width - 1, x0 + 1);
    const y1 = Math.min(manifest.height - 1, y0 + 1);
    const tx = safeX - x0, ty = safeY - y0;
    const samples = [
      { value: grid[y0 * manifest.width + x0], weight: (1 - tx) * (1 - ty) },
      { value: grid[y0 * manifest.width + x1], weight: tx * (1 - ty) },
      { value: grid[y1 * manifest.width + x0], weight: (1 - tx) * ty },
      { value: grid[y1 * manifest.width + x1], weight: tx * ty }
    ].filter(sample => sample.weight > 0 &&
      !(grid instanceof Int16Array && sample.value === manifest.elevationNoData));
    const totalWeight = samples.reduce((sum, sample) => sum + sample.weight, 0);
    if (totalWeight <= 0) return null;
    return samples.reduce((sum, sample) => sum + sample.value * sample.weight, 0) / totalWeight;
  }
}
