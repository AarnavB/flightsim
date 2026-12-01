import { describe, expect, it } from "vitest";
import { FlightSimulation } from "../../apps/web/src/simulation/flight-simulation";

function attitudeAfter(controls: { pitch?: number; roll?: number; yaw?: number }) {
  const simulation = new FlightSimulation();
  simulation.setSpawn("airborne");
  const initial = simulation.getSnapshot();
  simulation.setControls(controls);
  for (let step = 0; step < 84; step += 1) simulation.step(1 / 120);
  return { initial, final: simulation.getSnapshot() };
}

describe("flight control attitude direction", () => {
  it("positive pitch command raises the nose and negative pitch command lowers it", () => {
    const noseUp = attitudeAfter({ pitch: 0.8 });
    const noseDown = attitudeAfter({ pitch: -0.8 });
    expect(noseUp.final.pitchDeg).toBeGreaterThan(noseUp.initial.pitchDeg);
    expect(noseDown.final.pitchDeg).toBeLessThan(noseDown.initial.pitchDeg);
  });

  it("positive roll lowers the right wing and negative roll lowers the left wing", () => {
    const rightRoll = attitudeAfter({ roll: 0.8 });
    const leftRoll = attitudeAfter({ roll: -0.8 });
    expect(rightRoll.final.bankDeg).toBeGreaterThan(rightRoll.initial.bankDeg);
    expect(leftRoll.final.bankDeg).toBeLessThan(leftRoll.initial.bankDeg);
  });

  it("positive and negative yaw commands turn the nose right and left", () => {
    const rightYaw = attitudeAfter({ yaw: 0.8 });
    const leftYaw = attitudeAfter({ yaw: -0.8 });
    const difference = (initial: number, final: number) => ((final - initial + 540) % 360) - 180;
    expect(difference(rightYaw.initial.headingDeg, rightYaw.final.headingDeg)).toBeGreaterThan(0);
    expect(difference(leftYaw.initial.headingDeg, leftYaw.final.headingDeg)).toBeLessThan(0);
  });
});
