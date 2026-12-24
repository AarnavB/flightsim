import type { AircraftSpec } from '../types/sim';

export const SEA_LEVEL_DENSITY_KG_M3 = 1.225;
export const SEA_LEVEL_PRESSURE_PA = 101325;
export const SEA_LEVEL_TEMPERATURE_K = 288.15;
export const AIR_GAS_CONSTANT = 287.05287;
export const AIR_HEAT_CAPACITY_RATIO = 1.4;
export const STANDARD_GRAVITY = 9.80665;

const clamp = (value: number, min: number, max: number): number =>
  Math.max(min, Math.min(max, value));

const smoothstep = (edge0: number, edge1: number, value: number): number => {
  const t = clamp((value - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
};

export interface AtmosphereState {
  temperatureK: number;
  pressurePa: number;
  densityKgM3: number;
  densityRatio: number;
  pressureRatio: number;
  speedOfSoundMps: number;
}

/** ISA troposphere and lower-stratosphere model, altitude in metres MSL. */
export function standardAtmosphere(altitudeM: number): AtmosphereState {
  const h = clamp(altitudeM, -500, 20000);
  const tropopauseM = 11000;
  let temperatureK: number;
  let pressurePa: number;

  if (h <= tropopauseM) {
    temperatureK = SEA_LEVEL_TEMPERATURE_K - 0.0065 * h;
    pressurePa =
      SEA_LEVEL_PRESSURE_PA *
      Math.pow(temperatureK / SEA_LEVEL_TEMPERATURE_K, STANDARD_GRAVITY / (0.0065 * AIR_GAS_CONSTANT));
  } else {
    temperatureK = 216.65;
    const tropopausePressure =
      SEA_LEVEL_PRESSURE_PA *
      Math.pow(temperatureK / SEA_LEVEL_TEMPERATURE_K, STANDARD_GRAVITY / (0.0065 * AIR_GAS_CONSTANT));
    pressurePa =
      tropopausePressure *
      Math.exp((-STANDARD_GRAVITY * (h - tropopauseM)) / (AIR_GAS_CONSTANT * temperatureK));
  }

  const densityKgM3 = pressurePa / (AIR_GAS_CONSTANT * temperatureK);
  return {
    temperatureK,
    pressurePa,
    densityKgM3,
    densityRatio: densityKgM3 / SEA_LEVEL_DENSITY_KG_M3,
    pressureRatio: pressurePa / SEA_LEVEL_PRESSURE_PA,
    speedOfSoundMps: Math.sqrt(AIR_HEAT_CAPACITY_RATIO * AIR_GAS_CONSTANT * temperatureK),
  };
}

export interface LiftDragCoefficients {
  liftCoefficient: number;
  dragCoefficient: number;
  inducedDragCoefficient: number;
  groundEffectInducedDragFactor: number;
}

/**
 * A smooth, bounded section lift curve with a post-stall drop. Flap deployment
 * increases both lift capability and profile drag; it does not magically
 * multiply lift independently of dynamic pressure.
 */
export function liftCoefficient(
  spec: AircraftSpec,
  angleOfAttackRad: number,
  flapsIndex: number
): number {
  const flapIndex = clamp(flapsIndex, 0, 3);
  const flapLift = 0.13 * flapIndex;
  const stallAngle = (spec.stallAngleDeg + flapIndex * 0.55) * Math.PI / 180;
  const absoluteAlpha = Math.abs(angleOfAttackRad);
  const sign = Math.sign(angleOfAttackRad || 1);
  const attached = spec.cL0 + spec.cLAlpha * angleOfAttackRad + flapLift;
  const peak = spec.cLMax + flapLift * 0.72;

  // Build smoothly to the specified maximum lift coefficient at the critical
  // angle, then transition to a lower separated-flow coefficient after stall.
  const preStallBlend = smoothstep(stallAngle * 0.68, stallAngle, absoluteAlpha);
  const preStall = attached + (sign * peak - attached) * preStallBlend;
  const postStall = sign * peak * 0.62;
  const stallBlend = smoothstep(stallAngle, stallAngle + 0.20, absoluteAlpha);
  return clamp(preStall + (postStall - preStall) * stallBlend, -peak * 0.72, peak);
}

/** Ground effect primarily reduces induced drag; it is not a blanket lift multiplier. */
export function groundEffectInducedDragFactor(aglM: number, wingspanM: number): number {
  const heightRatio = Math.max(0, aglM) / Math.max(1, wingspanM);
  return 1 - 0.45 * Math.exp(-14 * heightRatio);
}

export function liftDragCoefficients(
  spec: AircraftSpec,
  cl: number,
  angleOfAttackRad: number,
  mach: number,
  flapsIndex: number,
  gearDown: boolean,
  spoilers: boolean,
  aglM: number
): LiftDragCoefficients {
  const aspectRatio = (spec.wingspanM * spec.wingspanM) / spec.wingAreaM2;
  const inducedK = 1 / (Math.PI * Math.max(0.5, spec.oswaldEfficiency) * aspectRatio);
  const groundFactor = groundEffectInducedDragFactor(aglM, spec.wingspanM);
  const inducedDragCoefficient = inducedK * cl * cl * groundFactor;
  const flapIndex = clamp(flapsIndex, 0, 3);
  const flapProfileDrag = flapIndex * 0.009;
  const gearProfileDrag = gearDown ? 0.018 : 0.002;
  const spoilerProfileDrag = spoilers ? 0.075 : 0;
  const waveDrag = 0.08 * Math.pow(smoothstep(0.72, 0.92, mach), 2);
  const postStallDrag = 0.28 * smoothstep(
    spec.stallAngleDeg * Math.PI / 180,
    spec.stallAngleDeg * Math.PI / 180 + 0.2,
    Math.abs(angleOfAttackRad)
  );

  return {
    liftCoefficient: cl,
    dragCoefficient: spec.cD0 + flapProfileDrag + gearProfileDrag + spoilerProfileDrag +
      inducedDragCoefficient + waveDrag + postStallDrag,
    inducedDragCoefficient,
    groundEffectInducedDragFactor: groundFactor,
  };
}

/** Fixed-pitch propeller thrust from a simple Ct-J map with an available-power cap. */
export function propellerThrustN(
  spec: AircraftSpec,
  densityKgM3: number,
  airspeedMps: number,
  powerFraction: number
): number {
  if (spec.propulsionType !== 'propeller' || spec.shaftPowerW <= 0 || spec.propellerDiameterM <= 0) return 0;
  const throttle = clamp(powerFraction, 0, 1);
  if (throttle <= 0) return 0;
  const revsPerSecond = Math.max(1, spec.propellerRpm / 60);
  const diameter = spec.propellerDiameterM;
  const advanceRatio = Math.max(0, airspeedMps) / (revsPerSecond * diameter);
  const ct = spec.propellerCt0 * clamp(
    1 - advanceRatio / Math.max(0.2, spec.propellerZeroThrustAdvanceRatio),
    0,
    1
  );
  const densityRatio = Math.max(0.05, densityKgM3 / SEA_LEVEL_DENSITY_KG_M3);
  // A normally aspirated piston engine loses available shaft power with density.
  const availableShaftPower = spec.shaftPowerW * Math.pow(densityRatio, 0.78);
  const mapThrust = ct * densityKgM3 * revsPerSecond * revsPerSecond *
    Math.pow(diameter, 4) * throttle;
  const powerLimitedThrust = availableShaftPower * spec.propellerEfficiency * throttle /
    Math.max(12, airspeedMps);
  return Math.max(0, Math.min(
    spec.maxThrustN * throttle,
    mapThrust,
    powerLimitedThrust
  ));
}

/** Net installed turbofan thrust with pressure-altitude and Mach lapse. */
export function turbofanThrustN(
  spec: AircraftSpec,
  pressureRatio: number,
  mach: number,
  powerFraction: number
): number {
  if (spec.propulsionType !== 'turbofan') return 0;
  const throttle = clamp(powerFraction, 0, 1);
  const altitudeLapse = Math.pow(clamp(pressureRatio, 0.02, 1.1), 0.92);
  const ramLapse = clamp(1 - 0.22 * Math.max(0, mach), 0.62, 1);
  return spec.maxThrustN * throttle * altitudeLapse * ramLapse;
}

export interface AeroMomentInputs {
  wingDynamicPressurePa: number;
  tailDynamicPressurePa: number;
  airspeedMps: number;
  angleOfAttackRad: number;
  sideslipRad: number;
  pitchRateRadSec: number;
  yawRateRadSec: number;
  rollRateRadSec: number;
  elevator: number;
  aileron: number;
  rudder: number;
  onGround: boolean;
}

/** Non-dimensional stability and control derivatives converted to physical moments. */
export function aerodynamicMoments(
  spec: AircraftSpec,
  inputs: AeroMomentInputs
): { pitchNm: number; yawNm: number; rollNm: number } {
  const speed = Math.max(8, inputs.airspeedMps);
  const pitchRateHat = inputs.pitchRateRadSec * spec.wingMeanChordM / (2 * speed);
  const rollRateHat = inputs.rollRateRadSec * spec.wingspanM / (2 * speed);
  const yawRateHat = inputs.yawRateRadSec * spec.wingspanM / (2 * speed);

  const elevatorRad = clamp(inputs.elevator, -1, 1) * spec.maxElevatorDeflectionDeg * Math.PI / 180;
  const aileronRad = inputs.onGround
    ? 0
    : clamp(inputs.aileron, -1, 1) * spec.maxAileronDeflectionDeg * Math.PI / 180;
  const rudderRad = clamp(inputs.rudder, -1, 1) * spec.maxRudderDeflectionDeg * Math.PI / 180;

  const pitchNm =
    inputs.wingDynamicPressurePa * spec.wingAreaM2 * spec.wingMeanChordM *
      (spec.cmAlpha * inputs.angleOfAttackRad + spec.cmQ * pitchRateHat) +
    inputs.tailDynamicPressurePa * spec.horizontalTailAreaM2 * spec.tailArmM *
      spec.cmDeltaElevator * elevatorRad;

  const rollNm = inputs.wingDynamicPressurePa * spec.wingAreaM2 * spec.wingspanM *
    (spec.clBeta * inputs.sideslipRad + spec.clP * rollRateHat + spec.clDeltaAileron * aileronRad);

  const yawNm = inputs.tailDynamicPressurePa * spec.verticalTailAreaM2 * spec.tailArmM *
    (spec.cnBeta * inputs.sideslipRad + spec.cnR * yawRateHat + spec.cnDeltaRudder * rudderRad);

  return { pitchNm, yawNm, rollNm };
}

export function aircraftPrincipalInertia(spec: AircraftSpec): { x: number; y: number; z: number } {
  // Body axes in this project: +X is the pitch axis, +Y the yaw axis, +Z the roll axis.
  return {
    x: Math.max(1, spec.massKg * spec.lengthM * spec.lengthM * 0.07),
    y: Math.max(1, spec.massKg * (spec.wingspanM ** 2 + spec.lengthM ** 2) * 0.035),
    z: Math.max(1, spec.massKg * spec.wingspanM * spec.wingspanM * 0.055),
  };
}

export function clampUnit(value: number): number {
  return clamp(value, -1, 1);
}
