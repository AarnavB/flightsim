import type * as THREE from "three";

export interface TerrainRequest {
  tileId: string;
  bounds: { south: number; west: number; north: number; east: number };
  origin: { latitude: number; longitude: number; height: number };
  segments: number;
  /** Row-major terrain samples for this requested tile; no-data uses -32768. */
  heightSamples?: Float32Array;
  /** NLCD class codes aligned one-to-one with heightSamples; 0 means unclassified. */
  landCoverSamples?: Uint8Array;
  /** Height of sea level relative to the unchanged scene origin. */
  seaLevelRelativeMeters?: number;
}

export interface TerrainPayload {
  tileId: string;
  positions: Float32Array;
  uvs: Float32Array;
  indices: Uint32Array;
  /** Optional linear-RGB vertex colours, one RGB triplet per vertex. */
  colors?: Float32Array;
}

export interface TerrainProvider {
  generate(request: TerrainRequest, signal: AbortSignal): Promise<TerrainPayload>;
  activeWorkers(): number;
  dispose(): void;
}

export type GeometryResource = THREE.BufferGeometry;
