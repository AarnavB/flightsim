import { describe, expect, it } from "vitest";
import { FlightSimulation } from "../../apps/web/src/simulation/flight-simulation";

function attitudeAfter(controls: { pitch?: number; roll?: number; yaw?: number }) {
  const simulation = new FlightSimulation();
  simulation.setSpawn("airborne");
  simulation.setControls(controls);
  for (let step = 0; step < 240; step += 1) simulation.step(1 / 120);
  return simulation.getSnapshot();
}

describe("flight control attitude direction", () => {
  it("positive pitch command produces more nose-up attitude than neutral input", () => {
    const neutral = attitudeAfter({ pitch: 0 });
    const noseUp = attitudeAfter({ pitch: 0.8 });
    expect(noseUp.pitchDeg).toBeGreaterThan(neutral.pitchDeg);
  });

  it("positive roll command produces positive right-bank attitude", () => {
    const neutral = attitudeAfter({ roll: 0 });
    const rightRoll = attitudeAfter({ roll: 0.8 });
    expect(rightRoll.bankDeg).toBeGreaterThan(neutral.bankDeg);
  });

  it("positive yaw command turns the nose to the right", () => {
    const neutral = attitudeAfter({ yaw: 0 });
    const rightYaw = attitudeAfter({ yaw: 0.8 });
    expect(rightYaw.headingDeg).toBeGreaterThan(neutral.headingDeg);
  });
});
