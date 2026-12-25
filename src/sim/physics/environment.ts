import * as THREE from 'three';
import type { WeatherPreset } from '../../types/sim';

export const GRAVITY_MPS2 = 9.80665;
export const SEA_LEVEL_DENSITY_KG_M3 = 1.225;
const SEA_LEVEL_PRESSURE_PA = 101325;
const SEA_LEVEL_TEMPERATURE_K = 288.15;
const GAS_CONSTANT = 287.05287;
const GAMMA = 1.4;

export interface AtmosphereState {
  temperatureK: number;
  pressurePa: number;
  densityKgM3: number;
  densityRatio: number;
  pressureRatio: number;
  speedOfSoundMps: number;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = clamp((value - edge0) / Math.max(1e-6, edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

export function standardAtmosphere(altitudeM: number): AtmosphereState {
  const h = clamp(altitudeM, -500, 20000);
  const tropopauseM = 11000;
  let temperatureK: number;
  let pressurePa: number;

  if (h <= tropopauseM) {
    temperatureK = SEA_LEVEL_TEMPERATURE_K - 0.0065 * h;
    pressurePa = SEA_LEVEL_PRESSURE_PA *
      Math.pow(temperatureK / SEA_LEVEL_TEMPERATURE_K, GRAVITY_MPS2 / (0.0065 * GAS_CONSTANT));
  } else {
    temperatureK = 216.65;
    const tropopausePressure = SEA_LEVEL_PRESSURE_PA *
      Math.pow(temperatureK / SEA_LEVEL_TEMPERATURE_K, GRAVITY_MPS2 / (0.0065 * GAS_CONSTANT));
    pressurePa = tropopausePressure *
      Math.exp((-GRAVITY_MPS2 * (h - tropopauseM)) / (GAS_CONSTANT * temperatureK));
  }

  const densityKgM3 = pressurePa / (GAS_CONSTANT * temperatureK);
  return {
    temperatureK,
    pressurePa,
    densityKgM3,
    densityRatio: densityKgM3 / SEA_LEVEL_DENSITY_KG_M3,
    pressureRatio: pressurePa / SEA_LEVEL_PRESSURE_PA,
    speedOfSoundMps: Math.sqrt(GAMMA * GAS_CONSTANT * temperatureK),
  };
}

export function windAt(
  preset: WeatherPreset,
  runwayHeadingDeg: number,
  altitudeAglM: number,
  elapsedSeconds: number
): THREE.Vector3 {
  const heading = runwayHeadingDeg * Math.PI / 180;
  const forward = new THREE.Vector3(Math.sin(heading), 0, -Math.cos(heading));
  const right = new THREE.Vector3(Math.cos(heading), 0, Math.sin(heading));
  const wind = new THREE.Vector3();

  switch (preset) {
    case 'crosswind':
      wind.copy(right).multiplyScalar(7.72).addScaledVector(forward, 0.75);
      break;
    case 'overcast':
      wind.copy(right).multiplyScalar(2.7).addScaledVector(forward, 1.4);
      break;
    case 'scattered':
      wind.copy(right).multiplyScalar(1.1).addScaledVector(forward, 1.7);
      break;
    default:
      wind.set(0, 0, 0);
  }

  const shear = Math.pow((Math.max(0, altitudeAglM) + 30) / 30, 0.12);
  wind.multiplyScalar(clamp(shear, 1, 1.85));

  const gustScale = preset === 'clear' ? 0.12 : 0.48;
  const t = elapsedSeconds;
  wind.x += gustScale * (Math.sin(t * 0.73) + 0.35 * Math.sin(t * 1.91 + 0.7));
  wind.z += gustScale * (0.8 * Math.sin(t * 0.59 + 1.3) + 0.25 * Math.sin(t * 2.27));
  wind.y += gustScale * 0.12 * Math.sin(t * 1.17);
  return wind;
}
