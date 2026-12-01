import { describe, expect, it } from "vitest";
import type { FlightSnapshot } from "../../apps/web/src/simulation/flight-simulation";
import { SnapshotInterpolator } from "../../apps/web/src/simulation/snapshot-interpolator";

function snapshot(
  sequence: number,
  timestamp: number,
  x: number,
  pitchDeg = 0,
  bankDeg = 0,
  headingDeg = 0
): FlightSnapshot {
  return {
    sequence,
    timestamp,
    position: { x, y: x * 2, z: -x },
    pitchDeg,
    bankDeg,
    headingDeg,
    speed: x,
    throttle: 0.5,
    climbRate: x,
    airspeedKts: x,
    groundSpeedKts: x,
    altitudeFt: x,
    verticalSpeedFpm: x,
    angleOfAttackDeg: 0,
    sideslipDeg: 0
  } as unknown as FlightSnapshot;
}

describe("timestamped flight snapshot interpolation", () => {
  it("interpolates position between the snapshots surrounding presentation time", () => {
    const buffer = new SnapshotInterpolator();
    buffer.push(snapshot(1, 1_000, 0));
    buffer.push(snapshot(2, 1_100, 10));

    const pose = buffer.sample(1_150, 100);
    expect(pose?.position).toEqual({ x: 5, y: 10, z: -5 });
    expect(pose?.timestamp).toBe(1_050);
  });

  it("uses quaternion SLERP for pitch and bank rather than interpolating Euler angles", () => {
    const pitchBuffer = new SnapshotInterpolator();
    pitchBuffer.push(snapshot(1, 1_000, 0, 0, 0));
    pitchBuffer.push(snapshot(2, 1_100, 10, 90, 0));
    expect(pitchBuffer.sample(1_150, 100)?.pitchDeg).toBeCloseTo(45, 4);

    const bankBuffer = new SnapshotInterpolator();
    bankBuffer.push(snapshot(1, 1_000, 0, 0, 0));
    bankBuffer.push(snapshot(2, 1_100, 10, 0, 90));
    expect(bankBuffer.sample(1_150, 100)?.bankDeg).toBeCloseTo(45, 4);
  });

  it("rejects duplicate and out-of-order sequence numbers or timestamps", () => {
    const buffer = new SnapshotInterpolator();
    expect(buffer.push(snapshot(2, 1_100, 10))).toBe(true);
    expect(buffer.push(snapshot(2, 1_200, 20))).toBe(false);
    expect(buffer.push(snapshot(3, 1_050, 30))).toBe(false);
    expect(buffer.size).toBe(1);
  });

  it("clears stale interpolation history across a reset", () => {
    const buffer = new SnapshotInterpolator();
    buffer.push(snapshot(1, 1_000, 500));
    buffer.clear();
    expect(buffer.size).toBe(0);
    expect(buffer.sample(1_200)).toBeNull();
    expect(buffer.push(snapshot(2, 1_200, 0))).toBe(true);
    expect(buffer.sample(1_300, 100)?.position.x).toBe(0);
  });

  it("retains a bounded snapshot history", () => {
    const buffer = new SnapshotInterpolator(3);
    for (let i = 1; i <= 5; i += 1) buffer.push(snapshot(i, i * 100, i));
    expect(buffer.size).toBe(3);
    expect(buffer.sample(600, 100)?.position.x).toBe(5);
  });
});
