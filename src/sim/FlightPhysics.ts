import * as THREE from 'three';
import type { AircraftSpec, Airport, ControlInputs, WeatherPreset } from '../types/sim';
import { evaluateAerodynamics } from './physics/aerodynamics.ts';
import { detectAirframeCollision, getGroundSurface } from './physics/collision.ts';
import { GRAVITY_MPS2, clamp, standardAtmosphere, windAt } from './physics/environment.ts';
import { createWheelStates, solveLandingGear } from './physics/landingGear.ts';
import { PropulsionSystem } from './physics/propulsion.ts';

const KTS_TO_MPS = 0.514444;
const MPS_TO_KTS = 1.943844;
const M_TO_FT = 3.28084;
const MPS_TO_FPM = 196.8504;
const RAD_TO_DEG = 180 / Math.PI;

export interface PhysicsStepOutput {
  iasKts: number;
  tasKts: number;
  groundSpeedKts: number;
  altitudeFt: number;
  aglFt: number;
  verticalSpeedFpm: number;
  longitudinalAccelerationMps2: number;
  windSpeedKts: number;
  headingDeg: number;
  trackDeg: number;
  pitchDeg: number;
  rollDeg: number;
  yawRateDegSec: number;
  slipDeg: number;
  aoaDeg: number;
  rpmPct: number;
  fuelPct: number;
  gForce: number;
  onGround: boolean;
  stallWarning: boolean;
  stalled: boolean;
  overspeedWarning: boolean;
  terrainWarning: boolean;
  crashed: boolean;
  crashReason?: string;
  touchdownFpm?: number;
  gearContacts: number;
  wheelAngularVelocitiesRadSec: number[];
  collisionImpactKts?: number;
}

export class FlightPhysics {
  public readonly position = new THREE.Vector3();
  public readonly rotation = new THREE.Quaternion();
  public readonly linearVelocity = new THREE.Vector3();
  public readonly angularVelocityBody = new THREE.Vector3();

  private readonly propulsion: PropulsionSystem;
  private readonly wheels = createWheelStates();
  private readonly inertia: THREE.Vector3;
  private elapsedSeconds = 0;
  private wasOnGround: boolean;
  private previousVerticalSpeed = 0;
  private crashed = false;
  private crashReason: string | undefined;
  private collisionImpactKts: number | undefined;
  private touchdownFpm: number | undefined;
  private destroyed = false;
  private readonly spec: AircraftSpec;
  private readonly weather: WeatherPreset;
  private readonly runwayHeadingDeg: number;
  private readonly airports: Airport[];

  constructor(
    spec: AircraftSpec,
    spawnPosition: THREE.Vector3,
    headingDeg: number,
    initialSpeedKts: number,
    weather: WeatherPreset,
    runwayHeadingDeg: number,
    airports: Airport[]
  ) {
    this.spec = spec;
    this.weather = weather;
    this.runwayHeadingDeg = runwayHeadingDeg;
    this.airports = airports;
    this.position.copy(spawnPosition);
    const headingRad = headingDeg * Math.PI / 180;
    this.rotation.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -headingRad);
    this.propulsion = new PropulsionSystem(spec);
    this.inertia = new THREE.Vector3(
      spec.massKg * (spec.lengthM * spec.lengthM + spec.gearHeight * spec.gearHeight) / 12,
      spec.massKg * (spec.lengthM * spec.lengthM + spec.wingspanM * spec.wingspanM) / 12,
      spec.massKg * (spec.wingspanM * spec.wingspanM + spec.gearHeight * spec.gearHeight) / 12
    );
    this.wasOnGround = initialSpeedKts < 10;

    if (initialSpeedKts > 0) {
      const speed = initialSpeedKts * KTS_TO_MPS;
      const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(this.rotation);
      this.linearVelocity.copy(forward).multiplyScalar(speed);
      // Landing scenarios start on a stable 3.2-degree descent rather than a level,
      // zero-sink state that cannot naturally reach the runway.
      this.linearVelocity.y = -speed * Math.tan(3.2 * Math.PI / 180);
      for (const wheel of this.wheels) wheel.angularVelocityRadSec = speed / spec.wheelRadiusM;
    }
  }

  private recordCrash(reason: string, impactSpeedMps: number): void {
    if (this.crashed) return;
    this.crashed = true;
    this.crashReason = reason;
    this.collisionImpactKts = impactSpeedMps * MPS_TO_KTS;
  }

  public step(dt: number, inputs: ControlInputs): PhysicsStepOutput {
    if (this.destroyed) throw new Error('Cannot step a destroyed flight physics instance');
    const stepDt = clamp(dt, 1 / 1000, 1 / 30);
    this.elapsedSeconds += stepDt;

    const groundAtAircraft = getGroundSurface(this.position.x, this.position.z, this.airports);
    const altitudeAglM = Math.max(0, this.position.y - groundAtAircraft.height);
    const atmosphere = standardAtmosphere(this.position.y);
    const windWorld = windAt(
      this.weather,
      this.runwayHeadingDeg,
      altitudeAglM,
      this.elapsedSeconds
    );
    const airVelocityWorld = this.linearVelocity.clone().sub(windWorld);
    const inverseRotation = this.rotation.clone().invert();
    const airVelocityBody = airVelocityWorld.clone().applyQuaternion(inverseRotation);
    const mach = airVelocityWorld.length() / atmosphere.speedOfSoundMps;

    const forwardAirSpeed = Math.max(0, -airVelocityBody.z);
    const power = this.propulsion.step(
      stepDt,
      inputs,
      atmosphere.densityKgM3,
      atmosphere.pressureRatio,
      mach,
      forwardAirSpeed,
      this.crashed
    );
    const aero = evaluateAerodynamics(
      this.spec,
      airVelocityBody,
      this.angularVelocityBody,
      inputs,
      atmosphere.densityKgM3,
      mach,
      altitudeAglM,
      power.propwashMps,
      this.wasOnGround
    );

    const thrustBody = new THREE.Vector3(0, 0, -power.thrustN);
    const thrustWorld = thrustBody.clone().applyQuaternion(this.rotation);
    const aerodynamicForceWorld = aero.forceBody.clone().applyQuaternion(this.rotation);
    const externalSideForceWorld = new THREE.Vector3(aero.forceBody.x, 0, 0)
      .applyQuaternion(this.rotation);

    const gear = solveLandingGear(
      this.spec,
      this.position,
      this.rotation,
      this.linearVelocity,
      this.angularVelocityBody,
      inputs,
      this.airports,
      this.wheels,
      stepDt,
      externalSideForceWorld
    );

    const onGround = gear.contacts.length > 0;
    if (onGround && !this.wasOnGround) {
      this.touchdownFpm = Math.round(Math.abs(this.previousVerticalSpeed) * MPS_TO_FPM);
      const hardLandingLimit = this.spec.id === 'skybus_a320'
        ? 650
        : this.spec.id === 'aerojet_cj4' ? 780 : 950;
      if (this.touchdownFpm > hardLandingLimit) {
        this.recordCrash('Hard landing (' + this.touchdownFpm + ' FPM)', this.linearVelocity.length());
      }
    }

    if (gear.totalNormalLoadN > this.spec.massKg * GRAVITY_MPS2 * 3.4) {
      this.recordCrash('Landing gear overload', this.linearVelocity.length());
    }

    const gravityForce = new THREE.Vector3(0, -this.spec.massKg * GRAVITY_MPS2, 0);
    const totalForce = new THREE.Vector3();
    if (!this.crashed) {
      totalForce.add(aerodynamicForceWorld).add(thrustWorld);
    }
    totalForce.add(gravityForce).add(gear.forceWorld);

    const netForceWorld = totalForce;
    const accelerationWorld = netForceWorld.clone().multiplyScalar(1 / this.spec.massKg);
    this.linearVelocity.addScaledVector(accelerationWorld, stepDt);
    this.position.addScaledVector(this.linearVelocity, stepDt);

    const groundCollision = detectAirframeCollision(
      this.spec,
      this.position,
      this.rotation,
      this.linearVelocity,
      this.airports
    );
    if (groundCollision.collided) {
      this.recordCrash(groundCollision.reason ?? 'Airframe collision', groundCollision.impactSpeedMps);
      if (groundCollision.normalWorld) {
        this.position.addScaledVector(groundCollision.normalWorld, groundCollision.penetrationM + 0.015);
        const inwardSpeed = this.linearVelocity.dot(groundCollision.normalWorld);
        if (inwardSpeed < 0) {
          this.linearVelocity.addScaledVector(groundCollision.normalWorld, -1.04 * inwardSpeed);
        }
      }
    }

    let totalMomentBody = aero.momentsBody.clone();
    totalMomentBody.add(gear.torqueWorld.clone().applyQuaternion(inverseRotation));
    if (this.crashed) totalMomentBody.multiplyScalar(0.12);

    const wx = this.angularVelocityBody.x;
    const wy = this.angularVelocityBody.y;
    const wz = this.angularVelocityBody.z;
    const ix = Math.max(1, this.inertia.x);
    const iy = Math.max(1, this.inertia.y);
    const iz = Math.max(1, this.inertia.z);
    const angularAcceleration = new THREE.Vector3(
      (totalMomentBody.x - (iz - iy) * wy * wz) / ix,
      (totalMomentBody.y - (ix - iz) * wz * wx) / iy,
      (totalMomentBody.z - (iy - ix) * wx * wy) / iz
    );
    this.angularVelocityBody.addScaledVector(angularAcceleration, stepDt);
    this.angularVelocityBody.multiplyScalar(this.crashed ? Math.exp(-1.1 * stepDt) : Math.exp(-0.012 * stepDt));

    const angularSpeed = this.angularVelocityBody.length();
    if (angularSpeed > 1e-8) {
      const delta = new THREE.Quaternion().setFromAxisAngle(
        this.angularVelocityBody.clone().normalize(),
        angularSpeed * stepDt
      );
      this.rotation.multiply(delta).normalize();
    }

    const airspeedMps = airVelocityWorld.length();
    const iasKts = airspeedMps * Math.sqrt(atmosphere.densityRatio) * MPS_TO_KTS;
    const tasKts = airspeedMps * MPS_TO_KTS;
    const groundSpeedMps = Math.hypot(this.linearVelocity.x, this.linearVelocity.z);
    const speedKts = groundSpeedMps * MPS_TO_KTS;
    const forwardWorld = new THREE.Vector3(0, 0, -1).applyQuaternion(this.rotation);
    const headingRad = Math.atan2(forwardWorld.x, -forwardWorld.z);
    const headingDeg = (headingRad * RAD_TO_DEG + 360) % 360;
    let trackDeg = headingDeg;
    if (groundSpeedMps > 1.5) {
      trackDeg = (Math.atan2(this.linearVelocity.x, -this.linearVelocity.z) * RAD_TO_DEG + 360) % 360;
    }
    const euler = new THREE.Euler().setFromQuaternion(this.rotation, 'YXZ');
    const pitchDeg = euler.x * RAD_TO_DEG;
    const rollDeg = -euler.z * RAD_TO_DEG;
    const verticalSpeedFpm = this.linearVelocity.y * MPS_TO_FPM;
    const aoaDeg = aero.angleOfAttackRad * RAD_TO_DEG;
    const stalled = !onGround && aero.stallDetected;
    const stallWarning = !onGround && airspeedMps > 8 && (
      Math.abs(aero.angleOfAttackRad) > aero.stallAngleRad * 0.82 ||
      iasKts < this.spec.stallSpeedKts * (1.12 - inputs.flapsIndex * 0.025)
    );
    const accelerationAlongTrack =
      netForceWorld.dot(forwardWorld) / Math.max(1, this.spec.massKg);
    const aircraftUpWorld = new THREE.Vector3(0, 1, 0).applyQuaternion(this.rotation);
    const normalSpecificForce = (
      aerodynamicForceWorld.dot(aircraftUpWorld) +
      thrustWorld.dot(aircraftUpWorld) +
      gear.forceWorld.dot(aircraftUpWorld)
    ) / Math.max(1, this.spec.massKg * GRAVITY_MPS2);
    const gForce = clamp(normalSpecificForce, -3.5, 8);
    const aglFt = altitudeAglM * M_TO_FT;
    const terrainWarning = !onGround && aglFt < 400 &&
      verticalSpeedFpm < -1200 && !inputs.gearDown;

    this.wasOnGround = onGround;
    this.previousVerticalSpeed = this.linearVelocity.y;

    return {
      iasKts,
      tasKts,
      groundSpeedKts: speedKts,
      altitudeFt: this.position.y * M_TO_FT,
      aglFt,
      verticalSpeedFpm,
      longitudinalAccelerationMps2: accelerationAlongTrack,
      windSpeedKts: windWorld.length() * MPS_TO_KTS,
      headingDeg,
      trackDeg,
      pitchDeg,
      rollDeg,
      yawRateDegSec: -this.angularVelocityBody.y * RAD_TO_DEG,
      slipDeg: aero.sideslipRad * RAD_TO_DEG,
      aoaDeg,
      rpmPct: power.rpmPct,
      fuelPct: power.fuelPct,
      gForce,
      onGround,
      stallWarning,
      stalled,
      overspeedWarning: iasKts > this.spec.vNeKts,
      terrainWarning,
      crashed: this.crashed,
      crashReason: this.crashReason,
      touchdownFpm: this.touchdownFpm,
      gearContacts: gear.contacts.length,
      wheelAngularVelocitiesRadSec: this.wheels.map((wheel) => wheel.angularVelocityRadSec),
      collisionImpactKts: this.collisionImpactKts,
    };
  }

  public destroy(): void {
    this.destroyed = true;
  }
}
