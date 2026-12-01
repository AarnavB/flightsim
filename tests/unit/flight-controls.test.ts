import { describe, expect, it } from "vitest";
import { applyControlDeadzone, normalizeGamepadAxes, normalizeKeyboardAxes } from "../../apps/web/src/simulation/flight-controls";

describe("normalized flight controls", () => {
  it("maps keyboard pull/push and left/right to aircraft attitude semantics", () => {
    expect(normalizeKeyboardAxes(new Set(["arrowdown"])).pitch).toBe(1);
    expect(normalizeKeyboardAxes(new Set(["arrowup"])).pitch).toBe(-1);
    expect(normalizeKeyboardAxes(new Set(["arrowright"])).roll).toBe(1);
    expect(normalizeKeyboardAxes(new Set(["arrowleft"])).roll).toBe(-1);
    expect(normalizeKeyboardAxes(new Set(["d"])).yaw).toBe(1);
    expect(normalizeKeyboardAxes(new Set(["a"])).yaw).toBe(-1);
  });

  it("normalizes standard gamepad axes with positive Y meaning stick pull-back", () => {
    expect(normalizeGamepadAxes(0.8, 0.8, 0.8)).toEqual({
      roll: expect.closeTo((0.8 - 0.14) / 0.86),
      pitch: expect.closeTo((0.8 - 0.14) / 0.86),
      yaw: expect.closeTo((0.8 - 0.14) / 0.86)
    });
    expect(normalizeGamepadAxes(0, -0.8, 0).pitch).toBeLessThan(0);
  });

  it("applies a rescaled deadzone and clamps malformed values", () => {
    expect(applyControlDeadzone(0.1)).toBe(0);
    expect(applyControlDeadzone(-0.14)).toBe(0);
    expect(applyControlDeadzone(Number.NaN)).toBe(0);
    expect(applyControlDeadzone(3)).toBe(1);
  });

  it("keeps all controls neutral when no input is active", () => {
    expect(normalizeKeyboardAxes(new Set())).toEqual({ pitch: 0, roll: 0, yaw: 0 });
    expect(normalizeGamepadAxes(0, 0, 0)).toEqual({ pitch: 0, roll: 0, yaw: 0 });
  });
});
