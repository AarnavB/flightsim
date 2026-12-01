import type { FlightSnapshot } from "./flight-simulation";

interface Quaternion { x: number; y: number; z: number; w: number }

const RAD_TO_DEG = 180 / Math.PI;
const DEG_TO_RAD = Math.PI / 180;
const clamp01 = (value: number) => Math.max(0, Math.min(1, value));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

function multiply(a: Quaternion, b: Quaternion): Quaternion {
  return {
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z
  };
}

function axisAngle(x: number, y: number, z: number, angle: number): Quaternion {
  const half = angle / 2;
  const sine = Math.sin(half);
  return { x: x * sine, y: y * sine, z: z * sine, w: Math.cos(half) };
}

/** Rebuild the same body-FRD to local-NED quaternion used by FlightSimulation. */
function quaternionFromAttitude(snapshot: FlightSnapshot): Quaternion {
  const yaw = axisAngle(0, 0, 1, snapshot.headingDeg * DEG_TO_RAD);
  const pitch = axisAngle(0, 1, 0, snapshot.pitchDeg * DEG_TO_RAD);
  const roll = axisAngle(1, 0, 0, snapshot.bankDeg * DEG_TO_RAD);
  const q = multiply(yaw, multiply(pitch, roll));
  const length = Math.hypot(q.x, q.y, q.z, q.w) || 1;
  return { x: q.x / length, y: q.y / length, z: q.z / length, w: q.w / length };
}

function slerp(a: Quaternion, b: Quaternion, t: number): Quaternion {
  let bx = b.x, by = b.y, bz = b.z, bw = b.w;
  let cosine = a.x * bx + a.y * by + a.z * bz + a.w * bw;

  // q and -q describe the same orientation. Always take the shortest arc.
  if (cosine < 0) {
    cosine = -cosine;
    bx = -bx; by = -by; bz = -bz; bw = -bw;
  }

  if (cosine > 0.9995) {
    const q = {
      x: mix(a.x, bx, t), y: mix(a.y, by, t),
      z: mix(a.z, bz, t), w: mix(a.w, bw, t)
    };
    const length = Math.hypot(q.x, q.y, q.z, q.w) || 1;
    return { x: q.x / length, y: q.y / length, z: q.z / length, w: q.w / length };
  }

  const angle = Math.acos(Math.max(-1, Math.min(1, cosine)));
  const sine = Math.sin(angle);
  const wa = Math.sin((1 - t) * angle) / sine;
  const wb = Math.sin(t * angle) / sine;
  return {
    x: a.x * wa + bx * wb,
    y: a.y * wa + by * wb,
    z: a.z * wa + bz * wb,
    w: a.w * wa + bw * wb
  };
}

function attitudeFromQuaternion(q: Quaternion) {
  const roll = Math.atan2(
    2 * (q.w * q.x + q.y * q.z),
    1 - 2 * (q.x * q.x + q.y * q.y)
  );
  const pitch = Math.asin(Math.max(-1, Math.min(1, 2 * (q.w * q.y - q.z * q.x))));
  const yaw = Math.atan2(
    2 * (q.w * q.z + q.x * q.y),
    1 - 2 * (q.y * q.y + q.z * q.z)
  );
  return {
    bankDeg: roll * RAD_TO_DEG,
    pitchDeg: pitch * RAD_TO_DEG,
    headingDeg: ((yaw * RAD_TO_DEG) % 360 + 360) % 360
  };
}

type BufferedSnapshot = { value: FlightSnapshot; orientation: Quaternion };

/**
 * Buffers ordered worker snapshots and samples a delayed presentation time.
 * Physics remains authoritative; this class only interpolates the render pose.
 */
export class SnapshotInterpolator {
  private readonly snapshots: BufferedSnapshot[] = [];
  private readonly capacity: number;

  constructor(capacity = 12) {
    this.capacity = Math.max(2, Math.floor(capacity));
  }

  push(snapshot: FlightSnapshot): boolean {
    const previous = this.snapshots[this.snapshots.length - 1]?.value;
    if (previous && (
      snapshot.sequence <= previous.sequence ||
      snapshot.timestamp <= previous.timestamp
    )) return false;

    const source = snapshot.orientation;
    const sourceIsFinite = source && [source.x, source.y, source.z, source.w].every(Number.isFinite);
    const sourceLength = sourceIsFinite ? Math.hypot(source.x, source.y, source.z, source.w) : 0;
    const orientation = sourceLength > 1e-8
      ? { x: source.x / sourceLength, y: source.y / sourceLength, z: source.z / sourceLength, w: source.w / sourceLength }
      : quaternionFromAttitude(snapshot);
    this.snapshots.push({ value: snapshot, orientation });
    while (this.snapshots.length > this.capacity) this.snapshots.shift();
    return true;
  }

  clear(): void {
    this.snapshots.length = 0;
  }

  get size(): number {
    return this.snapshots.length;
  }

  sample(renderTimeMs: number, interpolationDelayMs = 100): FlightSnapshot | null {
    if (this.snapshots.length === 0) return null;
    if (this.snapshots.length === 1) return this.snapshots[0].value;

    const targetTime = renderTimeMs - Math.max(0, interpolationDelayMs);
    while (
      this.snapshots.length > 2 &&
      this.snapshots[1].value.timestamp < targetTime
    ) this.snapshots.shift();

    const first = this.snapshots[0];
    const last = this.snapshots[this.snapshots.length - 1];
    if (targetTime <= first.value.timestamp) return first.value;
    if (targetTime >= last.value.timestamp) return last.value;

    let rightIndex = 1;
    while (
      rightIndex < this.snapshots.length - 1 &&
      this.snapshots[rightIndex].value.timestamp < targetTime
    ) rightIndex += 1;

    const a = this.snapshots[rightIndex - 1];
    const b = this.snapshots[rightIndex];
    const interval = b.value.timestamp - a.value.timestamp;
    if (!(interval > 0)) return b.value;
    const t = clamp01((targetTime - a.value.timestamp) / interval);
    const attitude = attitudeFromQuaternion(slerp(a.orientation, b.orientation, t));
    const av = a.value, bv = b.value;

    return {
      ...av,
      sequence: bv.sequence,
      timestamp: targetTime,
      position: {
        x: mix(av.position.x, bv.position.x, t),
        y: mix(av.position.y, bv.position.y, t),
        z: mix(av.position.z, bv.position.z, t)
      },
      velocityRender: av.velocityRender && bv.velocityRender ? {
        x: mix(av.velocityRender.x, bv.velocityRender.x, t),
        y: mix(av.velocityRender.y, bv.velocityRender.y, t),
        z: mix(av.velocityRender.z, bv.velocityRender.z, t)
      } : av.velocityRender,
      orientation: slerp(a.orientation, b.orientation, t),
      controlSurfaces: av.controlSurfaces && bv.controlSurfaces ? {
        elevatorRad: mix(av.controlSurfaces.elevatorRad, bv.controlSurfaces.elevatorRad, t),
        leftAileronRad: mix(av.controlSurfaces.leftAileronRad, bv.controlSurfaces.leftAileronRad, t),
        rightAileronRad: mix(av.controlSurfaces.rightAileronRad, bv.controlSurfaces.rightAileronRad, t),
        rudderRad: mix(av.controlSurfaces.rudderRad, bv.controlSurfaces.rudderRad, t),
        flapRad: mix(av.controlSurfaces.flapRad, bv.controlSurfaces.flapRad, t),
        flapPosition: mix(av.controlSurfaces.flapPosition, bv.controlSurfaces.flapPosition, t),
        flapTarget: bv.controlSurfaces.flapTarget
      } : av.controlSurfaces,
      angularVelocityBody: av.angularVelocityBody && bv.angularVelocityBody ? {
        x: mix(av.angularVelocityBody.x, bv.angularVelocityBody.x, t),
        y: mix(av.angularVelocityBody.y, bv.angularVelocityBody.y, t),
        z: mix(av.angularVelocityBody.z, bv.angularVelocityBody.z, t)
      } : av.angularVelocityBody,
      liftN: mix(av.liftN ?? 0, bv.liftN ?? 0, t),
      dragN: mix(av.dragN ?? 0, bv.dragN ?? 0, t),
      thrustN: mix(av.thrustN ?? 0, bv.thrustN ?? 0, t),
      headingDeg: attitude.headingDeg,
      pitchDeg: attitude.pitchDeg,
      bankDeg: attitude.bankDeg,
      speed: mix(av.speed, bv.speed, t),
      throttle: mix(av.throttle, bv.throttle, t),
      climbRate: mix(av.climbRate, bv.climbRate, t),
      airspeedKts: mix(av.airspeedKts, bv.airspeedKts, t),
      groundSpeedKts: mix(av.groundSpeedKts, bv.groundSpeedKts, t),
      altitudeFt: mix(av.altitudeFt, bv.altitudeFt, t),
      verticalSpeedFpm: mix(av.verticalSpeedFpm, bv.verticalSpeedFpm, t),
      angleOfAttackDeg: mix(av.angleOfAttackDeg, bv.angleOfAttackDeg, t),
      sideslipDeg: mix(av.sideslipDeg, bv.sideslipDeg, t)
    };
  }
}
