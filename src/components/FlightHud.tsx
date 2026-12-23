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
  STARTUP: 'Cold & Dark Startup',
  TAXI_OUT: 'Taxi to Runway',
  TAKEOFF: 'Takeoff & Climb',
  CLIMB_CRUISE: 'Enroute Cruise',
  DESCENT_APPROACH: 'Descent & Approach',
  LANDING: 'Final Landing',
  TAXI_IN: 'Taxi to Parking',
  PARKED: 'Parked — Complete',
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
  const isCockpit = cameraMode === 'cockpit';

  // Draw compact Nav Radar only when in external camera views
  useEffect(() => {
    if (isCockpit) return;
    const canvas = radarCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    const cx = w / 2;
    const cy = h / 2;
    const scale = 0.0036;

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(7, 11, 20, 0.72)';
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = 'rgba(56, 189, 248, 0.14)';
    ctx.lineWidth = 1;
    for (const r of [22, 44]) {
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate((-t.headingDeg * Math.PI) / 180);

    if (waypoints.length > 1) {
      ctx.strokeStyle = 'rgba(232, 121, 249, 0.75)';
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

    for (const ap of AIRPORTS) {
      const px = (ap.center.x - t.position.x) * scale;
      const py = (ap.center.z - t.position.z) * scale;
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.arc(px, py, 3, 0, Math.PI * 2);
      ctx.fill();

      ctx.save();
      ctx.translate(px, py);
      ctx.rotate((t.headingDeg * Math.PI) / 180);
      ctx.fillStyle = '#cbd5e1';
      ctx.font = '600 9px JetBrains Mono, monospace';
      ctx.fillText(ap.icao, 5, 3);
      ctx.restore();
    }

    ctx.restore();

    ctx.fillStyle = '#22ff88';
    ctx.beginPath();
    ctx.moveTo(cx, cy - 6);
    ctx.lineTo(cx - 4, cy + 4);
    ctx.lineTo(cx + 4, cy + 4);
    ctx.closePath();
    ctx.fill();
  }, [isCockpit, t.position.x, t.position.z, t.headingDeg, waypoints]);

  const latestAtc = atcMessages[atcMessages.length - 1];
  const pitchPx = Math.max(-22, Math.min(22, t.pitchDeg * 0.85));

  const blurBtn = (fn: () => void) => (e: React.MouseEvent<HTMLButtonElement>) => {
    e.currentTarget.blur();
    fn();
  };

  return (
    <div className="fixed inset-0 pointer-events-none z-20 flex flex-col justify-between p-4">
      {/* TOP BAR: Minimalist Corner Pills (Always unobtrusive; no center-screen clutter) */}
      <div className="flex items-start justify-between gap-4">
        {/* Top-Left: Subtle Phase & Waypoint Pill */}
        <div className="flex flex-col gap-2">
          <div className="bg-slate-950/65 backdrop-blur-md border border-white/10 rounded-full px-4 py-1.5 flex items-center gap-3 text-xs shadow-lg">
            <span className="flex items-center gap-1.5 font-medium text-emerald-300">
              <Navigation className="w-3.5 h-3.5 text-sky-400" />
              {PHASE_LABELS[t.phase]}
            </span>
            <span className="text-slate-600">|</span>
            <span className="mono text-slate-300">
              {t.activeWaypointName} · {t.distToWaypointNm.toFixed(1)} NM
            </span>
            <span className="text-slate-600">|</span>
            <span className="mono text-slate-400 text-[11px]">
              {t.fps} FPS · {t.loadedChunksCount} chunks
            </span>
          </div>

          {t.phase === 'STARTUP' && mode === 'route' && (
            <div className="bg-amber-500/15 backdrop-blur-md border border-amber-400/30 text-amber-200 rounded-full px-3.5 py-1 text-[11px] w-fit">
              Startup: Battery [B] → Engine [I] → Release Brake [P] → Throttle [Shift / 1-9]
            </div>
          )}

          {latestAtc && (
            <div className="bg-slate-950/65 backdrop-blur-md border border-white/10 border-l-2 border-l-sky-400 rounded-xl px-3.5 py-2 max-w-md text-xs shadow-lg">
              <div className="flex items-center justify-between gap-4 text-[10px] mono text-sky-300 mb-0.5">
                <span>{latestAtc.station} · {latestAtc.freq}</span>
                <span className="text-slate-500">{latestAtc.timestamp}</span>
              </div>
              <div className="text-slate-200 leading-relaxed">{latestAtc.text}</div>
            </div>
          )}
        </div>

        {/* Top-Right: Sleek Action Bar (+ Compact Radar only outside cockpit) */}
        <div className="flex items-start gap-3 pointer-events-auto">
          {!isCockpit && (
            <div className="bg-slate-950/65 backdrop-blur-md border border-white/10 rounded-xl p-1.5 shadow-lg">
              <canvas ref={radarCanvasRef} width={132} height={106} className="rounded-lg" />
            </div>
          )}

          <div className="bg-slate-950/65 backdrop-blur-md border border-white/10 rounded-full p-1 flex items-center gap-1 shadow-lg">
            <button
              onClick={blurBtn(onCycleCamera)}
              className="px-3 py-1.5 rounded-full text-xs font-medium text-slate-200 hover:bg-white/10 flex items-center gap-1.5 transition cursor-pointer"
              title="Cycle Camera [C]"
            >
              <Camera className="w-3.5 h-3.5 text-sky-400" />
              <span className="uppercase">{cameraMode}</span>
            </button>
            <button
              onClick={blurBtn(onRequestAtc)}
              className="px-2.5 py-1.5 rounded-full text-xs font-medium text-slate-200 hover:bg-white/10 flex items-center gap-1 transition cursor-pointer"
              title="Contact ATC"
            >
              <Radio className="w-3.5 h-3.5 text-emerald-400" />
            </button>
            <button
              onClick={blurBtn(onToggleMute)}
              className="px-2.5 py-1.5 rounded-full text-xs font-medium text-slate-200 hover:bg-white/10 transition cursor-pointer"
              title="Toggle Audio"
            >
              {muted ? <VolumeX className="w-3.5 h-3.5 text-red-400" /> : <Volume2 className="w-3.5 h-3.5 text-slate-300" />}
            </button>
            <button
              onClick={blurBtn(onTogglePause)}
              className="px-3 py-1.5 rounded-full text-xs font-medium bg-white/10 hover:bg-white/20 text-white flex items-center gap-1 transition cursor-pointer"
              title="Pause / Settings"
            >
              <Pause className="w-3.5 h-3.5" /> Menu
            </button>
          </div>
        </div>
      </div>

      {/* CENTER-TOP ALERTS ONLY (No center HUD instruments!) */}
      <div className="flex justify-center pointer-events-none">
        {(t.stallWarning || t.overspeedWarning || t.terrainWarning) && !isCockpit && (
          <div className="flex items-center gap-2">
            {t.stallWarning && (
              <span className="animate-warn bg-red-600/90 text-white text-xs font-bold px-3 py-1 rounded-full shadow-lg flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5" /> STALL WARNING
              </span>
            )}
            {t.overspeedWarning && (
              <span className="animate-warn bg-amber-600/90 text-white text-xs font-bold px-3 py-1 rounded-full shadow-lg">
                OVERSPEED
              </span>
            )}
            {t.terrainWarning && (
              <span className="animate-warn bg-red-600/90 text-white text-xs font-bold px-3 py-1 rounded-full shadow-lg">
                PULL UP · GEAR
              </span>
            )}
          </div>
        )}
      </div>

      {/* BOTTOM BAR:
          - In COCKPIT view: Hidden! Instruments live on the 3D dashboard screens inside the cockpit.
          - In EXTERNAL views: Sleek, low-profile edge-docked flight strip leaving >90% of sky/terrain open. */}
      {isCockpit ? (
        <div className="flex justify-center">
          <div className="bg-slate-950/45 backdrop-blur-sm border border-white/10 rounded-full px-4 py-1 text-[11px] mono text-slate-400">
            Cockpit View · Press [C] for External · Throttle: [Shift/Ctrl] or [0-9] · Pitch/Roll: [W/S A/D] · Yaw: [Q/E] · Brakes: [Space]
          </div>
        </div>
      ) : (
        <div className="flex items-end justify-center">
          <div className="bg-slate-950/75 backdrop-blur-xl border border-white/12 rounded-2xl px-5 py-3 pointer-events-auto shadow-2xl flex flex-wrap items-center gap-5">
            {/* Compact Mini Attitude Indicator */}
            <div className="relative w-12 h-12 rounded-full border border-sky-400/50 overflow-hidden bg-slate-900 shrink-0">
              <div
                className="absolute inset-[-50%]"
                style={{ transform: `rotate(${-t.rollDeg}deg) translateY(${pitchPx}px)` }}
              >
                <div className="w-full h-1/2 bg-sky-500/45 border-b border-white/80" />
                <div className="w-full h-1/2 bg-amber-900/55" />
              </div>
              <div className="absolute inset-0 flex items-center justify-center">
                <div className="w-5 h-0.5 bg-emerald-400" />
              </div>
            </div>

            {/* Primary Digital Readouts */}
            <div className="flex items-center gap-5 mono">
              <div>
                <div className="text-[10px] text-slate-400">IAS / GS</div>
                <div className="text-base font-bold text-emerald-400">
                  {Math.round(t.iasKts)} <span className="text-xs font-normal text-sky-300">/ {Math.round(t.groundSpeedKts)} kt</span>
                </div>
              </div>
              <div>
                <div className="text-[10px] text-slate-400">ALT / AGL</div>
                <div className="text-base font-bold text-emerald-400">
                  {Math.round(t.altitudeFt).toLocaleString()} <span className="text-xs font-normal text-amber-300">/ {Math.round(t.aglFt)} ft</span>
                </div>
              </div>
              <div>
                <div className="text-[10px] text-slate-400">V/S</div>
                <div className={`text-sm font-semibold ${t.verticalSpeedFpm < -1000 ? 'text-red-400' : 'text-sky-300'}`}>
                  {t.verticalSpeedFpm >= 0 ? '+' : ''}{Math.round(t.verticalSpeedFpm)} fpm
                </div>
              </div>
              <div>
                <div className="text-[10px] text-slate-400">HDG · PIT · ROL · YAW</div>
                <div className="text-xs text-slate-200">
                  {Math.round(t.headingDeg).toString().padStart(3, '0')}° · {t.pitchDeg.toFixed(0)}° · {t.rollDeg.toFixed(0)}° · {t.yawRateDegSec.toFixed(0)}°/s
                </div>
              </div>
            </div>

            <div className="h-8 w-px bg-white/10 hidden md:block" />

            {/* Throttle & Systems */}
            <div className="flex items-center gap-3">
              <div className="flex flex-col w-24">
                <div className="flex justify-between text-[10px] mono text-slate-400 mb-0.5">
                  <span>THR</span>
                  <span className="text-sky-300">{t.throttlePct}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={t.throttlePct}
                  onChange={(e) => {
                    onThrottleChange(Number(e.target.value) / 100);
                    e.currentTarget.blur();
                  }}
                  className="w-full accent-sky-400 cursor-pointer"
                />
              </div>

              <div className="flex items-center gap-1.5 text-[11px] font-medium">
                <button
                  onClick={blurBtn(onToggleBattery)}
                  className={`px-2 py-1 rounded-lg border cursor-pointer ${
                    t.controls.batteryOn ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-200' : 'bg-white/5 border-white/10 text-slate-400'
                  }`}
                >
                  BAT
                </button>
                <button
                  onClick={blurBtn(onToggleEngine)}
                  className={`px-2 py-1 rounded-lg border cursor-pointer ${
                    t.controls.engineOn ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-200' : 'bg-white/5 border-white/10 text-slate-400'
                  }`}
                >
                  ENG
                </button>
                <button
                  onClick={blurBtn(onToggleGear)}
                  className={`px-2 py-1 rounded-lg border cursor-pointer ${
                    t.controls.gearDown ? 'bg-sky-500/20 border-sky-400/60 text-sky-200' : 'bg-white/5 border-white/10 text-slate-400'
                  }`}
                >
                  GEAR
                </button>
                <button
                  onClick={blurBtn(onCycleFlaps)}
                  className={`px-2 py-1 rounded-lg border cursor-pointer ${
                    t.controls.flapsIndex > 0 ? 'bg-sky-500/20 border-sky-400/60 text-sky-200' : 'bg-white/5 border-white/10 text-slate-400'
                  }`}
                >
                  F{t.controls.flapsIndex * 10}°
                </button>
                <button
                  onClick={blurBtn(onToggleParkingBrake)}
                  className={`px-2 py-1 rounded-lg border cursor-pointer ${
                    t.controls.parkingBrake ? 'bg-amber-500/20 border-amber-400/60 text-amber-200' : 'bg-white/5 border-white/10 text-slate-400'
                  }`}
                >
                  BRK
                </button>
                <button
                  onClick={blurBtn(onToggleSpoilers)}
                  className={`px-2 py-1 rounded-lg border cursor-pointer ${
                    t.controls.spoilers ? 'bg-amber-500/20 border-amber-400/60 text-amber-200' : 'bg-white/5 border-white/10 text-slate-400'
                  }`}
                >
                  SPLR
                </button>
                <button
                  onClick={blurBtn(onToggleMouseYoke)}
                  className={`px-2 py-1 rounded-lg border cursor-pointer ${
                    mouseYoke ? 'bg-fuchsia-500/20 border-fuchsia-400/60 text-fuchsia-200' : 'bg-white/5 border-white/10 text-slate-400'
                  }`}
                  title="Toggle Mouse Yoke [V]"
                >
                  <MousePointer className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* CRASH / FLIGHT COMPLETE / PAUSE MODAL */}
      {(t.crashed || t.phase === 'PARKED' || paused) && (
        <div className="fixed inset-0 bg-slate-950/75 backdrop-blur-md pointer-events-auto flex items-center justify-center z-50 p-4">
          <div className="bg-slate-900/90 border border-white/15 rounded-3xl p-8 max-w-md w-full text-center shadow-2xl">
            {t.crashed ? (
              <>
                <AlertTriangle className="w-12 h-12 text-red-500 mx-auto mb-3" />
                <h2 className="text-xl font-bold text-red-400 mb-1">Aircraft Incident</h2>
                <p className="text-sm text-slate-300 mb-6">{t.crashReason ?? 'Terrain or structural impact'}</p>
              </>
            ) : t.phase === 'PARKED' ? (
              <>
                <CheckCircle2 className="w-12 h-12 text-emerald-400 mx-auto mb-3" />
                <h2 className="text-xl font-bold text-emerald-300 mb-1">Flight Completed</h2>
                <p className="text-sm text-slate-300 mb-2">
                  Flight Time: {Math.floor(t.flightTimeSec / 60)}m {Math.round(t.flightTimeSec % 60)}s
                </p>
                {t.touchdownFpm !== undefined && (
                  <p className="text-sm text-sky-300 mb-6 mono">
                    Touchdown: -{t.touchdownFpm} fpm (
                    {t.touchdownFpm < 180 ? 'Butter Smooth' : t.touchdownFpm < 400 ? 'Great Landing' : 'Firm'})
                  </p>
                )}
              </>
            ) : (
              <>
                <h2 className="text-xl font-semibold text-white mb-4">Simulation Paused</h2>
                <div className="mb-6 text-left">
                  <label className="text-xs text-slate-400 block mb-2">Chunk & Render Quality</label>
                  <div className="grid grid-cols-3 gap-2">
                    {(['low', 'medium', 'high'] as GraphicsQuality[]).map((q) => (
                      <button
                        key={q}
                        onClick={() => onQualityChange(q)}
                        className={`py-2 rounded-xl text-xs font-semibold uppercase border cursor-pointer ${
                          quality === q
                            ? 'bg-sky-500/25 border-sky-400 text-sky-200'
                            : 'bg-slate-800/70 border-white/10 text-slate-400'
                        }`}
                      >
                        {q}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}

            <div className="flex items-center justify-center gap-3">
              {!t.crashed && t.phase !== 'PARKED' && (
                <button onClick={onTogglePause} className="btn-primary !rounded-xl">
                  Resume Flight
                </button>
              )}
              <button onClick={onRestart} className="btn-secondary !rounded-xl">
                <RotateCcw className="w-4 h-4" /> Restart
              </button>
              <button onClick={onExitToMenu} className="btn-secondary !rounded-xl">
                Main Menu
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
