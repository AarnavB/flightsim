import type { AircraftConfiguration } from "./aircraft-config";
import type { EngineState } from "./aircraft-systems";

/**
 * Compact fixed-pitch propulsion approximation. This intentionally is not a
 * blade-element/propeller-map solver and does not claim validated thrust data.
 */
export class PropulsionSystem {
  calculateThrust(
    configuration: AircraftConfiguration,
    engine: { state: EngineState; powerW: number },
    trueAirspeedMps: number
  ): number {
    if (engine.state !== "running" || engine.powerW <= 0) return 0;
    const conversionEfficiency = configuration.engine.propeller === "fixed-pitch" ? 0.78 : 0.72;
    const denominator = Math.max(14, Math.abs(trueAirspeedMps));
    // Combined with the prior 8% adjustment, this applies a further 20%
    // simulator-only propulsion tune (1.08 × 1.20 = 1.296). The cap rises by
    // the same ratio so the old limiter does not erase the additional output.
    // These values are not a measured propeller map or real-aircraft data.
    const simulatorPropulsionMultiplier = 1.296;
    const simulatorThrustLimitN = 3_370;
    return Math.min(
      simulatorThrustLimitN,
      engine.powerW * conversionEfficiency * simulatorPropulsionMultiplier / denominator
    );
  }
}
