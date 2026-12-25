import React, { useEffect, useRef, useState } from 'react';
import {
  AircraftSpec,
  FlightPlan,
  GameMode,
  GraphicsQuality,
  NavWaypoint,
  SimLaunchConfig,
  TimeOfDay,
  WeatherPreset,
} from '../types/sim';
import { AIRCRAFT_LIST, AIRCRAFT_SPECS } from '../data/aircraft';
import { AIRPORTS, ENROUTE_VORS, getAirport } from '../data/airports';
import { Plane, MapPin, Compass, Play, Sun, Cloud, Cpu, Keyboard } from 'lucide-react';

interface MainMenuProps {
  onLaunch: (config: SimLaunchConfig) => void;
  onShowControls: () => void;
}

export const MainMenu: React.FC<MainMenuProps> = ({ onLaunch, onShowControls }) => {
  const [mode, setMode] = useState<GameMode>('takeoff');
  const [aircraftId, setAircraftId] = useState<AircraftSpec['id']>('cessna172');

  const [airportIcao, setAirportIcao] = useState<string>('KSFO');
  const [runwayEndId, setRunwayEndId] = useState<string>('28L');

  const [depIcao, setDepIcao] = useState<string>('KSFO');
  const [depStandId, setDepStandId] = useState<string>('Gate A1');
  const [depRunwayId, setDepRunwayId] = useState<string>('28L');
  const [arrIcao, setArrIcao] = useState<string>('KLAX');
  const [arrRunwayId, setArrRunwayId] = useState<string>('24L');
  const [arrStandId, setArrStandId] = useState<string>('Gate T1');
  const [selectedWaypoints, setSelectedWaypoints] = useState<NavWaypoint[]>([ENROUTE_VORS[2]]);
  const [cruiseAltFt, setCruiseAltFt] = useState<number>(5500);

  const [timeOfDay, setTimeOfDay] = useState<TimeOfDay>('day');
  const [weather, setWeather] = useState<WeatherPreset>('scattered');
  const [quality, setQuality] = useState<GraphicsQuality>('medium');

  const mapCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const selectedAirport = getAirport(airportIcao);
  const depAirport = getAirport(depIcao);
  const arrAirport = getAirport(arrIcao);

  useEffect(() => {
    setRunwayEndId(selectedAirport.runways[0].ends[0].id);
  }, [airportIcao]);

  useEffect(() => {
    setDepStandId(depAirport.parkingStands[0].id);
    setDepRunwayId(depAirport.runways[0].ends[0].id);
  }, [depIcao]);

  useEffect(() => {
    setArrStandId(arrAirport.parkingStands[0].id);
    setArrRunwayId(arrAirport.runways[0].ends[0].id);
  }, [arrIcao]);

  const routePoints = [
    { x: depAirport.center.x, z: depAirport.center.z },
    ...selectedWaypoints.map((w) => ({ x: w.position.x, z: w.position.z })),
    { x: arrAirport.center.x, z: arrAirport.center.z },
  ];
  let totalDistM = 0;
  for (let i = 0; i < routePoints.length - 1; i++) {
    totalDistM += Math.hypot(routePoints[i + 1].x - routePoints[i].x, routePoints[i + 1].z - routePoints[i].z);
  }
  const totalDistNm = totalDistM * 0.000539957;
  const spec = AIRCRAFT_SPECS[aircraftId];
  const eteMin = Math.max(1, Math.round((totalDistNm / spec.cruiseSpeedKts) * 60 + 4));

  useEffect(() => {
    if (mode !== 'route') return;
    const canvas = mapCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    const cx = w / 2;
    const cy = h / 2;
    const scale = 0.0072;

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#07111d';
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = 'rgba(56, 189, 248, 0.12)';
    ctx.lineWidth = 1;
    for (let x = 0; x < w; x += 40) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
    }
    for (let y = 0; y < h; y += 40) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
    }

    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2;
    ctx.setLineDash([7, 6]);
    ctx.beginPath();
    routePoints.forEach((pt, i) => {
      const px = cx + pt.x * scale;
      const py = cy + pt.z * scale;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.stroke();
    ctx.setLineDash([]);

    for (const vor of ENROUTE_VORS) {
      const px = cx + vor.position.x * scale;
      const py = cy + vor.position.z * scale;
      const isSelected = selectedWaypoints.some((wpt) => wpt.id === vor.id);
      ctx.fillStyle = isSelected ? '#e879f9' : '#64748b';
      ctx.beginPath(); ctx.arc(px, py, 5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = isSelected ? '#f5d0fe' : '#cbd5e1';
      ctx.font = '600 10px "JetBrains Mono", monospace';
      ctx.fillText(vor.id, px + 8, py + 3);
    }

    for (const ap of AIRPORTS) {
      const px = cx + ap.center.x * scale;
      const py = cy + ap.center.z * scale;
      const isDep = ap.icao === depIcao;
      const isArr = ap.icao === arrIcao;
      ctx.fillStyle = isDep ? '#4ade80' : isArr ? '#fbbf24' : '#38bdf8';
      ctx.beginPath(); ctx.arc(px, py, 7, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#f8fafc';
      ctx.font = '700 11px "JetBrains Mono", monospace';
      ctx.fillText(ap.icao, px + 9, py - 2);
      ctx.fillStyle = '#94a3b8';
      ctx.font = '10px Inter, sans-serif';
      ctx.fillText(ap.city, px + 9, py + 11);
    }
  }, [mode, depIcao, arrIcao, selectedWaypoints]);

  const handleMapClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = mapCanvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const mx = ((e.clientX - rect.left) / rect.width) * canvas.width;
    const my = ((e.clientY - rect.top) / rect.height) * canvas.height;
    const scale = 0.0072;
    const wx = (mx - canvas.width / 2) / scale;
    const wz = (my - canvas.height / 2) / scale;

    for (const vor of ENROUTE_VORS) {
      if (Math.hypot(vor.position.x - wx, vor.position.z - wz) < 1600) {
        setSelectedWaypoints((prev) =>
          prev.some((point) => point.id === vor.id)
            ? prev.filter((point) => point.id !== vor.id)
            : [...prev, vor]
        );
        return;
      }
    }
  };

  const handleLaunch = () => {
    if (mode === 'route') {
      const flightPlan: FlightPlan = {
        departureIcao: depIcao,
        departureRunwayId: depRunwayId,
        departureStandId: depStandId,
        arrivalIcao: arrIcao,
        arrivalRunwayId: arrRunwayId,
        arrivalStandId: arrStandId,
        waypoints: selectedWaypoints,
        cruiseAltitudeFt: cruiseAltFt,
      };
      onLaunch({
        mode: 'route',
        aircraftId,
        airportIcao: depIcao,
        runwayEndId: depRunwayId,
        timeOfDay,
        weather,
        quality,
        flightPlan,
      });
    } else {
      onLaunch({ mode, aircraftId, airportIcao, runwayEndId, timeOfDay, weather, quality });
    }
  };

  const modes: Array<{ id: GameMode; label: string; note: string }> = [
    { id: 'takeoff', label: 'Takeoff', note: 'Hot-start runway lineup' },
    { id: 'landing', label: 'Landing', note: 'Stabilised final approach' },
    { id: 'route', label: 'Flight plan', note: 'Cold & dark gate departure' },
  ];

  return (
    <main className="launch-screen">
      <div className="launch-shell">
        <header className="launch-header">
          <div className="launch-brand">
            <div className="launch-brand-icon"><Plane size={22} /></div>
            <div>
              <span className="launch-eyebrow">REAL-TIME FLIGHT SIMULATION</span>
              <h1>AeroSim <span>3D</span></h1>
              <p>Configure your aircraft, departure and weather.</p>
            </div>
          </div>
          <div className="launch-header-meta">
            <span className="status-dot" /> 6-DOF FLIGHT MODEL
            <span className="header-divider" />
            THREE.JS WORLD
            <span className="header-divider" />
            <span className="mono">V 2.0</span>
            <button type="button" className="menu-controls-button" onClick={onShowControls}>
              <Keyboard size={15} /> CONTROLS
            </button>
          </div>
        </header>

        <nav className="launch-mode-tabs" aria-label="Flight mode">
          {modes.map((tab) => {
            const active = mode === tab.id;
            const Icon = tab.id === 'takeoff' ? Plane : tab.id === 'landing' ? MapPin : Compass;
            return (
              <button
                type="button"
                key={tab.id}
                onClick={() => setMode(tab.id)}
                className={active ? 'launch-mode-tab is-selected' : 'launch-mode-tab'}
              >
                <span className="mode-tab-icon"><Icon size={17} /></span>
                <span className="mode-tab-copy">
                  <strong>{tab.label}</strong>
                  <small>{tab.note}</small>
                </span>
                <span className="mode-tab-index">{active ? 'SELECTED' : '0' + (modes.findIndex((item) => item.id === tab.id) + 1)}</span>
              </button>
            );
          })}
        </nav>

        <div className="launch-content">
          <div className="launch-left-column">
            <section className="launch-card aircraft-card">
              <div className="launch-section-heading">
                <div className="section-number">01</div>
                <div><span>CONFIGURATION</span><h2>Select aircraft</h2></div>
                <span className="section-count">{AIRCRAFT_LIST.length} AVAILABLE</span>
              </div>

              <div className="aircraft-options">
                {AIRCRAFT_LIST.map((ac) => {
                  const selected = ac.id === aircraftId;
                  return (
                    <button
                      type="button"
                      key={ac.id}
                      onClick={() => setAircraftId(ac.id)}
                      className={selected ? 'aircraft-option is-selected' : 'aircraft-option'}
                    >
                      <span className="aircraft-option-icon"><Plane size={19} /></span>
                      <span className="aircraft-option-main">
                        <span className="aircraft-option-topline">
                          <strong>{ac.name}</strong>
                          <small>{ac.category}</small>
                        </span>
                        <span className="aircraft-option-description">{ac.description}</span>
                        <span className="aircraft-option-stats">
                          <span><b>{ac.cruiseSpeedKts}</b> kt cruise</span>
                          <span><b>{ac.stallSpeedKts}</b> kt stall</span>
                          <span><b>{ac.vRotateKts}</b> kt rotate</span>
                        </span>
                      </span>
                      <span className="aircraft-option-check">{selected ? '✓' : ''}</span>
                    </button>
                  );
                })}
              </div>

              <div className="selected-aircraft-summary">
                <div>
                  <span>SELECTED AIRCRAFT</span>
                  <strong>{spec.name}</strong>
                </div>
                <div className="summary-metric"><b>{Math.round(spec.massKg).toLocaleString()}</b><small>KG MTOW / MASS</small></div>
                <div className="summary-metric"><b>{spec.wingspanM.toFixed(1)} m</b><small>WINGSPAN</small></div>
              </div>
            </section>

            <section className="launch-card environment-card">
              <div className="launch-section-heading">
                <div className="section-number">02</div>
                <div><span>FLIGHT CONDITIONS</span><h2>Environment</h2></div>
              </div>
              <div className="environment-fields">
                <label className="launch-field">
                  <span><Sun size={14} /> Time of day</span>
                  <select value={timeOfDay} onChange={(e) => setTimeOfDay(e.target.value as TimeOfDay)}>
                    <option value="dawn">Dawn</option>
                    <option value="day">Daylight</option>
                    <option value="dusk">Dusk</option>
                    <option value="night">Night</option>
                  </select>
                </label>
                <label className="launch-field">
                  <span><Cloud size={14} /> Weather</span>
                  <select value={weather} onChange={(e) => setWeather(e.target.value as WeatherPreset)}>
                    <option value="clear">Clear skies</option>
                    <option value="scattered">Scattered cloud</option>
                    <option value="overcast">Overcast</option>
                    <option value="crosswind">15 kt crosswind</option>
                  </select>
                </label>
                <label className="launch-field">
                  <span><Cpu size={14} /> Graphics</span>
                  <select value={quality} onChange={(e) => setQuality(e.target.value as GraphicsQuality)}>
                    <option value="low">Performance</option>
                    <option value="medium">Balanced</option>
                    <option value="high">High detail</option>
                  </select>
                </label>
              </div>
              <p className="environment-note">Weather and lighting affect visibility, air density and crosswind behaviour.</p>
            </section>
          </div>

          <section className="launch-card mission-card">
            {mode !== 'route' ? (
              <>
                <div className="launch-section-heading">
                  <div className="section-number">03</div>
                  <div>
                    <span>DEPARTURE SETUP</span>
                    <h2>{mode === 'takeoff' ? 'Airport & runway' : 'Approach runway'}</h2>
                  </div>
                  <span className="section-count">{AIRPORTS.length} AIRPORTS</span>
                </div>

                <div className="airport-options">
                  {AIRPORTS.map((ap) => {
                    const active = ap.icao === airportIcao;
                    return (
                      <button
                        type="button"
                        key={ap.icao}
                        onClick={() => setAirportIcao(ap.icao)}
                        className={active ? 'airport-option is-selected' : 'airport-option'}
                      >
                        <span className="airport-code">{ap.icao}</span>
                        <strong>{ap.name}</strong>
                        <span>{ap.city}</span>
                        <small>ELEV {Math.round(ap.elevation * 3.28084).toLocaleString()} FT · {ap.runways.length} RWYS</small>
                      </button>
                    );
                  })}
                </div>

                <div className="runway-heading">
                  <div><span>AVAILABLE RUNWAYS</span><strong>{selectedAirport.icao} · {selectedAirport.name}</strong></div>
                  <span className="runway-hint">Select the runway end for your {mode === 'takeoff' ? 'departure' : 'approach'}.</span>
                </div>
                <div className="runway-options">
                  {selectedAirport.runways.flatMap((rwy) =>
                    rwy.ends.map((end) => (
                      <button
                        type="button"
                        key={end.id}
                        onClick={() => setRunwayEndId(end.id)}
                        className={runwayEndId === end.id ? 'runway-option is-selected' : 'runway-option'}
                      >
                        <span className="runway-designator">RWY <b>{end.id}</b></span>
                        <span className="runway-bearing">HDG {end.headingDeg.toString().padStart(3, '0')}°</span>
                        <span className="runway-length">{rwy.length.toLocaleString()} m</span>
                      </button>
                    ))
                  )}
                </div>

                <div className="mission-info-strip">
                  <div><span>START POSITION</span><strong>{mode === 'takeoff' ? 'Runway threshold' : '3.2° final · 4.2 km'}</strong></div>
                  <div><span>ENGINE STATE</span><strong>{mode === 'takeoff' ? 'Running · takeoff power preset' : 'Running · approach power'}</strong></div>
                  <div><span>LANDING GEAR</span><strong>DOWN</strong></div>
                </div>
              </>
            ) : (
              <>
                <div className="launch-section-heading">
                  <div className="section-number">03</div>
                  <div><span>ROUTE SETUP</span><h2>Flight plan</h2></div>
                  <span className="route-estimate">{totalDistNm.toFixed(1)} NM · {eteMin} MIN</span>
                </div>

                <div className="route-map-wrap">
                  <div className="route-map-topline"><span>ROUTE MAP</span><small>CLICK FIXES TO ADD / REMOVE THEM</small></div>
                  <canvas ref={mapCanvasRef} width={540} height={230} onClick={handleMapClick} className="route-map-canvas" />
                  <div className="route-map-legend"><span><i className="legend-departure" /> DEPARTURE</span><span><i className="legend-arrival" /> ARRIVAL</span><span><i className="legend-fix" /> WAYPOINT</span></div>
                </div>

                <div className="route-leg-grid">
                  <div className="route-leg departure-leg">
                    <div className="route-leg-heading"><span>FROM</span><strong>DEPARTURE</strong></div>
                    <label className="launch-field">
                      <span>Airport</span>
                      <select value={depIcao} onChange={(e) => setDepIcao(e.target.value)}>
                        {AIRPORTS.map((a) => <option key={a.icao} value={a.icao}>{a.icao} — {a.name}</option>)}
                      </select>
                    </label>
                    <div className="route-field-row">
                      <label className="launch-field">
                        <span>Stand</span>
                        <select value={depStandId} onChange={(e) => setDepStandId(e.target.value)}>
                          {depAirport.parkingStands.map((s) => <option key={s.id} value={s.id}>{s.id}</option>)}
                        </select>
                      </label>
                      <label className="launch-field">
                        <span>Runway</span>
                        <select value={depRunwayId} onChange={(e) => setDepRunwayId(e.target.value)}>
                          {depAirport.runways.flatMap((r) => r.ends.map((e) => <option key={e.id} value={e.id}>RWY {e.id}</option>))}
                        </select>
                      </label>
                    </div>
                  </div>

                  <div className="route-leg arrival-leg">
                    <div className="route-leg-heading"><span>TO</span><strong>ARRIVAL</strong></div>
                    <label className="launch-field">
                      <span>Airport</span>
                      <select value={arrIcao} onChange={(e) => setArrIcao(e.target.value)}>
                        {AIRPORTS.map((a) => <option key={a.icao} value={a.icao}>{a.icao} — {a.name}</option>)}
                      </select>
                    </label>
                    <div className="route-field-row">
                      <label className="launch-field">
                        <span>Runway</span>
                        <select value={arrRunwayId} onChange={(e) => setArrRunwayId(e.target.value)}>
                          {arrAirport.runways.flatMap((r) => r.ends.map((e) => <option key={e.id} value={e.id}>RWY {e.id}</option>))}
                        </select>
                      </label>
                      <label className="launch-field">
                        <span>Stand</span>
                        <select value={arrStandId} onChange={(e) => setArrStandId(e.target.value)}>
                          {arrAirport.parkingStands.map((s) => <option key={s.id} value={s.id}>{s.id}</option>)}
                        </select>
                      </label>
                    </div>
                  </div>
                </div>

                <div className="route-summary-row">
                  <div><span>ENROUTE FIXES</span><strong>{selectedWaypoints.length > 0 ? selectedWaypoints.map((w) => w.id).join(' → ') : 'DIRECT'}</strong></div>
                  <label className="cruise-alt-field"><span>CRUISE ALTITUDE</span>
                    <select value={cruiseAltFt} onChange={(e) => setCruiseAltFt(Number(e.target.value))}>
                      {[3500, 4500, 5500, 7500, 9500].map((alt) => <option key={alt} value={alt}>{alt.toLocaleString()} FT</option>)}
                    </select>
                  </label>
                </div>
              </>
            )}

            <div className="launch-submit-row">
              <div className="launch-session-note">
                <span>{mode === 'route' ? 'COLD & DARK START' : mode === 'takeoff' ? 'HOT START · TAKEOFF ROLL' : 'STABILISED FINAL APPROACH'}</span>
                <small>{mode === 'route' ? 'Cold & dark: press B for battery, I for engine, hold Shift for power and press P to release the parking brake.' : mode === 'takeoff' ? 'Hot start: engine running, brakes released and 100% takeoff power. Hold Ctrl to reduce power.' : 'Aircraft spawns established with gear down and approach power. Use Shift / Ctrl to adjust thrust.'}</small>
              </div>
              <button type="button" onClick={handleLaunch} className="launch-button">
                <span>Launch flight</span><Play size={17} fill="currentColor" />
              </button>
            </div>
          </section>
        </div>

        <footer className="launch-footer">
          <span>FLIGHT DECK CONTROLS</span>
          <span><kbd>SHIFT</kbd> Increase power</span>
          <span><kbd>CTRL</kbd> Reduce power</span>
          <span><kbd>W / S</kbd> Elevator</span>
          <span><kbd>A / D</kbd> Aileron</span>
          <span><kbd>Q / E</kbd> Rudder</span>
          <span><kbd>C</kbd> Camera</span>
          <span><kbd>ESC</kbd> Pause</span>
        </footer>
      </div>
    </main>
  );
};
