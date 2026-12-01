import { describe, expect, it } from "vitest";
import { C172P_CONFIGURATION } from "../../apps/web/src/simulation/aircraft-config";
import { PropulsionSystem } from "../../apps/web/src/simulation/propulsion-system";

describe("simulator propulsion tuning", () => {
  const propulsion = new PropulsionSystem();

  it("provides a further 20 percent thrust increase over the previous 8 percent setting", () => {
    const engine = { state: "running" as const, powerW: C172P_CONFIGURATION.engine.maximumPowerW };
    const speedMps = 58;
    const actual = propulsion.calculateThrust(C172P_CONFIGURATION, engine, speedMps);
    const previousTune = Math.min(2_808, engine.powerW * 0.78 * 1.08 / speedMps);
    expect(actual).toBeCloseTo(previousTune * 1.2, 5);
  });

  it("raises the low-speed thrust ceiling proportionally instead of clipping the additional output", () => {
    const engine = { state: "running" as const, powerW: C172P_CONFIGURATION.engine.maximumPowerW };
    expect(propulsion.calculateThrust(C172P_CONFIGURATION, engine, 2)).toBe(3_370);
  });

  it("produces no thrust when the engine is not running", () => {
    expect(propulsion.calculateThrust(
      C172P_CONFIGURATION,
      { state: "off", powerW: C172P_CONFIGURATION.engine.maximumPowerW },
      20
    )).toBe(0);
  });
});
