import type { FlightSnapshot } from "../simulation/flight-simulation";

export interface CockpitPanelProps {
  snapshot: FlightSnapshot | null;
  onToggleMaster: () => void;
  onToggleAlternator: () => void;
  onToggleFuel: () => void;
  onToggleIgnition: () => void;
  onToggleAvionics: () => void;
  onStartEngine: () => void;
  onShutdownEngine: () => void;
  onThrottleChange: (value: number) => void;
  onPitchTrimChange: (value: number) => void;
  onBrakeChange: (value: number) => void;
}

export function CockpitPanel(props: CockpitPanelProps) {
  const systems = props.snapshot?.systems;
  const engine = systems?.engine;
  const engineBusy = engine?.state === "starting";
  const engineRunning = engine?.state === "running";

  return (
    <aside className="cockpit-panel" aria-label="Cockpit initialization controls">
      <header className="cockpit-panel-header">
        <div><span className="eyebrow">COCKPIT CONSOLE · SIMULATED SYSTEMS</span><b>{props.snapshot?.startup.phaseLabel ?? "INITIALISING"}</b></div>
        <span className="cockpit-sim-tag">SIM ONLY</span>
      </header>
      <div className="cockpit-switches">
        <button className={systems?.electrical.masterOn ? "cockpit-switch active" : "cockpit-switch"} onClick={props.onToggleMaster} aria-pressed={systems?.electrical.masterOn ?? false}>
          <i /><span>MASTER</span><b>{systems?.electrical.masterOn ? "ON" : "OFF"}</b>
        </button>
        <button className={systems?.electrical.alternatorSwitchOn ? "cockpit-switch active" : "cockpit-switch"} onClick={props.onToggleAlternator} aria-pressed={systems?.electrical.alternatorSwitchOn ?? false}>
          <i /><span>ALTERNATOR</span><b>{systems?.electrical.alternatorSwitchOn ? "ON" : "OFF"}</b>
        </button>
        <button className={systems?.fuel.valveOpen ? "cockpit-switch active" : "cockpit-switch"} onClick={props.onToggleFuel} aria-pressed={systems?.fuel.valveOpen ?? false}>
          <i /><span>FUEL SYSTEM</span><b>{systems?.fuel.valveOpen ? "AVAILABLE" : "CLOSED"}</b>
        </button>
        <button className={systems?.ignition.enabled ? "cockpit-switch active" : "cockpit-switch"} onClick={props.onToggleIgnition} aria-pressed={systems?.ignition.enabled ?? false}>
          <i /><span>IGNITION</span><b>{systems?.ignition.enabled ? "ENABLED" : "OFF"}</b>
        </button>
        <button className={systems?.avionics.switchOn ? "cockpit-switch active" : "cockpit-switch"} onClick={props.onToggleAvionics} aria-pressed={systems?.avionics.switchOn ?? false}>
          <i /><span>AVIONICS</span><b>{systems?.avionics.switchOn ? "ON" : "OFF"}</b>
        </button>
        <button className="cockpit-start" onClick={props.onStartEngine} disabled={engineBusy || engineRunning || engine?.state === "failed"}>
          {engineBusy ? "STARTING…" : engineRunning ? "ENGINE RUNNING" : "START ENGINE"}
        </button>
        <button className="cockpit-shutdown" onClick={props.onShutdownEngine} disabled={!engineRunning && engine?.state !== "unstable"}>
          SHUTDOWN
        </button>
      </div>
      <div className="cockpit-brake-row">
        <button
          type="button"
          className={props.snapshot?.brake ? "cockpit-brake active" : "cockpit-brake"}
          aria-label="Hold to apply wheel brakes"
          aria-pressed={(props.snapshot?.brake ?? 0) > 0}
          onPointerDown={event => { event.preventDefault(); props.onBrakeChange(1); }}
          onPointerUp={() => props.onBrakeChange(0)}
          onPointerLeave={() => props.onBrakeChange(0)}
          onPointerCancel={() => props.onBrakeChange(0)}
          onBlur={() => props.onBrakeChange(0)}
          onKeyDown={event => {
            if (event.key === " " || event.key === "Enter") {
              event.preventDefault();
              props.onBrakeChange(1);
            }
          }}
          onKeyUp={event => {
            if (event.key === " " || event.key === "Enter") props.onBrakeChange(0);
          }}
        >
          WHEEL BRAKES · HOLD
        </button>
        <span className="cockpit-brake-readout">
          {Math.round((props.snapshot?.brake ?? 0) * 100)}% · {Math.round(props.snapshot?.brakeForceN ?? 0)} N
        </span>
      </div>
      <label className="cockpit-throttle">
        <span>THROTTLE</span><b>{Math.round((props.snapshot?.throttle ?? 0) * 100)}%</b>
        <input
          type="range"
          min="0"
          max="1"
          step="0.01"
          value={props.snapshot?.throttle ?? 0}
          onChange={event => props.onThrottleChange(Number(event.target.value))}
          aria-label="Simulated engine throttle"
        />
      </label>
      <label className="cockpit-throttle cockpit-trim">
        <span>ELEVATOR TRIM</span><b>{Math.round((props.snapshot?.pitchTrim ?? 0) * 100)}%</b>
        <input
          type="range"
          min="-1"
          max="1"
          step="0.01"
          value={props.snapshot?.pitchTrim ?? 0}
          onChange={event => props.onPitchTrimChange(Number(event.target.value))}
          aria-label="Simulated elevator trim"
        />
      </label>
    </aside>
  );
}
