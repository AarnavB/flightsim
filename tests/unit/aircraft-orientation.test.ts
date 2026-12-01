import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { setAircraftModelOrientation } from "../../apps/web/src/rendering/aircraft-orientation";

const axis = (x: number, y: number, z: number, degrees: number) => {
  const half = degrees * Math.PI / 360;
  const sine = Math.sin(half);
  return { x: x * sine, y: y * sine, z: z * sine, w: Math.cos(half) };
};

describe("body-FRD to aircraft-model ENU attitude mapping", () => {
  it("keeps the model nose-forward at the identity attitude", () => {
    const orientation = setAircraftModelOrientation(new THREE.Quaternion(), { x: 0, y: 0, z: 0, w: 1 });
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(orientation);
    expect(forward.x).toBeCloseTo(0, 6);
    expect(forward.y).toBeCloseTo(0, 6);
    expect(forward.z).toBeCloseTo(-1, 6);
  });

  it("maps positive body pitch to a nose-up render pose", () => {
    const orientation = setAircraftModelOrientation(new THREE.Quaternion(), axis(0, 1, 0, 20));
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(orientation);
    expect(forward.y).toBeGreaterThan(0);
  });

  it("maps positive body roll to the right wing moving down", () => {
    const orientation = setAircraftModelOrientation(new THREE.Quaternion(), axis(1, 0, 0, 20));
    const rightWing = new THREE.Vector3(1, 0, 0).applyQuaternion(orientation);
    expect(rightWing.y).toBeLessThan(0);
  });

  it("maps positive body yaw to the nose turning right", () => {
    const orientation = setAircraftModelOrientation(new THREE.Quaternion(), axis(0, 0, 1, 20));
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(orientation);
    expect(forward.x).toBeGreaterThan(0);
  });

  it("normalises input and preserves continuous orientation through inverted attitudes", () => {
    const q = axis(0, 1, 0, 135);
    const orientation = setAircraftModelOrientation(
      new THREE.Quaternion(),
      { x: q.x * 2, y: q.y * 2, z: q.z * 2, w: q.w * 2 }
    );
    expect(orientation.length()).toBeCloseTo(1, 7);
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(orientation);
    expect(forward.y).toBeGreaterThan(0);
    expect(forward.z).toBeGreaterThan(0);
  });
});
