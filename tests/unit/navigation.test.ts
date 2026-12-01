import { describe, expect, it } from "vitest";
import { calculateNavigationSolution, TEST_AIRPORTS } from "../../apps/web/src/simulation/navigation";

const southBay = TEST_AIRPORTS[0];
const northgate = TEST_AIRPORTS[1];

describe("synthetic test-city airport navigation", () => {
  it("calculates the direct northbound airport-to-airport route", () => {
    const solution = calculateNavigationSolution({
      position: { ...southBay.position },
      headingDeg: 0,
      groundSpeedKts: 100
    }, northgate);
    expect(solution.bearingDeg).toBeCloseTo(0, 5);
    expect(solution.distanceMeters).toBeCloseTo(8_000, 5);
    expect(solution.distanceNm).toBeCloseTo(8_000 / 1_852, 5);
    expect(solution.turnDirection).toBe("ON COURSE");
    expect(solution.etaMinutes).toBeGreaterThan(0);
  });

  it("reports a right turn for a destination east of the aircraft", () => {
    const solution = calculateNavigationSolution({
      position: { x: 0, y: 0, z: 420 },
      headingDeg: 0,
      groundSpeedKts: 80
    }, { ...northgate, position: { x: 1_000, y: 0, z: 420 } });
    expect(solution.bearingDeg).toBeCloseTo(90, 5);
    expect(solution.relativeBearingDeg).toBeCloseTo(90, 5);
    expect(solution.turnDirection).toBe("TURN RIGHT");
  });

  it("wraps the relative bearing across north using the shortest turn", () => {
    const solution = calculateNavigationSolution({
      position: { x: 0, y: 0, z: 420 },
      headingDeg: 350,
      groundSpeedKts: 0
    }, { ...northgate, position: { x: 1_000, y: 0, z: 420 } });
    expect(solution.relativeBearingDeg).toBeCloseTo(100, 5);
    expect(solution.etaMinutes).toBeNull();
  });

  it("returns zero range and no false turn at the destination", () => {
    const solution = calculateNavigationSolution({
      position: { ...northgate.position },
      headingDeg: 45,
      groundSpeedKts: 0
    }, northgate);
    expect(solution.distanceMeters).toBe(0);
    expect(solution.distanceNm).toBe(0);
    expect(solution.bearingDeg).toBe(45);
    expect(solution.turnDirection).toBe("ON COURSE");
  });
});
