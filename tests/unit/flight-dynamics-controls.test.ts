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
  it("positive pitch command raises the nose and negative pitch command lowers it", () => {
    const neutral = attitudeAfter({ pitch: 0 });
    const noseUp = attitudeAfter({ pitch: 0.8 });
    const noseDown = attitudeAfter({ pitch: -0.8 });
    expect(noseUp.pitchDeg).toBeGreaterThan(neutral.pitchDeg);
    expect(noseDown.pitchDeg).toBeLessThan(neutral.pitchDeg);
  });

  it("positive roll lowers the right wing and negative roll lowers the left wing", () => {
    const neutral = attitudeAfter({ roll: 0 });
    const rightRoll = attitudeAfter({ roll: 0.8 });
    const leftRoll = attitudeAfter({ roll: -0.8 });
    expect(rightRoll.bankDeg).toBeGreaterThan(neutral.bankDeg);
    expect(leftRoll.bankDeg).toBeLessThan(neutral.bankDeg);
  });

  it("positive and negative yaw commands turn the nose right and left", () => {
    const neutral = attitudeAfter({ yaw: 0 });
    const rightYaw = attitudeAfter({ yaw: 0.8 });
    const leftYaw = attitudeAfter({ yaw: -0.8 });
    const difference = (heading: number) => ((heading - neutral.headingDeg + 540) % 360) - 180;
    expect(difference(rightYaw.headingDeg)).toBeGreaterThan(0);
    expect(difference(leftYaw.headingDeg)).toBeLessThan(0);
  });
});
