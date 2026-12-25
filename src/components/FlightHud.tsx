import React from 'react';
import {
  Camera,
  Pause,
  RotateCcw,
  Volume2,
  VolumeX,
  AlertTriangle,
  CheckCircle2,
  Navigation,
  Radio,
  MousePointer,
  Keyboard,
} from 'lucide-react';
import {
  CameraMode,
  FlightPhase,
  GraphicsQuality,
  NavWaypoint,
  TelemetryState,
  AtcMessage,
  GameMode,
} from '../types/sim';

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
  onShowControls: () => void;
}

const PHASE_LABELS: Record<FlightPhase, string> = {
  STARTUP: 'Cold & dark startup',
  TAXI_OUT: 'Taxi to departure runway',
  TAKEOFF: 'Takeoff and initial climb',
  CLIMB_CRUISE: 'Climb and enroute cruise',
  DESCENT_APPROACH: 'Descent and approach',
  LANDING: 'Final approach and landing',
  TAXI_IN: 'Taxi to parking stand',
  PARKED: 'Flight complete',
};

const ActionButton: React.FC<{
  onClick: () => void;
  children: React.ReactNode;
  title?: string;
}> = ({ onClick, children, title }) => (
  <button className="flight-action" onClick={onClick} title={title} type="button">
    {children}
  </button>
);

export const FlightHud: React.FC<FlightHudProps> = ({
  telemetry: t,
  atcMessages,
  cameraMode,
  mode,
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
  onShowControls,
}) => {
  const latestAtc = atcMessages[atcMessages.length - 1];
  const showEndState = t.crashed || t.phase === 'PARKED';
  const showModal = showEndState || paused;
  const cockpitView = cameraMode === 'cockpit';

  return (
    <>
      {cockpitView && (
        <button type="button" className="flight-controls-button" onClick={onShowControls} aria-label="Open flight controls guide">
          <Keyboard size={15} /> CONTROLS <kbd>H</kbd>
        </button>
      )}
      {!cockpitView && (
        <div className="flight-overlay">
          <div className="flight-topline">
            <section className="flight-panel flight-mission-panel">
              <div className="flight-panel-kicker">
                <span>{mode === 'route' ? 'FLIGHT PLAN' : mode === 'takeoff' ? 'TAKEOFF SESSION' : 'LANDING SESSION'}</span>
                <span className="mono">{t.fps} FPS · {t.loadedChunksCount} CHUNKS</span>
              </div>
              <div className="flight-phase">
                <Navigation size={14} />
                <span>{PHASE_LABELS[t.phase]}</span>
              </div>
              <div className="flight-waypoint">
                <span>ACTIVE FIX</span>
                <strong>{t.activeWaypointName}</strong>
                <span className="mono">{t.distToWaypointNm.toFixed(1)} NM</span>
              </div>
              {(t.stallWarning || t.stalled || t.overspeedWarning || t.terrainWarning) && (
                <div className="flight-warnings">
                  {(t.stallWarning || t.stalled) && <span className="warning-red">{t.stalled ? 'STALL' : 'STALL WARNING'}</span>}
                  {t.overspeedWarning && <span className="warning-amber">OVERSPEED</span>}
                  {t.terrainWarning && <span className="warning-red">PULL UP · GEAR</span>}
                </div>
              )}
            </section>

            <div className="flight-actions-panel">
              <ActionButton onClick={onTogglePause} title="Pause simulation">
                <Pause size={14} /> PAUSE
              </ActionButton>
              <ActionButton onClick={onCycleCamera} title="Cycle camera (C)">
                <Camera size={14} /> {cameraMode.toUpperCase()}
              </ActionButton>
              <ActionButton onClick={onToggleMute} title="Toggle audio">
                {muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
                {muted ? 'MUTED' : 'AUDIO'}
              </ActionButton>
              <ActionButton onClick={onShowControls} title="Open flight controls (H)">
                <Keyboard size={14} /> CONTROLS
              </ActionButton>
              <ActionButton onClick={onRequestAtc} title="Contact air traffic control">
                <Radio size={14} /> ATC
              </ActionButton>
            </div>
          </div>

          {latestAtc && (
            <div className="flight-atc-panel">
              <span className="mono">{latestAtc.station} · {latestAtc.freq} MHz</span>
              <p>{latestAtc.text}</p>
            </div>
          )}

          <div className="flight-bottomline">
            <section className="flight-panel flight-readout-panel" aria-label="Live flight telemetry">
              <div className="flight-readout">
                <span>IAS</span>
                <strong>{Math.round(t.iasKts)} <small>KT</small></strong>
              </div>
              <div className="flight-readout">
                <span>GND SPD</span>
                <strong>{Math.round(t.groundSpeedKts)} <small>KT</small></strong>
              </div>
              <div className="flight-readout">
                <span>ALT MSL</span>
                <strong>{Math.round(t.altitudeFt).toLocaleString()} <small>FT</small></strong>
              </div>
              <div className="flight-readout">
                <span>VERT SPD</span>
                <strong className={t.verticalSpeedFpm < -1000 ? 'data-danger' : ''}>
                  {t.verticalSpeedFpm >= 0 ? '+' : ''}{Math.round(t.verticalSpeedFpm)} <small>FPM</small>
                </strong>
              </div>
              <div className="flight-readout">
                <span>HEADING</span>
                <strong>{Math.round(t.headingDeg).toString().padStart(3, '0')}<small>°</small></strong>
              </div>
              <div className="flight-readout">
                <span>FUEL</span>
                <strong>{Math.round(t.fuelPct)}<small>%</small></strong>
              </div>
              <div className="flight-readout">
                <span>ACCEL</span>
                <strong>{t.longitudinalAccelerationMps2 >= 0 ? '+' : ''}{t.longitudinalAccelerationMps2.toFixed(1)}<small> M/S²</small></strong>
              </div>
              <div className="flight-readout">
                <span>WIND</span>
                <strong>{t.windSpeedKts.toFixed(1)}<small> KT</small></strong>
              </div>
            </section>

            <section className="flight-panel flight-systems-panel" aria-label="Aircraft controls">
              <div className="flight-throttle">
                <div className="flight-control-label">
                  <span>THROTTLE</span>
                  <strong className="mono">{t.throttlePct}%</strong>
                </div>
                <input
                  aria-label="Throttle"
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  value={t.throttlePct}
                  onChange={(e) => onThrottleChange(Number(e.target.value) / 100)}
                />
                <div className="flight-throttle-meta">
                  <span>POWER {Math.round(t.rpmPct)}%</span>
                  <span>{t.controls.engineOn ? 'ENGINE ON' : 'ENGINE OFF'}</span>
                </div>
              </div>

              <div className="flight-system-buttons">
                <button className={t.controls.batteryOn ? 'system-active' : ''} onClick={onToggleBattery} type="button">BAT <kbd>B</kbd></button>
                <button className={t.controls.engineOn ? 'system-active' : ''} onClick={onToggleEngine} type="button">ENG <kbd>I</kbd></button>
                <button className={t.controls.gearDown ? 'system-active' : ''} onClick={onToggleGear} type="button">GEAR <kbd>G</kbd></button>
                <button className={t.controls.flapsIndex > 0 ? 'system-active' : ''} onClick={onCycleFlaps} type="button">FLAP {t.controls.flapsIndex * 10}° <kbd>F</kbd></button>
                <button className={t.controls.parkingBrake ? 'system-warning' : ''} onClick={onToggleParkingBrake} type="button">BRAKE <kbd>P</kbd></button>
                <button className={t.controls.spoilers ? 'system-warning' : ''} onClick={onToggleSpoilers} type="button">SPLR <kbd>K</kbd></button>
                <button className={mouseYoke ? 'system-active' : ''} onClick={onToggleMouseYoke} type="button">
                  <MousePointer size={12} /> YOKE <kbd>V</kbd>
                </button>
              </div>
              <div className="flight-key-help">W/S · ELEVATOR&nbsp;&nbsp; A/D · AILERON&nbsp;&nbsp; Q/E · RUDDER&nbsp;&nbsp; SHIFT/CTRL · POWER&nbsp;&nbsp; SPACE · BRAKES&nbsp;&nbsp; C · CAMERA</div>
            </section>
          </div>
        </div>
      )}

      {showModal && (
        <div className="flight-modal-backdrop">
          <div className="flight-modal">
            {t.crashed ? (
              <>
                <AlertTriangle className="modal-icon-danger" size={42} />
                <p className="modal-eyebrow">SIMULATION EVENT</p>
                <h2>Aircraft incident</h2>
                <p className="modal-copy">
                  {t.crashReason ?? 'Terrain or structural impact'}
                  {t.collisionImpactKts !== undefined ? ' · Impact ' + Math.round(t.collisionImpactKts) + ' KT' : ''}
                </p>
              </>
            ) : t.phase === 'PARKED' ? (
              <>
                <CheckCircle2 className="modal-icon-success" size={42} />
                <p className="modal-eyebrow">MISSION COMPLETE</p>
                <h2>Flight completed</h2>
                <p className="modal-copy">
                  Flight time {Math.floor(t.flightTimeSec / 60)}m {Math.round(t.flightTimeSec % 60)}s
                  {t.touchdownFpm !== undefined ? ' · Touchdown ' + t.touchdownFpm + ' FPM' : ''}
                </p>
              </>
            ) : (
              <>
                <p className="modal-eyebrow">FLIGHT DECK</p>
                <h2>Simulation paused</h2>
                <p className="modal-copy">The aircraft and physics simulation are paused.</p>
                <div className="quality-selector">
                  <span>GRAPHICS QUALITY</span>
                  {(['low', 'medium', 'high'] as GraphicsQuality[]).map((q) => (
                    <button
                      key={q}
                      className={quality === q ? 'quality-selected' : ''}
                      onClick={() => onQualityChange(q)}
                      type="button"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </>
            )}
            <div className="modal-actions">
              {!showEndState && <button className="modal-primary" onClick={onTogglePause} type="button">Resume flight</button>}
              <button className="modal-secondary" onClick={onRestart} type="button"><RotateCcw size={14} /> Restart</button>
              <button className="modal-secondary" onClick={onExitToMenu} type="button">Main menu</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
