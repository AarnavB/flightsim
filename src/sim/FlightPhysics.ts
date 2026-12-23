import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import { AircraftSpec, ControlInputs, WeatherPreset } from '../types/sim';
import { getTerrainHeight } from '../world/noise';

const KTS_TO_MS = 0.514444;
const MS_TO_KTS = 1.94384;
const M_TO_FT = 3.28084;
const MS_TO_FPM = 196.8504;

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
  public body: RAPIER.RigidBody;
  private collider: RAPIER.Collider;
  private spec: AircraftSpec;
  private world: RAPIER.World;
  private rapier: typeof RAPIER;

  private windVec = new THREE.Vector3(0, 0, 0);
  private currentThrustRatio = 0;
  private fuelKg: number;
  private wasOnGround = true;
  private prevVy = 0;
  private crashed = false;
  private crashReason: string | undefined;
  private lastTouchdownFpm: number | undefined;

  // Reusable math objects to avoid GC pressure in 60Hz loop
  private q = new THREE.Quaternion();
  private invQ = new THREE.Quaternion();
  private worldVel = new THREE.Vector3();
  private airVel = new THREE.Vector3();
  private localVel = new THREE.Vector3();
  private angVel = new THREE.Vector3();
  private localAngVel = new THREE.Vector3();
  private localForward = new THREE.Vector3();
  private localRight = new THREE.Vector3();
  private localUp = new THREE.Vector3();
  private totalForce = new THREE.Vector3();
  private totalTorque = new THREE.Vector3();
  private euler = new THREE.Euler(0, 0, 0, 'YXZ');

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
      this.windVec.set(7.5, 0, 2.5); // ~15 kt crosswind
    } else if (weather === 'overcast') {
      this.windVec.set(3.5, 0, -2.0);
    } else if (weather === 'scattered') {
      this.windVec.set(2.0, 0, 1.0);
    }

    const headingRad = (headingDeg * Math.PI) / 180;
    const spawnQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -headingRad);

    const rbDesc = rapier.RigidBodyDesc.dynamic()
      .setTranslation(spawnPos.x, spawnPos.y, spawnPos.z)
      .setRotation({ x: spawnQ.x, y: spawnQ.y, z: spawnQ.z, w: spawnQ.w })
      .setLinearDamping(0.01)
      .setAngularDamping(0.35)
      .setCanSleep(false);

    this.body = world.createRigidBody(rbDesc);

    // Main fuselage + gear compound collider with realistic tire rolling friction (0.012)
    const halfW = spec.wingspanM * 0.22;
    const halfL = spec.lengthM * 0.35;
    const halfH = spec.gearHeight * 0.5;
    const colDesc = rapier.ColliderDesc.cuboid(halfW, halfH, halfL)
      .setMass(spec.massKg)
      .setFriction(0.012)
      .setFrictionCombineRule(rapier.CoefficientCombineRule.Min)
      .setRestitution(0.02)
      .setTranslation(0, -halfH * 0.8, 0);
    this.collider = world.createCollider(colDesc, this.body);

    // Set initial velocity if airborne
    if (initialSpeedKts > 5) {
      const speedMs = initialSpeedKts * KTS_TO_MS;
      const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(spawnQ);
      this.body.setLinvel({ x: fwd.x * speedMs, y: -1.5, z: fwd.z * speedMs }, true);
      this.currentThrustRatio = 0.55;
    }
  }

  public step(dt: number, inputs: ControlInputs): PhysicsStepOutput {
    const pos = this.body.translation();
    const rot = this.body.rotation();
    this.q.set(rot.x, rot.y, rot.z, rot.w);
    this.invQ.copy(this.q).invert();

    const lv = this.body.linvel();
    this.worldVel.set(lv.x, lv.y, lv.z);
    const av = this.body.angvel();
    this.angVel.set(av.x, av.y, av.z);

    // Terrain height & AGL
    const groundY = getTerrainHeight(pos.x, pos.z);
    const aglMeters = Math.max(0, pos.y - this.spec.gearHeight - groundY);
    const onGround = aglMeters < 0.45 && Math.abs(this.worldVel.y) < 4.5;

    // Detect touchdown & crash
    if (onGround && !this.wasOnGround) {
      const vSpeedFpm = Math.abs(this.prevVy * MS_TO_FPM);
      this.lastTouchdownFpm = Math.round(vSpeedFpm);
      if (!inputs.gearDown && this.worldVel.length() > 15) {
        this.crashed = true;
        this.crashReason = 'Gear-up belly impact';
      } else if (vSpeedFpm > 1650) {
        this.crashed = true;
        this.crashReason = `Hard landing (${Math.round(vSpeedFpm)} fpm)`;
      }
    }
    this.wasOnGround = onGround;
    this.prevVy = this.worldVel.y;

    // Check excessive bank/pitch on ground
    this.euler.setFromQuaternion(this.q, 'YXZ');
    const pitchDeg = (this.euler.x * 180) / Math.PI;
    const rollDeg = (-this.euler.z * 180) / Math.PI;
    if (onGround && (Math.abs(rollDeg) > 42 || Math.abs(pitchDeg) > 35)) {
      this.crashed = true;
      this.crashReason = 'Wing/tail strike on ground';
    }

    // Airspeed relative to wind
    this.airVel.copy(this.worldVel).sub(this.windVec);
    this.localVel.copy(this.airVel).applyQuaternion(this.invQ);
    this.localAngVel.copy(this.angVel).applyQuaternion(this.invQ);

    const vForward = -this.localVel.z;
    const vRight = this.localVel.x;
    const vUp = this.localVel.y;
    const tasMs = this.airVel.length();

    // ISA Air Density
    const altMeters = Math.max(0, pos.y);
    const rho = 1.225 * Math.exp(-altMeters / 8500);
    const iasMs = tasMs * Math.sqrt(rho / 1.225);
    const iasKts = iasMs * MS_TO_KTS;
    const tasKts = tasMs * MS_TO_KTS;
    const groundSpeedKts = Math.hypot(this.worldVel.x, this.worldVel.z) * MS_TO_KTS;

    // Engine & Fuel
    const targetThrust = inputs.engineOn && this.fuelKg > 0 && !this.crashed ? inputs.throttle : 0;
    this.currentThrustRatio += (targetThrust - this.currentThrustRatio) * Math.min(1, dt * 2.2);
    if (inputs.engineOn && this.fuelKg > 0) {
      this.fuelKg = Math.max(0, this.fuelKg - this.spec.fuelBurnKgPerSec * (0.15 + 0.85 * this.currentThrustRatio) * dt);
    }

    // Aerodynamic Angles
    const effForward = Math.max(vForward, 1.0);
    const aoaRad = Math.atan2(-vUp, effForward);
    const aoaDeg = (aoaRad * 180) / Math.PI;
    const slipRad = Math.atan2(vRight, effForward);
    const slipDeg = (slipRad * 180) / Math.PI;

    // Dynamic pressure
    const qDyn = 0.5 * rho * tasMs * tasMs;
    const S = this.spec.wingAreaM2;

    // Lift Coefficient with Flaps & Stall
    const flapBonus = inputs.flapsIndex * 0.22;
    const critAoa = 0.28; // ~16 deg
    let cL = this.spec.cL0 + this.spec.cLAlpha * aoaRad + flapBonus;
    let isStalling = false;
    if (Math.abs(aoaRad) > critAoa && iasKts > 20 && !onGround) {
      isStalling = true;
      const excess = Math.abs(aoaRad) - critAoa;
      cL *= Math.max(0.25, 1 - excess * 2.8);
    }
    cL = Math.max(-this.spec.cLMax, Math.min(this.spec.cLMax + flapBonus, cL));

    // Drag Coefficient
    const gearDrag = inputs.gearDown ? 0.024 : 0;
    const flapDrag = inputs.flapsIndex * 0.018;
    const spoilerDrag = inputs.spoilers ? 0.065 : 0;
    const cD = this.spec.cD0 + gearDrag + flapDrag + spoilerDrag + this.spec.inducedDragK * cL * cL;

    // Compute World Axes of Aircraft
    this.localForward.set(0, 0, -1).applyQuaternion(this.q);
    this.localRight.set(1, 0, 0).applyQuaternion(this.q);
    this.localUp.set(0, 1, 0).applyQuaternion(this.q);

    this.totalForce.set(0, 0, 0);

    // 1. Thrust Force (lapses with air density)
    const thrustN = this.spec.maxThrustN * this.currentThrustRatio * Math.pow(rho / 1.225, 0.7);
    this.totalForce.addScaledVector(this.localForward, thrustN);

    // 2. Lift Force (along localUp, scaled gently above 5 m/s)
    const liftN = qDyn * S * cL;
    this.totalForce.addScaledVector(this.localUp, liftN);

    // 3. Drag Force (opposite airVel)
    if (tasMs > 0.2) {
      const dragN = qDyn * S * cD;
      this.totalForce.addScaledVector(this.airVel, -dragN / tasMs);
    }

    // 4. Sideforce (fuselage weathervane side drag)
    const sideForceN = -qDyn * S * 0.45 * Math.sin(slipRad);
    this.totalForce.addScaledVector(this.localRight, sideForceN);

    // 5. Ground Handling Forces (Brakes & Lateral Tire Grip)
    if (onGround) {
      this.collider.setFriction(inputs.parkingBrake || inputs.brakes ? 0.65 : 0.012);

      // Strong lateral tire friction to prevent ice-skating
      const sideGrip = -vRight * this.spec.massKg * 4.5;
      this.totalForce.addScaledVector(this.localRight, sideGrip);

      // Wheel brakes / Parking brake
      if (inputs.parkingBrake || inputs.brakes) {
        const brakeDecel = inputs.parkingBrake ? 8.5 : 5.5;
        const brakeForce = -Math.sign(vForward) * Math.min(Math.abs(vForward) * 3.0, brakeDecel) * this.spec.massKg;
        this.totalForce.addScaledVector(this.localForward, brakeForce);
      } else if (this.currentThrustRatio < 0.05 && Math.abs(vForward) < 25) {
        // Gentle rolling resistance
        this.totalForce.addScaledVector(this.localForward, -vForward * this.spec.massKg * 0.03);
      }
    } else {
      this.collider.setFriction(0.012);
    }

    // Apply total force to Rapier RigidBody
    this.body.resetForces(true);
    this.body.resetTorques(true);

    if (!this.crashed) {
      this.body.addForce({ x: this.totalForce.x, y: this.totalForce.y, z: this.totalForce.z }, true);
    }

    // === AERODYNAMIC & GROUND CONTROL TORQUES ===
    // Effectiveness scales with dynamic pressure (or ground speed for rudder/nosewheel)
    const airAuthority = Math.min(1.0, Math.pow(iasKts / Math.max(this.spec.vRotateKts * 0.75, 35), 1.5));
    const groundSteerAuthority = onGround ? Math.min(1.0, Math.abs(vForward) / 8) : 0;

    // Inertia approximation for scaling torques cleanly across aircraft sizes
    const Ipitch = this.spec.massKg * (this.spec.lengthM * this.spec.lengthM) * 0.09;
    const Iroll = this.spec.massKg * (this.spec.wingspanM * this.spec.wingspanM) * 0.06;
    const Iyaw = this.spec.massKg * (this.spec.wingspanM * this.spec.wingspanM) * 0.11;

    // Pitch torque (+X = nose up)
    const pitchCmd = inputs.pitch * this.spec.pitchAuthority * airAuthority * 1.45;
    const pitchStab = -aoaRad * 0.85 * airAuthority;
    const pitchDamp = -this.localAngVel.x * (1.8 + 1.5 * airAuthority);
    const tauX = Ipitch * (pitchCmd + pitchStab + pitchDamp);

    // Roll torque (-Z = roll right)
    const rollCmd = -inputs.roll * this.spec.rollAuthority * airAuthority * 2.1;
    const rollDihedral = slipRad * 0.55 * airAuthority;
    const rollDamp = -this.localAngVel.z * (2.2 + 2.0 * airAuthority);
    const tauZ = Iroll * (rollCmd + rollDihedral + rollDamp);

    // Yaw torque (-Y = yaw right)
    const yawCmd = -inputs.yaw * this.spec.yawAuthority * (onGround ? groundSteerAuthority * 1.3 : airAuthority * 0.95);
    const yawStab = -slipRad * 1.15 * airAuthority;
    const yawDamp = -this.localAngVel.y * (1.9 + 1.8 * airAuthority);
    const tauY = Iyaw * (yawCmd + yawStab + yawDamp);

    this.totalTorque.set(tauX, tauY, tauZ).applyQuaternion(this.q);
    if (!this.crashed) {
      this.body.addTorque({ x: this.totalTorque.x, y: this.totalTorque.y, z: this.totalTorque.z }, true);
    }

    // Heading & Track in degrees (0 = North/-Z, 90 = East/+X)
    let headingDeg = ((-this.euler.y * 180) / Math.PI) % 360;
    if (headingDeg < 0) headingDeg += 360;

    let trackDeg = headingDeg;
    if (groundSpeedKts > 3) {
      trackDeg = (Math.atan2(this.worldVel.x, -this.worldVel.z) * 180) / Math.PI;
      if (trackDeg < 0) trackDeg += 360;
    }

    const verticalSpeedFpm = this.worldVel.y * MS_TO_FPM;
    const gForce = Math.max(-3, Math.min(6, (liftN / (this.spec.massKg * 9.81)) * Math.cos(this.euler.z)));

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
      gForce: onGround ? 1.0 : gForce,
      onGround,
      stallWarning: isStalling || (!onGround && iasKts < this.spec.stallSpeedKts * 1.05 && aglMeters > 10),
      overspeedWarning: iasKts > this.spec.vNeKts,
      terrainWarning: !onGround && aglMeters * M_TO_FT < 400 && verticalSpeedFpm < -1200 && !inputs.gearDown,
      crashed: this.crashed,
      crashReason: this.crashReason,
      touchdownFpm: this.lastTouchdownFpm,
    };
  }

  public destroy(): void {
    this.world.removeRigidBody(this.body);
  }
}
