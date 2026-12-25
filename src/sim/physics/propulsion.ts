import type { AircraftSpec, ControlInputs } from '../../types/sim';
import { clamp, SEA_LEVEL_DENSITY_KG_M3 } from './environment.ts';

export interface PropulsionOutput {
  thrustN: number;
  powerFraction: number;
  rpmPct: number;
  fuelPct: number;
  fuelKg: number;
  propwashMps: number;
}

export class PropulsionSystem {
  private powerFraction = 0;
  private fuelKg: number;
  private readonly spec: AircraftSpec;

  constructor(spec: AircraftSpec) {
    this.spec = spec;
    this.fuelKg = spec.fuelCapacityKg;
  }

  public step(
    dt: number,
    inputs: ControlInputs,
    densityKgM3: number,
    pressureRatio: number,
    mach: number,
    forwardAirSpeedMps: number,
    crashed: boolean
  ): PropulsionOutput {
    const engineAvailable = inputs.engineOn && inputs.batteryOn && this.fuelKg > 0 && !crashed;
    const targetPower = engineAvailable ? clamp(inputs.throttle, 0, 1) : 0;
    const spoolSeconds = targetPower > this.powerFraction
      ? this.spec.engineSpoolUpSec
      : this.spec.engineSpoolDownSec;
    this.powerFraction += (targetPower - this.powerFraction) *
      (1 - Math.exp(-dt / Math.max(0.12, spoolSeconds)));
    this.powerFraction = clamp(this.powerFraction, 0, 1);

    if (engineAvailable && this.powerFraction > 0.01) {
      const flowFactor = this.spec.propulsionType === 'propeller'
        ? 0.08 + 0.92 * Math.pow(this.powerFraction, 1.18)
        : 0.12 + 0.88 * Math.pow(this.powerFraction, 1.12);
      this.fuelKg = Math.max(0, this.fuelKg - this.spec.fuelBurnKgPerSec * flowFactor * dt);
    }

    let thrustN = 0;
    let propwashMps = 0;
    if (this.spec.propulsionType === 'propeller') {
      if (this.powerFraction > 0 && this.spec.shaftPowerW > 0 && this.spec.propellerDiameterM > 0) {
        const revsPerSecond = Math.max(1, this.spec.propellerRpm / 60);
        const diameter = this.spec.propellerDiameterM;
        const advanceRatio = Math.max(0, forwardAirSpeedMps) / (revsPerSecond * diameter);
        const ct = this.spec.propellerCt0 * clamp(
          1 - advanceRatio / Math.max(0.2, this.spec.propellerZeroThrustAdvanceRatio),
          0,
          1
        );
        const densityRatio = Math.max(0.05, densityKgM3 / SEA_LEVEL_DENSITY_KG_M3);
        const availablePower = this.spec.shaftPowerW * Math.pow(densityRatio, 0.78);
        const mapThrust = ct * densityKgM3 * revsPerSecond * revsPerSecond *
          Math.pow(diameter, 4) * this.powerFraction;
        const powerThrust = availablePower * this.spec.propellerEfficiency *
          this.powerFraction / Math.max(10, forwardAirSpeedMps);
        thrustN = Math.max(0, Math.min(this.spec.maxThrustN * this.powerFraction, mapThrust, powerThrust));
        const diskArea = Math.PI * Math.pow(diameter * 0.5, 2);
        propwashMps = 0.58 * Math.sqrt(
          thrustN / Math.max(0.3, 2 * densityKgM3 * diskArea)
        );
      }
    } else {
      const altitudeLapse = Math.pow(clamp(pressureRatio, 0.02, 1.1), 0.92);
      const ramLapse = clamp(1 - 0.22 * Math.max(0, mach), 0.62, 1);
      thrustN = this.spec.maxThrustN * this.powerFraction * altitudeLapse * ramLapse;
    }

    const idleRpm = this.spec.propulsionType === 'propeller' ? 18 : 24;
    const rpmPct = engineAvailable
      ? idleRpm + (100 - idleRpm) * Math.pow(this.powerFraction, 0.48)
      : 0;
    return {
      thrustN: Number.isFinite(thrustN) ? thrustN : 0,
      powerFraction: this.powerFraction,
      rpmPct,
      fuelPct: 100 * this.fuelKg / Math.max(1, this.spec.fuelCapacityKg),
      fuelKg: this.fuelKg,
      propwashMps,
    };
  }
}
