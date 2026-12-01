import type { FlightSnapshot } from "./flight-simulation";

export type TestAirportId = "SBA" | "NGA";

export interface TestAirport {
  id: TestAirportId;
  name: string;
  city: string;
  position: { x: number; y: number; z: number };
  runwayHeadingDeg: number;
  runwayLengthM: number;
  runwayWidthM: number;
}

/**
 * Deterministic local test-world locations. These are fictional airports in a
 * fictional city and do not represent real navigational data or facilities.
 * Render +Z points south, so increasing northing means decreasing render Z.
 */
export const TEST_AIRPORTS: readonly TestAirport[] = [
  {
    id: "SBA",
    name: "South Bay Airfield",
    city: "Aster Bay",
    position: { x: 0, y: 0, z: 420 },
    runwayHeadingDeg: 0,
    runwayLengthM: 1_700,
    runwayWidthM: 54
  },
  {
    id: "NGA",
    name: "Northgate International",
    city: "Aster Bay",
    position: { x: 0, y: 0, z: -7_580 },
    runwayHeadingDeg: 0,
    runwayLengthM: 1_900,
    runwayWidthM: 60
  }
] as const;

export interface NavigationSolution {
  bearingDeg: number;
  relativeBearingDeg: number;
  distanceMeters: number;
  distanceNm: number;
  turnDirection: "ON COURSE" | "TURN RIGHT" | "TURN LEFT";
  turnMagnitudeDeg: number;
  etaMinutes: number | null;
}

function wrapSignedDegrees(degrees: number): number {
  return ((degrees + 540) % 360) - 180;
}

export function calculateNavigationSolution(
  snapshot: Pick<FlightSnapshot, "position" | "headingDeg" | "groundSpeedKts">,
  destination: TestAirport
): NavigationSolution {
  const eastMeters = destination.position.x - snapshot.position.x;
  // Local render Z grows toward the south.
  const northMeters = snapshot.position.z - destination.position.z;
  const distanceMeters = Math.hypot(eastMeters, northMeters);
  const bearingDeg = distanceMeters < 0.5
    ? ((snapshot.headingDeg % 360) + 360) % 360
    : (Math.atan2(eastMeters, northMeters) * 180 / Math.PI + 360) % 360;
  const relativeBearingDeg = wrapSignedDegrees(bearingDeg - snapshot.headingDeg);
  const turnMagnitudeDeg = Math.abs(relativeBearingDeg);
  const groundSpeedMps = snapshot.groundSpeedKts * 0.514444;
  return {
    bearingDeg,
    relativeBearingDeg,
    distanceMeters,
    distanceNm: distanceMeters / 1_852,
    turnDirection: turnMagnitudeDeg < 3 ? "ON COURSE" : relativeBearingDeg > 0 ? "TURN RIGHT" : "TURN LEFT",
    turnMagnitudeDeg,
    etaMinutes: groundSpeedMps > 2 ? distanceMeters / groundSpeedMps / 60 : null
  };
}
