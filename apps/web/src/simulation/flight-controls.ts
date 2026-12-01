/**
 * Normalized flight-control contract.
 *
 * Positive pitch = nose up (pull the stick toward the pilot).
 * Positive roll = right wing down.
 * Positive yaw = nose right.
 *
 * Standard Gamepad axes use negative Y when pushed forward and positive Y
 * when pulled back, so the Y value maps directly to positive nose-up pitch.
 * Keyboard Arrow Up commands nose-up and Arrow Down commands nose-down; gamepad Y uses pull-back-positive.
 */
export interface NormalizedFlightAxes {
  pitch: number;
  roll: number;
  yaw: number;
}

const clamp = (value: number): number =>
  Number.isFinite(value) ? Math.max(-1, Math.min(1, value)) : 0;

export function applyControlDeadzone(value: number, deadzone = 0.14): number {
  const input = clamp(value);
  const threshold = Math.max(0, Math.min(0.95, deadzone));
  const magnitude = Math.abs(input);
  if (magnitude <= threshold) return 0;
  return Math.sign(input) * (magnitude - threshold) / (1 - threshold);
}

export function normalizeKeyboardAxes(
  keys: ReadonlySet<string>,
  sensitivity = 1
): NormalizedFlightAxes {
  const gain = Math.max(0, Math.min(2, Number.isFinite(sensitivity) ? sensitivity : 1));
  return {
    pitch: clamp(((keys.has("arrowup") ? 1 : 0) - (keys.has("arrowdown") ? 1 : 0)) * gain),
    roll: clamp(((keys.has("arrowright") ? 1 : 0) - (keys.has("arrowleft") ? 1 : 0)) * gain),
    yaw: clamp(((keys.has("d") ? 1 : 0) - (keys.has("a") ? 1 : 0)) * gain)
  };
}

export function normalizeGamepadAxes(
  rollAxis: number,
  pitchAxis: number,
  yawAxis: number,
  deadzone = 0.14
): NormalizedFlightAxes {
  return {
    roll: applyControlDeadzone(rollAxis, deadzone),
    pitch: applyControlDeadzone(pitchAxis, deadzone),
    yaw: applyControlDeadzone(yawAxis, deadzone)
  };
}

/** Returns neutral flight axes whenever browser focus is lost. */
export function selectActiveFlightAxes(
  keyboard: NormalizedFlightAxes,
  gamepad: NormalizedFlightAxes | null,
  focused: boolean
): NormalizedFlightAxes {
  if (!focused) return { pitch: 0, roll: 0, yaw: 0 };
  return gamepad ?? keyboard;
}


/** Adjust elevator trim while a binding is held; returns a bounded normalized trim value. */
export function stepPitchTrim(
  current: number,
  increase: boolean,
  decrease: boolean,
  dt: number,
  ratePerSecond = 0.35
): number {
  const safeDelta = Number.isFinite(dt) ? Math.max(0, Math.min(0.1, dt)) : 0;
  const direction = (increase ? 1 : 0) - (decrease ? 1 : 0);
  const safeRate = Number.isFinite(ratePerSecond) ? Math.max(0, ratePerSecond) : 0;
  const safeCurrent = Number.isFinite(current) ? current : 0;
  return clamp(safeCurrent + direction * safeRate * safeDelta);
}
