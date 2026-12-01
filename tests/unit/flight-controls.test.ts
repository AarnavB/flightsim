import { describe, expect, it } from "vitest";
import { applyControlDeadzone, normalizeGamepadAxes, normalizeKeyboardAxes, selectActiveFlightAxes, stepPitchTrim } from "../../apps/web/src/simulation/flight-controls";

describe("normalized flight controls", () => {
  it("maps keyboard pull/push and left/right to aircraft attitude semantics", () => {
    expect(normalizeKeyboardAxes(new Set(["arrowdown"])).pitch).toBe(-1);
    expect(normalizeKeyboardAxes(new Set(["arrowup"])).pitch).toBe(1);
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

  it("keeps all controls neutral when no input is active or browser focus is lost", () => {
    const neutral = { pitch: 0, roll: 0, yaw: 0 };
    expect(normalizeKeyboardAxes(new Set())).toEqual(neutral);
    expect(normalizeGamepadAxes(0, 0, 0)).toEqual(neutral);
    expect(selectActiveFlightAxes({ pitch: 1, roll: 1, yaw: 1 }, { pitch: -1, roll: -1, yaw: -1 }, false)).toEqual(neutral);
  });

  it("steps elevator trim in both directions and clamps its range", () => {
    const up = stepPitchTrim(0.2, true, false, 0.1);
    const down = stepPitchTrim(0.2, false, true, 0.1);
    expect(up).toBeGreaterThan(0.2);
    expect(down).toBeLessThan(0.2);
    expect(stepPitchTrim(0.99, true, false, 0.1)).toBe(1);
    expect(stepPitchTrim(-0.99, false, true, 0.1)).toBe(-1);
    expect(stepPitchTrim(0.4, true, true, 0.1)).toBeCloseTo(0.4, 5);
    expect(stepPitchTrim(Number.NaN, true, false, Number.NaN)).toBe(0);
  });

  it("uses keyboard and gamepad signs consistently while focused", () => {
    const keyboard = normalizeKeyboardAxes(new Set(["arrowup", "arrowright", "d"]));
    const gamepad = normalizeGamepadAxes(0.8, 0.8, 0.8);
    const active = selectActiveFlightAxes(keyboard, gamepad, true);
    expect(active.pitch).toBeGreaterThan(0);
    expect(active.roll).toBeGreaterThan(0);
    expect(active.yaw).toBeGreaterThan(0);
  });
});
