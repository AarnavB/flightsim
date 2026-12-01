import { useMemo, useState } from "react";
import type { FlightSnapshot } from "../simulation/flight-simulation";
import { calculateNavigationSolution, TEST_AIRPORTS, type TestAirportId } from "../simulation/navigation";

function formatEta(minutes: number | null): string {
  if (minutes === null || !Number.isFinite(minutes)) return "—";
  const wholeMinutes = Math.max(0, Math.round(minutes));
  const hours = Math.floor(wholeMinutes / 60);
  const remainder = wholeMinutes % 60;
  return hours > 0 ? hours + "h " + remainder + "m" : remainder + " min";
}

export function NavigationPanel({ snapshot }: { snapshot: FlightSnapshot | null }) {
  const [destinationId, setDestinationId] = useState<TestAirportId>("NGA");
  const destination = TEST_AIRPORTS.find(airport => airport.id === destinationId) ?? TEST_AIRPORTS[1];
  const solution = useMemo(
    () => snapshot ? calculateNavigationSolution(snapshot, destination) : null,
    [snapshot, destination]
  );

  return (
    <aside className="navigation-panel" aria-label="Airport navigation">
      <div className="navigation-heading">
        <div><span className="eyebrow">ASTER BAY · SYNTHETIC NAV</span><h2>DIRECT-TO GUIDANCE</h2></div>
        <span className="navigation-live">NAV</span>
      </div>
      <label className="navigation-label" htmlFor="navigation-destination">DESTINATION AIRPORT</label>
      <select
        id="navigation-destination"
        value={destinationId}
        onChange={event => setDestinationId(event.target.value as TestAirportId)}
      >
        {TEST_AIRPORTS.map(airport => (
          <option key={airport.id} value={airport.id}>{airport.id} · {airport.name}</option>
        ))}
      </select>
      <div className="navigation-destination">
        <span>TO {destination.id}</span>
        <b>{destination.name}</b>
      </div>
      <div className="navigation-main">
        <div className="navigation-compass" aria-label={solution ? "Bearing " + solution.bearingDeg.toFixed(0) + " degrees" : "Navigation waiting for aircraft"}>
          <span className="compass-n">N</span>
          <i style={{ transform: "translate(-50%, -50%) rotate(" + (solution?.relativeBearingDeg ?? 0) + "deg)" }} />
        </div>
        <div className="navigation-bearing">
          <span>BEARING</span>
          <b>{solution ? solution.bearingDeg.toFixed(0).padStart(3, "0") + "°" : "—"}</b>
          <small>{solution?.turnDirection ?? "WAITING FOR FLIGHT DATA"}</small>
        </div>
      </div>
      <div className="navigation-metrics">
        <div><span>RANGE</span><b>{solution ? solution.distanceNm.toFixed(2) + " NM" : "—"}</b></div>
        <div><span>TURN</span><b>{solution ? (solution.turnMagnitudeDeg < 3 ? "0°" : solution.turnMagnitudeDeg.toFixed(0) + "°") : "—"}</b></div>
        <div><span>GROUND SPEED</span><b>{snapshot ? snapshot.groundSpeedKts.toFixed(0) + " KT" : "—"}</b></div>
        <div><span>EST. TIME</span><b>{formatEta(solution?.etaMinutes ?? null)}</b></div>
      </div>
      <p>Direct-line guidance for this fictional test region only. Not real-world navigation data.</p>
    </aside>
  );
}
