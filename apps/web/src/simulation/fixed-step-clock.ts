export interface FixedStepAdvance {
  steps: number;
  clampedDelta: number;
  alpha: number;
  /** Whole fixed steps lost through frame-delta clamp plus catch-up ceiling. */
  droppedThisFrame: number;
  droppedByClamp: number;
  droppedByCatchUp: number;
  totalDroppedSteps: number;
}

/** Deterministic accumulator shared by the worker and unit tests. */
export class FixedStepClock {
  readonly fixedStep: number;
  readonly maximumFrameDelta: number;
  readonly maximumCatchUpSteps: number;
  private accumulator = 0;
  private dropped = 0;

  constructor(options: { fixedStep?: number; maximumFrameDelta?: number; maximumCatchUpSteps?: number } = {}) {
    this.fixedStep = options.fixedStep ?? 1 / 120;
    this.maximumFrameDelta = options.maximumFrameDelta ?? 0.12;
    this.maximumCatchUpSteps = options.maximumCatchUpSteps ?? 12;
    if (!(this.fixedStep > 0) || !(this.maximumFrameDelta > 0) ||
      !Number.isInteger(this.maximumCatchUpSteps) || this.maximumCatchUpSteps < 1) {
      throw new RangeError("Fixed-step clock configuration is invalid.");
    }
  }

  advance(frameDelta: number, step: (fixedDelta: number) => void): FixedStepAdvance {
    const safeDelta = Number.isFinite(frameDelta) ? Math.max(0, frameDelta) : 0;
    const clampedDelta = Math.min(this.maximumFrameDelta, safeDelta);
    const droppedByClamp = Math.floor(Math.max(0, safeDelta - clampedDelta) / this.fixedStep);
    this.dropped += droppedByClamp;
    this.accumulator += clampedDelta;
    let steps = 0;
    while (this.accumulator + 1e-12 >= this.fixedStep && steps < this.maximumCatchUpSteps) {
      step(this.fixedStep);
      this.accumulator -= this.fixedStep;
      steps += 1;
    }
    let droppedByCatchUp = 0;
    if (this.accumulator >= this.fixedStep) {
      droppedByCatchUp = Math.floor(this.accumulator / this.fixedStep);
      this.accumulator -= droppedByCatchUp * this.fixedStep;
      this.dropped += droppedByCatchUp;
    }
    return {
      steps,
      clampedDelta,
      alpha: Math.max(0, Math.min(1, this.accumulator / this.fixedStep)),
      droppedThisFrame: droppedByClamp + droppedByCatchUp,
      droppedByClamp,
      droppedByCatchUp,
      totalDroppedSteps: this.dropped
    };
  }

  clearAccumulator(): void { this.accumulator = 0; }
  reset(): void { this.accumulator = 0; this.dropped = 0; }
  get droppedSteps(): number { return this.dropped; }
}
