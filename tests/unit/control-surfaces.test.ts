import { describe, expect, it } from "vitest";
import { C172P_CONFIGURATION } from "../../apps/web/src/simulation/aircraft-config";
import { FlightSimulation } from "../../apps/web/src/simulation/flight-simulation";

const FIXED_STEP = 1 / 120;

describe("authoritative articulated control-surface state", () => {
  it("rate-limits and maps pitch, roll and yaw inputs to the correct independent surface deflections", () => {
    const simulation = new FlightSimulation();
    simulation.setControls({ pitch: 1, roll: 1, yaw: 1 });
    simulation.step(FIXED_STEP);
    let surfaces = simulation.getSnapshot().controlSurfaces;
    expect(surfaces.elevatorRad).toBeCloseTo(-C172P_CONFIGURATION.controlSurfaces.elevatorRateRadPerSecond * FIXED_STEP, 6);
    expect(surfaces.leftAileronRad).toBeGreaterThan(0);
    expect(surfaces.rightAileronRad).toBeLessThan(0);
    expect(surfaces.rudderRad).toBeGreaterThan(0);

    for (let i = 0; i < 180; i += 1) simulation.step(FIXED_STEP);
    surfaces = simulation.getSnapshot().controlSurfaces;
    expect(surfaces.elevatorRad).toBeCloseTo(-C172P_CONFIGURATION.controlSurfaces.elevatorMaxDeflectionRad, 4);
    expect(surfaces.leftAileronRad).toBeCloseTo(C172P_CONFIGURATION.controlSurfaces.aileronMaxDeflectionRad, 4);
    expect(surfaces.rightAileronRad).toBeCloseTo(-C172P_CONFIGURATION.controlSurfaces.aileronMaxDeflectionRad, 4);
    expect(surfaces.rudderRad).toBeCloseTo(C172P_CONFIGURATION.controlSurfaces.rudderMaxDeflectionRad, 4);

    simulation.setControls({ pitch: -1, roll: -1, yaw: -1 });
    for (let i = 0; i < 180; i += 1) simulation.step(FIXED_STEP);
    surfaces = simulation.getSnapshot().controlSurfaces;
    expect(surfaces.elevatorRad).toBeGreaterThan(0);
    expect(surfaces.leftAileronRad).toBeLessThan(0);
    expect(surfaces.rightAileronRad).toBeGreaterThan(0);
    expect(surfaces.rudderRad).toBeLessThan(0);
  });

  it("moves flaps toward profile-defined detents at the configured extension rate", () => {
    const simulation = new FlightSimulation();
    simulation.setControls({ flaps: 0.68 });
    simulation.step(FIXED_STEP);
    let surfaces = simulation.getSnapshot().controlSurfaces;
    expect(surfaces.flapTarget).toBeCloseTo(2 / 3, 5);
    expect(surfaces.flapPosition).toBeCloseTo(
      C172P_CONFIGURATION.controlSurfaces.flapRatePerSecond * FIXED_STEP, 6
    );
    expect(surfaces.flapRad).toBeGreaterThan(0);

    for (let i = 0; i < 120; i += 1) simulation.step(FIXED_STEP);
    surfaces = simulation.getSnapshot().controlSurfaces;
    expect(surfaces.flapPosition).toBeGreaterThan(0);
    expect(surfaces.flapPosition).toBeLessThan(surfaces.flapTarget);

    simulation.setControls({ flaps: 0 });
    for (let i = 0; i < 120; i += 1) simulation.step(FIXED_STEP);
    surfaces = simulation.getSnapshot().controlSurfaces;
    expect(surfaces.flapPosition).toBeCloseTo(0, 5);
    expect(surfaces.flapRad).toBeCloseTo(0, 5);
  });

  it("changes aerodynamic lift and drag when flaps deploy", () => {
    const clean = new FlightSimulation(C172P_CONFIGURATION, "airborne");
    const flapped = new FlightSimulation(C172P_CONFIGURATION, "airborne");
    flapped.setControls({ flaps: 1 });
    for (let i = 0; i < 120; i += 1) {
      clean.step(FIXED_STEP);
      flapped.step(FIXED_STEP);
    }
    const cleanSnapshot = clean.getSnapshot();
    const flapSnapshot = flapped.getSnapshot();
    expect(flapSnapshot.controlSurfaces.flapPosition).toBeGreaterThan(0);
    expect(flapSnapshot.liftN).toBeGreaterThan(cleanSnapshot.liftN);
    expect(flapSnapshot.dragN).toBeGreaterThan(cleanSnapshot.dragN);
  });

  it("returns all surfaces to neutral after reset", () => {
    const simulation = new FlightSimulation();
    simulation.setControls({ pitch: 1, roll: 1, yaw: 1, flaps: 1 });
    for (let i = 0; i < 120; i += 1) simulation.step(FIXED_STEP);
    simulation.reset();
    const surfaces = simulation.getSnapshot().controlSurfaces;
    expect(surfaces.elevatorRad).toBe(0);
    expect(surfaces.leftAileronRad).toBe(0);
    expect(surfaces.rightAileronRad).toBe(0);
    expect(surfaces.rudderRad).toBe(0);
    expect(surfaces.flapRad).toBe(0);
    expect(surfaces.flapTarget).toBe(0);
  });
});
