import * as THREE from 'three';
import type { AircraftSpec, Airport, ControlInputs } from '../../types/sim';
import { clamp, GRAVITY_MPS2, smoothstep } from './environment.ts';
import { getGroundSurface } from './collision.ts';

export interface WheelState {
  angularVelocityRadSec: number;
}

export interface GearContact {
  index: number;
  normalLoadN: number;
  compressionM: number;
  longitudinalSlip: number;
  lateralSlipRad: number;
  surface: 'terrain' | 'runway' | 'taxiway' | 'apron';
}

export interface LandingGearResult {
  forceWorld: THREE.Vector3;
  torqueWorld: THREE.Vector3;
  contacts: GearContact[];
  totalNormalLoadN: number;
}

export function createWheelStates(): WheelState[] {
  return [{ angularVelocityRadSec: 0 }, { angularVelocityRadSec: 0 }, { angularVelocityRadSec: 0 }];
}

export function solveLandingGear(
  spec: AircraftSpec,
  position: THREE.Vector3,
  rotation: THREE.Quaternion,
  linearVelocity: THREE.Vector3,
  angularVelocityBody: THREE.Vector3,
  inputs: ControlInputs,
  airports: Airport[],
  wheels: WheelState[],
  dt: number,
  externalSideForceWorld: THREE.Vector3
): LandingGearResult {
  const forceWorld = new THREE.Vector3();
  const torqueWorld = new THREE.Vector3();
  const contacts: GearContact[] = [];
  const worldAngularVelocity = angularVelocityBody.clone().applyQuaternion(rotation);
  const wheelRadius = spec.wheelRadiusM;
  const staticDeflection = spec.gearStaticDeflectionM;
  const springRate = spec.massKg * GRAVITY_MPS2 /
    (3 * Math.max(0.035, staticDeflection));
  const damper = 1.1 * Math.sqrt(springRate * spec.massKg / 3);
  const steeringFade = 1 - 0.98 * smoothstep(2, 16, linearVelocity.length());
  const steeringAngle = -clamp(inputs.rudder, -1, 1) *
    spec.noseWheelSteeringDeg * Math.PI / 180 * steeringFade;
  const gearStations = [
    new THREE.Vector3(0, -spec.gearHeight + wheelRadius, spec.noseGearZ),
    new THREE.Vector3(-spec.mainGearTrackM * 0.5, -spec.gearHeight + wheelRadius, spec.mainGearZ),
    new THREE.Vector3(spec.mainGearTrackM * 0.5, -spec.gearHeight + wheelRadius, spec.mainGearZ),
  ];
  const bodyForward = new THREE.Vector3(0, 0, -1);
  const scratchOffset = new THREE.Vector3();
  const contactPoint = new THREE.Vector3();
  const pointVelocity = new THREE.Vector3();
  const omegaCrossR = new THREE.Vector3();
  const wheelForward = new THREE.Vector3();
  const wheelRight = new THREE.Vector3();

  if (!inputs.gearDown) {
    for (const wheel of wheels) wheel.angularVelocityRadSec *= Math.exp(-3 * dt);
    return { forceWorld, torqueWorld, contacts, totalNormalLoadN: 0 };
  }

  for (let i = 0; i < gearStations.length; i++) {
    const axle = gearStations[i].clone().applyQuaternion(rotation).add(position);
    const surface = getGroundSurface(axle.x, axle.z, airports);
    const surfacePoint = new THREE.Vector3(axle.x, surface.height, axle.z);
    const gap = axle.clone().sub(surfacePoint).dot(surface.normal) - wheelRadius;
    const compression = clamp(staticDeflection - gap, 0, spec.gearMaxCompressionM);
    if (compression <= 0) {
      wheels[i].angularVelocityRadSec *= Math.exp(-1.2 * dt);
      continue;
    }

    const r = scratchOffset.copy(axle).sub(position);
    omegaCrossR.crossVectors(worldAngularVelocity, r);
    pointVelocity.copy(linearVelocity).add(omegaCrossR);
    const compressionRate = -pointVelocity.dot(surface.normal);
    const normalLoadN = clamp(
      springRate * compression + damper * compressionRate,
      0,
      spec.massKg * GRAVITY_MPS2 * 1.85
    );
    if (normalLoadN <= 0.5) continue;

    wheelForward.copy(bodyForward).applyQuaternion(rotation);
    wheelForward.addScaledVector(surface.normal, -wheelForward.dot(surface.normal));
    if (wheelForward.lengthSq() < 1e-8) continue;
    wheelForward.normalize();
    if (i === 0) wheelForward.applyAxisAngle(surface.normal, steeringAngle);
    wheelRight.crossVectors(wheelForward, surface.normal).normalize();

    const longitudinalSpeed = pointVelocity.dot(wheelForward);
    const lateralSpeed = pointVelocity.dot(wheelRight);
    const wheelPeripheralSpeed = wheels[i].angularVelocityRadSec * wheelRadius;
    const slipRatio = (wheelPeripheralSpeed - longitudinalSpeed) /
      Math.max(25, Math.abs(longitudinalSpeed), Math.abs(wheelPeripheralSpeed));
    const slipAngle = Math.atan2(lateralSpeed, Math.max(2.2, Math.abs(longitudinalSpeed)));
    const frictionLimit = spec.tireFrictionCoefficient * surface.friction * normalLoadN;

    const staticSideDemand = -externalSideForceWorld.dot(wheelRight) / 3;
    let lateralForce = staticSideDemand - slipAngle * normalLoadN * 4.4;
    lateralForce = clamp(lateralForce, -frictionLimit, frictionLimit);

    let longitudinalForce = clamp(slipRatio * frictionLimit * 2.0, -frictionLimit, frictionLimit);
    if (Math.abs(longitudinalSpeed) > 0.12) {
      longitudinalForce -= Math.sign(longitudinalSpeed) *
        spec.rollingResistanceCoefficient * normalLoadN;
    }

    const brakeRatio = i === 0
      ? 0
      : inputs.parkingBrake ? 0.96 : inputs.brakes ? 0.62 : 0;
    const brakeDirection = Math.sign(wheels[i].angularVelocityRadSec || longitudinalSpeed);
    const brakeTorque = brakeRatio * frictionLimit * wheelRadius * 1.25;

    const combined = Math.hypot(longitudinalForce, lateralForce);
    if (combined > frictionLimit && combined > 0) {
      const scale = frictionLimit / combined;
      longitudinalForce *= scale;
      lateralForce *= scale;
    }

    const contactForce = surface.normal.clone().multiplyScalar(normalLoadN)
      .addScaledVector(wheelForward, longitudinalForce)
      .addScaledVector(wheelRight, lateralForce);
    forceWorld.add(contactForce);

    contactPoint.copy(axle).addScaledVector(surface.normal, -wheelRadius);
    const contactArm = contactPoint.clone().sub(position);
    const moment = new THREE.Vector3().crossVectors(contactArm, contactForce);
    torqueWorld.add(moment);

    const wheelInertia = Math.max(0.8, spec.massKg * 0.0001);
    const contactTorque = -longitudinalForce * wheelRadius;
    let wheelAcceleration = (contactTorque - brakeDirection * brakeTorque) / wheelInertia;
    const nextWheelSpeed = wheels[i].angularVelocityRadSec + wheelAcceleration * dt;
    if (brakeRatio > 0 && Math.sign(nextWheelSpeed) !== Math.sign(wheels[i].angularVelocityRadSec) &&
        Math.abs(wheels[i].angularVelocityRadSec) < 1.5) {
      wheels[i].angularVelocityRadSec = 0;
    } else {
      wheels[i].angularVelocityRadSec = clamp(nextWheelSpeed, -320, 320);
    }

    contacts.push({
      index: i,
      normalLoadN,
      compressionM: compression,
      longitudinalSlip: slipRatio,
      lateralSlipRad: slipAngle,
      surface: surface.type,
    });
  }

  return {
    forceWorld,
    torqueWorld,
    contacts,
    totalNormalLoadN: contacts.reduce((sum, contact) => sum + contact.normalLoadN, 0),
  };
}
