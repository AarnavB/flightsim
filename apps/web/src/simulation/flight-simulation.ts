import { C172P_CONFIGURATION, validateAircraftConfiguration, type AircraftConfiguration } from "./aircraft-config";
import { AircraftSystemsManager, type AircraftSystemsSnapshot } from "./aircraft-systems";
import { StartupStateMachine, type StartupGuideSnapshot } from "./startup-state-machine";
import { EnvironmentalSystem } from "./environmental-system";
import { PropulsionSystem } from "./propulsion-system";

export type SpawnPreset = "runway" | "parking" | "northgate" | "airborne";
export interface FlightControls { pitch: number; roll: number; yaw: number; throttle: number; brake: number; flaps: number; pitchTrim: number }
export interface EnvironmentConfiguration {
  temperatureC: number; pressureHpa: number; windEastMps: number; windNorthMps: number; visibilityKm: number;
}
export interface Vec3 { x: number; y: number; z: number }
export interface FlightQuaternion { x: number; y: number; z: number; w: number }
type Quaternion = FlightQuaternion;

export interface ControlSurfaceState {
  elevatorRad: number;
  leftAileronRad: number;
  rightAileronRad: number;
  rudderRad: number;
  flapRad: number;
  flapPosition: number;
  flapTarget: number;
}

export interface FlightSnapshot {
  sequence: number; timestamp: number; position: Vec3; velocityRender: Vec3; orientation: FlightQuaternion; pitchTrim: number;
  controlSurfaces: ControlSurfaceState; angularVelocityBody: Vec3; headingDeg: number; pitchDeg: number; bankDeg: number;
  speed: number; throttle: number; powered: boolean; paused: boolean; onGround: boolean; climbRate: number;
  liftN: number; dragN: number; thrustN: number; brake: number; brakeForceN: number;
  spawn: SpawnPreset; droppedSteps: number; airspeedKts: number; groundSpeedKts: number;
  altitudeFt: number; verticalSpeedFpm: number; angleOfAttackDeg: number; sideslipDeg: number;
  stalled: boolean; densityKgM3: number; temperatureC: number; pressureHpa: number;
  systems: AircraftSystemsSnapshot; startup: StartupGuideSnapshot;
}

export const DEFAULT_ENVIRONMENT: EnvironmentConfiguration = {
  temperatureC: 15, pressureHpa: 1013.25, windEastMps: 0, windNorthMps: 0, visibilityKm: 10
};
const GRAVITY = 9.80665;
const GALLONS_TO_LITRES = 3.785411784;
const METRES_PER_SECOND_TO_KNOTS = 1.943844492;
const METRES_TO_FEET = 3.280839895;
const RAD_TO_DEG = 180 / Math.PI;

const clamp = (value: number, low: number, high: number): number =>
  Number.isFinite(value) ? Math.max(low, Math.min(high, value)) : 0;
const smoothstep = (edge0: number, edge1: number, value: number): number => {
  const t = clamp((value - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
};
const add = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
const scale = (v: Vec3, k: number): Vec3 => ({ x: v.x * k, y: v.y * k, z: v.z * k });
const dot = (a: Vec3, b: Vec3): number => a.x * b.x + a.y * b.y + a.z * b.z;
const cross = (a: Vec3, b: Vec3): Vec3 => ({
  x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x
});
const magnitude = (v: Vec3): number => Math.sqrt(dot(v, v));
const approach = (current: number, target: number, maxDelta: number): number =>
  current + clamp(target - current, -maxDelta, maxDelta);
const finiteVector = (v: Vec3): boolean =>
  Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z);
const finiteQuaternion = (q: Quaternion): boolean =>
  Number.isFinite(q.x) && Number.isFinite(q.y) && Number.isFinite(q.z) && Number.isFinite(q.w);
const multiplyQuaternion = (a: Quaternion, b: Quaternion): Quaternion => ({
  x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
  y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
  z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
  w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z
});
const normaliseQuaternion = (q: Quaternion): Quaternion => {
  if (!finiteQuaternion(q)) return q;
  const length = Math.hypot(q.x, q.y, q.z, q.w);
  if (!Number.isFinite(length)) return q;
  if (length < 1e-12) return { x: 0, y: 0, z: 0, w: 1 };
  return { x: q.x / length, y: q.y / length, z: q.z / length, w: q.w / length };
};
const axisAngle = (axis: Vec3, angle: number): Quaternion => {
  const half = angle / 2;
  const sine = Math.sin(half);
  return { x: axis.x * sine, y: axis.y * sine, z: axis.z * sine, w: Math.cos(half) };
};
const rotate = (q: Quaternion, v: Vec3): Vec3 => {
  const u = { x: q.x, y: q.y, z: q.z };
  const t = scale(cross(u, v), 2);
  return add(v, add(scale(t, q.w), cross(u, t)));
};
const inverseRotate = (q: Quaternion, v: Vec3): Vec3 =>
  rotate({ x: -q.x, y: -q.y, z: -q.z, w: q.w }, v);
const orientationFromAttitude = (heading: number, pitch: number, roll: number): Quaternion =>
  normaliseQuaternion(multiplyQuaternion(
    axisAngle({ x: 0, y: 0, z: 1 }, heading),
    multiplyQuaternion(axisAngle({ x: 0, y: 1, z: 0 }, pitch), axisAngle({ x: 1, y: 0, z: 0 }, roll))
  ));
const attitudeFromOrientation = (q: Quaternion) => {
  const roll = Math.atan2(2 * (q.w * q.x + q.y * q.z), 1 - 2 * (q.x * q.x + q.y * q.y));
  const pitch = Math.asin(clamp(2 * (q.w * q.y - q.z * q.x), -1, 1));
  const yaw = Math.atan2(2 * (q.w * q.z + q.x * q.y), 1 - 2 * (q.y * q.y + q.z * q.z));
  return { roll, pitch, heading: (yaw + Math.PI * 2) % (Math.PI * 2) };
};
const nedToRender = (v: Vec3): Vec3 => ({ x: v.y, y: -v.z, z: -v.x });
const renderToNed = (v: Vec3): Vec3 => ({ x: -v.z, y: v.x, z: -v.y });

export class FlightSimulation {
  readonly configuration: AircraftConfiguration;
  systems: AircraftSystemsManager;
  readonly startup = new StartupStateMachine();
  readonly environmentSystem = new EnvironmentalSystem(DEFAULT_ENVIRONMENT);
  readonly propulsion = new PropulsionSystem();
  get environment(): EnvironmentConfiguration { return this.environmentSystem.getSnapshot(); }
  get paused(): boolean { return this.pausedState; }
  private controls: FlightControls = { pitch: 0, roll: 0, yaw: 0, throttle: 0, brake: 0, flaps: 0, pitchTrim: 0 };
  private surfaceState: ControlSurfaceState = {
    elevatorRad: 0, leftAileronRad: 0, rightAileronRad: 0, rudderRad: 0,
    flapRad: 0, flapPosition: 0, flapTarget: 0
  };
  private lastLiftN = 0;
  private lastDragN = 0;
  private lastThrustN = 0;
  private lastBrakeForceN = 0;
  private position: Vec3;
  private bodyVelocity: Vec3;
  private orientation: Quaternion = orientationFromAttitude(0, 0, 0);
  private angularVelocity: Vec3 = { x: 0, y: 0, z: 0 };
  private pausedState = false;
  private sequence = 0;
  private droppedSteps = 0;
  private spawn: SpawnPreset = "runway";

  constructor(configuration: AircraftConfiguration = C172P_CONFIGURATION, spawn: SpawnPreset = "runway") {
    const configurationErrors = validateAircraftConfiguration(configuration);
    if (configurationErrors.length > 0) throw new Error("Invalid aircraft configuration: " + configurationErrors.join(" "));
    this.configuration = configuration;
    this.systems = new AircraftSystemsManager(configuration);
    this.position = { x: 0, y: 1.4, z: 420 };
    this.bodyVelocity = { x: 0, y: 0, z: 0 };
    this.setSpawn(spawn);
  }

  setControls(controls: Partial<FlightControls>): void {
    this.controls = {
      pitch: clamp(controls.pitch ?? this.controls.pitch, -1, 1),
      roll: clamp(controls.roll ?? this.controls.roll, -1, 1),
      yaw: clamp(controls.yaw ?? this.controls.yaw, -1, 1),
      throttle: clamp(controls.throttle ?? this.controls.throttle, 0, 1),
      brake: clamp(controls.brake ?? this.controls.brake, 0, 1),
      flaps: this.nearestFlapDetent(controls.flaps ?? this.controls.flaps),
      pitchTrim: clamp(controls.pitchTrim ?? this.controls.pitchTrim, -1, 1)
    };
  }

  private nearestFlapDetent(value: number): number {
    const requested = clamp(value, 0, 1);
    return this.configuration.controlSurfaces.flapDetents.reduce((nearest, detent) =>
      Math.abs(detent - requested) < Math.abs(nearest - requested) ? detent : nearest,
    this.configuration.controlSurfaces.flapDetents[0]);
  }

  setEnvironment(next: Partial<EnvironmentConfiguration>): void {
    this.environmentSystem.configure(next);
  }

  setDroppedSteps(value: number): void { this.droppedSteps = Math.max(0, Math.floor(value)); }
  setPaused(paused: boolean): void { this.pausedState = paused; }
  togglePaused(): void { this.pausedState = !this.pausedState; }
  toggleMaster(): void { this.systems.toggleMaster(); }
  toggleAlternator(): void { this.systems.toggleAlternator(); }
  toggleFuel(): void { this.systems.toggleFuel(); }
  toggleIgnition(): void { this.systems.toggleIgnition(); }
  toggleAvionics(): void { this.systems.toggleAvionics(); }
  requestEngineStart(): boolean { return this.systems.requestEngineStart(); }
  requestApuStart(): boolean { return this.systems.requestApuStart(); }
  shutdownApu(): void { this.systems.shutdownApu(); }
  shutdownEngines(): void { this.systems.shutdownEngines(); }
  injectEngineFailure(index = 0): void { this.systems.injectEngineFailure(index); }
  injectApuFailure(): void { this.systems.injectApuFailure(); }
  togglePower(): void { this.toggleMaster(); }

  setSpawn(preset: SpawnPreset): void {
    this.systems = new AircraftSystemsManager(this.configuration);
    this.pausedState = false;
    this.spawn = preset;
    this.position = preset === "parking" ? { x: 42, y: 1.4, z: 420 } :
      preset === "northgate" ? { x: 0, y: 1.4, z: -7_580 } :
      preset === "airborne" ? { x: 0, y: 170, z: 0 } : { x: 0, y: 1.4, z: 420 };
    // Airborne test spawn is a trimmed, roughly 113-knot level-flight state.
    // Match body-Z velocity to the selected trim angle so the initial flight
    // path is approximately level. The higher reference AoA supplies enough
    // lift at the slightly reduced speed reached during the cold-start sequence.
    this.bodyVelocity = preset === "airborne" ? {
      x: 58, y: 0, z: 58 * Math.tan(this.configuration.trimAngleOfAttackRad)
    } : { x: 0, y: 0, z: 0 };
    this.orientation = orientationFromAttitude(0, preset === "airborne" ? this.configuration.trimAngleOfAttackRad : 0, 0);
    this.angularVelocity = { x: 0, y: 0, z: 0 };
    this.controls = { pitch: 0, roll: 0, yaw: 0, throttle: 0, brake: 0, flaps: 0, pitchTrim: 0 };
    this.surfaceState = {
      elevatorRad: 0, leftAileronRad: 0, rightAileronRad: 0, rudderRad: 0,
      flapRad: 0, flapPosition: 0, flapTarget: 0
    };
    this.lastLiftN = 0;
    this.lastDragN = 0;
    this.lastThrustN = 0;
    this.lastBrakeForceN = 0;
    this.sequence = 0;
  }

  reset(): void {
    this.pausedState = false;
    this.droppedSteps = 0;
    this.setSpawn(this.spawn);
  }

  step(dt: number): void {
    if (this.pausedState || !Number.isFinite(dt) || dt <= 0) return;
    const step = Math.min(dt, 1 / 60);
    const previousState = {
      position: { ...this.position },
      bodyVelocity: { ...this.bodyVelocity },
      orientation: { ...this.orientation },
      angularVelocity: { ...this.angularVelocity },
      surfaceState: { ...this.surfaceState },
      liftN: this.lastLiftN,
      dragN: this.lastDragN,
      thrustN: this.lastThrustN,
      brakeForceN: this.lastBrakeForceN
    };
    this.systems.update(step, this.controls.throttle);

    const surfaceConfig = this.configuration.controlSurfaces;
    this.surfaceState.elevatorRad = approach(
      this.surfaceState.elevatorRad,
      -(this.controls.pitch + this.controls.pitchTrim * 0.4) * surfaceConfig.elevatorMaxDeflectionRad,
      surfaceConfig.elevatorRateRadPerSecond * step
    );
    this.surfaceState.leftAileronRad = approach(
      this.surfaceState.leftAileronRad,
      this.controls.roll * surfaceConfig.aileronMaxDeflectionRad,
      surfaceConfig.aileronRateRadPerSecond * step
    );
    this.surfaceState.rightAileronRad = approach(
      this.surfaceState.rightAileronRad,
      -this.controls.roll * surfaceConfig.aileronMaxDeflectionRad,
      surfaceConfig.aileronRateRadPerSecond * step
    );
    this.surfaceState.rudderRad = approach(
      this.surfaceState.rudderRad,
      this.controls.yaw * surfaceConfig.rudderMaxDeflectionRad,
      surfaceConfig.rudderRateRadPerSecond * step
    );
    this.surfaceState.flapPosition = approach(
      this.surfaceState.flapPosition,
      this.controls.flaps,
      surfaceConfig.flapRatePerSecond * step
    );
    this.surfaceState.flapTarget = this.controls.flaps;
    this.surfaceState.flapRad = this.surfaceState.flapPosition * surfaceConfig.flapMaxDeflectionRad;

    const config = this.configuration;
    const density = this.environmentSystem.densityKgM3;
    const environment = this.environmentSystem.getSnapshot();
    const windRender = { x: environment.windEastMps, y: 0, z: -environment.windNorthMps };
    const windNed = renderToNed(windRender);
    const windBody = inverseRotate(this.orientation, windNed);
    const airVelocity = add(this.bodyVelocity, scale(windBody, -1));
    const airspeed = magnitude(airVelocity);
    const safeAirspeed = Math.max(0.1, airspeed);
    const alpha = Math.atan2(airVelocity.z, Math.max(0.1, airVelocity.x));
    const beta = Math.asin(clamp(airVelocity.y / safeAirspeed, -1, 1));
    const qbar = 0.5 * density * airspeed * airspeed;
    const aspectRatio = config.aspectRatio;
    const flapPosition = this.surfaceState.flapPosition;
    const rawCl = 5.1 * alpha + surfaceConfig.flapLiftCoefficientIncrement * flapPosition;
    const stallAlpha = 0.27;
    // Smoothly blend into the post-stall lift reduction instead of switching
    // abruptly at one angle. The threshold is an approximation, not a POH value.
    const stallBlend = smoothstep(stallAlpha, stallAlpha + 0.22, Math.abs(alpha));
    const cl = clamp(rawCl, -0.85, 1.35) * (1 - 0.38 * stallBlend);
    const inducedDrag = cl * cl / (Math.PI * 0.82 * aspectRatio);
    const parasiteDrag = 0.032;
    const cd = parasiteDrag + inducedDrag + stallBlend * 0.12 +
      surfaceConfig.flapDragCoefficientIncrement * flapPosition;
    const dragMagnitude = qbar * config.wingAreaM2 * cd;
    const liftMagnitude = qbar * config.wingAreaM2 * cl;
    const sideMagnitude = -beta * qbar * config.wingAreaM2 * 0.72;
    const aerodynamic = add(
      scale(airVelocity, -dragMagnitude / safeAirspeed),
      { x: 0, y: sideMagnitude, z: -liftMagnitude }
    );

    const engineState = this.systems.engine;
    const engine = {
      state: engineState.state,
      powerW: engineState.state === "running" ? config.engine.maximumPowerW * engineState.powerFraction : 0
    };
    const thrust = this.propulsion.calculateThrust(config, engine, airspeed);
    // Wheel braking acts opposite the horizontal ground track and only while
    // supported by the runway. Convert the NED braking vector to body axes so
    // heading/bank cannot turn wheel braking into an unintended side force.
    const onRunway = this.position.y <= 1.401;
    const groundVelocityNed = rotate(this.orientation, this.bodyVelocity);
    const horizontalGroundSpeed = Math.hypot(groundVelocityNed.x, groundVelocityNed.y);
    const maximumBrakeDeceleration = 4.2; // m/s², bounded educational test-sim value
    const requestedBrakeForce = onRunway
      ? config.massKg * maximumBrakeDeceleration * this.controls.brake
      : 0;
    // Do not let a large brake step reverse the aircraft at very low speed.
    const brakeForceMagnitude = horizontalGroundSpeed > 1e-4
      ? Math.min(requestedBrakeForce, config.massKg * horizontalGroundSpeed / step)
      : 0;
    const brakeForceNed = horizontalGroundSpeed > 1e-4
      ? {
          x: -groundVelocityNed.x / horizontalGroundSpeed * brakeForceMagnitude,
          y: -groundVelocityNed.y / horizontalGroundSpeed * brakeForceMagnitude,
          z: 0
        }
      : { x: 0, y: 0, z: 0 };
    const brakeForceBody = inverseRotate(this.orientation, brakeForceNed);
    const elevator = -this.surfaceState.elevatorRad / surfaceConfig.elevatorMaxDeflectionRad;
    const aileron = (this.surfaceState.leftAileronRad - this.surfaceState.rightAileronRad) /
      (2 * surfaceConfig.aileronMaxDeflectionRad);
    const rudder = this.surfaceState.rudderRad / surfaceConfig.rudderMaxDeflectionRad;
    const p = this.angularVelocity.x;
    const q = this.angularVelocity.y;
    const r = this.angularVelocity.z;
    // Aerodynamic damping derivatives use non-dimensional body rates. The old
    // raw-rad/s coefficients made roll damping depend on the integrator step and
    // multiplied every moment by a second, unrelated dynamic-pressure gain.
    const rateReferenceSpeed = Math.max(12, airspeed);
    const pHat = p * config.wingSpanM / (2 * rateReferenceSpeed);
    const qHat = q * config.meanChordM / (2 * rateReferenceSpeed);
    const rHat = r * config.wingSpanM / (2 * rateReferenceSpeed);
    const rollMoment = qbar * config.wingAreaM2 * config.wingSpanM *
      (0.075 * aileron - 0.08 * beta - 1.4 * pHat);
    // Static stability is referenced to the aircraft's trimmed AoA, not zero AoA.
    // That prevents a stable level-flight state from receiving a constant nose-down
    // moment every time the pilot releases the elevator.
    const pitchMoment = qbar * config.wingAreaM2 * config.meanChordM *
      (0.42 * elevator - 0.92 * (alpha - config.trimAngleOfAttackRad) - 24 * qHat - 0.055 * flapPosition);
    const yawMoment = qbar * config.wingAreaM2 * config.wingSpanM *
      (0.032 * rudder - 0.14 * beta - 2.4 * rHat);
    const inertia = config.inertiaKgM2;
    const angularAcceleration = {
      x: (rollMoment + (inertia.pitch - inertia.yaw) * q * r) / inertia.roll,
      y: (pitchMoment + (inertia.yaw - inertia.roll) * p * r) / inertia.pitch,
      z: (yawMoment + (inertia.roll - inertia.pitch) * p * q) / inertia.yaw
    };
    // Dynamic pressure is already present in the aerodynamic moments. Applying a
    // second control-authority multiplier here double-counts airspeed and distorts
    // both pilot input and natural stability/damping.
    this.angularVelocity = add(this.angularVelocity, scale(angularAcceleration, step));

    // Exponential-map quaternion integration preserves body-rate rotation
    // over this fixed step without reconstructing the state from Euler angles.
    const angularSpeed = magnitude(this.angularVelocity);
    if (angularSpeed > 1e-8) {
      const deltaOrientation = axisAngle(
        scale(this.angularVelocity, 1 / angularSpeed),
        angularSpeed * step
      );
      this.orientation = normaliseQuaternion(multiplyQuaternion(this.orientation, deltaOrientation));
    }

    const gravityBody = inverseRotate(this.orientation, { x: 0, y: 0, z: GRAVITY });
    const coriolis = cross(this.angularVelocity, this.bodyVelocity);
    const forceBody = add(aerodynamic, add({ x: thrust, y: 0, z: 0 }, brakeForceBody));
    const accelerationBody = add(
      scale(forceBody, 1 / config.massKg),
      add(gravityBody, scale(coriolis, -1))
    );

    // Runway contact is a unilateral constraint in the navigation frame.
    // FRD body-Z is not the world vertical axis once the aircraft pitches or
    // banks. Cancel only world-down acceleration while supported by the
    // runway; preserve the horizontal acceleration needed to accelerate and
    // the negative-NED-Z component that lifts the aircraft away from ground.
    const velocityNedBeforeContact = rotate(this.orientation, this.bodyVelocity);
    const accelerationNed = rotate(this.orientation, accelerationBody);
    if (this.position.y <= 1.401 && velocityNedBeforeContact.z >= -0.05) {
      accelerationNed.z = Math.min(0, accelerationNed.z);
    }
    const constrainedAccelerationBody = inverseRotate(this.orientation, accelerationNed);
    this.bodyVelocity = add(this.bodyVelocity, scale(constrainedAccelerationBody, step));

    const velocityNed = rotate(this.orientation, this.bodyVelocity);
    const velocityRender = nedToRender(velocityNed);
    this.position = add(this.position, scale(velocityRender, step));
    if (this.position.y <= 1.4) {
      this.position.y = 1.4;
      // NED Z is positive down. Remove only the residual downward velocity
      // from contact; never zero body-Z or an upward take-off velocity.
      if (velocityNed.z > 0) velocityNed.z = 0;
      this.bodyVelocity = inverseRotate(this.orientation, velocityNed);
      this.angularVelocity = scale(this.angularVelocity, 0.94);
    }
    this.lastLiftN = Math.abs(liftMagnitude);
    this.lastDragN = dragMagnitude;
    this.lastThrustN = thrust;
    this.lastBrakeForceN = brakeForceMagnitude;

    const surfaceValues = Object.values(this.surfaceState);
    if (!finiteVector(this.position) || !finiteVector(this.bodyVelocity) ||
        !finiteVector(this.angularVelocity) || !finiteQuaternion(this.orientation) ||
        !surfaceValues.every(Number.isFinite) ||
        ![this.lastLiftN, this.lastDragN, this.lastThrustN, this.lastBrakeForceN].every(Number.isFinite)) {
      // Fail closed: never publish a corrupt pose. Hold the last finite state and
      // pause for diagnosis instead of allowing NaNs to reach the renderer.
      this.position = previousState.position;
      this.bodyVelocity = previousState.bodyVelocity;
      this.orientation = normaliseQuaternion(previousState.orientation);
      this.angularVelocity = previousState.angularVelocity;
      this.surfaceState = previousState.surfaceState;
      this.lastLiftN = previousState.liftN;
      this.lastDragN = previousState.dragN;
      this.lastThrustN = previousState.thrustN;
      this.lastBrakeForceN = previousState.brakeForceN;
      this.pausedState = true;
      this.controls = {
        pitch: 0, roll: 0, yaw: 0, throttle: 0, brake: 0,
        flaps: this.surfaceState.flapTarget, pitchTrim: 0
      };
    }
    this.sequence += 1;
  }

  getSnapshot(timestamp = performance.now()): FlightSnapshot {
    const systems = this.systems.getSnapshot();
    const attitude = attitudeFromOrientation(this.orientation);
    const environment = this.environmentSystem.getSnapshot();
    const density = this.environmentSystem.densityKgM3;
    const windRender = { x: environment.windEastMps, y: 0, z: -environment.windNorthMps };
    const airVelocity = add(this.bodyVelocity, scale(inverseRotate(this.orientation, renderToNed(windRender)), -1));
    const airspeedMps = magnitude(airVelocity);
    const velocityRender = nedToRender(rotate(this.orientation, this.bodyVelocity));
    const groundSpeed = magnitude(velocityRender);
    const alpha = Math.atan2(airVelocity.z, Math.max(0.1, airVelocity.x));
    const beta = Math.asin(clamp(airVelocity.y / Math.max(0.1, airspeedMps), -1, 1));
    const stalled = Math.abs(alpha) > 0.27 && airspeedMps > 12;
    return {
      sequence: this.sequence, timestamp,
      position: { ...this.position },
      pitchTrim: this.controls.pitchTrim,
      velocityRender: { ...velocityRender },
      orientation: { ...this.orientation },
      controlSurfaces: { ...this.surfaceState },
      angularVelocityBody: { ...this.angularVelocity },
      liftN: this.lastLiftN,
      dragN: this.lastDragN,
      thrustN: this.lastThrustN,
      brake: this.controls.brake,
      brakeForceN: this.lastBrakeForceN,
      headingDeg: attitude.heading * RAD_TO_DEG,
      pitchDeg: attitude.pitch * RAD_TO_DEG,
      bankDeg: attitude.roll * RAD_TO_DEG,
      speed: groundSpeed, throttle: this.controls.throttle,
      powered: systems.engine.state === "running", paused: this.pausedState,
      onGround: this.position.y <= 1.401, climbRate: velocityRender.y,
      spawn: this.spawn, droppedSteps: this.droppedSteps,
      airspeedKts: airspeedMps * METRES_PER_SECOND_TO_KNOTS * Math.sqrt(density / 1.225),
      groundSpeedKts: groundSpeed * METRES_PER_SECOND_TO_KNOTS,
      // Report height above the synthetic runway reference. The aircraft origin
      // sits 1.4 m above the ground at rest, so using raw Y displayed ~4.6 ft
      // before the aircraft had actually climbed.
      altitudeFt: Math.max(0, this.position.y - 1.4) * METRES_TO_FEET,
      verticalSpeedFpm: velocityRender.y * METRES_TO_FEET * 60,
      angleOfAttackDeg: alpha * RAD_TO_DEG,
      sideslipDeg: beta * RAD_TO_DEG, stalled, densityKgM3: density,
      temperatureC: environment.temperatureC, pressureHpa: environment.pressureHpa,
      systems, startup: this.startup.evaluate(systems)
    };
  }
}

export { GALLONS_TO_LITRES };
