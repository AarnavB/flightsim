import { describe, expect, it } from "vitest";
import { APU_DEMONSTRATION_CONFIGURATION, C172P_CONFIGURATION, validateAircraftConfiguration } from "../../apps/web/src/simulation/aircraft-config";
import { FlightSimulation } from "../../apps/web/src/simulation/flight-simulation";
import { FixedStepClock } from "../../apps/web/src/simulation/fixed-step-clock";

function prepareEngine(simulation: FlightSimulation): void {
  simulation.toggleMaster();
  simulation.toggleFuel();
  simulation.toggleIgnition();
  simulation.step(1 / 120);
  expect(simulation.requestEngineStart()).toBe(true);
  for (let i = 0; i < 360; i += 1) simulation.step(1 / 120);
}

describe("Stage 3 flight simulation core", () => {
  it("validates the C172P profile as a single-engine, no-APU aircraft", () => {
    expect(validateAircraftConfiguration(C172P_CONFIGURATION)).toEqual([]);
    expect(C172P_CONFIGURATION.engine.count).toBe(1);
    expect(C172P_CONFIGURATION.engine.model).toContain("O-320-D2J");
    expect(C172P_CONFIGURATION.engine.propeller).toBe("fixed-pitch");
    expect(C172P_CONFIGURATION.hasApu).toBe(false);
  });

  it("supports an optional APU profile without attaching one to the C172P", () => {
    expect(validateAircraftConfiguration(APU_DEMONSTRATION_CONFIGURATION)).toEqual([]);
    const demo = new FlightSimulation(APU_DEMONSTRATION_CONFIGURATION);
    expect(demo.getSnapshot().systems.apu?.state).toBe("off");
    expect(demo.getSnapshot().systems.engines).toHaveLength(2);
    demo.requestApuStart();
    demo.step(1 / 120);
    expect(demo.getSnapshot().systems.apu?.state).toBe("available");
    expect(new FlightSimulation().getSnapshot().systems.apu).toBeNull();
    expect(new FlightSimulation().getSnapshot().systems.engines).toHaveLength(1);
  });

  it("blocks an engine-start request when electrical, fuel or ignition dependencies are absent", () => {
    const simulation = new FlightSimulation();
    expect(simulation.requestEngineStart()).toBe(false);
    expect(simulation.getSnapshot().startup.blockedReason).toBeTruthy();
    simulation.toggleMaster();
    simulation.step(1 / 120);
    expect(simulation.requestEngineStart()).toBe(false);
    expect(simulation.getSnapshot().startup.blockedReason).toContain("fuel");
  });

  it("transitions the engine only after simulated dependencies become available", () => {
    const simulation = new FlightSimulation();
    prepareEngine(simulation);
    const snapshot = simulation.getSnapshot();
    expect(snapshot.systems.engine.state).toBe("running");
    expect(snapshot.systems.engine.rpm).toBeGreaterThan(0);
    expect(snapshot.systems.electrical.busPowered).toBe(true);
    expect(snapshot.systems.avionics.powered).toBe(true);
    expect(snapshot.startup.phase).toBe("ready");
    expect(snapshot.startup.progress).toBe(100);
  });

  it("exposes deterministic simulated engine-failure and shutdown states", () => {
    const simulation = new FlightSimulation();
    prepareEngine(simulation);
    simulation.injectEngineFailure();
    simulation.step(1 / 120);
    expect(simulation.getSnapshot().systems.engine.state).toBe("failed");
    expect(simulation.getSnapshot().systems.engine.warning).toContain("failure");
    simulation.shutdownEngines();
    expect(simulation.getSnapshot().systems.engine.state).toBe("off");
  });

  it("propagates fuel and ignition interruptions into an unstable engine state", () => {
    const simulation = new FlightSimulation();
    prepareEngine(simulation);
    simulation.toggleFuel();
    simulation.step(1 / 120);
    expect(simulation.getSnapshot().systems.engine.state).toBe("unstable");
    expect(simulation.getSnapshot().systems.engine.warning).toContain("fuel");
  });

  it("makes avionics availability depend on the electrical bus", () => {
    const simulation = new FlightSimulation();
    simulation.toggleMaster();
    simulation.step(1 / 120);
    expect(simulation.getSnapshot().systems.avionics.powered).toBe(true);
    simulation.toggleMaster();
    simulation.toggleAlternator();
    simulation.step(1 / 120);
    expect(simulation.getSnapshot().systems.electrical.busPowered).toBe(false);
    expect(simulation.getSnapshot().systems.avionics.powered).toBe(false);
  });

  it("consumes fuel from the simulated engine state and throttle", () => {
    const simulation = new FlightSimulation();
    prepareEngine(simulation);
    const fuelBefore = simulation.getSnapshot().systems.fuel.quantityGallons;
    simulation.setControls({ throttle: 0.7 });
    for (let i = 0; i < 1_800; i += 1) simulation.step(1 / 120);
    const snapshot = simulation.getSnapshot();
    expect(snapshot.systems.fuel.quantityGallons).toBeLessThan(fuelBefore);
    expect(snapshot.systems.fuel.flowGph).toBeGreaterThan(0);
    expect(snapshot.systems.engine.powerW).toBeGreaterThan(0);
  });

  it("integrates control moments into attitude without assigning attitude from keys", () => {
    const simulation = new FlightSimulation();
    simulation.setSpawn("airborne");
    const before = simulation.getSnapshot();
    simulation.setControls({ pitch: 0.5, roll: 0.55, yaw: 0.2 });
    for (let i = 0; i < 240; i += 1) simulation.step(1 / 120);
    const after = simulation.getSnapshot();
    expect(Number.isFinite(after.headingDeg)).toBe(true);
    expect(Number.isFinite(after.pitchDeg)).toBe(true);
    expect(after.bankDeg).not.toBe(before.bankDeg);
    expect(after.position).not.toEqual(before.position);
  });

  it("lifts off from the runway through integrated thrust and aerodynamic forces", () => {
    const simulation = new FlightSimulation(C172P_CONFIGURATION, "runway");
    prepareEngine(simulation);
    const initial = simulation.getSnapshot();
    expect(initial.onGround).toBe(true);

    // Build speed first, then rotate once the aircraft has energy to climb.
    let rotated = false;
    for (let i = 0; i < 4_800; i += 1) {
      const controls = rotated
        ? { throttle: 1, pitch: 0.3 }
        : { throttle: 1, pitch: 0 };
      simulation.setControls(controls);
      if (!rotated && simulation.getSnapshot().groundSpeedKts >= 80) rotated = true;
      simulation.step(1 / 120);
    }
    const final = simulation.getSnapshot();
    expect(final.thrustN).toBeGreaterThan(0);
    expect(final.liftN).toBeGreaterThan(0);
    expect(final.position.y).toBeGreaterThan(initial.position.y + 1);
    expect(final.altitudeFt).toBeGreaterThan(initial.altitudeFt + 3);
    expect(final.onGround).toBe(false);
  });

  it("decelerates on the runway with wheel brakes without reversing", () => {
    const simulation = new FlightSimulation(C172P_CONFIGURATION, "runway");
    prepareEngine(simulation);
    simulation.setControls({ throttle: 1, brake: 0 });
    for (let i = 0; i < 900; i += 1) simulation.step(1 / 120);
    const beforeBraking = simulation.getSnapshot();
    expect(beforeBraking.onGround).toBe(true);
    expect(beforeBraking.groundSpeedKts).toBeGreaterThan(20);

    simulation.setControls({ throttle: 0, brake: 1 });
    for (let i = 0; i < 120; i += 1) simulation.step(1 / 120);
    const afterBraking = simulation.getSnapshot();
    expect(afterBraking.onGround).toBe(true);
    expect(afterBraking.brake).toBe(1);
    expect(afterBraking.brakeForceN).toBeGreaterThan(0);
    expect(afterBraking.groundSpeedKts).toBeLessThan(beforeBraking.groundSpeedKts - 5);
    // The runway track is toward negative local Z; braking must not push it backwards.
    expect(afterBraking.velocityRender.z).toBeLessThanOrEqual(0);
  });

  it("does not apply wheel brakes while airborne", () => {
    const simulation = new FlightSimulation(C172P_CONFIGURATION, "airborne");
    simulation.setControls({ throttle: 0.5, brake: 1 });
    for (let i = 0; i < 60; i += 1) simulation.step(1 / 120);
    const snapshot = simulation.getSnapshot();
    expect(snapshot.onGround).toBe(false);
    expect(snapshot.brake).toBe(1);
    expect(snapshot.brakeForceN).toBe(0);
    expect(snapshot.groundSpeedKts).toBeGreaterThan(50);
  });

  it("keeps quaternion and pose telemetry finite through aggressive bounded control reversals", () => {
    const simulation = new FlightSimulation(C172P_CONFIGURATION, "airborne");
    for (let i = 0; i < 3_600; i += 1) {
      const phase = Math.floor(i / 240) % 4;
      simulation.setControls({
        pitch: phase === 0 || phase === 2 ? 0.9 : -0.9,
        roll: phase < 2 ? 0.8 : -0.8,
        yaw: phase % 2 === 0 ? 0.6 : -0.6,
        throttle: 0.8
      });
      simulation.step(1 / 120);
      const snapshot = simulation.getSnapshot();
      expect(Object.values(snapshot.position).every(Number.isFinite)).toBe(true);
      expect(Object.values(snapshot.orientation).every(Number.isFinite)).toBe(true);
      expect(Math.hypot(
        snapshot.orientation.x, snapshot.orientation.y,
        snapshot.orientation.z, snapshot.orientation.w
      )).toBeCloseTo(1, 5);
      expect(snapshot.controlSurfaces && Object.values(snapshot.controlSurfaces).every(Number.isFinite)).toBe(true);
      expect(Math.hypot(
        snapshot.angularVelocityBody.x, snapshot.angularVelocityBody.y, snapshot.angularVelocityBody.z
      )).toBeLessThan(8);
      expect(snapshot.paused).toBe(false);
    }
  });

  it("supports the Northgate synthetic airport as a runway departure", () => {
    const simulation = new FlightSimulation(C172P_CONFIGURATION, "northgate");
    const snapshot = simulation.getSnapshot();
    expect(snapshot.spawn).toBe("northgate");
    expect(snapshot.position.z).toBe(-7_580);
    expect(snapshot.onGround).toBe(true);
    expect(snapshot.altitudeFt).toBeCloseTo(0, 5);
  });

  it("starts the airborne fixture near 115 knots with a level, trimmed attitude", () => {
    const simulation = new FlightSimulation(C172P_CONFIGURATION, "airborne");
    const snapshot = simulation.getSnapshot();
    expect(snapshot.airspeedKts).toBeGreaterThan(108);
    expect(snapshot.airspeedKts).toBeLessThan(118);
    expect(snapshot.angleOfAttackDeg).toBeCloseTo(C172P_CONFIGURATION.trimAngleOfAttackRad * 180 / Math.PI, 1);
    expect(Math.abs(snapshot.verticalSpeedFpm)).toBeLessThan(100);
  });

  it("does not develop an uncommanded nose-down or rolling motion from trimmed flight", () => {
    const simulation = new FlightSimulation(C172P_CONFIGURATION, "airborne");
    prepareEngine(simulation);
    simulation.setControls({ throttle: 0.85 });
    const initial = simulation.getSnapshot();
    for (let i = 0; i < 600; i += 1) simulation.step(1 / 120);
    const final = simulation.getSnapshot();
    expect(final.pitchDeg).toBeGreaterThan(initial.pitchDeg - 2.5);
    expect(final.pitchDeg).toBeLessThan(initial.pitchDeg + 2.5);
    expect(Math.abs(final.bankDeg)).toBeLessThan(2);
    expect(Math.abs(final.angularVelocityBody.x)).toBeLessThan(0.08);
    expect(Math.abs(final.angularVelocityBody.y)).toBeLessThan(0.15);
  });

  it("preserves elevator bias on trim release without an uncommanded nose-down response", () => {
    const simulation = new FlightSimulation(C172P_CONFIGURATION, "airborne");
    prepareEngine(simulation);
    simulation.setControls({ throttle: 0.85, pitch: 0.18 });
    for (let i = 0; i < 120; i += 1) simulation.step(1 / 120);
    const beforeRelease = simulation.getSnapshot();

    // Transfer the same elevator bias to trim before centering the stick.
    simulation.setControls({ throttle: 0.85, pitch: 0, pitchTrim: 0.45 });
    const afterRelease = simulation.getSnapshot();
    expect(afterRelease.controlSurfaces.elevatorRad).toBeCloseTo(beforeRelease.controlSurfaces.elevatorRad, 1);
    expect(afterRelease.pitchTrim).toBeCloseTo(0.45, 5);
    for (let i = 0; i < 600; i += 1) simulation.step(1 / 120);
    const final = simulation.getSnapshot();

    // A climb may increase pitch; the regression is that releasing the stick
    // must not drive the aircraft back into an uncommanded nose-down attitude.
    expect(final.pitchDeg).toBeGreaterThan(afterRelease.pitchDeg - 2.5);
    expect(Math.abs(final.bankDeg)).toBeLessThan(2);
  });

  it("publishes atmosphere-derived density and responds to environmental changes", () => {
    const simulation = new FlightSimulation();
    const seaLevelDensity = simulation.getSnapshot().densityKgM3;
    simulation.setEnvironment({ temperatureC: 35, pressureHpa: 980, windEastMps: 8 });
    const warmDensity = simulation.getSnapshot().densityKgM3;
    expect(warmDensity).toBeLessThan(seaLevelDensity);
    expect(simulation.getSnapshot().temperatureC).toBe(35);
  });

  it("holds state while paused and resets aircraft and systems coherently", () => {
    const simulation = new FlightSimulation();
    prepareEngine(simulation);
    simulation.setPaused(true);
    const before = simulation.getSnapshot();
    simulation.step(1 / 120);
    expect(simulation.getSnapshot().position).toEqual(before.position);
    simulation.reset();
    const reset = simulation.getSnapshot();
    expect(reset.paused).toBe(false);
    expect(reset.systems.engine.state).toBe("off");
    expect(reset.systems.electrical.masterOn).toBe(false);
    expect(reset.systems.fuel.valveOpen).toBe(false);
    expect(reset.position).toEqual({ x: 0, y: 1.4, z: 420 });
    expect(reset.altitudeFt).toBeCloseTo(0, 5);
  });
});

describe("fixed-step clock", () => {
  it("clamps frame gaps, bounds catch-up work and reports dropped steps", () => {
    const clock = new FixedStepClock();
    const applied: number[] = [];
    const result = clock.advance(0.5, step => applied.push(step));
    expect(result.clampedDelta).toBeCloseTo(0.12);
    expect(result.steps).toBe(12);
    expect(applied).toHaveLength(12);
    expect(result.droppedByClamp).toBe(45);
    expect(result.droppedByCatchUp).toBe(2);
    expect(result.droppedThisFrame).toBe(47);
    expect(result.totalDroppedSteps).toBe(47);
    expect(clock.droppedSteps).toBe(47);
  });

  it("clears paused-time accumulation and resets dropped-step counters", () => {
    const clock = new FixedStepClock();
    clock.advance(0.04, () => undefined);
    clock.clearAccumulator();
    expect(clock.advance(0, () => undefined).steps).toBe(0);
    clock.reset();
    expect(clock.droppedSteps).toBe(0);
  });
});
