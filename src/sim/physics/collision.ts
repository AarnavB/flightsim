import * as THREE from 'three';
import type { AircraftSpec, Airport } from '../../types/sim';
import { getTerrainHeight } from '../../world/noise.ts';

export interface GroundSurface {
  height: number;
  normal: THREE.Vector3;
  friction: number;
  type: 'terrain' | 'runway' | 'taxiway' | 'apron';
}

function runwayCoordinates(x: number, z: number, center: { x: number; z: number }, headingDeg: number) {
  const heading = headingDeg * Math.PI / 180;
  const forwardX = Math.sin(heading);
  const forwardZ = -Math.cos(heading);
  const rightX = Math.cos(heading);
  const rightZ = Math.sin(heading);
  const dx = x - center.x;
  const dz = z - center.z;
  return {
    along: dx * forwardX + dz * forwardZ,
    across: dx * rightX + dz * rightZ,
  };
}

function sampleHeight(
  x: number,
  z: number,
  airports: Airport[]
): { height: number; friction: number; type: GroundSurface['type'] } {
  let height = getTerrainHeight(x, z);
  let friction = 0.56;
  let type: GroundSurface['type'] = 'terrain';

  for (const airport of airports) {
    const dx = x - airport.center.x;
    const dz = z - airport.center.z;
    const distance = Math.hypot(dx, dz);

    if (distance <= airport.flattenRadius * 0.86) {
      height = Math.max(height, airport.elevation + 0.05);
      friction = 0.76;
      type = 'apron';
    }

    for (const runway of airport.runways) {
      const local = runwayCoordinates(x, z, runway.center, runway.headingDeg);
      if (Math.abs(local.along) <= runway.length * 0.5 &&
          Math.abs(local.across) <= runway.width * 0.5) {
        height = Math.max(height, runway.center.y + 0.09);
        friction = 0.88;
        type = 'runway';
      }
    }

    for (let i = 0; i + 1 < airport.taxiPathPoints.length; i += 2) {
      const a = airport.taxiPathPoints[i];
      const b = airport.taxiPathPoints[i + 1];
      const vx = b.x - a.x;
      const vz = b.z - a.z;
      const lengthSq = vx * vx + vz * vz;
      if (lengthSq < 1) continue;
      const t = Math.max(0, Math.min(1, ((x - a.x) * vx + (z - a.z) * vz) / lengthSq));
      const px = a.x + vx * t;
      const pz = a.z + vz * t;
      if (Math.hypot(x - px, z - pz) <= 11) {
        height = Math.max(height, airport.elevation + 0.05);
        friction = 0.78;
        type = 'taxiway';
      }
    }
  }
  return { height, friction, type };
}

export function getGroundSurface(x: number, z: number, airports: Airport[]): GroundSurface {
  const center = sampleHeight(x, z, airports);
  const dx = sampleHeight(x + 0.6, z, airports).height -
    sampleHeight(x - 0.6, z, airports).height;
  const dz = sampleHeight(x, z + 0.6, airports).height -
    sampleHeight(x, z - 0.6, airports).height;
  const normal = new THREE.Vector3(-dx / 1.2, 1, -dz / 1.2).normalize();
  return { ...center, normal };
}

export interface CollisionResult {
  collided: boolean;
  reason?: string;
  impactSpeedMps: number;
  penetrationM: number;
  normalWorld?: THREE.Vector3;
}

interface AirframeProbe {
  point: THREE.Vector3;
  radius: number;
  label: string;
}

function airframeProbes(spec: AircraftSpec): AirframeProbe[] {
  const halfSpan = spec.wingspanM * 0.48;
  const nose = -spec.lengthM * 0.44;
  const tail = spec.lengthM * 0.44;
  return [
    { point: new THREE.Vector3(0, -0.48, nose), radius: 0.5, label: 'nose' },
    { point: new THREE.Vector3(0, -0.38, tail), radius: 0.55, label: 'tail' },
    { point: new THREE.Vector3(0, -0.62, 0), radius: 0.65, label: 'belly' },
    { point: new THREE.Vector3(-halfSpan, -0.10, 0), radius: 0.35, label: 'left wingtip' },
    { point: new THREE.Vector3(halfSpan, -0.10, 0), radius: 0.35, label: 'right wingtip' },
    { point: new THREE.Vector3(-halfSpan * 0.62, -0.08, -spec.lengthM * 0.04), radius: 0.7, label: 'left wing' },
    { point: new THREE.Vector3(halfSpan * 0.62, -0.08, -spec.lengthM * 0.04), radius: 0.7, label: 'right wing' },
    { point: new THREE.Vector3(-halfSpan * 0.27, -0.18, spec.lengthM * 0.04), radius: 0.9, label: 'left engine' },
    { point: new THREE.Vector3(halfSpan * 0.27, -0.18, spec.lengthM * 0.04), radius: 0.9, label: 'right engine' },
  ];
}

function buildingHit(
  point: THREE.Vector3,
  radius: number,
  airport: Airport
): { type: string; normalWorld: THREE.Vector3; penetrationM: number } | undefined {
  for (const building of airport.buildings) {
    const yaw = building.rotationDeg * Math.PI / 180;
    const center = new THREE.Vector3(
      airport.center.x + building.offsetX,
      airport.elevation + building.height * 0.5,
      airport.center.z + building.offsetZ
    );
    const local = point.clone().sub(center)
      .applyAxisAngle(new THREE.Vector3(0, 1, 0), -yaw);
    const halfX = building.width * 0.5 + radius;
    const halfY = building.height * 0.5 + radius;
    const halfZ = building.depth * 0.5 + radius;
    const px = halfX - Math.abs(local.x);
    const py = halfY - Math.abs(local.y);
    const pz = halfZ - Math.abs(local.z);
    if (px <= 0 || py <= 0 || pz <= 0) continue;

    const localNormal = px <= py && px <= pz
      ? new THREE.Vector3(Math.sign(local.x || 1), 0, 0)
      : py <= pz
        ? new THREE.Vector3(0, Math.sign(local.y || 1), 0)
        : new THREE.Vector3(0, 0, Math.sign(local.z || 1));
    const penetrationM = Math.min(px, py, pz);
    const normalWorld = localNormal.applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw).normalize();
    return { type: building.type, normalWorld, penetrationM };
  }
  return undefined;
}

export function detectAirframeCollision(
  spec: AircraftSpec,
  position: THREE.Vector3,
  rotation: THREE.Quaternion,
  linearVelocity: THREE.Vector3,
  airports: Airport[]
): CollisionResult {
  const probes = airframeProbes(spec);
  const velocity = linearVelocity.length();
  for (const probe of probes) {
    const worldPoint = probe.point.clone().applyQuaternion(rotation).add(position);
    const ground = getGroundSurface(worldPoint.x, worldPoint.z, airports);
    const penetration = ground.height + probe.radius - worldPoint.y;
    if (penetration > 0.12 && (velocity > 2.2 || penetration > 0.34)) {
      return {
        collided: true,
        reason: 'Airframe impact with terrain (' + probe.label + ')',
        impactSpeedMps: velocity,
        penetrationM: penetration,
        normalWorld: ground.normal.clone(),
      };
    }

    for (const airport of airports) {
      const building = buildingHit(worldPoint, probe.radius, airport);
      if (building) {
        return {
          collided: true,
          reason: 'Collision with airport ' + building.type,
          impactSpeedMps: velocity,
          penetrationM: building.penetrationM,
          normalWorld: building.normalWorld,
        };
      }
    }
  }
  return { collided: false, impactSpeedMps: 0, penetrationM: 0 };
}
