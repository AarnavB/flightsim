import type { SpawnPreset, FlightSnapshot } from "../simulation/flight-simulation";
import type { CameraMode } from "./ArcadeCameraRig";

export function FlightPanel(props: {
  snapshot: FlightSnapshot | null;
  onFlapsChange: (value: number) => void;
  flapDetents: number[];
  flapMaxDeflectionDeg: number;
  spawn: (preset: SpawnPreset) => void;
  togglePower: () => void;
  togglePause: () => void;
  reset: () => void;
  cameraMode: CameraMode;
  setCameraMode: (mode: CameraMode) => void;
  hudVisible: boolean;
  setHudVisible: (visible: boolean) => void;
  guideVisible: boolean;
  toggleGuide: () => void;
}) {
  const modes: { id: CameraMode; label: string }[] = [
    { id: "cockpit", label: "CABIN" },
    { id: "chase", label: "CHASE" },
    { id: "orbit", label: "ORBIT" },
    { id: "free", label: "FREE" }
  ];
  const masterOn = props.snapshot?.systems.electrical.masterOn ?? false;
  return (
    <aside className="flight-panel" aria-label="Aircraft controls">
      <div className="flight-panel-head">
        <div><span className="eyebrow">AIRCRAFT / SYSTEMS SIM</span><h2>Cessna 172P · 1981</h2></div>
        <span className="flight-status-dot" />
      </div>
      <label className="flight-select-label" htmlFor="spawn-preset">SIMULATION START</label>
      <select id="spawn-preset" className="flight-select" value={props.snapshot?.spawn ?? "runway"} onChange={(event) => props.spawn(event.target.value as SpawnPreset)}>
        <option value="runway">Runway · cold start</option>
        <option value="parking">South Bay parking · cold start</option>
        <option value="northgate">Northgate runway · cold start</option>
        <option value="airborne">Airborne · cold systems</option>
      </select>
      <div className="flight-button-row">
        <button className={masterOn ? "flight-action active" : "flight-action"} onClick={props.togglePower}>
          {masterOn ? "MASTER OFF" : "MASTER ON"}
        </button>
        <button className="flight-action" onClick={props.togglePause}>{props.snapshot?.paused ? "RESUME" : "PAUSE"}</button>
      </div>
      <button className="flight-reset" onClick={props.reset}>RESET AIRCRAFT & SYSTEMS</button>
      <button className={props.guideVisible ? "startup-guide-toggle active" : "startup-guide-toggle"} onClick={props.toggleGuide} aria-pressed={props.guideVisible}>
        {props.guideVisible ? "HIDE STARTUP GUIDE" : "OPEN STARTUP GUIDE"}
      </button>
      <div className="flight-panel-divider" />
      <span className="flight-select-label">CAMERA VIEW</span>
      <div className="camera-mode-grid">
        {modes.map((mode) => (
          <button key={mode.id} className={props.cameraMode === mode.id ? "camera-mode selected" : "camera-mode"} onClick={() => props.setCameraMode(mode.id)} aria-pressed={props.cameraMode === mode.id}>{mode.label}</button>
        ))}
      </div>
      <label className="hud-toggle"><input type="checkbox" checked={props.hudVisible} onChange={(event) => props.setHudVisible(event.target.checked)} /> Show instrument HUD</label>
      <div className="flight-panel-divider" />
      <span className="flight-select-label">FLIGHT INPUTS</span>
      <div className="control-guide">
        <div><kbd>↑ / ↓</kbd><span>Elevator · pitch</span></div><div><kbd>← / →</kbd><span>Ailerons · roll</span></div>
        <div><kbd>A / D</kbd><span>Rudder · yaw</span></div><div><kbd>W / S</kbd><span>Throttle increase / decrease</span></div>
        <div><kbd>PGUP / PGDN</kbd><span>Elevator trim up / down</span></div><div><kbd>[ / ]</kbd><span>Flaps retract / extend</span></div>
        <div><kbd>SPACE</kbd><span>Hold wheel brakes</span></div><div><kbd>LB / RB</kbd><span>Gamepad flaps</span></div>
        <div><kbd>LT</kbd><span>Gamepad wheel brakes</span></div><div><kbd>DPAD ↑ / ↓</kbd><span>Gamepad trim</span></div>
        <div><kbd>E / O</kbd><span>Master / alternator</span></div><div><kbd>F / I</kbd><span>Fuel / ignition</span></div>
        <div><kbd>N</kbd><span>Avionics</span></div><div><kbd>ENTER / X</kbd><span>Engine start / shutdown</span></div>
        <div><kbd>V / 1–4</kbd><span>Camera</span></div><div><kbd>ESC</kbd><span>Pause / resume</span></div>
        <div><kbd>R</kbd><span>Reset aircraft</span></div><div><kbd>H / G</kbd><span>HUD / startup guide</span></div>
      </div>
      <label className="flight-select-label" htmlFor="flap-control">FLAP POSITION · RATE LIMITED</label>
      <select
        id="flap-control"
        className="flight-select"
        value={String(props.snapshot?.controlSurfaces.flapTarget ?? 0)}
        onChange={(event) => props.onFlapsChange(Number(event.target.value))}
      >
        {props.flapDetents.map((position) => (
          <option key={position} value={String(position)}>
            {position === 0 ? "UP · 0°" : Math.round(position * props.flapMaxDeflectionDeg) + "°"}
          </option>
        ))}
      </select>
      <p className="panel-footnote">Approximate educational simulation. Inputs affect the physics worker; system switches affect the aircraft systems model.</p>
    </aside>
  );
}
