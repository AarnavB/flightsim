import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import { GraphicsQuality } from '../types/sim';
import { getBiomeColor, getTerrainHeight, noise2D } from './noise';
import { AIRPORTS, headingToUnitVec } from '../data/airports';

export const CHUNK_SIZE = 2000; // 2km x 2km per chunk

interface ChunkEntry {
  key: string;
  cx: number;
  cz: number;
  mesh: THREE.Mesh;
  trees?: THREE.InstancedMesh;
  collider?: RAPIER.Collider;
  rigidBody?: RAPIER.RigidBody;
  lastVisibleTime: number;
}

const QUALITY_CONFIG: Record<
  GraphicsQuality,
  { viewRadius: number; segments: number; maxTreesPerChunk: number; maxBuildsPerFrame: number }
> = {
  low: { viewRadius: 2, segments: 24, maxTreesPerChunk: 0, maxBuildsPerFrame: 2 },
  medium: { viewRadius: 3, segments: 32, maxTreesPerChunk: 90, maxBuildsPerFrame: 3 },
  high: { viewRadius: 4, segments: 44, maxTreesPerChunk: 180, maxBuildsPerFrame: 4 },
};

export class ChunkManager {
  private scene: THREE.Scene;
  private world: RAPIER.World;
  private rapier: typeof RAPIER;
  private quality: GraphicsQuality;
  private chunks = new Map<string, ChunkEntry>();

  private terrainMaterial: THREE.MeshStandardMaterial;
  private treeGeo: THREE.ConeGeometry;
  private treeMat: THREE.MeshStandardMaterial;
  private waterMesh: THREE.Mesh;

  constructor(
    scene: THREE.Scene,
    world: RAPIER.World,
    rapier: typeof RAPIER,
    quality: GraphicsQuality
  ) {
    this.scene = scene;
    this.world = world;
    this.rapier = rapier;
    this.quality = quality;

    this.terrainMaterial = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.92,
      metalness: 0.04,
      flatShading: false,
    });

    this.treeGeo = new THREE.ConeGeometry(7.5, 24, 5);
    this.treeGeo.translate(0, 12, 0);
    this.treeMat = new THREE.MeshStandardMaterial({
      color: 0x1e4620,
      roughness: 0.9,
      metalness: 0.0,
    });

    // Large ocean plane that follows aircraft X/Z
    const waterGeo = new THREE.PlaneGeometry(40000, 40000);
    waterGeo.rotateX(-Math.PI / 2);
    const waterMat = new THREE.MeshStandardMaterial({
      color: 0x0c4a6e,
      roughness: 0.22,
      metalness: 0.65,
      transparent: true,
      opacity: 0.92,
    });
    this.waterMesh = new THREE.Mesh(waterGeo, waterMat);
    this.waterMesh.position.y = 0;
    this.waterMesh.receiveShadow = true;
    this.scene.add(this.waterMesh);
  }

  public setQuality(quality: GraphicsQuality): void {
    if (this.quality === quality) return;
    this.quality = quality;
    // Clear existing chunks so they rebuild at new LOD/detail
    for (const entry of this.chunks.values()) {
      this.disposeChunk(entry);
    }
    this.chunks.clear();
  }

  public getLoadedCount(): number {
    return this.chunks.size;
  }

  /**
   * Intelligent chunk loading:
   * - Keeps ocean centered under aircraft
   * - Prioritizes closest + forward-facing chunks
   * - Builds at most `maxBuildsPerFrame` chunks per frame to avoid stutters
   * - Only attaches Rapier physics colliders to the nearest 3x3 chunks around aircraft
   * - Unloads & disposes chunks outside hysteresis radius
   */
  public update(aircraftPos: THREE.Vector3, forwardVec: THREE.Vector3, nowSec: number): void {
    this.waterMesh.position.x = Math.floor(aircraftPos.x / 1000) * 1000;
    this.waterMesh.position.z = Math.floor(aircraftPos.z / 1000) * 1000;

    const cfg = QUALITY_CONFIG[this.quality];
    const centerCx = Math.floor(aircraftPos.x / CHUNK_SIZE);
    const centerCz = Math.floor(aircraftPos.z / CHUNK_SIZE);

    const needed: { cx: number; cz: number; score: number }[] = [];

    for (let dx = -cfg.viewRadius; dx <= cfg.viewRadius; dx++) {
      for (let dz = -cfg.viewRadius; dz <= cfg.viewRadius; dz++) {
        const dist = Math.hypot(dx, dz);
        if (dist > cfg.viewRadius + 0.5) continue;

        const cx = centerCx + dx;
        const cz = centerCz + dz;
        const key = `${cx},${cz}`;

        const existing = this.chunks.get(key);
        if (existing) {
          existing.lastVisibleTime = nowSec;
          // Attach or detach physics collider depending on proximity (within 1 chunk)
          const needsCollider = Math.abs(dx) <= 1 && Math.abs(dz) <= 1;
          if (needsCollider && !existing.collider) {
            this.attachCollider(existing);
          } else if (!needsCollider && existing.collider) {
            this.detachCollider(existing);
          }
        } else {
          // Priority score: closer is better, forward-facing gets bonus
          const chunkCenterX = (cx + 0.5) * CHUNK_SIZE - aircraftPos.x;
          const chunkCenterZ = (cz + 0.5) * CHUNK_SIZE - aircraftPos.z;
          const len = Math.hypot(chunkCenterX, chunkCenterZ) || 1;
          const dot = (chunkCenterX * forwardVec.x + chunkCenterZ * forwardVec.z) / len;
          const score = dist - dot * 0.85;
          needed.push({ cx, cz, score });
        }
      }
    }

    // Sort by priority and build limited number per frame
    needed.sort((a, b) => a.score - b.score);
    const buildCount = Math.min(needed.length, cfg.maxBuildsPerFrame);
    for (let i = 0; i < buildCount; i++) {
      const { cx, cz } = needed[i];
      const entry = this.createChunk(cx, cz, cfg.segments, cfg.maxTreesPerChunk, nowSec);
      if (Math.abs(cx - centerCx) <= 1 && Math.abs(cz - centerCz) <= 1) {
        this.attachCollider(entry);
      }
      this.chunks.set(entry.key, entry);
    }

    // Unload distant chunks with hysteresis
    const unloadRadius = cfg.viewRadius + 1.6;
    for (const [key, entry] of this.chunks.entries()) {
      const dist = Math.hypot(entry.cx - centerCx, entry.cz - centerCz);
      if (dist > unloadRadius && nowSec - entry.lastVisibleTime > 1.5) {
        this.disposeChunk(entry);
        this.chunks.delete(key);
      }
    }
  }

  /**
   * Synchronously ensures the 3x3 chunks around a spawn point are loaded with physics colliders.
   */
  public ensureAreaLoaded(worldX: number, worldZ: number): void {
    const cfg = QUALITY_CONFIG[this.quality];
    const centerCx = Math.floor(worldX / CHUNK_SIZE);
    const centerCz = Math.floor(worldZ / CHUNK_SIZE);
    const nowSec = performance.now() * 0.001;

    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const cx = centerCx + dx;
        const cz = centerCz + dz;
        const key = `${cx},${cz}`;
        let entry = this.chunks.get(key);
        if (!entry) {
          entry = this.createChunk(cx, cz, cfg.segments, cfg.maxTreesPerChunk, nowSec);
          this.chunks.set(key, entry);
        }
        if (!entry.collider) {
          this.attachCollider(entry);
        }
      }
    }
  }

  private createChunk(
    cx: number,
    cz: number,
    segments: number,
    maxTrees: number,
    nowSec: number
  ): ChunkEntry {
    const startX = cx * CHUNK_SIZE;
    const startZ = cz * CHUNK_SIZE;

    const geo = new THREE.PlaneGeometry(CHUNK_SIZE, CHUNK_SIZE, segments, segments);
    geo.rotateX(-Math.PI / 2);

    const posAttr = geo.attributes.position as THREE.BufferAttribute;
    const colors = new Float32Array(posAttr.count * 3);

    const treePositions: { x: number; y: number; z: number; scale: number }[] = [];

    for (let i = 0; i < posAttr.count; i++) {
      const localX = posAttr.getX(i);
      const localZ = posAttr.getZ(i);
      const wx = startX + CHUNK_SIZE * 0.5 + localX;
      const wz = startZ + CHUNK_SIZE * 0.5 + localZ;

      const h = getTerrainHeight(wx, wz);
      posAttr.setY(i, h);

      const [r, g, b] = getBiomeColor(wx, h, wz);
      colors[i * 3] = r;
      colors[i * 3 + 1] = g;
      colors[i * 3 + 2] = b;

      if (
        maxTrees > 0 &&
        treePositions.length < maxTrees &&
        h > 14 &&
        h < 400 &&
        i % 3 === 0
      ) {
        const treeNoise = noise2D(wx * 0.015, wz * 0.015);
        if (treeNoise > 0.25 && !this.isNearAirport(wx, wz)) {
          treePositions.push({
            x: localX + (treeNoise * 17) % 15,
            y: h - 1,
            z: localZ + (treeNoise * 23) % 15,
            scale: 0.75 + Math.abs(treeNoise) * 0.85,
          });
        }
      }
    }

    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();

    const mesh = new THREE.Mesh(geo, this.terrainMaterial);
    mesh.position.set(startX + CHUNK_SIZE * 0.5, 0, startZ + CHUNK_SIZE * 0.5);
    mesh.receiveShadow = true;
    this.scene.add(mesh);

    let trees: THREE.InstancedMesh | undefined;
    if (treePositions.length > 0) {
      trees = new THREE.InstancedMesh(this.treeGeo, this.treeMat, treePositions.length);
      const dummy = new THREE.Object3D();
      for (let i = 0; i < treePositions.length; i++) {
        const tp = treePositions[i];
        dummy.position.set(
          startX + CHUNK_SIZE * 0.5 + tp.x,
          tp.y,
          startZ + CHUNK_SIZE * 0.5 + tp.z
        );
        dummy.scale.setScalar(tp.scale);
        dummy.updateMatrix();
        trees.setMatrixAt(i, dummy.matrix);
      }
      trees.instanceMatrix.needsUpdate = true;
      this.scene.add(trees);
    }

    return {
      key: `${cx},${cz}`,
      cx,
      cz,
      mesh,
      trees,
      lastVisibleTime: nowSec,
    };
  }

  private isNearAirport(wx: number, wz: number): boolean {
    for (let i = 0; i < AIRPORTS.length; i++) {
      const ap = AIRPORTS[i];
      const dx = wx - ap.center.x;
      const dz = wz - ap.center.z;
      if (dx * dx + dz * dz < ap.flattenRadius * ap.flattenRadius) {
        return true;
      }
    }
    return false;
  }

  private isAirportPavement(x: number, z: number): boolean {
    for (const airport of AIRPORTS) {
      // Runways use their published heading and dimensions.
      for (const runway of airport.runways) {
        const direction = headingToUnitVec(runway.headingDeg);
        const rightX = -direction.z;
        const rightZ = direction.x;
        const dx = x - runway.center.x;
        const dz = z - runway.center.z;
        const along = dx * direction.x + dz * direction.z;
        const across = dx * rightX + dz * rightZ;
        if (
          Math.abs(along) <= runway.length / 2 + 3 &&
          Math.abs(across) <= runway.width / 2 + 3
        ) {
          return true;
        }
      }

      // Parking apron dimensions must match AirportBuilder's flat apron slab.
      if (airport.parkingStands.length > 0) {
        let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
        for (const stand of airport.parkingStands) {
          minX = Math.min(minX, stand.position.x);
          maxX = Math.max(maxX, stand.position.x);
          minZ = Math.min(minZ, stand.position.z);
          maxZ = Math.max(maxZ, stand.position.z);
        }
        const padWidth = Math.max(220, maxX - minX + 180);
        const padDepth = Math.max(180, maxZ - minZ + 160);
        const padCenterX = (minX + maxX) / 2;
        const padCenterZ = (minZ + maxZ) / 2;
        if (
          Math.abs(x - padCenterX) <= padWidth / 2 + 2 &&
          Math.abs(z - padCenterZ) <= padDepth / 2 + 2
        ) {
          return true;
        }
      }

      // Taxiway centerline points are stored as independent segment pairs.
      for (let i = 0; i + 1 < airport.taxiPathPoints.length; i += 2) {
        const a = airport.taxiPathPoints[i];
        const b = airport.taxiPathPoints[i + 1];
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const length = Math.hypot(dx, dz);
        if (length < 1) continue;
        const ux = dx / length;
        const uz = dz / length;
        const along = (x - a.x) * ux + (z - a.z) * uz;
        const across = Math.abs((x - a.x) * -uz + (z - a.z) * ux);
        if (along >= -2 && along <= length + 2 && across <= 13) return true;
      }
    }
    return false;
  }

  private attachCollider(entry: ChunkEntry): void {
    if (entry.collider) return;
    const geo = entry.mesh.geometry;
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const idx = geo.index;
    if (!idx) return;

    const vertices = new Float32Array(pos.array);
    const filteredIndices: number[] = [];
    for (let i = 0; i < idx.count; i += 3) {
      const a = idx.getX(i);
      const b = idx.getX(i + 1);
      const c = idx.getX(i + 2);
      const centerX =
        entry.mesh.position.x + (pos.getX(a) + pos.getX(b) + pos.getX(c)) / 3;
      const centerZ =
        entry.mesh.position.z + (pos.getZ(a) + pos.getZ(b) + pos.getZ(c)) / 3;

      // Paved airport surfaces have dedicated, smoother box colliders. Do not
      // leave coincident terrain triangles underneath them.
      if (this.isAirportPavement(centerX, centerZ)) continue;
      filteredIndices.push(a, b, c);
    }
    if (filteredIndices.length < 3) return;

    const indices = new Uint32Array(filteredIndices);
    const rbDesc = this.rapier.RigidBodyDesc.fixed().setTranslation(
      entry.mesh.position.x,
      entry.mesh.position.y,
      entry.mesh.position.z
    );
    const rb = this.world.createRigidBody(rbDesc);
    const colDesc = this.rapier.ColliderDesc.trimesh(vertices, indices).setFriction(0.12);
    const collider = this.world.createCollider(colDesc, rb);

    entry.rigidBody = rb;
    entry.collider = collider;
  }

  private detachCollider(entry: ChunkEntry): void {
    if (entry.rigidBody) {
      this.world.removeRigidBody(entry.rigidBody);
      entry.rigidBody = undefined;
      entry.collider = undefined;
    }
  }

  private disposeChunk(entry: ChunkEntry): void {
    this.detachCollider(entry);
    this.scene.remove(entry.mesh);
    entry.mesh.geometry.dispose();
    if (entry.trees) {
      this.scene.remove(entry.trees);
      entry.trees.dispose();
    }
  }

  public disposeAll(): void {
    for (const entry of this.chunks.values()) {
      this.disposeChunk(entry);
    }
    this.chunks.clear();
    this.scene.remove(this.waterMesh);
    this.waterMesh.geometry.dispose();
    (this.waterMesh.material as THREE.Material).dispose();
    this.terrainMaterial.dispose();
    this.treeGeo.dispose();
    this.treeMat.dispose();
  }
}
