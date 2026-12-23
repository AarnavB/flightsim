import React, { useEffect, useRef } from 'react';
import {
  CameraMode,
  FlightPhase,
  GraphicsQuality,
  NavWaypoint,
  TelemetryState,
  AtcMessage,
  GameMode,
} from '../types/sim';
import { AIRPORTS } from '../data/airports';
import {
  Radio,
  Camera,
  Pause,
  RotateCcw,
  Volume2,
  VolumeX,
  MousePointer,
  AlertTriangle,
  CheckCircle2,
  Navigation,
} from 'lucide-react';

interface FlightHudProps {
  telemetry: TelemetryState;
  atcMessages: AtcMessage[];
  cameraMode: CameraMode;
  mode: GameMode;
  waypoints: NavWaypoint[];
  quality: GraphicsQuality;
  muted: boolean;
  mouseYoke: boolean;
  paused: boolean;
  onCycleCamera: () => void;
  onTogglePause: () => void;
  onRestart: () => void;
  onExitToMenu: () => void;
  onToggleMute: () => void;
  onToggleMouseYoke: () => void;
  onThrottleChange: (v: number) => void;
  onToggleBattery: () => void;
  onToggleEngine: () => void;
  onToggleGear: () => void;
  onCycleFlaps: () => void;
  onToggleParkingBrake: () => void;
  onToggleSpoilers: () => void;
  onRequestAtc: () => void;
  onQualityChange: (q: GraphicsQuality) => void;
}

const PHASE_LABELS: Record<FlightPhase, string> = {
  STARTUP: '1. Cold & Dark Startup',
  TAXI_OUT: '2. Taxi to Departure Runway',
  TAKEOFF: '3. Takeoff & Initial Climb',
  CLIMB_CRUISE: '4. Climb & Enroute Cruise',
  DESCENT_APPROACH: '5. Descent & Approach',
  LANDING: '6. Final Landing & Rollout',
  TAXI_IN: '7. Taxi to Parking Stand',
  PARKED: '8. Flight Complete — Parked',
};

export const FlightHud: React.FC<FlightHudProps> = ({
  telemetry: t,
  atcMessages,
  cameraMode,
  mode,
  waypoints,
  quality,
  muted,
  mouseYoke,
  paused,
  onCycleCamera,
  onTogglePause,
  onRestart,
  onExitToMenu,
  onToggleMute,
  onToggleMouseYoke,
  onThrottleChange,
  onToggleBattery,
  onToggleEngine,
  onToggleGear,
  onCycleFlaps,
  onToggleParkingBrake,
  onToggleSpoilers,
  onRequestAtc,
  onQualityChange,
}) => {
  const radarCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // Draw live mini navigation radar
  useEffect(() => {
    const canvas = radarCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    const cx = w / 2;
    const cy = h / 2;
    const scale = 0.0042; // world meters -> pixels

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(7, 11, 20, 0.88)';
    ctx.fillRect(0, 0, w, h);

    // Range rings
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.16)';
    ctx.lineWidth = 1;
    for (const r of [28, 56, 84]) {
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Rotate map relative to aircraft heading (heading-up)
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate((-t.headingDeg * Math.PI) / 180);

    // Draw route lines
    if (waypoints.length > 1) {
      ctx.strokeStyle = 'rgba(232, 121, 249, 0.7)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      waypoints.forEach((wp, idx) => {
        const px = (wp.position.x - t.position.x) * scale;
        const py = (wp.position.z - t.position.z) * scale;
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.stroke();
    }

    // Draw airports
    for (const ap of AIRPORTS) {
      const px = (ap.center.x - t.position.x) * scale;
      const py = (ap.center.z - t.position.z) * scale;
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.arc(px, py, 3.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.save();
      ctx.translate(px, py);
      ctx.rotate((t.headingDeg * Math.PI) / 180);
      ctx.fillStyle = '#bae6fd';
      ctx.font = '600 9px JetBrains Mono, monospace';
      ctx.fillText(ap.icao, 6, 3);
      ctx.restore();
    }

    // Draw waypoints
    waypoints.forEach((wp, idx) => {
      const px = (wp.position.x - t.position.x) * scale;
      const py = (wp.position.z - t.position.z) * scale;
      ctx.fillStyle = idx === t.activeWaypointIndex ? '#e879f9' : '#94a3b8';
      ctx.fillRect(px - 2, py - 2, 4, 4);
    });

    ctx.restore();

    // Own aircraft triangle at center
    ctx.fillStyle = '#22ff88';
    ctx.beginPath();
    ctx.moveTo(cx, cy - 7);
    ctx.lineTo(cx - 5, cy + 5);
    ctx.lineTo(cx + 5, cy + 5);
    ctx.closePath();
    ctx.fill();
  }, [t.position.x, t.position.z, t.headingDeg, t.activeWaypointIndex, waypoints]);

  const latestAtc = atcMessages[atcMessages.length - 1];
  const pitchOffsetPx = Math.max(-75, Math.min(75, t.pitchDeg * 2.4));
  const headingBugOffset = (((t.bearingToWaypointDeg - t.headingDeg + 540) % 360) - 180) * 1.6;
  const slipOffset = Math.max(-22, Math.min(22, t.slipDeg * 1.5));

  return (
    <div className="sim-hud-root fixed inset-0 pointer-events-none z-20 flex flex-col justify-between">
      {/* TOP BAR: Phase Tracker (Left), Compass Strip (Center), Radar + ATC (Right) */}
      <div className="sim-hud-topbar flex items-start justify-between gap-3">
        {/* Top-Left: Mission / Phase & Telemetry */}
        <div className="glass-panel hud-mission rounded-xl px-4 py-3 pointer-events-auto min-w-[260px] max-w-[320px]">
          <div className="flex items-center justify-between gap-2 mb-1.5">
            <span className="text-[11px] uppercase tracking-wider font-semibold text-sky-400">
              {mode === 'route' ? 'Flight Plan Execution' : mode === 'takeoff' ? 'Custom Takeoff' : 'Final Approach'}
            </span>
            <span className="mono text-[11px] text-slate-400">
              {t.fps} FPS · {t.loadedChunksCount} chunks
            </span>
          </div>

          <div className="text-sm font-semibold text-emerald-300 mb-1.5 flex items-center gap-1.5">
            <Navigation className="w-3.5 h-3.5 text-fuchsia-400 shrink-0" />
            <span>{PHASE_LABELS[t.phase]}</span>
          </div>

          <div className="text-xs text-slate-300 flex items-center justify-between border-t border-slate-700/60 pt-1.5">
            <span className="truncate max-w-[165px] text-fuchsia-300 font-medium">
              WPT: {t.activeWaypointName}
            </span>
            <span className="mono text-slate-200">
              {t.distToWaypointNm.toFixed(1)} NM · {Math.round(t.bearingToWaypointDeg).toString().padStart(3, '0')}°
            </span>
          </div>

          {t.phase === 'STARTUP' && (
            <div className="mt-2 text-[11px] bg-amber-500/15 border border-amber-400/35 text-amber-200 rounded-md px-2 py-1">
              Checklist: Battery [B] → Engine [I] → Release Brake [P]
            </div>
          )}
        </div>

        {/* Top-Center: Heading / Compass Tape */}
        <div className="glass-panel hud-compass rounded-xl px-5 py-3 flex flex-col items-center min-w-[290px]">
          <div className="flex items-center gap-4 text-xs mb-1">
            <span className="mono text-emerald-400 font-bold text-sm">
              HDG {Math.round(t.headingDeg).toString().padStart(3, '0')}°
            </span>
            <span className="mono text-sky-300">
              TRK {Math.round(t.trackDeg).toString().padStart(3, '0')}°
            </span>
            <span className="mono text-amber-300">
              YAW {t.yawRateDegSec >= 0 ? '+' : ''}
              {t.yawRateDegSec.toFixed(1)}°/s
            </span>
          </div>
          <div className="relative w-64 h-6 bg-slate-950/80 border border-slate-700 rounded overflow-hidden flex items-center justify-center">
            <div
              className="w-2.5 h-2.5 bg-fuchsia-400 rotate-45 absolute transition-transform duration-75"
              style={{ transform: `translateX(${Math.max(-118, Math.min(118, headingBugOffset))}px) rotate(45deg)` }}
              title="Active Waypoint Bearing"
            />
            <div className="w-0.5 h-full bg-emerald-400 z-10" />
            <div className="absolute inset-x-0 flex justify-between px-2 text-[10px] mono text-slate-400">
              <span>{((Math.round(t.headingDeg) - 30 + 360) % 360).toString().padStart(3, '0')}</span>
              <span>{((Math.round(t.headingDeg) + 30) % 360).toString().padStart(3, '0')}</span>
            </div>
          </div>
        </div>

        {/* Top-Right: Mini Radar + Top Actions */}
        <div className="hud-actions flex items-start gap-2.5 pointer-events-auto">
          <div className="glass-panel hud-radar rounded-xl p-2 flex flex-col items-center">
            <canvas ref={radarCanvasRef} width={170} height={140} className="rounded-lg border border-slate-800" />
            <div className="flex items-center justify-between w-full px-1 pt-1 text-[10px] mono text-slate-400">
              <span>NAV RADAR</span>
              <span>HDG UP</span>
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <button onClick={onTogglePause} className="btn-secondary !px-2.5 !py-1.5 text-xs" title="Pause">
              <Pause className="w-3.5 h-3.5" /> Menu
            </button>
            <button onClick={onCycleCamera} className="btn-secondary !px-2.5 !py-1.5 text-xs" title="Cycle Camera [C]">
              <Camera className="w-3.5 h-3.5" /> {cameraMode.toUpperCase()}
            </button>
            <button onClick={onToggleMute} className="btn-secondary !px-2.5 !py-1.5 text-xs" title="Toggle Audio">
              {muted ? <VolumeX className="w-3.5 h-3.5 text-red-400" /> : <Volume2 className="w-3.5 h-3.5 text-emerald-400" />}
              {muted ? 'Muted' : 'Audio'}
            </button>
            <button onClick={onRequestAtc} className="btn-secondary !px-2.5 !py-1.5 text-xs" title="Contact ATC">
              <Radio className="w-3.5 h-3.5 text-sky-400" /> ATC
            </button>
          </div>
        </div>
      </div>

      {/* CENTER HUD: Artificial Horizon + Speed & Altitude Tapes */}
      <div className="sim-hud-center flex items-center justify-center gap-5 my-auto">
        {/* Left Tape: Airspeed & Groundspeed */}
        <div className="glass-panel hud-tape rounded-xl px-3.5 py-3.5 w-32 flex flex-col items-end">
          <div className="text-[10px] uppercase tracking-wider text-slate-400">IAS</div>
          <div className="mono text-2xl font-bold text-emerald-400 leading-none">
            {Math.round(t.iasKts)}
          </div>
          <div className="text-[10px] text-slate-400 mb-2">KTS</div>

          <div className="w-full border-t border-slate-700/70 pt-1.5 flex justify-between text-xs mono">
            <span className="text-slate-400">GS</span>
            <span className="text-sky-300 font-semibold">{Math.round(t.groundSpeedKts)} kt</span>
          </div>
          <div className="w-full flex justify-between text-xs mono">
            <span className="text-slate-400">TAS</span>
            <span className="text-slate-200">{Math.round(t.tasKts)} kt</span>
          </div>
          <div className="w-full flex justify-between text-xs mono">
            <span className="text-slate-400">AoA</span>
            <span className={Math.abs(t.aoaDeg) > 14 ? 'text-red-400 font-bold' : 'text-slate-200'}>
              {t.aoaDeg.toFixed(1)}°
            </span>
          </div>
        </div>

        {/* Center: Artificial Horizon (Roll & Pitch) */}
        <div className="relative flex flex-col items-center hud-horizon">
          {/* Warnings */}
          <div className="h-7 mb-1 flex items-center gap-2">
            {t.stallWarning && (
              <span className="animate-warn bg-red-600/90 text-white text-xs font-bold px-2.5 py-0.5 rounded flex items-center gap-1">
                <AlertTriangle className="w-3.5 h-3.5" /> STALL
              </span>
            )}
            {t.overspeedWarning && (
              <span className="animate-warn bg-amber-600/90 text-white text-xs font-bold px-2.5 py-0.5 rounded">
                OVERSPEED
              </span>
            )}
            {t.terrainWarning && (
              <span className="animate-warn bg-red-600/90 text-white text-xs font-bold px-2.5 py-0.5 rounded">
                PULL UP · GEAR
              </span>
            )}
          </div>

          <div className="relative w-52 h-52 rounded-full border-2 border-sky-400/50 overflow-hidden shadow-2xl bg-slate-900/60">
            {/* Rotating & Pitching Sky/Ground */}
            <div
              className="absolute inset-[-60%] transition-transform duration-75"
              style={{
                transform: `rotate(${-t.rollDeg}deg) translateY(${pitchOffsetPx}px)`,
              }}
            >
              <div className="w-full h-1/2 bg-sky-500/35 border-b-2 border-white/85" />
              <div className="w-full h-1/2 bg-amber-900/45" />
              {/* Pitch Rungs */}
              {[-20, -10, 10, 20].map((deg) => (
                <div
                  key={deg}
                  className="absolute left-1/2 -translate-x-1/2 flex items-center gap-2 text-[9px] mono text-white/80"
                  style={{ top: `calc(50% - ${deg * 2.4}px)` }}
                >
                  <div className="w-7 h-[1.5px] bg-white/80" />
                  <span>{Math.abs(deg)}</span>
                  <div className="w-7 h-[1.5px] bg-white/80" />
                </div>
              ))}
            </div>

            {/* Fixed Aircraft Boresight */}
            <svg className="absolute inset-0 w-full h-full" viewBox="0 0 200 200">
              <path d="M 65 100 L 90 100 L 95 106 M 135 100 L 110 100 L 105 106" stroke="#22ff88" strokeWidth="2.5" fill="none" />
              <circle cx="100" cy="100" r="2.5" fill="#22ff88" />
              {/* Bank angle ticks */}
              <path d="M 100 10 L 96 18 L 104 18 Z" fill="#fbbf24" />
            </svg>

            {/* Roll & Pitch numeric readouts */}
            <div className="absolute bottom-2 inset-x-0 flex justify-center gap-3 text-[10px] mono text-white hud-text-shadow">
              <span>PIT {t.pitchDeg >= 0 ? '+' : ''}{t.pitchDeg.toFixed(1)}°</span>
              <span>ROL {t.rollDeg >= 0 ? '+' : ''}{t.rollDeg.toFixed(1)}°</span>
            </div>
          </div>

          {/* Slip / Skid Ball */}
          <div className="mt-1.5 w-28 h-4 bg-slate-900/80 border border-slate-600 rounded-full relative flex items-center justify-center">
            <div className="w-4 h-full border-x border-slate-400/60" />
            <div
              className="w-3 h-3 rounded-full bg-emerald-400 absolute transition-transform duration-75"
              style={{ transform: `translateX(${slipOffset}px)` }}
            />
          </div>
        </div>

        {/* Right Tape: Altitude, AGL & Vertical Speed */}
        <div className="glass-panel hud-tape rounded-xl px-3.5 py-3.5 w-36 flex flex-col items-start">
          <div className="text-[10px] uppercase tracking-wider text-slate-400">ALT (MSL)</div>
          <div className="mono text-2xl font-bold text-emerald-400 leading-none">
            {Math.round(t.altitudeFt).toLocaleString()}
          </div>
          <div className="text-[10px] text-slate-400 mb-2">FEET</div>

          <div className="w-full border-t border-slate-700/70 pt-1.5 flex justify-between text-xs mono">
            <span className="text-slate-400">AGL</span>
            <span className="text-amber-300 font-semibold">{Math.round(t.aglFt)} ft</span>
          </div>
          <div className="w-full flex justify-between text-xs mono">
            <span className="text-slate-400">V/S</span>
            <span className={t.verticalSpeedFpm < -1000 ? 'text-red-400 font-bold' : 'text-sky-300 font-semibold'}>
              {t.verticalSpeedFpm >= 0 ? '+' : ''}{Math.round(t.verticalSpeedFpm)}
            </span>
          </div>
          <div className="w-full flex justify-between text-xs mono">
            <span className="text-slate-400">G</span>
            <span className="text-slate-200">{t.gForce.toFixed(2)}g</span>
          </div>
        </div>
      </div>

      {/* BOTTOM BAR: Engine/Controls Panel (Left) + ATC Transcript & Shortcuts (Right) */}
      <div className="sim-hud-bottom flex items-end justify-between gap-3">
        {/* Bottom-Left: Throttle, Engine, Gear, Flaps, Brakes */}
        <div className="glass-panel hud-controls rounded-xl p-3.5 pointer-events-auto flex items-center gap-4">
          {/* Throttle Slider */}
          <div className="flex flex-col items-center gap-1">
            <span className="text-[10px] text-slate-400 mono">THR {t.throttlePct}%</span>
            <input
              type="range"
              min={0}
              max={100}
              value={t.throttlePct}
              onChange={(e) => onThrottleChange(Number(e.target.value) / 100)}
              className="w-24 accent-sky-400 cursor-pointer"
            />
            <span className="text-[10px] mono text-emerald-300">
              RPM {Math.round(t.rpmPct)}% · FUEL {Math.round(t.fuelPct)}%
            </span>
          </div>

          {/* Interactive Systems Toggles */}
          <div className="grid grid-cols-4 gap-1.5 text-[11px] font-semibold">
            <button
              onClick={onToggleBattery}
              className={`px-2 py-1.5 rounded border ${
                t.controls.batteryOn
                  ? 'bg-emerald-500/25 border-emerald-400 text-emerald-200'
                  : 'bg-slate-800/80 border-slate-600 text-slate-400'
              }`}
            >
              BAT [B]
            </button>
            <button
              onClick={onToggleEngine}
              className={`px-2 py-1.5 rounded border ${
                t.controls.engineOn
                  ? 'bg-emerald-500/25 border-emerald-400 text-emerald-200'
                  : 'bg-slate-800/80 border-slate-600 text-slate-400'
              }`}
            >
              ENG [I]
            </button>
            <button
              onClick={onToggleGear}
              className={`px-2 py-1.5 rounded border ${
                t.controls.gearDown
                  ? 'bg-sky-500/25 border-sky-400 text-sky-200'
                  : 'bg-slate-800/80 border-slate-600 text-slate-400'
              }`}
            >
              GEAR {t.controls.gearDown ? 'DN' : 'UP'} [G]
            </button>
            <button
              onClick={onCycleFlaps}
              className={`px-2 py-1.5 rounded border ${
                t.controls.flapsIndex > 0
                  ? 'bg-sky-500/25 border-sky-400 text-sky-200'
                  : 'bg-slate-800/80 border-slate-600 text-slate-400'
              }`}
            >
              FLAP {t.controls.flapsIndex * 10}° [F]
            </button>
            <button
              onClick={onToggleParkingBrake}
              className={`px-2 py-1.5 rounded border ${
                t.controls.parkingBrake
                  ? 'bg-amber-500/25 border-amber-400 text-amber-200'
                  : 'bg-slate-800/80 border-slate-600 text-slate-400'
              }`}
            >
              PRK BRK [P]
            </button>
            <button
              onClick={onToggleSpoilers}
              className={`px-2 py-1.5 rounded border ${
                t.controls.spoilers
                  ? 'bg-amber-500/25 border-amber-400 text-amber-200'
                  : 'bg-slate-800/80 border-slate-600 text-slate-400'
              }`}
            >
              SPLR [K]
            </button>
            <button
              onClick={onToggleMouseYoke}
              className={`px-2 py-1.5 rounded border col-span-2 flex items-center justify-center gap-1 ${
                mouseYoke
                  ? 'bg-fuchsia-500/25 border-fuchsia-400 text-fuchsia-200'
                  : 'bg-slate-800/80 border-slate-600 text-slate-300'
              }`}
            >
              <MousePointer className="w-3 h-3" /> {mouseYoke ? 'MOUSE YOKE ON [V]' : 'MOUSE YOKE [V]'}
            </button>
          </div>
        </div>

        {/* Bottom-Right: ATC Radio Banner & Keybinds */}
        <div className="hud-atc flex flex-col items-end gap-1.5 max-w-md">
          {latestAtc && (
            <div className="glass-panel rounded-xl px-3.5 py-2 text-xs pointer-events-auto border-l-4 border-l-sky-400">
              <div className="flex items-center justify-between gap-3 text-[10px] mono text-sky-300 mb-0.5">
                <span>{latestAtc.station} · {latestAtc.freq} MHz</span>
                <span className="text-slate-400">{latestAtc.timestamp}</span>
              </div>
              <div className="text-slate-100 leading-snug">{latestAtc.text}</div>
            </div>
          )}
          <div className="glass-panel rounded-lg px-3 py-1 text-[10px] mono text-slate-400">
            Pitch/Roll: W/S A/D or Arrows · Yaw: Q/E · Throttle: Shift/Ctrl · Brakes: Space
          </div>
        </div>
      </div>

      {/* CRASH / FLIGHT COMPLETE / PAUSE OVERLAYS */}
      {(t.crashed || t.phase === 'PARKED' || paused) && (
        <div className="fixed inset-0 bg-slate-950/75 backdrop-blur-sm pointer-events-auto flex items-center justify-center z-50">
          <div className="glass-panel rounded-2xl p-6 max-w-md w-full mx-4 text-center">
            {t.crashed ? (
              <>
                <AlertTriangle className="w-12 h-12 text-red-500 mx-auto mb-3" />
                <h2 className="text-xl font-bold text-red-400 mb-1">Aircraft Incident</h2>
                <p className="text-sm text-slate-300 mb-4">{t.crashReason ?? 'Terrain or structural impact'}</p>
              </>
            ) : t.phase === 'PARKED' ? (
              <>
                <CheckCircle2 className="w-12 h-12 text-emerald-400 mx-auto mb-3" />
                <h2 className="text-xl font-bold text-emerald-300 mb-1">Flight Completed!</h2>
                <p className="text-sm text-slate-300 mb-2">
                  Flight Time: {Math.floor(t.flightTimeSec / 60)}m {Math.round(t.flightTimeSec % 60)}s
                </p>
                {t.touchdownFpm !== undefined && (
                  <p className="text-sm text-sky-300 mb-4 mono">
                    Touchdown: -{t.touchdownFpm} fpm (
                    {t.touchdownFpm < 180 ? 'Butter Smooth!' : t.touchdownFpm < 400 ? 'Great Landing' : 'Firm Touchdown'})
                  </p>
                )}
              </>
            ) : (
              <>
                <h2 className="text-xl font-bold text-slate-100 mb-2">Simulation Paused</h2>
                <div className="mb-4 text-left">
                  <label className="text-xs text-slate-400 block mb-1">Graphics & Chunk Quality (for performance)</label>
                  <div className="grid grid-cols-3 gap-2">
                    {(['low', 'medium', 'high'] as GraphicsQuality[]).map((q) => (
                      <button
                        key={q}
                        onClick={() => onQualityChange(q)}
                        className={`py-1.5 rounded text-xs font-semibold uppercase border ${
                          quality === q
                            ? 'bg-sky-500/30 border-sky-400 text-sky-200'
                            : 'bg-slate-800 border-slate-700 text-slate-400'
                        }`}
                      >
                        {q}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}

            <div className="flex items-center justify-center gap-3 mt-2">
              {!t.crashed && t.phase !== 'PARKED' && (
                <button onClick={onTogglePause} className="btn-primary">
                  Resume Flight
                </button>
              )}
              <button onClick={onRestart} className="btn-secondary">
                <RotateCcw className="w-4 h-4" /> Restart
              </button>
              <button onClick={onExitToMenu} className="btn-secondary">
                Main Menu
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
