import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import { AircraftSpec, ControlInputs, WeatherPreset } from '../types/sim';
import { getTerrainHeight } from '../world/noise';
import {
  aerodynamicMoments,
  aircraftPrincipalInertia,
  liftCoefficient,
  liftDragCoefficients,
  propellerThrustN,
  standardAtmosphere,
  turbofanThrustN,
} from './aerodynamics';

const KTS_TO_MS = 0.514444;
const MS_TO_KTS = 1.94384;
const M_TO_FT = 3.28084;
const MS_TO_FPM = 196.8504;
const GRAVITY = 9.80665;
const DEG_TO_RAD = Math.PI / 180;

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
  overspeedWarning: boolean;
  terrainWarning: boolean;
  crashed: boolean;
  crashReason?: string;
  touchdownFpm?: number;
}

interface GearStepResult {
  contacts: number;
  normalLoadN: number;
}

export class FlightPhysics {
  public readonly body: RAPIER.RigidBody;

  private readonly spec: AircraftSpec;
  private readonly world: RAPIER.World;
  private readonly rapier: typeof RAPIER;
  private readonly gearMounts: THREE.Vector3[] = [];
  private readonly hullHalfHeight: number;
  private readonly windBase = new THREE.Vector3();
  private readonly windVec = new THREE.Vector3();

  private currentPowerFraction = 0;
  private fuelKg: number;
  private elapsedSeconds = 0;
  private wasOnGround = true;
  private prevVy = 0;
  private crashed = false;
  private crashReason: string | undefined;
  private lastTouchdownFpm: number | undefined;

  // Reused scratch values for the fixed-step force calculation.
  private readonly q = new THREE.Quaternion();
  private readonly invQ = new THREE.Quaternion();
  private readonly bodyPosition = new THREE.Vector3();
  private readonly worldVelocity = new THREE.Vector3();
  private readonly worldAngularVelocity = new THREE.Vector3();
  private readonly airVelocity = new THREE.Vector3();
  private readonly airDirection = new THREE.Vector3();
  private readonly localAirVelocity = new THREE.Vector3();
  private readonly localAngularVelocity = new THREE.Vector3();
  private readonly forwardWorld = new THREE.Vector3();
  private readonly rightWorld = new THREE.Vector3();
  private readonly upWorld = new THREE.Vector3();
  private readonly liftDirection = new THREE.Vector3();
  private readonly totalForce = new THREE.Vector3();
  private readonly groundForce = new THREE.Vector3();
  private readonly totalTorqueLocal = new THREE.Vector3();
  private readonly totalTorqueWorld = new THREE.Vector3();
  private readonly rayDown = new THREE.Vector3(0, -1, 0);
  private readonly anchorWorld = new THREE.Vector3();
  private readonly contactPoint = new THREE.Vector3();
  private readonly contactOffset = new THREE.Vector3();
  private readonly pointVelocity = new THREE.Vector3();
  private readonly angularVelocityAtPoint = new THREE.Vector3();
  private readonly groundNormal = new THREE.Vector3();
  private readonly wheelForward = new THREE.Vector3();
  private readonly wheelRight = new THREE.Vector3();
  private readonly wheelForce = new THREE.Vector3();
  private readonly forceScratch = new THREE.Vector3();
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

    const headingRad = headingDeg * DEG_TO_RAD;
    const spawnQ = new THREE.Quaternion().setFromAxisAngle(
      new THREE.Vector3(0, 1, 0),
      -headingRad
    );

    this.setWindPreset(weather, headingRad);

    const inertia = aircraftPrincipalInertia(spec);
    const rbDesc = rapier.RigidBodyDesc.dynamic()
      .setTranslation(spawnPos.x, spawnPos.y, spawnPos.z)
      .setRotation({ x: spawnQ.x, y: spawnQ.y, z: spawnQ.z, w: spawnQ.w })
      .setAdditionalMassProperties(
        spec.massKg,
        { x: 0, y: 0, z: 0 },
        inertia,
        { x: 0, y: 0, z: 0, w: 1 }
      )
      .setLinearDamping(0.002)
      .setAngularDamping(0)
      .setCanSleep(false)
      .setCcdEnabled(true);

    this.body = world.createRigidBody(rbDesc);

    // The fuselage is a collision shell only. Mass and inertia are supplied
    // explicitly above; the gear is modelled by suspension rays and tyre forces.
    this.hullHalfHeight = Math.max(0.30, spec.gearHeight * 0.36);
    const hullHalfWidth = Math.max(0.35, spec.wingspanM * 0.045);
    const hullHalfLength = Math.max(0.7, spec.lengthM * 0.34);
    const hull = rapier.ColliderDesc.cuboid(hullHalfWidth, this.hullHalfHeight, hullHalfLength)
      .setDensity(0)
      .setFriction(0.015)
      .setRestitution(0);
    world.createCollider(hull, this.body);

    // Ray origin is the upper gear mount. At the nominal loaded height the
    // suspension is compressed by gearStaticDeflectionM and the tyre is at the surface.
    const wheelY = -spec.gearHeight + spec.wheelRadiusM;
    this.gearMounts = [
      new THREE.Vector3(0, wheelY, spec.noseGearZ),
      new THREE.Vector3(-spec.mainGearTrackM / 2, wheelY, spec.mainGearZ),
      new THREE.Vector3(spec.mainGearTrackM / 2, wheelY, spec.mainGearZ),
    ];

    if (initialSpeedKts > 5) {
      const speedMs = initialSpeedKts * KTS_TO_MS;
      const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(spawnQ);
      this.body.setLinvel(
        { x: forward.x * speedMs, y: -1.5, z: forward.z * speedMs },
        true
      );
      this.currentPowerFraction = 0.35;
    }
  }

  private setWindPreset(weather: WeatherPreset, headingRad: number): void {
    const forward = new THREE.Vector3(Math.sin(headingRad), 0, -Math.cos(headingRad));
    const right = new THREE.Vector3(Math.cos(headingRad), 0, Math.sin(headingRad));

    if (weather === 'crosswind') {
      // A 15 kt crosswind, with a small along-runway component.
      this.windBase.copy(right).multiplyScalar(7.72).addScaledVector(forward, 0.75);
    } else if (weather === 'overcast') {
      this.windBase.copy(right).multiplyScalar(2.7).addScaledVector(forward, 1.4);
    } else if (weather === 'scattered') {
      this.windBase.copy(right).multiplyScalar(1.1).addScaledVector(forward, 1.7);
    } else {
      this.windBase.set(0, 0, 0);
    }
  }

  private updateWind(dt: number, altitudeAglM: number): void {
    this.elapsedSeconds += dt;
    const shear = Math.pow((Math.max(0, altitudeAglM) + 30) / 30, 0.12);
    const gustScale = this.windBase.length() < 0.1 ? 0.08 : 0.42;
    const t = this.elapsedSeconds;

    this.windVec.copy(this.windBase).multiplyScalar(clamp(shear, 1, 1.9));
    this.windVec.x += gustScale * (
      Math.sin(t * 0.73) + 0.35 * Math.sin(t * 1.91 + 0.7)
    );
    this.windVec.z += gustScale * (
      0.8 * Math.sin(t * 0.59 + 1.3) + 0.25 * Math.sin(t * 2.27)
    );
    this.windVec.y += gustScale * 0.12 * Math.sin(t * 1.17);
  }

  private applyLandingGearForces(
    dt: number,
    inputs: ControlInputs,
    groundSpeedMps: number,
    aerodynamicSideForceN: number
  ): GearStepResult {
    if (!inputs.gearDown) return { contacts: 0, normalLoadN: 0 };

    const springRateNPerM =
      (this.spec.massKg * GRAVITY) /
      (3 * Math.max(0.04, this.spec.gearStaticDeflectionM));
    const damperNsPerM =
      1.56 * Math.sqrt(springRateNPerM * (this.spec.massKg / 3));
    const wheelRadius = this.spec.wheelRadiusM;
    const staticDeflection = this.spec.gearStaticDeflectionM;
    const maxRayLength =
      wheelRadius + staticDeflection + this.spec.gearMaxCompressionM + 0.10;
    const contactRange = wheelRadius + staticDeflection + 0.025;
    const maxSteer = this.spec.noseWheelSteeringDeg * DEG_TO_RAD;
    const steerFade = 1 - 0.68 * smoothstep(1.5, 18, groundSpeedMps);
    const steerAngle = -clamp(inputs.rudder, -1, 1) * maxSteer * steerFade;

    let contacts = 0;
    let normalLoadTotal = 0;

    for (let i = 0; i < this.gearMounts.length; i++) {
      const mountWorld = this.anchorWorld.copy(this.gearMounts[i])
        .applyQuaternion(this.q)
        .add(this.bodyPosition);
      const ray = new this.rapier.Ray(
        { x: mountWorld.x, y: mountWorld.y, z: mountWorld.z },
        { x: this.rayDown.x, y: this.rayDown.y, z: this.rayDown.z }
      );
      const hit = this.world.castRayAndGetNormal(
        ray,
        maxRayLength,
        true,
        undefined,
        undefined,
        undefined,
        this.body
      );
      if (!hit) continue;

      this.groundNormal.set(hit.normal.x, hit.normal.y, hit.normal.z).normalize();
      if (this.groundNormal.dot(this.upWorld) < 0.55) continue;
      if (hit.timeOfImpact > contactRange) continue;

      contacts++;
      this.contactPoint.copy(mountWorld).addScaledVector(this.rayDown, hit.timeOfImpact);
      this.contactOffset.copy(this.contactPoint).sub(this.bodyPosition);
      this.angularVelocityAtPoint.crossVectors(this.worldAngularVelocity, this.contactOffset);
      this.pointVelocity.copy(this.worldVelocity).add(this.angularVelocityAtPoint);

      const compression = clamp(
        staticDeflection - (hit.timeOfImpact - wheelRadius),
        0,
        this.spec.gearMaxCompressionM
      );
      const compressionRate = -this.pointVelocity.dot(this.groundNormal);
      const springForce = Math.max(
        0,
        Math.min(
          this.spec.massKg * GRAVITY * 1.8,
          springRateNPerM * compression + damperNsPerM * compressionRate
        )
      );
      normalLoadTotal += springForce;

      this.wheelForward.copy(this.forwardWorld)
        .addScaledVector(this.groundNormal, -this.forwardWorld.dot(this.groundNormal));
      if (this.wheelForward.lengthSq() < 1e-6) continue;
      this.wheelForward.normalize();
      if (i === 0) this.wheelForward.applyAxisAngle(this.groundNormal, steerAngle);
      this.wheelRight.crossVectors(this.wheelForward, this.groundNormal).normalize();

      const longitudinalSpeed = this.pointVelocity.dot(this.wheelForward);
      const lateralSpeed = this.pointVelocity.dot(this.wheelRight);
      const slipAngle = Math.atan2(
        lateralSpeed,
        Math.max(1.5, Math.abs(longitudinalSpeed))
      );
      const frictionLimit = this.spec.tireFrictionCoefficient * springForce;
      // Static tyre friction reacts against crosswind side load even when the
      // aircraft is not yet moving. As speed builds, slip-angle tyre response
      // takes over and both contributions remain inside the friction circle.
      const staticSideLoad = aerodynamicSideForceN *
        this.rightWorld.dot(this.wheelRight) / 3;
      const lateralDemand = -staticSideLoad - slipAngle * springForce * 4.2;
      const lateralForce = clamp(lateralDemand, -frictionLimit, frictionLimit);
      const longitudinalLimit = Math.sqrt(
        Math.max(0, frictionLimit * frictionLimit - lateralForce * lateralForce)
      );

      const rollingForce =
        Math.abs(longitudinalSpeed) > 0.15
          ? -Math.sign(longitudinalSpeed) * this.spec.rollingResistanceCoefficient * springForce
          : 0;
      // Conventional wheel brakes act on the main gear; the nosewheel is steerable,
      // not a primary braking wheel.
      const brakeRatio = i === 0
        ? 0
        : inputs.parkingBrake ? 0.78 : inputs.brakes ? 0.42 : 0;
      // At standstill, the parking brake must resist engine thrust rather than wait
      // for the aircraft to begin rolling. At speed, the brake opposes actual motion.
      const brakeDirection =
        Math.abs(longitudinalSpeed) > 0.08
          ? Math.sign(longitudinalSpeed)
          : inputs.throttle > 0.01
            ? 1
            : 0;
      const brakingForce = -brakeDirection * brakeRatio * springForce;
      const longitudinalForce = clamp(
        rollingForce + brakingForce,
        -longitudinalLimit,
        longitudinalLimit
      );

      this.wheelForce.copy(this.groundNormal).multiplyScalar(springForce)
        .addScaledVector(this.wheelRight, lateralForce)
        .addScaledVector(this.wheelForward, longitudinalForce);

      if (springForce > 0 || Math.abs(longitudinalForce) + Math.abs(lateralForce) > 0) {
        this.body.addForceAtPoint(
          { x: this.wheelForce.x, y: this.wheelForce.y, z: this.wheelForce.z },
          { x: this.contactPoint.x, y: this.contactPoint.y, z: this.contactPoint.z },
          true
        );
        this.groundForce.add(this.wheelForce);
      }
    }

    return { contacts, normalLoadN: normalLoadTotal };
  }

  public step(dt: number, inputs: ControlInputs): PhysicsStepOutput {
    const stepDt = clamp(dt, 1 / 1000, 1 / 30);
    const position = this.body.translation();
    const rotation = this.body.rotation();
    const velocity = this.body.linvel();
    const angularVelocity = this.body.angvel();

    this.bodyPosition.set(position.x, position.y, position.z);
    this.q.set(rotation.x, rotation.y, rotation.z, rotation.w);
    this.invQ.copy(this.q).invert();
    this.worldVelocity.set(velocity.x, velocity.y, velocity.z);
    this.worldAngularVelocity.set(angularVelocity.x, angularVelocity.y, angularVelocity.z);

    this.forwardWorld.set(0, 0, -1).applyQuaternion(this.q).normalize();
    this.rightWorld.set(1, 0, 0).applyQuaternion(this.q).normalize();
    this.upWorld.set(0, 1, 0).applyQuaternion(this.q).normalize();

    const terrainY = getTerrainHeight(this.bodyPosition.x, this.bodyPosition.z);
    const altitudeAglM = Math.max(0, this.bodyPosition.y - terrainY - this.spec.gearHeight);
    this.updateWind(stepDt, altitudeAglM);

    const atmosphere = standardAtmosphere(this.bodyPosition.y);
    this.airVelocity.copy(this.worldVelocity).sub(this.windVec);
    this.localAirVelocity.copy(this.airVelocity).applyQuaternion(this.invQ);
    this.localAngularVelocity.copy(this.worldAngularVelocity).applyQuaternion(this.invQ);

    const airspeedMps = this.airVelocity.length();
    const forwardAirSpeed = -this.localAirVelocity.z;
    const sideAirSpeed = this.localAirVelocity.x;
    const safeForwardSpeed = Math.max(0.25, forwardAirSpeed);
    const angleOfAttackRad =
      airspeedMps > 0.5 ? Math.atan2(-this.localAirVelocity.y, safeForwardSpeed) : 0;
    const sideslipRad =
      airspeedMps > 0.5
        ? Math.asin(clamp(sideAirSpeed / airspeedMps, -0.98, 0.98))
        : 0;
    const angleOfAttackDeg = angleOfAttackRad / DEG_TO_RAD;
    const dynamicPressurePa =
      0.5 * atmosphere.densityKgM3 * airspeedMps * airspeedMps;
    const mach = airspeedMps / atmosphere.speedOfSoundMps;
    const iasMps = airspeedMps * Math.sqrt(atmosphere.densityRatio);
    const iasKts = iasMps * MS_TO_KTS;
    const tasKts = airspeedMps * MS_TO_KTS;
    const groundSpeedMps = Math.hypot(this.worldVelocity.x, this.worldVelocity.z);
    const groundSpeedKts = groundSpeedMps * MS_TO_KTS;

    const sideForceN = -dynamicPressurePa * this.spec.wingAreaM2 * 0.11 *
      Math.sin(sideslipRad);

    this.body.resetForces(true);
    this.body.resetTorques(true);
    this.totalForce.set(0, 0, 0);
    this.groundForce.set(0, 0, 0);

    const gearResult = this.applyLandingGearForces(
      stepDt,
      inputs,
      groundSpeedMps,
      sideForceN
    );
    const bellyClearance = this.bodyPosition.y - this.hullHalfHeight - terrainY;
    const onGround = inputs.gearDown
      ? gearResult.contacts > 0
      : bellyClearance <= 0.18 && Math.abs(this.worldVelocity.y) < 6;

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

    this.euler.setFromQuaternion(this.q, 'YXZ');
    const pitchDeg = (this.euler.x * 180) / Math.PI;
    const rollDeg = (-this.euler.z * 180) / Math.PI;
    if (onGround && (Math.abs(rollDeg) > 42 || Math.abs(pitchDeg) > 35)) {
      this.crashed = true;
      this.crashReason = 'Wing/tail strike on ground';
    }
    if (!inputs.gearDown && bellyClearance <= 0.18 && groundSpeedKts > 15) {
      this.crashed = true;
      this.crashReason = 'Gear-up belly impact';
    }

    const flapIndex = clamp(inputs.flapsIndex, 0, 3);
    const cl = liftCoefficient(this.spec, angleOfAttackRad, flapIndex);
    const coefficients = liftDragCoefficients(
      this.spec,
      cl,
      angleOfAttackRad,
      mach,
      flapIndex,
      inputs.gearDown,
      inputs.spoilers,
      altitudeAglM
    );

    const liftN = dynamicPressurePa * this.spec.wingAreaM2 * coefficients.liftCoefficient;
    const dragN = dynamicPressurePa * this.spec.wingAreaM2 * coefficients.dragCoefficient;

    // Engine spool is modelled as a first-order response. The propeller and
    // turbofan then produce different thrust-versus-speed curves.
    const targetPower =
      inputs.engineOn && inputs.batteryOn && this.fuelKg > 0 && !this.crashed
        ? clamp(inputs.throttle, 0, 1)
        : 0;
    const spoolTime = targetPower > this.currentPowerFraction
      ? this.spec.engineSpoolUpSec
      : this.spec.engineSpoolDownSec;
    this.currentPowerFraction +=
      (targetPower - this.currentPowerFraction) *
      (1 - Math.exp(-stepDt / Math.max(0.1, spoolTime)));
    this.currentPowerFraction = clamp(this.currentPowerFraction, 0, 1);

    if (inputs.engineOn && this.fuelKg > 0) {
      const normalizedFuelFlow = 0.05 + 0.95 * Math.pow(this.currentPowerFraction, 1.25);
      this.fuelKg = Math.max(
        0,
        this.fuelKg - this.spec.fuelBurnKgPerSec * normalizedFuelFlow * stepDt
      );
    }

    const thrustN =
      this.spec.propulsionType === 'propeller'
        ? propellerThrustN(
            this.spec,
            atmosphere.densityKgM3,
            Math.max(0, forwardAirSpeed),
            this.currentPowerFraction
          )
        : turbofanThrustN(
            this.spec,
            atmosphere.pressureRatio,
            mach,
            this.currentPowerFraction
          );

    let propwashMps = 0;
    if (
      this.spec.propulsionType === 'propeller' &&
      thrustN > 1 &&
      this.spec.propellerDiameterM > 0
    ) {
      const diskArea = Math.PI * Math.pow(this.spec.propellerDiameterM / 2, 2);
      const inducedVelocity = Math.sqrt(
        thrustN / (2 * Math.max(0.15, atmosphere.densityKgM3) * diskArea)
      );
      propwashMps = 0.62 * inducedVelocity;
    }
    const tailAirspeed = Math.sqrt(
      Math.pow(forwardAirSpeed + propwashMps, 2) +
      sideAirSpeed * sideAirSpeed +
      this.localAirVelocity.y * this.localAirVelocity.y
    );
    const tailDynamicPressurePa =
      0.5 * atmosphere.densityKgM3 * tailAirspeed * tailAirspeed;

    // Lift is perpendicular to the local relative airflow and aligned with the
    // aircraft's normal wing direction. Drag always opposes relative airflow.
    this.airDirection.copy(this.airVelocity);
    if (airspeedMps > 0.25) {
      this.airDirection.multiplyScalar(1 / airspeedMps);
      this.liftDirection.copy(this.upWorld)
        .addScaledVector(this.airDirection, -this.upWorld.dot(this.airDirection));
      if (this.liftDirection.lengthSq() > 1e-6) {
        this.liftDirection.normalize();
        if (this.liftDirection.dot(this.upWorld) < 0) this.liftDirection.negate();
        this.forceScratch.copy(this.liftDirection).multiplyScalar(liftN);
        this.totalForce.add(this.forceScratch);
      }
      this.totalForce.addScaledVector(this.airDirection, -dragN);
    }

    this.totalForce.addScaledVector(this.rightWorld, sideForceN);
    this.totalForce.addScaledVector(this.forwardWorld, thrustN);

    if (!this.crashed) {
      this.body.addForce(
        { x: this.totalForce.x, y: this.totalForce.y, z: this.totalForce.z },
        true
      );

      const moments = aerodynamicMoments(this.spec, {
        wingDynamicPressurePa: dynamicPressurePa,
        tailDynamicPressurePa,
        airspeedMps: Math.max(airspeedMps, tailAirspeed),
        angleOfAttackRad,
        sideslipRad,
        pitchRateRadSec: this.localAngularVelocity.x,
        yawRateRadSec: this.localAngularVelocity.y,
        rollRateRadSec: this.localAngularVelocity.z,
        elevator: inputs.elevator,
        aileron: inputs.aileron,
        rudder: inputs.rudder,
        onGround,
      });
      this.totalTorqueLocal.set(moments.pitchNm, moments.yawNm, moments.rollNm);
      this.totalTorqueWorld.copy(this.totalTorqueLocal).applyQuaternion(this.q);
      this.body.addTorque(
        {
          x: this.totalTorqueWorld.x,
          y: this.totalTorqueWorld.y,
          z: this.totalTorqueWorld.z,
        },
        true
      );
    }

    const verticalSpeedFpm = this.worldVelocity.y * MS_TO_FPM;
    const netForce = this.forceScratch.copy(this.totalForce).add(this.groundForce);
    const longitudinalAccelerationMps2 =
      netForce.dot(this.forwardWorld) / Math.max(1, this.spec.massKg) -
      GRAVITY * this.forwardWorld.y;

    const headingRad = Math.atan2(this.forwardWorld.x, -this.forwardWorld.z);
    let headingDeg = (headingRad * 180 / Math.PI + 360) % 360;
    if (!Number.isFinite(headingDeg)) headingDeg = 0;
    let trackDeg = headingDeg;
    if (groundSpeedKts > 3) {
      trackDeg = Math.atan2(this.worldVelocity.x, -this.worldVelocity.z) * 180 / Math.PI;
      if (trackDeg < 0) trackDeg += 360;
    }

    const normalSpecificForce =
      (this.totalForce.dot(this.upWorld) + this.groundForce.dot(this.upWorld)) /
      Math.max(1, this.spec.massKg * GRAVITY);
    const gForce = clamp(normalSpecificForce, -3, 6);
    const verticalSpeedForWarnings = this.worldVelocity.y * MS_TO_FPM;

    this.wasOnGround = onGround;
    this.prevVy = this.worldVelocity.y;

    return {
      iasKts,
      tasKts,
      groundSpeedKts,
      altitudeFt: this.bodyPosition.y * M_TO_FT,
      aglFt: altitudeAglM * M_TO_FT,
      verticalSpeedFpm,
      longitudinalAccelerationMps2,
      windSpeedKts: this.windVec.length() * MS_TO_KTS,
      headingDeg,
      trackDeg,
      pitchDeg,
      rollDeg,
      yawRateDegSec: (-this.localAngularVelocity.y * 180) / Math.PI,
      slipDeg: sideslipRad / DEG_TO_RAD,
      aoaDeg: angleOfAttackDeg,
      rpmPct: inputs.engineOn
        ? (this.spec.propulsionType === 'propeller' ? 24 : 28) +
          (this.spec.propulsionType === 'propeller' ? 76 : 72) * Math.pow(this.currentPowerFraction, 0.45)
        : 0,
      fuelPct: (this.fuelKg / this.spec.fuelCapacityKg) * 100,
      gForce,
      onGround,
      stallWarning:
        (!onGround && (
          Math.abs(angleOfAttackDeg) >= this.spec.stallAngleDeg ||
          iasKts < this.spec.stallSpeedKts * 1.05
        )),
      overspeedWarning: iasKts > this.spec.vNeKts,
      terrainWarning:
        !onGround &&
        altitudeAglM * M_TO_FT < 400 &&
        verticalSpeedForWarnings < -1200 &&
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
