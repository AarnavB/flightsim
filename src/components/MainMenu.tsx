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
import { Plane, MapPin, Compass, Play, Sun, Cloud, Cpu, ArrowRight } from 'lucide-react';

interface MainMenuProps {
  onLaunch: (config: SimLaunchConfig) => void;
}

export const MainMenu: React.FC<MainMenuProps> = ({ onLaunch }) => {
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
    ctx.fillStyle = '#060a14';
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.07)';
    ctx.lineWidth = 1;
    for (let x = 0; x < w; x += 48) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    for (let y = 0; y < h; y += 48) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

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

    for (const vor of ENROUTE_VORS) {
      const px = cx + vor.position.x * scale;
      const py = cy + vor.position.z * scale;
      const isSelected = selectedWaypoints.some((wpt) => wpt.id === vor.id);

      ctx.fillStyle = isSelected ? '#e879f9' : '#475569';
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
      ctx.fillText(ap.icao, px + 9, py - 2);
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
    <div className="fixed inset-0 bg-[#050914] overflow-y-auto px-6 py-8 md:px-12 md:py-10 flex items-center justify-center">
      {/* Subtle ambient background glow */}
      <div className="fixed inset-0 pointer-events-none overflow-hidden">
        <div className="absolute -top-40 -left-40 w-[520px] h-[520px] rounded-full bg-sky-500/10 blur-[120px]" />
        <div className="absolute -bottom-40 -right-40 w-[520px] h-[520px] rounded-full bg-indigo-500/10 blur-[120px]" />
      </div>

      <div className="relative max-w-6xl w-full flex flex-col gap-7">
        {/* Top Navigation Header */}
        <header className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-sky-400/20 to-blue-600/20 border border-sky-400/30 flex items-center justify-center shadow-lg">
              <Plane className="w-5 h-5 text-sky-400" />
            </div>
            <div>
              <h1 className="text-2xl font-semibold tracking-tight text-white">AeroSim 3D</h1>
              <p className="text-xs text-slate-400 tracking-wide">
                Three.js · Rapier3D Physics · Procedural Chunked World
              </p>
            </div>
          </div>

          {/* Mode Segmented Control */}
          <div className="bg-slate-900/80 backdrop-blur-xl p-1.5 rounded-2xl border border-white/10 inline-flex gap-1 self-start lg:self-auto">
            {[
              { id: 'takeoff', label: 'Custom Takeoff', icon: Plane },
              { id: 'landing', label: 'Final Approach', icon: MapPin },
              { id: 'route', label: 'Route Planner', icon: Compass },
            ].map((tab) => {
              const Icon = tab.icon;
              const active = mode === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => setMode(tab.id as GameMode)}
                  className={`px-4 py-2 rounded-xl text-xs font-medium flex items-center gap-2 transition-all cursor-pointer ${
                    active
                      ? 'bg-sky-500 text-white shadow-md shadow-sky-500/25'
                      : 'text-slate-400 hover:text-slate-200 hover:bg-white/5'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {tab.label}
                </button>
              );
            })}
          </div>
        </header>

        {/* Main Content Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-7">
          {/* Left Column: Aircraft Hangar & Environment */}
          <div className="lg:col-span-5 flex flex-col gap-6">
            <section className="bg-slate-900/60 backdrop-blur-xl border border-white/10 rounded-3xl p-6 flex flex-col gap-4">
              <div className="flex items-center justify-between">
                <h2 className="text-xs uppercase tracking-widest font-semibold text-slate-400">Aircraft Hangar</h2>
                <span className="text-[11px] text-sky-400 mono">{AIRCRAFT_LIST.length} Fleet</span>
              </div>

              <div className="flex flex-col gap-3">
                {AIRCRAFT_LIST.map((ac) => {
                  const selected = ac.id === aircraftId;
                  return (
                    <button
                      key={ac.id}
                      onClick={() => setAircraftId(ac.id)}
                      className={`text-left p-4 rounded-2xl border transition-all cursor-pointer ${
                        selected
                          ? 'bg-sky-500/12 border-sky-400/60 shadow-lg shadow-sky-500/5'
                          : 'bg-white/[0.02] border-white/8 hover:border-white/20 hover:bg-white/[0.04]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-sm text-white">{ac.name}</span>
                        <span className="text-[11px] px-2.5 py-0.5 rounded-full bg-white/5 text-sky-300 mono">
                          {ac.category}
                        </span>
                      </div>
                      <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">{ac.description}</p>
                      <div className="flex gap-4 mt-3 text-[11px] mono text-slate-300">
                        <span>CRZ {ac.cruiseSpeedKts} kt</span>
                        <span>STL {ac.stallSpeedKts} kt</span>
                        <span>VR {ac.vRotateKts} kt</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Environment & Performance Strip */}
            <section className="bg-slate-900/60 backdrop-blur-xl border border-white/10 rounded-3xl p-5 grid grid-cols-3 gap-4">
              <div>
                <label className="text-[11px] text-slate-400 flex items-center gap-1.5 mb-2">
                  <Sun className="w-3.5 h-3.5 text-amber-400" /> Time
                </label>
                <select
                  value={timeOfDay}
                  onChange={(e) => setTimeOfDay(e.target.value as TimeOfDay)}
                  className="w-full bg-slate-950/80 border border-white/10 rounded-xl px-3 py-2 text-xs text-slate-100"
                >
                  <option value="dawn">Dawn</option>
                  <option value="day">Daylight</option>
                  <option value="dusk">Dusk</option>
                  <option value="night">Night</option>
                </select>
              </div>
              <div>
                <label className="text-[11px] text-slate-400 flex items-center gap-1.5 mb-2">
                  <Cloud className="w-3.5 h-3.5 text-sky-400" /> Weather
                </label>
                <select
                  value={weather}
                  onChange={(e) => setWeather(e.target.value as WeatherPreset)}
                  className="w-full bg-slate-950/80 border border-white/10 rounded-xl px-3 py-2 text-xs text-slate-100"
                >
                  <option value="clear">Clear</option>
                  <option value="scattered">Scattered</option>
                  <option value="overcast">Overcast</option>
                  <option value="crosswind">Crosswind</option>
                </select>
              </div>
              <div>
                <label className="text-[11px] text-slate-400 flex items-center gap-1.5 mb-2">
                  <Cpu className="w-3.5 h-3.5 text-emerald-400" /> Chunk LOD
                </label>
                <select
                  value={quality}
                  onChange={(e) => setQuality(e.target.value as GraphicsQuality)}
                  className="w-full bg-slate-950/80 border border-white/10 rounded-xl px-3 py-2 text-xs text-slate-100"
                >
                  <option value="low">Low</option>
                  <option value="medium">Medium</option>
                  <option value="high">High</option>
                </select>
              </div>
            </section>
          </div>

          {/* Right Column: Mission Setup */}
          <div className="lg:col-span-7 bg-slate-900/60 backdrop-blur-xl border border-white/10 rounded-3xl p-6 md:p-7 flex flex-col justify-between gap-6">
            {mode !== 'route' ? (
              <div className="flex flex-col gap-6">
                <div className="flex items-center justify-between">
                  <h2 className="text-xs uppercase tracking-widest font-semibold text-slate-400">
                    {mode === 'takeoff' ? 'Departure Airport & Runway' : 'Approach Airport & Runway'}
                  </h2>
                  <span className="text-xs text-sky-400 mono">
                    {mode === 'takeoff' ? 'Threshold Lineup' : '3° Glideslope'}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  {AIRPORTS.map((ap) => {
                    const active = ap.icao === airportIcao;
                    return (
                      <button
                        key={ap.icao}
                        onClick={() => setAirportIcao(ap.icao)}
                        className={`text-left p-4 rounded-2xl border transition-all cursor-pointer ${
                          active
                            ? 'bg-sky-500/12 border-sky-400/60 shadow-lg'
                            : 'bg-white/[0.02] border-white/8 hover:border-white/20'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="mono font-bold text-base text-white">{ap.icao}</span>
                          <span className="mono text-[11px] text-slate-400">
                            {Math.round(ap.elevation * 3.28084)} ft MSL
                          </span>
                        </div>
                        <div className="text-xs text-slate-200 font-medium mt-1">{ap.name}</div>
                        <div className="text-[11px] text-slate-500 mt-1">
                          {ap.runways.length} Runways · {ap.parkingStands.length} Stands
                        </div>
                      </button>
                    );
                  })}
                </div>

                <div>
                  <label className="text-xs text-slate-400 block mb-3">
                    Active Runways at <span className="text-white font-semibold">{selectedAirport.icao}</span>
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    {selectedAirport.runways.flatMap((rwy) =>
                      rwy.ends.map((end) => (
                        <button
                          key={end.id}
                          onClick={() => setRunwayEndId(end.id)}
                          className={`p-3.5 rounded-2xl border text-left transition-all cursor-pointer ${
                            runwayEndId === end.id
                              ? 'bg-emerald-500/15 border-emerald-400/60 text-emerald-200'
                              : 'bg-white/[0.02] border-white/8 text-slate-300 hover:border-white/20'
                          }`}
                        >
                          <div className="mono font-bold text-sm">RWY {end.id}</div>
                          <div className="text-[11px] text-slate-400 mono mt-0.5">
                            {end.headingDeg.toString().padStart(3, '0')}° · {rwy.length}m
                          </div>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-5">
                <div className="flex items-center justify-between">
                  <h2 className="text-xs uppercase tracking-widest font-semibold text-slate-400">
                    Interactive Flight Route Planner
                  </h2>
                  <span className="mono text-xs text-fuchsia-300 bg-fuchsia-500/10 border border-fuchsia-400/25 px-3 py-1 rounded-full">
                    {totalDistNm.toFixed(1)} NM · ETE {eteMin}m
                  </span>
                </div>

                <canvas
                  ref={mapCanvasRef}
                  width={560}
                  height={230}
                  onClick={handleMapClick}
                  className="w-full h-[220px] rounded-2xl border border-white/10 cursor-crosshair"
                />

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                  <div className="bg-white/[0.02] p-4 rounded-2xl border border-white/8 flex flex-col gap-2.5">
                    <div className="text-[11px] font-semibold text-emerald-400 uppercase tracking-wider">Departure</div>
                    <select
                      value={depIcao}
                      onChange={(e) => setDepIcao(e.target.value)}
                      className="w-full bg-slate-950/80 border border-white/10 rounded-xl px-3 py-2 text-xs"
                    >
                      {AIRPORTS.map((a) => (
                        <option key={a.icao} value={a.icao}>
                          {a.icao} — {a.name}
                        </option>
                      ))}
                    </select>
                    <div className="grid grid-cols-2 gap-2">
                      <select
                        value={depStandId}
                        onChange={(e) => setDepStandId(e.target.value)}
                        className="bg-slate-950/80 border border-white/10 rounded-xl px-2.5 py-1.5 text-[11px]"
                      >
                        {depAirport.parkingStands.map((s) => (
                          <option key={s.id} value={s.id}>{s.id}</option>
                        ))}
                      </select>
                      <select
                        value={depRunwayId}
                        onChange={(e) => setDepRunwayId(e.target.value)}
                        className="bg-slate-950/80 border border-white/10 rounded-xl px-2.5 py-1.5 text-[11px]"
                      >
                        {depAirport.runways.flatMap((r) =>
                          r.ends.map((e) => <option key={e.id} value={e.id}>RWY {e.id}</option>)
                        )}
                      </select>
                    </div>
                  </div>

                  <div className="bg-white/[0.02] p-4 rounded-2xl border border-white/8 flex flex-col gap-2.5">
                    <div className="text-[11px] font-semibold text-amber-400 uppercase tracking-wider">Arrival</div>
                    <select
                      value={arrIcao}
                      onChange={(e) => setArrIcao(e.target.value)}
                      className="w-full bg-slate-950/80 border border-white/10 rounded-xl px-3 py-2 text-xs"
                    >
                      {AIRPORTS.map((a) => (
                        <option key={a.icao} value={a.icao}>
                          {a.icao} — {a.name}
                        </option>
                      ))}
                    </select>
                    <div className="grid grid-cols-2 gap-2">
                      <select
                        value={arrRunwayId}
                        onChange={(e) => setArrRunwayId(e.target.value)}
                        className="bg-slate-950/80 border border-white/10 rounded-xl px-2.5 py-1.5 text-[11px]"
                      >
                        {arrAirport.runways.flatMap((r) =>
                          r.ends.map((e) => <option key={e.id} value={e.id}>RWY {e.id}</option>)
                        )}
                      </select>
                      <select
                        value={arrStandId}
                        onChange={(e) => setArrStandId(e.target.value)}
                        className="bg-slate-950/80 border border-white/10 rounded-xl px-2.5 py-1.5 text-[11px]"
                      >
                        {arrAirport.parkingStands.map((s) => (
                          <option key={s.id} value={s.id}>{s.id}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between text-xs px-1">
                  <span className="text-slate-400">
                    Fixes (click map): <span className="text-fuchsia-300 mono">{selectedWaypoints.length > 0 ? selectedWaypoints.map((w) => w.id).join(' → ') : 'Direct'}</span>
                  </span>
                  <div className="flex items-center gap-2">
                    <span className="text-slate-400">Cruise:</span>
                    <select
                      value={cruiseAltFt}
                      onChange={(e) => setCruiseAltFt(Number(e.target.value))}
                      className="bg-slate-950/80 border border-white/10 rounded-xl px-2.5 py-1 text-xs mono"
                    >
                      {[3500, 4500, 5500, 7500, 9500].map((alt) => (
                        <option key={alt} value={alt}>{alt.toLocaleString()} ft</option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>
            )}

            {/* Launch Footer */}
            <div className="pt-5 border-t border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="text-xs text-slate-400 flex items-center gap-2">
                <ArrowRight className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                {mode === 'route'
                  ? 'Full mission: Cold & Dark → Taxi → Takeoff → Cruise → Land → Park'
                  : mode === 'takeoff'
                  ? 'Engines running on threshold · Press [Shift] or [0-9] for thrust'
                  : 'Stabilized 3° final approach · Gear down, flaps 20°'}
              </div>
              <button onClick={handleLaunch} className="btn-primary !rounded-2xl !px-7 !py-3 text-sm shrink-0">
                <Play className="w-4 h-4 fill-current" /> Launch Flight
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
