import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import { AircraftSpec, ControlInputs, WeatherPreset } from '../types/sim';
import { getTerrainHeight } from '../world/noise';

const KTS_TO_MS = 0.514444;
const MS_TO_KTS = 1.94384;
const M_TO_FT = 3.28084;
const MS_TO_FPM = 196.8504;
const GRAVITY = 9.80665;

const clamp = (value: number, min: number, max: number): number =>
  Math.max(min, Math.min(max, value));

const smoothstep = (edge0: number, edge1: number, value: number): number => {
  const t = clamp((value - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
};

export interface PhysicsStepOutput {
  iasKts: number;
  tasKts: number;
  groundSpeedKts: number;
  altitudeFt: number;
  aglFt: number;
  verticalSpeedFpm: number;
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
  overspeedWarning: boolean;
  terrainWarning: boolean;
  crashed: boolean;
  crashReason?: string;
  touchdownFpm?: number;
}

export class FlightPhysics {
  public readonly body: RAPIER.RigidBody;
  private readonly spec: AircraftSpec;
  private readonly world: RAPIER.World;
  private readonly rapier: typeof RAPIER;
  private readonly gearColliders: RAPIER.Collider[] = [];
  private readonly hullHalfHeight: number;

  private readonly windVec = new THREE.Vector3();
  private currentThrustRatio = 0;
  private fuelKg: number;
  private wasOnGround = true;
  private prevVy = 0;
  private crashed = false;
  private crashReason: string | undefined;
  private lastTouchdownFpm: number | undefined;
  private gearEnabled = true;

  // Reused scratch vectors keep the fixed-step loop allocation-free.
  private readonly q = new THREE.Quaternion();
  private readonly invQ = new THREE.Quaternion();
  private readonly worldVel = new THREE.Vector3();
  private readonly groundLocalVel = new THREE.Vector3();
  private readonly airVel = new THREE.Vector3();
  private readonly airDirection = new THREE.Vector3();
  private readonly localVel = new THREE.Vector3();
  private readonly angVel = new THREE.Vector3();
  private readonly localAngVel = new THREE.Vector3();
  private readonly localForward = new THREE.Vector3();
  private readonly localRight = new THREE.Vector3();
  private readonly localUp = new THREE.Vector3();
  private readonly liftDirection = new THREE.Vector3();
  private readonly totalForce = new THREE.Vector3();
  private readonly totalTorque = new THREE.Vector3();
  private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ');

  constructor(
    rapier: typeof RAPIER,
    world: RAPIER.World,
    spec: AircraftSpec,
    spawnPos: THREE.Vector3,
    headingDeg: number,
    initialSpeedKts: number,
    weather: WeatherPreset
  ) {
    this.rapier = rapier;
    this.world = world;
    this.spec = spec;
    this.fuelKg = spec.fuelCapacityKg;
    this.wasOnGround = initialSpeedKts < 10;

    if (weather === 'crosswind') {
      this.windVec.set(7.5, 0, 2.5);
    } else if (weather === 'overcast') {
      this.windVec.set(3.5, 0, -2.0);
    } else if (weather === 'scattered') {
      this.windVec.set(2.0, 0, 1.0);
    }

    const headingRad = (headingDeg * Math.PI) / 180;
    const spawnQ = new THREE.Quaternion().setFromAxisAngle(
      new THREE.Vector3(0, 1, 0),
      -headingRad
    );

    const rbDesc = rapier.RigidBodyDesc.dynamic()
      .setTranslation(spawnPos.x, spawnPos.y, spawnPos.z)
      .setRotation({ x: spawnQ.x, y: spawnQ.y, z: spawnQ.z, w: spawnQ.w })
      .setLinearDamping(0.015)
      .setAngularDamping(0.14)
      .setCanSleep(false);

    this.body = world.createRigidBody(rbDesc);

    // The fuselage is a non-ground-contacting structural hull. Its mass is the
    // aircraft mass; landing loads are carried by three separate gear contacts.
    const hullHalfWidth = Math.max(0.35, spec.wingspanM * 0.045);
    this.hullHalfHeight = Math.max(0.24, spec.gearHeight * 0.25);
    const hullHalfLength = Math.max(0.7, spec.lengthM * 0.34);
    const hull = rapier.ColliderDesc.cuboid(hullHalfWidth, this.hullHalfHeight, hullHalfLength)
      .setMass(spec.massKg)
      .setFriction(0.22)
      .setRestitution(0.0);
    world.createCollider(hull, this.body);

    // Approximate tricycle gear locations from the aircraft dimensions.
    // Each ball collider is a smooth wheel-contact proxy, not a giant fuselage box.
    const wheelRadius = Math.max(0.18, spec.gearHeight * 0.19);
    const mainTrack = spec.wingspanM * 0.105;
    const mainGearZ = spec.lengthM * 0.035;
    const noseGearZ = -spec.lengthM * 0.30;
    const gearY = -spec.gearHeight + wheelRadius;

    const wheelLocations: Array<[number, number, number]> = [
      [0, gearY, noseGearZ],
      [-mainTrack, gearY, mainGearZ],
      [mainTrack, gearY, mainGearZ],
    ];

    for (const [x, y, z] of wheelLocations) {
      const wheel = rapier.ColliderDesc.ball(wheelRadius)
        .setTranslation(x, y, z)
        .setDensity(0.015)
        // These are non-rotating contact proxies attached to the airframe, not wheel bodies.
        // Keep contact friction deliberately low; rolling drag and brakes are modeled below.
        .setFriction(0.025)
        .setRestitution(0.0);
      this.gearColliders.push(world.createCollider(wheel, this.body));
    }

    if (initialSpeedKts > 5) {
      const speedMs = initialSpeedKts * KTS_TO_MS;
      const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(spawnQ);
      this.body.setLinvel(
        { x: forward.x * speedMs, y: -1.5, z: forward.z * speedMs },
        true
      );
      this.currentThrustRatio = 0.52;
    }
  }

  public step(dt: number, inputs: ControlInputs): PhysicsStepOutput {
    const stepDt = clamp(dt, 1 / 1000, 1 / 30);

    if (this.gearEnabled !== inputs.gearDown) {
      for (const collider of this.gearColliders) {
        collider.setEnabled(inputs.gearDown);
      }
      this.gearEnabled = inputs.gearDown;
    }

    const pos = this.body.translation();
    const rot = this.body.rotation();
    this.q.set(rot.x, rot.y, rot.z, rot.w);
    this.invQ.copy(this.q).invert();

    const lv = this.body.linvel();
    this.worldVel.set(lv.x, lv.y, lv.z);
    const av = this.body.angvel();
    this.angVel.set(av.x, av.y, av.z);

    this.localForward.set(0, 0, -1).applyQuaternion(this.q);
    this.localRight.set(1, 0, 0).applyQuaternion(this.q);
    this.localUp.set(0, 1, 0).applyQuaternion(this.q);

    this.localVel.copy(this.worldVel).sub(this.windVec).applyQuaternion(this.invQ);
    this.groundLocalVel.copy(this.worldVel).applyQuaternion(this.invQ);
    this.localAngVel.copy(this.angVel).applyQuaternion(this.invQ);

    const forwardSpeed = -this.localVel.z;
    const sideSpeed = this.localVel.x;
    const verticalAirSpeed = this.localVel.y;
    const groundForwardSpeed = -this.groundLocalVel.z;
    const groundSideSpeed = this.groundLocalVel.x;
    const tasMs = this.airVel.copy(this.worldVel).sub(this.windVec).length();

    // ISA density approximation: troposphere lapse rate, then an isothermal layer.
    const altitudeM = Math.max(0, pos.y);
    const tropopauseM = 11000;
    const temperatureK = Math.max(216.65, 288.15 - 0.0065 * Math.min(altitudeM, tropopauseM));
    const seaLevelDensityRatio = Math.pow(temperatureK / 288.15, 4.25588);
    const rho =
      altitudeM <= tropopauseM
        ? 1.225 * seaLevelDensityRatio
        : 1.225 *
          Math.pow(216.65 / 288.15, 4.25588) *
          Math.exp(-(altitudeM - tropopauseM) / 6341.6);

    const iasMs = tasMs * Math.sqrt(rho / 1.225);
    const iasKts = iasMs * MS_TO_KTS;
    const tasKts = tasMs * MS_TO_KTS;
    const groundSpeedKts = Math.hypot(this.worldVel.x, this.worldVel.z) * MS_TO_KTS;

    const terrainY = getTerrainHeight(pos.x, pos.z);
    const gearClearance = pos.y - this.spec.gearHeight - terrainY;
    const bellyClearance = pos.y - this.hullHalfHeight - terrainY;
    const aglMeters = Math.max(0, gearClearance);
    const groundReferenceClearance = inputs.gearDown ? gearClearance : bellyClearance;
    const onGround = groundReferenceClearance <= 0.38 && Math.abs(this.worldVel.y) < 3.5;

    // Touchdown loads and structural limits.
    if (onGround && !this.wasOnGround) {
      const touchdownFpm = Math.abs(this.prevVy * MS_TO_FPM);
      this.lastTouchdownFpm = Math.round(touchdownFpm);
      const hardLandingLimit =
        this.spec.id === 'skybus_a320' ? 650 : this.spec.id === 'aerojet_cj4' ? 780 : 950;

      if (!inputs.gearDown && groundSpeedKts > 15) {
        this.crashed = true;
        this.crashReason = 'Gear-up belly impact';
      } else if (touchdownFpm > hardLandingLimit) {
        this.crashed = true;
        this.crashReason = 'Hard landing (' + Math.round(touchdownFpm) + ' fpm)';
      }
    }
    this.wasOnGround = onGround;
    this.prevVy = this.worldVel.y;

    this.euler.setFromQuaternion(this.q, 'YXZ');
    const pitchDeg = (this.euler.x * 180) / Math.PI;
    const rollDeg = (-this.euler.z * 180) / Math.PI;
    if (onGround && (Math.abs(rollDeg) > 42 || Math.abs(pitchDeg) > 35)) {
      this.crashed = true;
      this.crashReason = 'Wing/tail strike on ground';
    }

    // Air-relative angles. Forward speed is bounded only for the angle calculation;
    // aerodynamic forces still use the full airspeed and dynamic pressure.
    const effectiveForward = Math.max(forwardSpeed, 0.5);
    const aoaRad = Math.atan2(-verticalAirSpeed, effectiveForward);
    const betaRad = Math.atan2(sideSpeed, Math.max(Math.abs(forwardSpeed), 1));
    const aoaDeg = (aoaRad * 180) / Math.PI;
    const slipDeg = (betaRad * 180) / Math.PI;
    const dynamicPressure = 0.5 * rho * tasMs * tasMs;
    const wingArea = this.spec.wingAreaM2;

    const flapIndex = clamp(inputs.flapsIndex, 0, 3);
    const flapLift = flapIndex * 0.15;
    const criticalAoa = 0.25;
    let cL = this.spec.cL0 + this.spec.cLAlpha * aoaRad + flapLift;

    // Blend smoothly into a lower post-stall lift curve rather than abruptly clipping.
    if (Math.abs(aoaRad) > criticalAoa) {
      const postStallCL = Math.sign(aoaRad || 1) * this.spec.cLMax * 0.62;
      const stallBlend = smoothstep(criticalAoa, criticalAoa + 0.20, Math.abs(aoaRad));
      cL += (postStallCL - cL) * stallBlend;
    }
    cL = clamp(cL, -this.spec.cLMax * 0.48, this.spec.cLMax + flapLift * 0.45);
    const stalled = Math.abs(aoaRad) > criticalAoa && iasKts > 20 && !onGround;

    const gearDrag = inputs.gearDown ? 0.018 : 0.002;
    const flapDrag = flapIndex * 0.014;
    const spoilerDrag = inputs.spoilers ? 0.055 : 0;
    const cD =
      this.spec.cD0 +
      gearDrag +
      flapDrag +
      spoilerDrag +
      this.spec.inducedDragK * cL * cL;

    // Thrust includes density lapse and a gradual ram-drag reduction with airspeed.
    const targetThrust =
      inputs.engineOn && inputs.batteryOn && this.fuelKg > 0 && !this.crashed
        ? clamp(inputs.throttle, 0, 1)
        : 0;
    this.currentThrustRatio +=
      (targetThrust - this.currentThrustRatio) * Math.min(1, stepDt * 3.5);
    if (inputs.engineOn && this.fuelKg > 0) {
      this.fuelKg = Math.max(
        0,
        this.fuelKg -
          this.spec.fuelBurnKgPerSec *
            (0.12 + 0.88 * this.currentThrustRatio) *
            stepDt
      );
    }

    this.totalForce.set(0, 0, 0);

    const densityLapse = Math.pow(rho / 1.225, 0.72);
    const ramLapse = Math.max(0.34, 1 - tasMs / 720);
    const thrustN = this.spec.maxThrustN * this.currentThrustRatio * densityLapse * ramLapse;
    this.totalForce.addScaledVector(this.localForward, thrustN);

    let liftN = 0;
    if (tasMs > 1 && forwardSpeed > 0) {
      this.airDirection.copy(this.airVel).normalize();
      this.liftDirection.crossVectors(this.localRight, this.airDirection).normalize();
      if (this.liftDirection.dot(this.localUp) < 0) this.liftDirection.negate();

      const groundEffect =
        1 + 0.12 / (1 + Math.pow(aglMeters / Math.max(1, this.spec.wingspanM * 0.35), 2));
      liftN = dynamicPressure * wingArea * cL * groundEffect;
      this.totalForce.addScaledVector(this.liftDirection, liftN);
    }

    if (tasMs > 0.2) {
      const dragN = dynamicPressure * wingArea * cD;
      this.totalForce.addScaledVector(this.airVel, -dragN / tasMs);
    }

    // Fuselage side force damps sideslip; lift remains perpendicular to the relative flow.
    const sideForceN = -dynamicPressure * wingArea * 0.72 * Math.sin(betaRad);

    // Ground handling uses ground-relative wheel velocity, not wind-relative velocity.
    // The tyre force balances crosswind loads while static, but is capped by available
    // normal-load grip so a sufficiently strong crosswind can still move the aircraft.
    if (onGround && inputs.gearDown) {
      const maxLateralGripN = this.spec.massKg * GRAVITY * 0.55;
      const lateralTyreDemandN =
        -sideForceN - groundSideSpeed * this.spec.massKg * 1.6;
      const lateralTyreForceN = clamp(
        lateralTyreDemandN,
        -maxLateralGripN,
        maxLateralGripN
      );
      this.totalForce.addScaledVector(
        this.localRight,
        sideForceN + lateralTyreForceN
      );

      if (Math.abs(groundForwardSpeed) > 0.08) {
        const rollingDeceleration = 0.018 * GRAVITY;
        this.totalForce.addScaledVector(
          this.localForward,
          -Math.sign(groundForwardSpeed) * rollingDeceleration * this.spec.massKg
        );
      }

      if (inputs.parkingBrake || inputs.brakes) {
        const maxDeceleration = inputs.parkingBrake ? 7.5 : 4.8;
        const brakeDeceleration = Math.min(
          maxDeceleration,
          Math.abs(groundForwardSpeed) * 7
        );
        this.totalForce.addScaledVector(
          this.localForward,
          -Math.sign(groundForwardSpeed) * brakeDeceleration * this.spec.massKg
        );
      }
    } else if (onGround && !inputs.gearDown) {
      // Belly contact is not treated as a controllable ground roll.
      this.totalForce.addScaledVector(
        this.localRight,
        sideForceN - groundSideSpeed * this.spec.massKg * 1.2
      );
    } else {
      this.totalForce.addScaledVector(this.localRight, sideForceN);
    }

    this.body.resetForces(true);
    this.body.resetTorques(true);
    if (!this.crashed) {
      this.body.addForce(
        { x: this.totalForce.x, y: this.totalForce.y, z: this.totalForce.z },
        true
      );
    }

    // Six-degree-of-freedom control moments. Authority follows dynamic pressure;
    // rate damping is applied in body axes and scaled by the aircraft inertias.
    const airAuthority = clamp(
      Math.pow(iasKts / Math.max(this.spec.vRotateKts * 0.72, 32), 1.45),
      0,
      1
    );
    const groundSteerAuthority = onGround
      ? clamp(Math.abs(groundForwardSpeed) / 5.5, 0, 1)
      : 0;

    const pitchInertia = this.spec.massKg * this.spec.lengthM ** 2 * 0.085;
    const rollInertia = this.spec.massKg * this.spec.wingspanM ** 2 * 0.075;
    const yawInertia =
      this.spec.massKg *
      (this.spec.wingspanM ** 2 + this.spec.lengthM ** 2) *
      0.055;

    const pitchCmd = inputs.pitch * this.spec.pitchAuthority * 1.65 * airAuthority;
    const pitchStability = -aoaRad * 0.78 * airAuthority;
    const pitchDamping = -this.localAngVel.x * (2.6 + 2.0 * airAuthority);
    const tauX = pitchInertia * (pitchCmd + pitchStability + pitchDamping);

    const rollCmd = -inputs.roll * this.spec.rollAuthority * 2.05 * airAuthority;
    const rollDihedral = betaRad * 0.48 * airAuthority;
    const rollDamping = -this.localAngVel.z * (2.4 + 1.9 * airAuthority);
    const tauZ = rollInertia * (rollCmd + rollDihedral + rollDamping);

    const yawControlAuthority = onGround ? groundSteerAuthority : airAuthority;
    const yawCmd = -inputs.yaw * this.spec.yawAuthority * yawControlAuthority * 1.25;
    const groundWeathercockFactor = inputs.parkingBrake ? 0.03 : 0.12;
    const yawStability =
      -betaRad * (onGround ? groundWeathercockFactor : 1.0) * airAuthority;
    const yawDamping = -this.localAngVel.y * (onGround ? 3.0 : 2.2 + 1.7 * airAuthority);
    const tauY = yawInertia * (yawCmd + yawStability + yawDamping);

    this.totalTorque.set(tauX, tauY, tauZ).applyQuaternion(this.q);
    if (!this.crashed) {
      this.body.addTorque(
        { x: this.totalTorque.x, y: this.totalTorque.y, z: this.totalTorque.z },
        true
      );
    }

    const headingDeg = ((-this.euler.y * 180) / Math.PI + 360) % 360;
    let trackDeg = headingDeg;
    if (groundSpeedKts > 3) {
      trackDeg = (Math.atan2(this.worldVel.x, -this.worldVel.z) * 180) / Math.PI;
      if (trackDeg < 0) trackDeg += 360;
    }

    const verticalSpeedFpm = this.worldVel.y * MS_TO_FPM;
    const gForce = onGround
      ? 1
      : clamp((liftN / (this.spec.massKg * GRAVITY)) * Math.cos(this.euler.z), -3, 6);

    return {
      iasKts,
      tasKts,
      groundSpeedKts,
      altitudeFt: pos.y * M_TO_FT,
      aglFt: aglMeters * M_TO_FT,
      verticalSpeedFpm,
      headingDeg,
      trackDeg,
      pitchDeg,
      rollDeg,
      yawRateDegSec: (-this.localAngVel.y * 180) / Math.PI,
      slipDeg,
      aoaDeg,
      rpmPct: inputs.engineOn ? 18 + this.currentThrustRatio * 82 : 0,
      fuelPct: (this.fuelKg / this.spec.fuelCapacityKg) * 100,
      gForce,
      onGround,
      stallWarning:
        stalled ||
        (!onGround && iasKts < this.spec.stallSpeedKts * 1.05 && aglMeters > 10),
      overspeedWarning: iasKts > this.spec.vNeKts,
      terrainWarning:
        !onGround &&
        aglMeters * M_TO_FT < 400 &&
        verticalSpeedFpm < -1200 &&
        !inputs.gearDown,
      crashed: this.crashed,
      crashReason: this.crashReason,
      touchdownFpm: this.lastTouchdownFpm,
    };
  }

  public destroy(): void {
    this.world.removeRigidBody(this.body);
  }
}
