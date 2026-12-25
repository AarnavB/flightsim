import type { AircraftSpec, ControlInputs } from '../../types/sim';
import * as THREE from 'three';
import { clamp, smoothstep } from './environment.ts';

export interface AerodynamicResult {
  forceBody: THREE.Vector3;
  momentsBody: THREE.Vector3;
  dynamicPressurePa: number;
  angleOfAttackRad: number;
  sideslipRad: number;
  liftCoefficient: number;
  dragCoefficient: number;
  mach: number;
  stallAngleRad: number;
  stallDetected: boolean;
}

export function liftCoefficient(
  spec: AircraftSpec,
  angleOfAttackRad: number,
  flapIndex: number
): { cl: number; clMax: number; stallAngleRad: number } {
  const flap = clamp(flapIndex, 0, 3);
  const flapLift = 0.11 * flap;
  const stallAngleRad = (spec.stallAngleDeg + flap * 0.45) * Math.PI / 180;
  const clMax = spec.cLMax + flapLift * 0.55;
  const attached = spec.cL0 + spec.cLAlpha * angleOfAttackRad + flapLift;
  const sign = Math.sign(angleOfAttackRad || 1);
  const absAlpha = Math.abs(angleOfAttackRad);
  const blendIn = smoothstep(stallAngleRad * 0.78, stallAngleRad, absAlpha);
  const peakCurve = attached + (sign * clMax - attached) * blendIn;
  const separatedCl = sign * clMax * (
    1 - 0.46 * smoothstep(stallAngleRad, stallAngleRad + 0.24, absAlpha)
  );
  const separation = smoothstep(stallAngleRad, stallAngleRad + 0.19, absAlpha);
  return {
    cl: clamp(peakCurve + (separatedCl - peakCurve) * separation, -clMax * 0.78, clMax),
    clMax,
    stallAngleRad,
  };
}

export function evaluateAerodynamics(
  spec: AircraftSpec,
  airVelocityBody: THREE.Vector3,
  angularVelocityBody: THREE.Vector3,
  inputs: ControlInputs,
  densityKgM3: number,
  mach: number,
  altitudeAglM: number,
  propwashMps = 0,
  onGround = false
): AerodynamicResult {
  const speed = airVelocityBody.length();
  const dynamicPressurePa = 0.5 * densityKgM3 * speed * speed;
  const alpha = speed > 1.5
    ? Math.atan2(-airVelocityBody.y, Math.max(0.05, -airVelocityBody.z))
    : 0;
  const beta = speed > 1.5
    ? Math.asin(clamp(airVelocityBody.x / speed, -0.98, 0.98))
    : 0;

  const flap = clamp(inputs.flapsIndex, 0, 3);
  const clData = liftCoefficient(spec, alpha, flap);
  const aspectRatio = (spec.wingspanM * spec.wingspanM) / Math.max(1, spec.wingAreaM2);
  const oswald = Math.max(0.55, spec.oswaldEfficiency);
  const groundHeightRatio = Math.max(0, altitudeAglM) / Math.max(1, spec.wingspanM);
  const groundEffect = 1 - 0.42 * Math.exp(-14 * groundHeightRatio);
  const inducedK = 1 / (Math.PI * oswald * aspectRatio);
  const inducedDrag = inducedK * clData.cl * clData.cl * groundEffect;
  const flapDrag = flap * 0.009;
  const gearDrag = inputs.gearDown ? 0.018 : 0.002;
  const spoilerDrag = inputs.spoilers ? 0.075 : 0;
  const waveDrag = 0.08 * Math.pow(smoothstep(0.72, 0.92, mach), 2);
  const postStallDrag = 0.26 * smoothstep(
    clData.stallAngleRad,
    clData.stallAngleRad + 0.22,
    Math.abs(alpha)
  );
  const dragCoefficient = spec.cD0 + flapDrag + gearDrag + spoilerDrag +
    inducedDrag + waveDrag + postStallDrag;

  const forceBody = new THREE.Vector3();
  if (speed > 0.2) {
    const airDirection = airVelocityBody.clone().multiplyScalar(1 / speed);
    const liftDirection = new THREE.Vector3(0, 1, 0)
      .addScaledVector(airDirection, -airDirection.y);
    if (liftDirection.lengthSq() > 1e-8) {
      liftDirection.normalize();
      if (liftDirection.y < 0) liftDirection.negate();
      forceBody.addScaledVector(liftDirection, dynamicPressurePa * spec.wingAreaM2 * clData.cl);
    }
    forceBody.addScaledVector(airDirection, -dynamicPressurePa * spec.wingAreaM2 * dragCoefficient);
  }

  const rudderRadians = clamp(inputs.rudder, -1, 1) * spec.maxRudderDeflectionDeg * Math.PI / 180;
  const sideCoefficient = -0.72 * beta + 0.10 * rudderRadians;
  forceBody.x += dynamicPressurePa * spec.wingAreaM2 * sideCoefficient;

  const effectiveTailSpeed = Math.sqrt(
    Math.pow(Math.max(0, -airVelocityBody.z) + propwashMps, 2) +
    airVelocityBody.x * airVelocityBody.x +
    airVelocityBody.y * airVelocityBody.y
  );
  const tailDynamicPressure = 0.5 * densityKgM3 * effectiveTailSpeed * effectiveTailSpeed;

  const effectiveSpeed = Math.max(8, speed + propwashMps * 0.35);
  const pitchRateHat = angularVelocityBody.x * spec.wingMeanChordM / (2 * effectiveSpeed);
  const yawRateHat = angularVelocityBody.y * spec.wingspanM / (2 * effectiveSpeed);
  const rollRateHat = angularVelocityBody.z * spec.wingspanM / (2 * effectiveSpeed);

  const elevatorRadians = clamp(inputs.elevator, -1, 1) *
    spec.maxElevatorDeflectionDeg * Math.PI / 180;
  const aileronRadians = onGround ? 0 : clamp(inputs.aileron, -1, 1) *
    spec.maxAileronDeflectionDeg * Math.PI / 180;

  const cm = spec.cmAlpha * alpha + spec.cmQ * pitchRateHat;
  const cl = spec.clBeta * beta + spec.clP * rollRateHat +
    spec.clDeltaAileron * aileronRadians;
  const cn = spec.cnBeta * beta + spec.cnR * yawRateHat +
    spec.cnDeltaRudder * rudderRadians;

  const pitchMoment = dynamicPressurePa * spec.wingAreaM2 * spec.wingMeanChordM * cm +
    tailDynamicPressure * spec.horizontalTailAreaM2 * spec.tailArmM *
    spec.cmDeltaElevator * elevatorRadians;
  const rollMoment = dynamicPressurePa * spec.wingAreaM2 * spec.wingspanM * cl;
  const yawMoment = tailDynamicPressure * spec.verticalTailAreaM2 * spec.tailArmM * cn;

  return {
    forceBody,
    // Body axes: +X right, +Y up, +Z aft. Positive rudder-to-right therefore
    // creates a negative Y-axis moment; positive aileron-to-right a negative Z moment.
    momentsBody: new THREE.Vector3(pitchMoment, yawMoment, rollMoment),
    dynamicPressurePa,
    angleOfAttackRad: alpha,
    sideslipRad: beta,
    liftCoefficient: clData.cl,
    dragCoefficient,
    mach,
    stallAngleRad: clData.stallAngleRad,
    stallDetected: speed > 8 && Math.abs(alpha) >= clData.stallAngleRad,
  };
}
