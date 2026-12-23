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
import { Plane, MapPin, Compass, Play, Sun, Cloud, Cpu } from 'lucide-react';

interface MainMenuProps {
  onLaunch: (config: SimLaunchConfig) => void;
}

export const MainMenu: React.FC<MainMenuProps> = ({ onLaunch }) => {
  const [mode, setMode] = useState<GameMode>('takeoff');
  const [aircraftId, setAircraftId] = useState<AircraftSpec['id']>('cessna172');

  // Custom Takeoff / Landing state
  const [airportIcao, setAirportIcao] = useState<string>('KSFO');
  const [runwayEndId, setRunwayEndId] = useState<string>('28L');

  // Route Planner state
  const [depIcao, setDepIcao] = useState<string>('KSFO');
  const [depStandId, setDepStandId] = useState<string>('Gate A1');
  const [depRunwayId, setDepRunwayId] = useState<string>('28L');
  const [arrIcao, setArrIcao] = useState<string>('KLAX');
  const [arrRunwayId, setArrRunwayId] = useState<string>('24L');
  const [arrStandId, setArrStandId] = useState<string>('Gate T1');
  const [selectedWaypoints, setSelectedWaypoints] = useState<NavWaypoint[]>([ENROUTE_VORS[2]]);
  const [cruiseAltFt, setCruiseAltFt] = useState<number>(5500);

  // Environment
  const [timeOfDay, setTimeOfDay] = useState<TimeOfDay>('day');
  const [weather, setWeather] = useState<WeatherPreset>('scattered');
  const [quality, setQuality] = useState<GraphicsQuality>('medium');

  const mapCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const selectedAirport = getAirport(airportIcao);
  const depAirport = getAirport(depIcao);
  const arrAirport = getAirport(arrIcao);

  // Sync runway/stand defaults when airport changes
  useEffect(() => {
    const firstEnd = selectedAirport.runways[0].ends[0].id;
    setRunwayEndId(firstEnd);
  }, [airportIcao]);

  useEffect(() => {
    setDepStandId(depAirport.parkingStands[0].id);
    setDepRunwayId(depAirport.runways[0].ends[0].id);
  }, [depIcao]);

  useEffect(() => {
    setArrStandId(arrAirport.parkingStands[0].id);
    setArrRunwayId(arrAirport.runways[0].ends[0].id);
  }, [arrIcao]);

  // Compute total route distance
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

  // Draw interactive 2D Navigation Map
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
    const scale = 0.0072; // 45km span fits nicely

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#09111f';
    ctx.fillRect(0, 0, w, h);

    // Lat/Lon grid
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.1)';
    ctx.lineWidth = 1;
    for (let x = 0; x < w; x += 40) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    for (let y = 0; y < h; y += 40) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    // Route Line
    ctx.strokeStyle = '#e879f9';
    ctx.lineWidth = 2.5;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    routePoints.forEach((pt, i) => {
      const px = cx + pt.x * scale;
      const py = cy + pt.z * scale;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.stroke();
    ctx.setLineDash([]);

    // Enroute VORs / Fixes
    for (const vor of ENROUTE_VORS) {
      const px = cx + vor.position.x * scale;
      const py = cy + vor.position.z * scale;
      const isSelected = selectedWaypoints.some((wpt) => wpt.id === vor.id);

      ctx.fillStyle = isSelected ? '#e879f9' : '#64748b';
      ctx.beginPath();
      ctx.moveTo(px, py - 6);
      ctx.lineTo(px + 6, py + 5);
      ctx.lineTo(px - 6, py + 5);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = isSelected ? '#f5d0fe' : '#94a3b8';
      ctx.font = '600 10px JetBrains Mono, monospace';
      ctx.fillText(vor.id, px + 8, py + 3);
    }

    // Airports
    for (const ap of AIRPORTS) {
      const px = cx + ap.center.x * scale;
      const py = cy + ap.center.z * scale;
      const isDep = ap.icao === depIcao;
      const isArr = ap.icao === arrIcao;

      ctx.fillStyle = isDep ? '#22ff88' : isArr ? '#fbbf24' : '#38bdf8';
      ctx.beginPath();
      ctx.arc(px, py, 6, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#f8fafc';
      ctx.font = 'bold 11px JetBrains Mono, monospace';
      ctx.fillText(`${ap.icao}`, px + 9, py - 2);
      ctx.fillStyle = '#94a3b8';
      ctx.font = '10px Inter, sans-serif';
      ctx.fillText(ap.city, px + 9, py + 10);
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

    // Check if clicked near an enroute VOR to toggle it
    for (const vor of ENROUTE_VORS) {
      if (Math.hypot(vor.position.x - wx, vor.position.z - wz) < 1600) {
        setSelectedWaypoints((prev) =>
          prev.some((p) => p.id === vor.id) ? prev.filter((p) => p.id !== vor.id) : [...prev, vor]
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
      onLaunch({
        mode,
        aircraftId,
        airportIcao,
        runwayEndId,
        timeOfDay,
        weather,
        quality,
      });
    }
  };

  return (
    <div className="sim-menu-viewport fixed inset-0 bg-gradient-to-br from-slate-950 via-slate-900 to-sky-950 overflow-y-auto flex items-center justify-center">
      <div className="sim-menu-card max-w-6xl w-full glass-panel rounded-2xl">
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-700/70 pb-5 mb-6">
          <div>
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-xl bg-sky-500/20 border border-sky-400/40 flex items-center justify-center">
                <Plane className="w-5 h-5 text-sky-400" />
              </div>
              <div>
                <h1 className="text-2xl font-bold tracking-tight text-white">AeroSim 3D</h1>
                <p className="text-xs text-slate-400">
                  Three.js + Rapier3D Physics · Procedural Chunked World · Multi-Airport ATC
                </p>
              </div>
            </div>
          </div>

          {/* Mode Tabs */}
          <div className="flex bg-slate-950/70 p-1 rounded-xl border border-slate-700/60">
            {[
              { id: 'takeoff', label: 'Custom Takeoff', icon: Plane },
              { id: 'landing', label: 'Final Approach', icon: MapPin },
              { id: 'route', label: 'Flight Route Planner', icon: Compass },
            ].map((tab) => {
              const Icon = tab.icon;
              const active = mode === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => setMode(tab.id as GameMode)}
                  className={`px-3.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer ${
                    active
                      ? 'bg-sky-600 text-white shadow'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          {/* Left Column: Aircraft & Environment */}
          <div className="lg:col-span-5 flex flex-col gap-5">
            {/* Aircraft Selection */}
            <div>
              <h2 className="text-xs uppercase tracking-wider font-semibold text-sky-400 mb-2.5">
                1. Select Aircraft
              </h2>
              <div className="flex flex-col gap-2">
                {AIRCRAFT_LIST.map((ac) => {
                  const selected = ac.id === aircraftId;
                  return (
                    <button
                      key={ac.id}
                      onClick={() => setAircraftId(ac.id)}
                      className={`text-left p-3 rounded-xl border transition-all cursor-pointer ${
                        selected
                          ? 'bg-sky-500/15 border-sky-400 shadow-lg'
                          : 'bg-slate-900/60 border-slate-700/70 hover:border-slate-500'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-sm text-white">{ac.name}</span>
                        <span className="text-[11px] mono text-sky-300">{ac.category}</span>
                      </div>
                      <p className="text-xs text-slate-400 mt-1">{ac.description}</p>
                      <div className="flex gap-4 mt-2 text-[11px] mono text-slate-300">
                        <span>Cruise: {ac.cruiseSpeedKts} kt</span>
                        <span>Stall: {ac.stallSpeedKts} kt</span>
                        <span>Rotate: {ac.vRotateKts} kt</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Time, Weather, Quality */}
            <div className="grid grid-cols-3 gap-3 bg-slate-900/50 p-3.5 rounded-xl border border-slate-800">
              <div>
                <label className="text-[11px] text-slate-400 flex items-center gap-1 mb-1">
                  <Sun className="w-3 h-3 text-amber-400" /> Time
                </label>
                <select
                  value={timeOfDay}
                  onChange={(e) => setTimeOfDay(e.target.value as TimeOfDay)}
                  className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-slate-100"
                >
                  <option value="dawn">Dawn</option>
                  <option value="day">Daylight</option>
                  <option value="dusk">Dusk</option>
                  <option value="night">Night</option>
                </select>
              </div>
              <div>
                <label className="text-[11px] text-slate-400 flex items-center gap-1 mb-1">
                  <Cloud className="w-3 h-3 text-sky-400" /> Weather
                </label>
                <select
                  value={weather}
                  onChange={(e) => setWeather(e.target.value as WeatherPreset)}
                  className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-slate-100"
                >
                  <option value="clear">Clear Skies</option>
                  <option value="scattered">Scattered</option>
                  <option value="overcast">Overcast</option>
                  <option value="crosswind">15kt Crosswind</option>
                </select>
              </div>
              <div>
                <label className="text-[11px] text-slate-400 flex items-center gap-1 mb-1">
                  <Cpu className="w-3 h-3 text-emerald-400" /> Chunk LOD
                </label>
                <select
                  value={quality}
                  onChange={(e) => setQuality(e.target.value as GraphicsQuality)}
                  className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-slate-100"
                >
                  <option value="low">Low (Fast)</option>
                  <option value="medium">Medium</option>
                  <option value="high">High</option>
                </select>
              </div>
            </div>
          </div>

          {/* Right Column: Airport/Runway or Route Planner */}
          <div className="lg:col-span-7 flex flex-col justify-between bg-slate-900/45 rounded-xl border border-slate-800 p-4">
            {mode !== 'route' ? (
              <div>
                <h2 className="text-xs uppercase tracking-wider font-semibold text-sky-400 mb-3">
                  2. Select Airport & Runway ({mode === 'takeoff' ? 'Lineup on Threshold' : '3° Final Approach'})
                </h2>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 mb-4">
                  {AIRPORTS.map((ap) => {
                    const active = ap.icao === airportIcao;
                    return (
                      <button
                        key={ap.icao}
                        onClick={() => setAirportIcao(ap.icao)}
                        className={`text-left p-3 rounded-xl border transition-all cursor-pointer ${
                          active
                            ? 'bg-sky-500/15 border-sky-400'
                            : 'bg-slate-950/60 border-slate-800 hover:border-slate-600'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="mono font-bold text-sm text-white">{ap.icao}</span>
                          <span className="mono text-[11px] text-slate-400">
                            ELEV {Math.round(ap.elevation * 3.28084)} ft
                          </span>
                        </div>
                        <div className="text-xs text-slate-200 font-medium mt-0.5">{ap.name}</div>
                        <div className="text-[11px] text-slate-400 mt-1">
                          {ap.runways.length} Runways · {ap.parkingStands.length} Stands
                        </div>
                      </button>
                    );
                  })}
                </div>

                <label className="text-xs text-slate-400 block mb-2">Available Runways at {selectedAirport.icao}</label>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {selectedAirport.runways.flatMap((rwy) =>
                    rwy.ends.map((end) => (
                      <button
                        key={end.id}
                        onClick={() => setRunwayEndId(end.id)}
                        className={`p-2.5 rounded-lg border text-left transition-all cursor-pointer ${
                          runwayEndId === end.id
                            ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                            : 'bg-slate-950/60 border-slate-800 text-slate-300 hover:border-slate-600'
                        }`}
                      >
                        <div className="mono font-bold text-sm">RWY {end.id}</div>
                        <div className="text-[11px] text-slate-400 mono">
                          HDG {end.headingDeg.toString().padStart(3, '0')}° · {rwy.length}m
                        </div>
                      </button>
                    ))
                  )}
                </div>
              </div>
            ) : (
              <div>
                <div className="flex items-center justify-between mb-2">
                  <h2 className="text-xs uppercase tracking-wider font-semibold text-sky-400">
                    2. Flight Route Planner (Click VORs on Map to Toggle)
                  </h2>
                  <span className="mono text-xs text-fuchsia-300">
                    {totalDistNm.toFixed(1)} NM · ETE {eteMin} min
                  </span>
                </div>

                <canvas
                  ref={mapCanvasRef}
                  width={540}
                  height={230}
                  onClick={handleMapClick}
                  className="w-full h-[210px] rounded-xl border border-slate-700 cursor-crosshair mb-3"
                />

                <div className="grid grid-cols-2 gap-3 text-xs">
                  {/* Departure */}
                  <div className="bg-slate-950/60 p-2.5 rounded-lg border border-slate-800">
                    <div className="text-[11px] font-semibold text-emerald-400 mb-1.5">DEPARTURE</div>
                    <select
                      value={depIcao}
                      onChange={(e) => setDepIcao(e.target.value)}
                      className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 mb-1.5 text-xs"
                    >
                      {AIRPORTS.map((a) => (
                        <option key={a.icao} value={a.icao}>
                          {a.icao} — {a.name}
                        </option>
                      ))}
                    </select>
                    <div className="grid grid-cols-2 gap-1.5">
                      <select
                        value={depStandId}
                        onChange={(e) => setDepStandId(e.target.value)}
                        className="bg-slate-900 border border-slate-700 rounded px-1.5 py-1 text-[11px]"
                      >
                        {depAirport.parkingStands.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.id}
                          </option>
                        ))}
                      </select>
                      <select
                        value={depRunwayId}
                        onChange={(e) => setDepRunwayId(e.target.value)}
                        className="bg-slate-900 border border-slate-700 rounded px-1.5 py-1 text-[11px]"
                      >
                        {depAirport.runways.flatMap((r) =>
                          r.ends.map((e) => (
                            <option key={e.id} value={e.id}>
                              RWY {e.id}
                            </option>
                          ))
                        )}
                      </select>
                    </div>
                  </div>

                  {/* Arrival */}
                  <div className="bg-slate-950/60 p-2.5 rounded-lg border border-slate-800">
                    <div className="text-[11px] font-semibold text-amber-400 mb-1.5">ARRIVAL</div>
                    <select
                      value={arrIcao}
                      onChange={(e) => setArrIcao(e.target.value)}
                      className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 mb-1.5 text-xs"
                    >
                      {AIRPORTS.map((a) => (
                        <option key={a.icao} value={a.icao}>
                          {a.icao} — {a.name}
                        </option>
                      ))}
                    </select>
                    <div className="grid grid-cols-2 gap-1.5">
                      <select
                        value={arrRunwayId}
                        onChange={(e) => setArrRunwayId(e.target.value)}
                        className="bg-slate-900 border border-slate-700 rounded px-1.5 py-1 text-[11px]"
                      >
                        {arrAirport.runways.flatMap((r) =>
                          r.ends.map((e) => (
                            <option key={e.id} value={e.id}>
                              RWY {e.id}
                            </option>
                          ))
                        )}
                      </select>
                      <select
                        value={arrStandId}
                        onChange={(e) => setArrStandId(e.target.value)}
                        className="bg-slate-900 border border-slate-700 rounded px-1.5 py-1 text-[11px]"
                      >
                        {arrAirport.parkingStands.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.id}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>

                <div className="mt-2.5 flex items-center justify-between text-xs">
                  <span className="text-slate-400">
                    Enroute Fixes: {selectedWaypoints.length > 0 ? selectedWaypoints.map((w) => w.id).join(' → ') : 'Direct'}
                  </span>
                  <div className="flex items-center gap-2">
                    <span className="text-slate-400">Cruise Alt:</span>
                    <select
                      value={cruiseAltFt}
                      onChange={(e) => setCruiseAltFt(Number(e.target.value))}
                      className="bg-slate-900 border border-slate-700 rounded px-2 py-0.5 text-xs mono"
                    >
                      {[3500, 4500, 5500, 7500, 9500].map((alt) => (
                        <option key={alt} value={alt}>
                          {alt.toLocaleString()} ft
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>
            )}

            <div className="mt-5 pt-4 border-t border-slate-800 flex items-center justify-between">
              <div className="text-xs text-slate-400">
                {mode === 'route'
                  ? 'Full sequence: Startup → Taxi → Takeoff → Cruise → Landing → Park'
                  : mode === 'takeoff'
                  ? 'Spawns engines running on runway threshold'
                  : 'Spawns stabilized on 3° final approach'}
              </div>
              <button onClick={handleLaunch} className="btn-primary !px-6 !py-2.5 text-sm">
                <Play className="w-4 h-4 fill-current" /> Launch Flight
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
