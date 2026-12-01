import * as THREE from "three";
import type { FlightQuaternion } from "../simulation/flight-simulation";

// The aircraft mesh uses local axes +X right, +Y up, -Z forward. The
// simulation uses body FRD (forward, right, down) and local NED. This basis
// maps both body FRD -> mesh-local and NED -> render ENU; conjugating the
// authoritative body-to-NED quaternion preserves the full attitude without
// Euler reconstruction or gimbal-lock discontinuities.
const BODY_TO_MODEL = new THREE.Matrix4().set(
  0, 1, 0, 0,
  0, 0, -1, 0,
  -1, 0, 0, 0,
  0, 0, 0, 1
);
const BODY_TO_MODEL_QUATERNION = new THREE.Quaternion().setFromRotationMatrix(BODY_TO_MODEL).normalize();
const MODEL_TO_BODY_QUATERNION = BODY_TO_MODEL_QUATERNION.clone().invert();

export function setAircraftModelOrientation(
  target: THREE.Quaternion,
  bodyToNed: FlightQuaternion
): THREE.Quaternion {
  target.set(bodyToNed.x, bodyToNed.y, bodyToNed.z, bodyToNed.w);
  if (![target.x, target.y, target.z, target.w].every(Number.isFinite) || target.lengthSq() < 1e-12) {
    target.identity();
    return target;
  }
  target.normalize()
    .premultiply(BODY_TO_MODEL_QUATERNION)
    .multiply(MODEL_TO_BODY_QUATERNION)
    .normalize();
  return target;
}
