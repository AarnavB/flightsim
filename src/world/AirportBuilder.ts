import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import { AIRPORTS, headingToUnitVec } from '../data/airports';
import { Airport, Runway } from '../types/sim';

export interface PapiCluster {
  runwayEndId: string;
  airportIcao: string;
  threshold: THREE.Vector3;
  headingDeg: number;
  lights: THREE.MeshBasicMaterial[];
}

export class AirportBuilder {
  private scene: THREE.Scene;
  private world: RAPIER.World;
  private rapier: typeof RAPIER;
  private group = new THREE.Group();
  private papiClusters: PapiCluster[] = [];
  private parkingMarker: THREE.Mesh;
  private runwayLightMaterials: THREE.MeshBasicMaterial[] = [];
  private surfaceBodies: RAPIER.RigidBody[] = [];
  private disposed = false;

  constructor(scene: THREE.Scene, world: RAPIER.World, rapier: typeof RAPIER) {
    this.scene = scene;
    this.world = world;
    this.rapier = rapier;

    // Active parking target ring
    const markerGeo = new THREE.RingGeometry(8, 11, 32);
    markerGeo.rotateX(-Math.PI / 2);
    const markerMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.85,
    });
    this.parkingMarker = new THREE.Mesh(markerGeo, markerMat);
    this.parkingMarker.visible = false;
    this.group.add(this.parkingMarker);

    this.buildAllAirports();
    this.scene.add(this.group);
  }

  public setParkingMarker(pos: THREE.Vector3 | null): void {
    if (!pos) {
      this.parkingMarker.visible = false;
      return;
    }
    this.parkingMarker.visible = true;
    this.parkingMarker.position.set(pos.x, pos.y + 0.18, pos.z);
  }

  public update(aircraftPos: THREE.Vector3, isNightOrDusk: boolean): void {
    if (this.disposed) return;

    // Pulse parking marker if visible
    if (this.parkingMarker.visible) {
      const s = 1 + Math.sin(performance.now() * 0.005) * 0.12;
      this.parkingMarker.scale.set(s, 1, s);
    }

    // Update PAPI lights based on 3-degree glideslope to nearby runways
    for (let i = 0; i < this.papiClusters.length; i++) {
      const p = this.papiClusters[i];
      const dx = aircraftPos.x - p.threshold.x;
      const dz = aircraftPos.z - p.threshold.z;
      const distSq = dx * dx + dz * dz;
      if (distSq > 12000 * 12000) continue;

      const dist = Math.sqrt(distSq);
      const altAbove = aircraftPos.y - p.threshold.y;
      const angleDeg = (Math.atan2(altAbove, Math.max(dist, 1)) * 180) / Math.PI;

      // Standard PAPI thresholds: <2.5 = 4 red, 2.5-2.83 = 3 red 1 white, 2.83-3.17 = 2 red 2 white, 3.17-3.5 = 1 red 3 white, >3.5 = 4 white
      const whiteCount =
        angleDeg > 3.5 ? 4 : angleDeg > 3.17 ? 3 : angleDeg > 2.83 ? 2 : angleDeg > 2.5 ? 1 : 0;

      for (let l = 0; l < 4; l++) {
        p.lights[l].color.setHex(l < whiteCount ? 0xffffff : 0xff2222);
      }
    }

    // Adjust runway edge light brightness at night/dusk
    const opacity = isNightOrDusk ? 1.0 : 0.45;
    for (let i = 0; i < this.runwayLightMaterials.length; i++) {
      this.runwayLightMaterials[i].opacity = opacity;
    }
  }

  private buildAllAirports(): void {
    for (const ap of AIRPORTS) {
      this.buildAirport(ap);
    }
  }

  private buildAirport(ap: Airport): void {
    const elev = ap.elevation;

    // Apron concrete pad around parking stands
    if (ap.parkingStands.length > 0) {
      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
      for (const st of ap.parkingStands) {
        minX = Math.min(minX, st.position.x);
        maxX = Math.max(maxX, st.position.x);
        minZ = Math.min(minZ, st.position.z);
        maxZ = Math.max(maxZ, st.position.z);
      }
      const padW = Math.max(220, maxX - minX + 180);
      const padD = Math.max(180, maxZ - minZ + 160);
      const apronGeo = new THREE.PlaneGeometry(padW, padD);
      apronGeo.rotateX(-Math.PI / 2);
      const apronMat = new THREE.MeshStandardMaterial({
        color: 0x475569,
        roughness: 0.88,
        metalness: 0.05,
      });
      const apron = new THREE.Mesh(apronGeo, apronMat);
      apron.position.set((minX + maxX) / 2, elev + 0.05, (minZ + maxZ) / 2);
      apron.receiveShadow = true;
      this.group.add(apron);

      // A matching low-profile collision slab keeps stand/apron contact smooth.
      this.createSurfaceCollider(
        (minX + maxX) / 2,
        elev - 0.03,
        (minZ + maxZ) / 2,
        padW / 2,
        0.08,
        padD / 2
      );

      // Parking stand markings
      for (const st of ap.parkingStands) {
        this.buildParkingStand(st.position.x, elev, st.position.z, st.headingDeg);
      }
    }

    // Taxiways
    if (ap.taxiPathPoints.length >= 2) {
      for (let i = 0; i < ap.taxiPathPoints.length - 1; i += 2) {
        const a = ap.taxiPathPoints[i];
        const b = ap.taxiPathPoints[i + 1];
        this.buildTaxiwaySegment(a.x, a.z, b.x, b.z, elev, 22);
      }
    }

    // Runways
    for (const rwy of ap.runways) {
      this.buildRunway(ap, rwy);
    }

    // Buildings
    for (const b of ap.buildings) {
      this.buildStructure(
        ap.center.x + b.offsetX,
        elev,
        ap.center.z + b.offsetZ,
        b.width,
        b.height,
        b.depth,
        b.rotationDeg,
        b.type
      );
    }
  }

  private buildRunway(ap: Airport, rwy: Runway): void {
    const tex = this.createRunwayTexture(rwy.ends[0].id, rwy.ends[1].id, rwy.length, rwy.width);
    const geo = new THREE.PlaneGeometry(rwy.width, rwy.length);
    geo.rotateX(-Math.PI / 2);

    const mat = new THREE.MeshStandardMaterial({
      map: tex,
      roughness: 0.82,
      metalness: 0.06,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });

    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(rwy.center.x, rwy.center.y + 0.09, rwy.center.z);
    // PlaneGeometry length is along Z; headingDeg 0 = North (-Z), so rotateY = -headingRad
    const headingRad = (rwy.headingDeg * Math.PI) / 180;
    mesh.rotation.y = -headingRad;
    mesh.receiveShadow = true;
    this.group.add(mesh);

    // Exact Rapier flat box collider for smooth rolling
    // Match the visible asphalt top (+0.09 m) so the gear has no hidden step.
    this.createSurfaceCollider(
      rwy.center.x,
      rwy.center.y - 0.41,
      rwy.center.z,
      rwy.width / 2,
      0.5,
      rwy.length / 2,
      -headingRad
    );

    // Runway edge lights
    const dir = headingToUnitVec(rwy.headingDeg);
    const right = { x: -dir.z, z: dir.x };
    const lightMat = new THREE.MeshBasicMaterial({
      color: 0xfef08a,
      transparent: true,
      opacity: 0.5,
    });
    this.runwayLightMaterials.push(lightMat);
    const lightGeo = new THREE.BoxGeometry(0.8, 0.6, 0.8);

    const numLights = Math.floor(rwy.length / 120);
    for (let i = -numLights / 2; i <= numLights / 2; i++) {
      const along = i * 120;
      for (const side of [-1, 1]) {
        const lx = rwy.center.x + dir.x * along + right.x * (rwy.width * 0.5 + 1.5) * side;
        const lz = rwy.center.z + dir.z * along + right.z * (rwy.width * 0.5 + 1.5) * side;
        const lm = new THREE.Mesh(lightGeo, lightMat);
        lm.position.set(lx, rwy.center.y + 0.35, lz);
        this.group.add(lm);
      }
    }

    // PAPI lights for both ends
    for (const end of rwy.ends) {
      this.buildPapi(ap.icao, end.id, end.threshold, end.headingDeg, rwy.width);
    }
  }

  private buildPapi(
    icao: string,
    endId: string,
    thresh: { x: number; y: number; z: number },
    headingDeg: number,
    runwayWidth: number
  ): void {
    const dir = headingToUnitVec(headingDeg);
    const left = { x: dir.z, z: -dir.x }; // left side of runway
    const baseDist = 260; // 260m past threshold
    const sideOffset = runwayWidth / 2 + 12;

    const lights: THREE.MeshBasicMaterial[] = [];
    const boxGeo = new THREE.BoxGeometry(2.2, 1.4, 1.4);

    for (let i = 0; i < 4; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: i < 2 ? 0xffffff : 0xff2222 });
      lights.push(mat);
      const mesh = new THREE.Mesh(boxGeo, mat);
      const px = thresh.x + dir.x * baseDist + left.x * (sideOffset + i * 5.5);
      const pz = thresh.z + dir.z * baseDist + left.z * (sideOffset + i * 5.5);
      mesh.position.set(px, thresh.y + 0.9, pz);
      mesh.rotation.y = (-headingDeg * Math.PI) / 180;
      this.group.add(mesh);
    }

    this.papiClusters.push({
      airportIcao: icao,
      runwayEndId: endId,
      threshold: new THREE.Vector3(thresh.x, thresh.y, thresh.z),
      headingDeg,
      lights,
    });
  }

  private buildTaxiwaySegment(
    x1: number,
    z1: number,
    x2: number,
    z2: number,
    elev: number,
    width: number
  ): void {
    const dx = x2 - x1;
    const dz = z2 - z1;
    const len = Math.hypot(dx, dz);
    if (len < 1) return;

    const angle = Math.atan2(dx, dz);
    const geo = new THREE.PlaneGeometry(width, len);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.9,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set((x1 + x2) / 2, elev + 0.06, (z1 + z2) / 2);
    mesh.rotation.y = angle;
    mesh.receiveShadow = true;
    this.group.add(mesh);

    // The rendered taxi strip and its collision slab share the same transform.
    this.createSurfaceCollider(
      (x1 + x2) / 2,
      elev - 0.04,
      (z1 + z2) / 2,
      width / 2,
      0.1,
      len / 2,
      angle
    );

    // Yellow centerline
    const lineGeo = new THREE.PlaneGeometry(0.6, len);
    lineGeo.rotateX(-Math.PI / 2);
    const lineMat = new THREE.MeshBasicMaterial({ color: 0xfacc15 });
    const line = new THREE.Mesh(lineGeo, lineMat);
    line.position.set((x1 + x2) / 2, elev + 0.08, (z1 + z2) / 2);
    line.rotation.y = angle;
    this.group.add(line);
  }

  private buildParkingStand(x: number, elev: number, z: number, headingDeg: number): void {
    const rad = (-headingDeg * Math.PI) / 180;
    const mat = new THREE.MeshBasicMaterial({ color: 0xfacc15 });
    const stemGeo = new THREE.PlaneGeometry(0.6, 22);
    stemGeo.rotateX(-Math.PI / 2);
    const stem = new THREE.Mesh(stemGeo, mat);
    stem.position.set(x, elev + 0.09, z);
    stem.rotation.y = rad;
    this.group.add(stem);

    const barGeo = new THREE.PlaneGeometry(10, 0.7);
    barGeo.rotateX(-Math.PI / 2);
    const bar = new THREE.Mesh(barGeo, mat);
    const dir = headingToUnitVec(headingDeg);
    bar.position.set(x + dir.x * 8, elev + 0.09, z + dir.z * 8);
    bar.rotation.y = rad;
    this.group.add(bar);
  }

  private buildStructure(
    x: number,
    elev: number,
    z: number,
    w: number,
    h: number,
    d: number,
    rotDeg: number,
    type: 'tower' | 'terminal' | 'hangar'
  ): void {
    const rad = (rotDeg * Math.PI) / 180;
    if (type === 'tower') {
      const shaftGeo = new THREE.CylinderGeometry(w * 0.35, w * 0.45, h * 0.82, 8);
      const shaftMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.7 });
      const shaft = new THREE.Mesh(shaftGeo, shaftMat);
      shaft.position.set(x, elev + h * 0.41, z);
      this.group.add(shaft);

      const cabGeo = new THREE.CylinderGeometry(w * 0.65, w * 0.45, h * 0.16, 8);
      const cabMat = new THREE.MeshStandardMaterial({
        color: 0x0ea5e9,
        roughness: 0.15,
        metalness: 0.8,
        emissive: 0x0369a1,
        emissiveIntensity: 0.35,
      });
      const cab = new THREE.Mesh(cabGeo, cabMat);
      cab.position.set(x, elev + h * 0.88, z);
      this.group.add(cab);

      const beaconGeo = new THREE.SphereGeometry(1.4, 8, 8);
      const beaconMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });
      const beacon = new THREE.Mesh(beaconGeo, beaconMat);
      beacon.position.set(x, elev + h + 1.5, z);
      this.group.add(beacon);
    } else if (type === 'terminal') {
      const bodyGeo = new THREE.BoxGeometry(w, h, d);
      const bodyMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.65 });
      const body = new THREE.Mesh(bodyGeo, bodyMat);
      body.position.set(x, elev + h / 2, z);
      body.rotation.y = rad;
      this.group.add(body);

      // Glass facade strip
      const glassGeo = new THREE.BoxGeometry(w * 0.96, h * 0.48, d + 0.6);
      const glassMat = new THREE.MeshStandardMaterial({
        color: 0x0284c7,
        roughness: 0.15,
        metalness: 0.85,
      });
      const glass = new THREE.Mesh(glassGeo, glassMat);
      glass.position.set(x, elev + h * 0.55, z);
      glass.rotation.y = rad;
      this.group.add(glass);
    } else {
      // Hangar
      const hangarGeo = new THREE.BoxGeometry(w, h, d);
      const hangarMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.75, metalness: 0.25 });
      const hangar = new THREE.Mesh(hangarGeo, hangarMat);
      hangar.position.set(x, elev + h / 2, z);
      hangar.rotation.y = rad;
      this.group.add(hangar);
    }
  }

  private createSurfaceCollider(
    x: number,
    y: number,
    z: number,
    halfWidth: number,
    halfHeight: number,
    halfDepth: number,
    rotationY = 0
  ): void {
    const bodyDesc = this.rapier.RigidBodyDesc.fixed()
      .setTranslation(x, y, z)
      .setRotation({
        x: 0,
        y: Math.sin(rotationY / 2),
        z: 0,
        w: Math.cos(rotationY / 2),
      });
    const body = this.world.createRigidBody(bodyDesc);
    const collider = this.rapier.ColliderDesc.cuboid(halfWidth, halfHeight, halfDepth)
      .setFriction(0.08)
      .setRestitution(0.0);
    this.world.createCollider(collider, body);
    this.surfaceBodies.push(body);
  }

  private createRunwayTexture(
    endA: string,
    endB: string,
    _length: number,
    _width: number
  ): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 2048;
    const ctx = canvas.getContext('2d')!;

    // Dark asphalt base
    ctx.fillStyle = '#1e242b';
    ctx.fillRect(0, 0, 512, 2048);

    // Subtle tire rubber wear down the middle
    const grad = ctx.createLinearGradient(0, 0, 512, 0);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(0.35, 'rgba(10,12,15,0.35)');
    grad.addColorStop(0.5, 'rgba(5,6,8,0.55)');
    grad.addColorStop(0.65, 'rgba(10,12,15,0.35)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 2048);

    // Edge stripes
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(14, 20, 8, 2008);
    ctx.fillRect(490, 20, 8, 2008);

    // Centerline dashes
    for (let y = 260; y < 1788; y += 85) {
      ctx.fillRect(250, y, 12, 48);
    }

    // Draw threshold markings + numbers at both ends
    const drawEnd = (label: string, isBottom: boolean) => {
      ctx.save();
      if (!isBottom) {
        ctx.translate(512, 2048);
        ctx.rotate(Math.PI);
      }
      // Piano keys (threshold bars)
      ctx.fillStyle = '#f8fafc';
      for (let i = 0; i < 8; i++) {
        const x = 44 + i * 56;
        if (i === 3 || i === 4) {
          ctx.fillRect(x, 1940, 28, 76);
        } else {
          ctx.fillRect(x, 1940, 28, 76);
        }
      }
      // Aiming point blocks
      ctx.fillRect(120, 1680, 48, 95);
      ctx.fillRect(344, 1680, 48, 95);

      // Runway number
      ctx.fillStyle = '#f8fafc';
      ctx.font = 'bold 92px Inter, Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, 256, 1860);
      ctx.restore();
    };

    // endA is at -Z (top of texture when heading=0 -> wait: PlaneGeometry UV v=1 is -Z, v=0 is +Z)
    // In Three.js PlaneGeometry rotated -PI/2 around X, top of canvas (y=0) is at -Z (far end, endB threshold), bottom (y=2048) is at +Z (near end, endA threshold)
    drawEnd(endA, true);
    drawEnd(endB, false);

    const tex = new THREE.CanvasTexture(canvas);
    tex.anisotropy = 8;
    tex.needsUpdate = true;
    return tex;
  }

  public dispose(): void {
    this.disposed = true;
    for (const body of this.surfaceBodies) {
      this.world.removeRigidBody(body);
    }
    this.surfaceBodies.length = 0;
    this.scene.remove(this.group);
  }
}
