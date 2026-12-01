/**
 * Data-only aircraft profiles. Performance values marked "approximate" are
 * software tuning assumptions, not manufacturer-approved flight data.
 */
export interface AircraftConfiguration {
  id: string;
  displayName: string;
  engine: {
    count: number;
    model: string;
    kind: "piston" | "turbine";
    propeller: "fixed-pitch" | "constant-speed" | "none";
    maximumPowerW: number;
    maximumRpm: number;
    idleRpm: number;
  };
  massKg: number;
  wingAreaM2: number;
  wingSpanM: number;
  meanChordM: number;
  aspectRatio: number;
  /** Approximate trimmed angle of attack used by the educational stability model. */
  trimAngleOfAttackRad: number;
  inertiaKgM2: { roll: number; pitch: number; yaw: number };
  controlSurfaces: {
    elevatorMaxDeflectionRad: number;
    elevatorRateRadPerSecond: number;
    aileronMaxDeflectionRad: number;
    aileronRateRadPerSecond: number;
    rudderMaxDeflectionRad: number;
    rudderRateRadPerSecond: number;
    flapMaxDeflectionRad: number;
    flapRatePerSecond: number;
    flapDetents: number[];
    flapLiftCoefficientIncrement: number;
    flapDragCoefficientIncrement: number;
  };
  initialFuelGallons: number;
  hasApu: boolean;
  apu?: { displayName: string; maximumElectricalPowerW: number; pneumaticSupply: boolean };
}

export const C172P_CONFIGURATION: AircraftConfiguration = {
  id: "cessna-172p-1981",
  displayName: "Cessna 172P (1981)",
  engine: {
    count: 1,
    model: "Avco Lycoming O-320-D2J",
    kind: "piston",
    propeller: "fixed-pitch",
    maximumPowerW: 119_000,
    maximumRpm: 2_700,
    idleRpm: 650
  },
  // Geometry, mass and inertias are documented simulation approximations.
  massKg: 1_040,
  wingAreaM2: 16.2,
  wingSpanM: 10.97,
  meanChordM: 1.49,
  aspectRatio: 7.43,
  trimAngleOfAttackRad: 0.055,
  inertiaKgM2: { roll: 1_280, pitch: 1_820, yaw: 2_650 },
  controlSurfaces: {
    elevatorMaxDeflectionRad: 0.35, elevatorRateRadPerSecond: 1.2,
    aileronMaxDeflectionRad: 0.25, aileronRateRadPerSecond: 1.6,
    rudderMaxDeflectionRad: 0.35, rudderRateRadPerSecond: 1.0,
    flapMaxDeflectionRad: Math.PI / 6, flapRatePerSecond: 0.24,
    flapDetents: [0, 1 / 3, 2 / 3, 1],
    flapLiftCoefficientIncrement: 0.42, flapDragCoefficientIncrement: 0.16
  },
  initialFuelGallons: 24,
  hasApu: false
};

/** Fictional profile used only to exercise optional APU-capable architecture. */
export const APU_DEMONSTRATION_CONFIGURATION: AircraftConfiguration = {
  id: "fictional-apu-demonstrator",
  displayName: "Fictional APU Systems Demonstrator",
  engine: {
    count: 2,
    model: "Fictional twin turbine",
    kind: "turbine",
    propeller: "none",
    maximumPowerW: 450_000,
    maximumRpm: 15_000,
    idleRpm: 4_000
  },
  massKg: 4_500,
  wingAreaM2: 28,
  wingSpanM: 16,
  meanChordM: 1.9,
  aspectRatio: 9.14,
  trimAngleOfAttackRad: 0.045,
  inertiaKgM2: { roll: 18_000, pitch: 26_000, yaw: 34_000 },
  controlSurfaces: {
    elevatorMaxDeflectionRad: 0.30, elevatorRateRadPerSecond: 0.9,
    aileronMaxDeflectionRad: 0.22, aileronRateRadPerSecond: 1.2,
    rudderMaxDeflectionRad: 0.30, rudderRateRadPerSecond: 0.8,
    flapMaxDeflectionRad: Math.PI / 6, flapRatePerSecond: 0.20,
    flapDetents: [0, 0.5, 1],
    flapLiftCoefficientIncrement: 0.35, flapDragCoefficientIncrement: 0.18
  },
  initialFuelGallons: 120,
  hasApu: true,
  apu: { displayName: "Demonstration APU", maximumElectricalPowerW: 35_000, pneumaticSupply: true }
};

export function validateAircraftConfiguration(config: AircraftConfiguration): string[] {
  const errors: string[] = [];
  if (!config.id.trim() || !config.displayName.trim()) errors.push("Aircraft identity is required.");
  if (!Number.isInteger(config.engine.count) || config.engine.count < 1) errors.push("Engine count must be a positive integer.");
  for (const [name, value] of Object.entries({
    massKg: config.massKg,
    wingAreaM2: config.wingAreaM2,
    wingSpanM: config.wingSpanM,
    meanChordM: config.meanChordM,
    aspectRatio: config.aspectRatio,
    trimAngleOfAttackRad: config.trimAngleOfAttackRad,
    maximumPowerW: config.engine.maximumPowerW,
    maximumRpm: config.engine.maximumRpm,
    idleRpm: config.engine.idleRpm
  })) {
    if (!Number.isFinite(value) || value <= 0) errors.push(name + " must be finite and positive.");
  }
  const surfaces = config.controlSurfaces;
  if (!surfaces) {
    errors.push("Control-surface configuration is required.");
  } else {
    for (const [name, value] of Object.entries({
      elevatorMaxDeflectionRad: surfaces.elevatorMaxDeflectionRad,
      elevatorRateRadPerSecond: surfaces.elevatorRateRadPerSecond,
      aileronMaxDeflectionRad: surfaces.aileronMaxDeflectionRad,
      aileronRateRadPerSecond: surfaces.aileronRateRadPerSecond,
      rudderMaxDeflectionRad: surfaces.rudderMaxDeflectionRad,
      rudderRateRadPerSecond: surfaces.rudderRateRadPerSecond,
      flapMaxDeflectionRad: surfaces.flapMaxDeflectionRad,
      flapRatePerSecond: surfaces.flapRatePerSecond
    })) {
      if (!Number.isFinite(value) || value <= 0) errors.push(name + " must be finite and positive.");
    }
    if (!Number.isFinite(surfaces.flapLiftCoefficientIncrement) || surfaces.flapLiftCoefficientIncrement < 0 ||
        !Number.isFinite(surfaces.flapDragCoefficientIncrement) || surfaces.flapDragCoefficientIncrement < 0) {
      errors.push("Flap aerodynamic increments must be finite and non-negative.");
    }
    const detents = surfaces.flapDetents;
    if (!Array.isArray(detents) || detents.length < 2 || detents[0] !== 0 || detents[detents.length - 1] !== 1 ||
        detents.some((value, index) => !Number.isFinite(value) || value < 0 || value > 1 ||
          (index > 0 && value <= detents[index - 1]))) {
      errors.push("Flap detents must be strictly increasing from 0 to 1.");
    }
  }
  if (config.hasApu !== Boolean(config.apu)) errors.push("APU configuration must agree with hasApu.");
  if (config.initialFuelGallons < 0 || !Number.isFinite(config.initialFuelGallons)) errors.push("Initial fuel must be finite and non-negative.");
  return errors;
}
