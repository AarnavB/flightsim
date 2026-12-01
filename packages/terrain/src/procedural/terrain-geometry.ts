import { LocalTangentFrame } from "@flightsim/geography";
import type { GeographicCoordinate, TileBounds } from "@flightsim/shared-types";
import type { TerrainPayload, TerrainRequest } from "../types";

/** Deterministic, globally periodic development fixture; not real elevation data. */
export function sampleProceduralElevation(latitude: number, longitude: number): number {
  const lat = latitude * Math.PI / 180;
  const lon = longitude * Math.PI / 180;
  const continental = Math.sin(lat * 3.7) * Math.cos(lon * 2);
  const ridges = Math.sin(lat * 18 + Math.sin(lon * 3) * 1.7) * Math.cos(lon * 5);
  const detail = Math.sin(lat * 43 + lon * 7) * Math.cos(lon * 9 - lat * 11);
  return 420 + continental * 760 + ridges * 380 + detail * 95;
}

function fallbackLandCover(latitude: number, longitude: number, elevation: number): number {
  const lat = latitude * Math.PI / 180;
  const lon = longitude * Math.PI / 180;
  const broad = Math.sin(lat * 11 + lon * 5) + Math.cos(lon * 9 - lat * 4);
  if (elevation < -30) return 11;
  if (elevation > 520 || broad < -1.25) return 31;
  if (broad > 0.9) return 41;
  if (broad > 0.15) return 71;
  if (broad < -0.7) return 23;
  if (Math.sin(lon * 19 + lat * 2) > 0.78) return 82;
  return 52;
}

/** NLCD class palette; values are linear RGB for Three.js vertex-colour materials. */
function landCoverColor(
  code: number,
  elevation: number,
  latitude: number,
  longitude: number
): [number, number, number] {
  const landCover = code || fallbackLandCover(latitude, longitude, elevation);
  switch (landCover) {
    case 11: return [0.12, 0.29, 0.39]; // Open water
    case 21: return [0.48, 0.47, 0.42]; // Developed, open space
    case 22: return [0.43, 0.43, 0.41]; // Developed, low intensity
    case 23: return [0.36, 0.38, 0.38]; // Developed, medium intensity
    case 24: return [0.29, 0.32, 0.34]; // Developed, high intensity
    case 31: return [0.52, 0.46, 0.36]; // Barren
    case 41: return [0.16, 0.31, 0.20]; // Deciduous forest
    case 42: return [0.13, 0.27, 0.18]; // Evergreen forest
    case 43: return [0.17, 0.29, 0.19]; // Mixed forest
    case 52: return [0.37, 0.40, 0.25]; // Shrub / scrub
    case 71: return [0.48, 0.50, 0.34]; // Grassland
    case 81: return [0.48, 0.48, 0.28]; // Pasture / hay
    case 82: return [0.53, 0.44, 0.24]; // Cultivated crops
    case 90: return [0.20, 0.34, 0.28]; // Woody wetlands
    case 95: return [0.23, 0.37, 0.31]; // Emergent wetlands
    default: {
      const heightShade = Math.max(0, Math.min(1, (elevation + 100) / 1_400));
      return [0.38 - heightShade * 0.12, 0.42 - heightShade * 0.11, 0.31 - heightShade * 0.08];
    }
  }
}

export function buildTerrainPayload(request: TerrainRequest): TerrainPayload {
  const segments = Math.max(4, Math.min(48, Math.floor(request.segments)));
  const frame = new LocalTangentFrame(request.origin as GeographicCoordinate);
  const bounds = request.bounds as TileBounds;
  const { south, west, north, east } = bounds;
  const side = segments + 1;
  const gridCount = side * side;
  const boundaryCount = side * 4;
  const totalVertices = gridCount + boundaryCount;
  const positions = new Float32Array(totalVertices * 3);
  const uvs = new Float32Array(totalVertices * 2);
  const colors = new Float32Array(totalVertices * 3);
  const indices: number[] = [];
  const samplesValid = request.heightSamples?.length === gridCount;
  const landCoverValid = request.landCoverSamples?.length === gridCount;
  // Synthetic fixture heights are offset to the local origin; installed DEM samples
  // are already relative to that same origin by OfflineGeographicTerrainProvider.
  const syntheticDatum = sampleProceduralElevation(request.origin.latitude, request.origin.longitude);

  for (let row = 0; row <= segments; row += 1) {
    const latitude = south + (north - south) * row / segments;
    for (let column = 0; column <= segments; column += 1) {
      const longitude = west + (east - west) * column / segments;
      const index = row * side + column;
      const sampledHeight = samplesValid ? request.heightSamples![index] : Number.NaN;
      const landCover = landCoverValid ? request.landCoverSamples![index] : 0;
      const hasElevation = Number.isFinite(sampledHeight) && sampledHeight > -32_767;
      let height = hasElevation
        ? sampledHeight
        : sampleProceduralElevation(latitude, longitude) - syntheticDatum;
      if (landCover === 11 && !hasElevation) {
        height = request.seaLevelRelativeMeters ?? 0;
      }

      const [x, y, z] = frame.toRender({ latitude, longitude, height });
      positions.set([x, y, z], index * 3);
      uvs.set([column / segments, row / segments], index * 2);
      colors.set(landCoverColor(landCover, height, latitude, longitude), index * 3);

      if (row < segments && column < segments) {
        const a = index;
        const b = index + 1;
        const c = index + side;
        const d = c + 1;
        indices.push(a, b, c, b, d, c);
      }
    }
  }

  // Boundary skirts mask small cracks while adjacent LODs use different mesh density.
  let skirtIndex = gridCount;
  const edges = [
    Array.from({ length: side }, (_, i) => i),
    Array.from({ length: side }, (_, i) => segments * side + i),
    Array.from({ length: side }, (_, i) => i * side),
    Array.from({ length: side }, (_, i) => i * side + segments)
  ];

  for (const edge of edges) {
    const skirtVertices: number[] = [];
    for (const original of edge) {
      const offset = original * 3;
      const skirt = skirtIndex++;
      positions.set(
        [positions[offset], positions[offset + 1] - 90, positions[offset + 2]],
        skirt * 3
      );
      uvs.set([uvs[original * 2], uvs[original * 2 + 1]], skirt * 2);
      colors.set([colors[offset], colors[offset + 1], colors[offset + 2]], skirt * 3);
      skirtVertices.push(skirt);
    }
    for (let i = 0; i < edge.length - 1; i += 1) {
      indices.push(
        edge[i], edge[i + 1], skirtVertices[i],
        edge[i + 1], skirtVertices[i + 1], skirtVertices[i]
      );
    }
  }

  return {
    tileId: request.tileId,
    positions,
    uvs,
    colors,
    indices: new Uint32Array(indices)
  };
}

export function sharedBoundarySamples(
  bounds: TileBounds,
  segments: number,
  edge: "north" | "south" | "east" | "west"
): number[] {
  const values: number[] = [];
  for (let i = 0; i <= segments; i += 1) {
    if (edge === "north" || edge === "south") {
      const latitude = edge === "north" ? bounds.north : bounds.south;
      const longitude = bounds.west + (bounds.east - bounds.west) * i / segments;
      values.push(sampleProceduralElevation(latitude, longitude));
    } else {
      const longitude = edge === "east" ? bounds.east : bounds.west;
      const latitude = bounds.south + (bounds.north - bounds.south) * i / segments;
      values.push(sampleProceduralElevation(latitude, longitude));
    }
  }
  return values;
}
