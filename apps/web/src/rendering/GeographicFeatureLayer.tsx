import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import type { LocalTangentFrame } from "@flightsim/geography";
import type {
  OfflineGeographicTerrainProvider,
  SceneryFeatureCollection
} from "@flightsim/terrain";

interface BuiltFeatures {
  roads: THREE.BufferGeometry;
  waterways: THREE.BufferGeometry;
  railways: THREE.BufferGeometry;
  runways: THREE.BufferGeometry;
  airportSurfaces: THREE.BufferGeometry;
  airportBoundaries: THREE.BufferGeometry;
  buildings: THREE.InstancedMesh | null;
}

type Coordinate = [number, number, number?];

const MAX_BUILDINGS = 15_000;
const MAX_LINE_SEGMENTS = 120_000;
const REGION_CULL_METRES = 85_000;

function pathsFromGeometry(type: string, coordinates: unknown): Coordinate[][] {
  if (!Array.isArray(coordinates)) return [];
  if (type === "LineString") return [coordinates as Coordinate[]];
  if (type === "MultiLineString") return coordinates as Coordinate[][];
  if (type === "Polygon") return [(coordinates as Coordinate[][])[0] ?? []];
  if (type === "MultiPolygon") return (coordinates as Coordinate[][][]).map(polygon => polygon[0] ?? []);
  return [];
}

function buildRibbon(
  items: Array<{ path: Coordinate[]; tags: Record<string, unknown> }>,
  width: (tags: Record<string, unknown>) => number,
  frame: LocalTangentFrame,
  terrain: OfflineGeographicTerrainProvider
): THREE.BufferGeometry {
  const positions: number[] = [];
  const indices: number[] = [];
  let segmentCount = 0;

  for (const item of items) {
    const path = item.path;
    const halfWidth = width(item.tags) * 0.5;
    if (path.length < 2) continue;

    for (let i = 0; i < path.length - 1 && segmentCount < MAX_LINE_SEGMENTS; i += 1) {
      const a = path[i], b = path[i + 1];
      const [ax, ay, az] = frame.toRender({
        longitude: a[0], latitude: a[1],
        height: terrain.sampleElevation(a[1], a[0]) ?? 0
      });
      const [bx, by, bz] = frame.toRender({
        longitude: b[0], latitude: b[1],
        height: terrain.sampleElevation(b[1], b[0]) ?? 0
      });
      const dx = bx - ax, dz = bz - az;
      const length = Math.hypot(dx, dz);
      if (length < 0.2) continue;
      const nx = -dz / length * halfWidth;
      const nz = dx / length * halfWidth;
      const base = positions.length / 3;
      positions.push(
        ax + nx, ay + 0.45, az + nz,
        ax - nx, ay + 0.45, az - nz,
        bx + nx, by + 0.45, bz + nz,
        bx - nx, by + 0.45, bz - nz
      );
      indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
      segmentCount += 1;
    }
    if (segmentCount >= MAX_LINE_SEGMENTS) break;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

function buildFeatures(
  collection: SceneryFeatureCollection,
  frame: LocalTangentFrame,
  terrain: OfflineGeographicTerrainProvider
): BuiltFeatures {
  const roads: Array<{ path: Coordinate[]; tags: Record<string, unknown> }> = [];
  const waterways: Array<{ path: Coordinate[]; tags: Record<string, unknown> }> = [];
  const railways: Array<{ path: Coordinate[]; tags: Record<string, unknown> }> = [];
  const runways: Array<{ path: Coordinate[]; tags: Record<string, unknown> }> = [];
  const airportSurfaces: Array<{ path: Coordinate[]; tags: Record<string, unknown> }> = [];
  const airportBoundaries: Array<{ path: Coordinate[]; tags: Record<string, unknown> }> = [];
  const buildingMatrices: THREE.Matrix4[] = [];
  const identity = new THREE.Quaternion();
  const centerLat = frame.origin.latitude;
  const centerLon = frame.origin.longitude;

  for (const feature of collection.features) {
    const tags = (feature.properties ?? {}) as Record<string, unknown>;
    const type = feature.geometry?.type;
    const geometryPaths = pathsFromGeometry(type, feature.geometry?.coordinates);
    if (!geometryPaths.length) continue;

    const highway = String(tags.highway ?? "");
    const waterway = String(tags.waterway ?? "");
    const railway = String(tags.railway ?? "");
    const aeroway = String(tags.aeroway ?? "");
    if (highway) roads.push(...geometryPaths.map(path => ({ path, tags })));
    if (waterway) waterways.push(...geometryPaths.map(path => ({ path, tags })));
    if (railway) railways.push(...geometryPaths.map(path => ({ path, tags })));
    const polygonGeometry = type === "Polygon" || type === "MultiPolygon";
    if (aeroway === "aerodrome" && polygonGeometry) {
      airportBoundaries.push(...geometryPaths.map(path => ({ path, tags })));
    }
    if (aeroway === "runway" || aeroway === "taxiway" || aeroway === "apron") {
      if (polygonGeometry) airportSurfaces.push(...geometryPaths.map(path => ({ path, tags })));
      else runways.push(...geometryPaths.map(path => ({ path, tags })));
    }

    if ((tags.building || aeroway === "terminal") && polygonGeometry) {
      for (const ring of geometryPaths) {
        if (ring.length < 4 || buildingMatrices.length >= MAX_BUILDINGS) continue;
        const longitude = ring.reduce((sum, p) => sum + p[0], 0) / ring.length;
        const latitude = ring.reduce((sum, p) => sum + p[1], 0) / ring.length;
        const radius = Math.hypot((centerLon - longitude) * 80_000, (centerLat - latitude) * 111_000);
        if (radius > REGION_CULL_METRES) continue;
        let minX = Number.POSITIVE_INFINITY, maxX = Number.NEGATIVE_INFINITY;
        let minZ = Number.POSITIVE_INFINITY, maxZ = Number.NEGATIVE_INFINITY;
        for (const coordinate of ring) {
          const [x, , z] = frame.toRender({ longitude: coordinate[0], latitude: coordinate[1], height: 0 });
          minX = Math.min(minX, x); maxX = Math.max(maxX, x);
          minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
        }
        const width = maxX - minX, depth = maxZ - minZ;
        if (width < 1 || depth < 1 || width > 250 || depth > 250) continue;
        const rawHeight = Number.parseFloat(String(tags.height ?? ""));
        const levels = Number.parseFloat(String(tags["building:levels"] ?? ""));
        const height = Number.isFinite(rawHeight) ? Math.max(3, Math.min(120, rawHeight)) :
          Number.isFinite(levels) ? Math.max(3, Math.min(120, levels * 3)) : 6;
        const ground = terrain.sampleElevation(latitude, longitude) ?? 0;
        const position = new THREE.Vector3(
          (minX + maxX) * 0.5, ground + height * 0.5, (minZ + maxZ) * 0.5
        );
        const scale = new THREE.Vector3(Math.max(2, width), height, Math.max(2, depth));
        const matrix = new THREE.Matrix4().compose(position, identity, scale);
        buildingMatrices.push(matrix);
      }
    }
  }

  const geo = (items: typeof roads, type: "road" | "water" | "rail" | "runway" | "airport-boundary") =>
    buildRibbon(
      items,
      tags => {
        if (type === "road") {
          const highway = String(tags.highway ?? "");
          if (["motorway", "trunk", "primary"].includes(highway)) return 12;
          if (["secondary", "tertiary"].includes(highway)) return 8;
          return 4.5;
        }
        if (type === "water") return 10;
        if (type === "rail") return 3.5;
        if (type === "airport-boundary") return 8;
        return String(tags.aeroway ?? "") === "runway" ? 32 : 12;
      },
      frame,
      terrain
    );

  const buildingMesh = buildingMatrices.length
    ? new THREE.InstancedMesh(
        new THREE.BoxGeometry(1, 1, 1),
        new THREE.MeshStandardMaterial({ color: "#a59d91", roughness: 0.88 }),
        buildingMatrices.length
      )
    : null;
  if (buildingMesh) {
    buildingMatrices.forEach((matrix, index) => buildingMesh.setMatrixAt(index, matrix));
    buildingMesh.instanceMatrix.needsUpdate = true;
    buildingMesh.computeBoundingSphere();
    buildingMesh.castShadow = true;
    buildingMesh.receiveShadow = true;
  }

  const surfacePositions: number[] = [];
  const surfaceIndices: number[] = [];
  for (const item of airportSurfaces) {
    const ring = item.path.length > 1 ? item.path.slice(0, -1) : item.path;
    if (ring.length < 3) continue;
    const base = surfacePositions.length / 3;
    const contour: THREE.Vector2[] = [];
    const elevations: number[] = [];
    for (const coordinate of ring) {
      const height = terrain.sampleElevation(coordinate[1], coordinate[0]) ?? 0;
      const [x, y, z] = frame.toRender({
        longitude: coordinate[0], latitude: coordinate[1], height
      });
      contour.push(new THREE.Vector2(x, z));
      elevations.push(y + 0.3);
    }
    const triangles = THREE.ShapeUtils.triangulateShape(contour, []);
    for (let i = 0; i < contour.length; i += 1) {
      surfacePositions.push(contour[i].x, elevations[i], contour[i].y);
    }
    for (const triangle of triangles) {
      surfaceIndices.push(base + triangle[0], base + triangle[1], base + triangle[2]);
    }
  }
  const airportSurfaceGeometry = new THREE.BufferGeometry();
  airportSurfaceGeometry.setAttribute("position", new THREE.Float32BufferAttribute(surfacePositions, 3));
  airportSurfaceGeometry.setIndex(surfaceIndices);
  airportSurfaceGeometry.computeVertexNormals();
  airportSurfaceGeometry.computeBoundingSphere();

  return {
    roads: geo(roads, "road"),
    waterways: geo(waterways, "water"),
    railways: geo(railways, "rail"),
    runways: geo(runways, "runway"),
    airportSurfaces: airportSurfaceGeometry,
    airportBoundaries: geo(airportBoundaries, "airport-boundary"),
    buildings: buildingMesh
  };
}

export function GeographicFeatureLayer(props: {
  collection: SceneryFeatureCollection | null;
  frame: LocalTangentFrame;
  terrain: OfflineGeographicTerrainProvider;
}) {
  const [built, setBuilt] = useState<BuiltFeatures | null>(null);
  const builtRef = useRef<BuiltFeatures | null>(null);

  useEffect(() => {
    let active = true;
    setBuilt(null);
    if (!props.collection) return;
    // Yield once before building vector buffers so the first terrain render is not delayed.
    const handle = window.setTimeout(() => {
      const features = buildFeatures(props.collection!, props.frame, props.terrain);
      if (active) {
        builtRef.current = features;
        setBuilt(features);
      } else disposeFeatures(features);
    }, 0);
    return () => {
      active = false;
      window.clearTimeout(handle);
      if (builtRef.current) {
        disposeFeatures(builtRef.current);
        builtRef.current = null;
      }
    };
  }, [props.collection, props.frame, props.terrain]);

  if (!built) return null;
  return (
    <group>
      <mesh geometry={built.roads} receiveShadow>
        <meshStandardMaterial color="#444b4b" roughness={0.95} side={THREE.DoubleSide} />
      </mesh>
      <mesh geometry={built.waterways}>
        <meshStandardMaterial color="#286b91" roughness={0.25} metalness={0.05} side={THREE.DoubleSide} />
      </mesh>
      <mesh geometry={built.railways}>
        <meshStandardMaterial color="#33383b" roughness={0.9} side={THREE.DoubleSide} />
      </mesh>
      <mesh geometry={built.airportSurfaces} receiveShadow>
        <meshStandardMaterial color="#3c4449" roughness={0.94} side={THREE.DoubleSide} />
      </mesh>
      <mesh geometry={built.airportBoundaries}>
        <meshStandardMaterial color="#d1d8d9" roughness={0.85} side={THREE.DoubleSide} />
      </mesh>
      <mesh geometry={built.runways} receiveShadow>
        <meshStandardMaterial color="#30373c" roughness={0.94} side={THREE.DoubleSide} />
      </mesh>
      {built.buildings && <primitive object={built.buildings} dispose={null} />}
    </group>
  );
}

function disposeFeatures(features: BuiltFeatures): void {
  features.roads.dispose();
  features.waterways.dispose();
  features.railways.dispose();
  features.runways.dispose();
  features.airportSurfaces.dispose();
  features.airportBoundaries.dispose();
  features.buildings?.geometry.dispose();
  if (features.buildings) {
    const material = features.buildings.material;
    if (Array.isArray(material)) material.forEach(item => item.dispose());
    else material.dispose();
  }
}
