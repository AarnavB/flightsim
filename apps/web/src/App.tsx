import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { WorldViewport } from "./components/WorldViewport";
import { TopBar } from "./components/TopBar";
import { SettingsPanel } from "./components/SettingsPanel";
import { DebugPanel } from "./components/DebugPanel";
import { FlightHud } from "./components/FlightHud";
import { FlightPanel } from "./components/FlightPanel";
import { StartupGuide } from "./components/StartupGuide";
import { CockpitPanel } from "./components/CockpitPanel";
import { NavigationPanel } from "./components/NavigationPanel";
import { EngineAudio } from "./audio/engine-audio";
import { GRAPHICS_PROFILES, type GraphicsProfileName } from "./settings/profiles";
import type { StreamerStats } from "@flightsim/world-streaming";
import type { OfflineSceneryStatus } from "@flightsim/terrain";
import type { ArcadeControls, ArcadeSnapshot, SpawnPreset } from "./simulation/arcade-flight";
import type { CameraMode } from "./components/ArcadeCameraRig";
import { RESET_CAMERA_EVENT, cameraMotion } from "./camera/camera-motion";
import { normalizeGamepadAxes, normalizeKeyboardAxes, selectActiveFlightAxes, stepPitchTrim } from "./simulation/flight-controls";
import { SnapshotInterpolator } from "./simulation/snapshot-interpolator";
import { C172P_CONFIGURATION } from "./simulation/aircraft-config";

type WorkerMessage =
  | { type: "ready" }
  | { type: "discontinuity" }
  | { type: "snapshot"; snapshot: ArcadeSnapshot }
  | { type: "error"; message: string };

export default function App() {
  const [profile, setProfile] = useState<GraphicsProfileName>("Medium");
  const [sensitivity, setSensitivity] = useState(1);
  const [debug, setDebug] = useState(false);
  const [settings, setSettings] = useState(false);
  const [stats, setStats] = useState<StreamerStats | null>(null);
  const [sceneryStatus, setSceneryStatus] = useState<OfflineSceneryStatus>("checking");
  const [snapshot, setSnapshot] = useState<ArcadeSnapshot | null>(null);
  const [rendererReady, setRendererReady] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cameraMode, setCameraMode] = useState<CameraMode>("cockpit");
  const [hudVisible, setHudVisible] = useState(true);
  const [guideVisible, setGuideVisible] = useState(false);
  const keys = useRef(new Set<string>());
  const windowFocused = useRef(true);
  const menusActive = useRef(false);
  menusActive.current = settings || debug;
  const throttle = useRef(0);
  const flapTarget = useRef(0);
  const pitchTrim = useRef(0);
  const brakeControl = useRef(0);
  const previousFlapButtons = useRef({ extend: false, retract: false });
  const lastHudUpdate = useRef(0);
  const cameraModes: CameraMode[] = ["cockpit", "chase", "orbit", "free"];
  const snapshotInterpolator = useMemo(() => new SnapshotInterpolator(16), []);
  const engineAudio = useMemo(() => new EngineAudio(), []);

  useEffect(() => () => engineAudio.dispose(), [engineAudio]);
  useEffect(() => {
    if (!snapshot) {
      engineAudio.update("off", 0, 0, 0);
      return;
    }
    engineAudio.update(
      snapshot.systems.engine.state,
      snapshot.systems.engine.rpm,
      snapshot.throttle,
      snapshot.airspeedKts
    );
  }, [snapshot, engineAudio]);

  const [worker, setWorker] = useState<Worker>(() =>
    new Worker(new URL("./simulation/arcade-flight.worker.ts", import.meta.url), { type: "module" })
  );
  const workerRestartAttempts = useRef(0);
  const send = useCallback((message: unknown) => {
    if (typeof message === "object" && message !== null && "type" in message) {
      const type = (message as { type?: string }).type;
      if (type === "reset" || type === "spawn") {
        // A reset/spawn is a discontinuity, never interpolate from the old world pose.
        pitchTrim.current = 0;
        brakeControl.current = 0;
        snapshotInterpolator.clear();
        setSnapshot(null);
        lastHudUpdate.current = 0;
      }
    }
    worker.postMessage(message);
  }, [worker, snapshotInterpolator]);

  const changeFlapTarget = useCallback((direction: number) => {
    const detents = C172P_CONFIGURATION.controlSurfaces.flapDetents;
    let index = 0;
    detents.forEach((detent, candidate) => {
      if (detent <= flapTarget.current + 1e-4) index = candidate;
    });
    const next = Math.max(0, Math.min(detents.length - 1, index + direction));
    flapTarget.current = detents[next];
    send({ type: "controls", controls: { flaps: flapTarget.current } });
  }, [send]);

  const setFlaps = useCallback((value: number) => {
    const detents = C172P_CONFIGURATION.controlSurfaces.flapDetents;
    const requested = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
    flapTarget.current = detents.reduce((nearest, detent) =>
      Math.abs(detent - requested) < Math.abs(nearest - requested) ? detent : nearest, detents[0]);
    send({ type: "controls", controls: { flaps: flapTarget.current } });
  }, [send]);

  useEffect(() => {
    const onMessage = (event: MessageEvent<WorkerMessage>) => {
      if (event.data.type === "ready") {
        workerRestartAttempts.current = 0;
        snapshotInterpolator.clear();
        setSnapshot(null);
        lastHudUpdate.current = 0;
      } else if (event.data.type === "discontinuity") {
        snapshotInterpolator.clear();
        setSnapshot(null);
        lastHudUpdate.current = 0;
      } else if (event.data.type === "snapshot") {
        if (!snapshotInterpolator.push(event.data.snapshot)) return;
        const now = performance.now();
        // HUD and React state remain low-frequency; the renderer reads the buffer directly.
        if (lastHudUpdate.current === 0 || now - lastHudUpdate.current >= 50) {
          lastHudUpdate.current = now;
          setSnapshot(event.data.snapshot);
        }
      } else if (event.data.type === "error") {
        setError(event.data.message);
      }
    };
    const restartWorker = () => {
      snapshotInterpolator.clear();
      if (workerRestartAttempts.current < 2) {
        workerRestartAttempts.current += 1;
        worker.terminate();
        setError("Flight simulation worker failed. Restarting simulation worker…");
        setWorker(new Worker(new URL("./simulation/arcade-flight.worker.ts", import.meta.url), { type: "module" }));
      } else {
        setError("Flight simulation worker failed repeatedly and could not be restarted.");
      }
    };
    worker.addEventListener("message", onMessage);
    worker.addEventListener("error", restartWorker);
    worker.addEventListener("messageerror", restartWorker);
    return () => {
      worker.removeEventListener("message", onMessage);
      worker.removeEventListener("error", restartWorker);
      worker.removeEventListener("messageerror", restartWorker);
      worker.terminate();
    };
  }, [worker, snapshotInterpolator]);

  useEffect(() => {
    let last = performance.now();
    const interval = window.setInterval(() => {
      const now = performance.now();
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const down = keys.current;
      const focused = windowFocused.current;
      const keyboardAxes = normalizeKeyboardAxes(focused ? down : new Set<string>());
      if (focused && down.has("w")) throttle.current = Math.min(1, throttle.current + dt * 0.42);
      if (focused && down.has("s")) throttle.current = Math.max(0, throttle.current - dt * 0.52);
      const pads = focused ? (navigator.getGamepads?.() ?? []) : [];
      const pad = Array.from(pads).find((candidate) => candidate?.connected) ?? null;
      const trimPadUp = Boolean(focused && pad?.buttons[12]?.pressed);
      const trimPadDown = Boolean(focused && pad?.buttons[13]?.pressed);
      pitchTrim.current = stepPitchTrim(
        pitchTrim.current,
        focused && (down.has("pageup") || trimPadUp),
        focused && (down.has("pagedown") || trimPadDown),
        dt
      );
      const gamepadAxes = pad
        ? normalizeGamepadAxes(pad.axes[0] ?? 0, pad.axes[1] ?? 0, pad.axes[2] ?? 0)
        : null;
      const activeAxes = selectActiveFlightAxes(keyboardAxes, gamepadAxes, focused);
      const extendFlaps = Boolean(focused && pad?.buttons[5]?.pressed);
      const retractFlaps = Boolean(focused && pad?.buttons[4]?.pressed);
      if (extendFlaps && !previousFlapButtons.current.extend) changeFlapTarget(1);
      if (retractFlaps && !previousFlapButtons.current.retract) changeFlapTarget(-1);
      previousFlapButtons.current = { extend: extendFlaps, retract: retractFlaps };
      const current: ArcadeControls = {
        ...activeAxes,
        throttle: throttle.current,
        brake: focused ? Math.max(down.has(" ") ? 1 : 0, brakeControl.current) : 0,
        flaps: flapTarget.current,
        pitchTrim: pitchTrim.current
      };
      if (focused && pad) {
        const throttleAxis = pad.axes[5] ?? pad.axes[3];
        const throttleTrigger = pad.buttons[7]?.value;
        if (Number.isFinite(throttleAxis)) current.throttle = THREEClamp((throttleAxis + 1) / 2);
        if (Number.isFinite(throttleTrigger)) current.throttle = Math.max(current.throttle, throttleTrigger ?? 0);
        current.brake = Math.max(current.brake, pad.buttons[6]?.value ?? 0);
        throttle.current = current.throttle;
      }
      if (import.meta.env.DEV) {
        const debugWindow = window as Window & {
          __FLIGHTSIM_CONTROLS__?: ArcadeControls;
          __FLIGHTSIM_KEYS__?: string[];
          __FLIGHTSIM_FOCUSED__?: boolean;
          __FLIGHTSIM_GAMEPAD__?: boolean;
        };
        debugWindow.__FLIGHTSIM_CONTROLS__ = { ...current };
        debugWindow.__FLIGHTSIM_KEYS__ = Array.from(down);
        debugWindow.__FLIGHTSIM_FOCUSED__ = focused;
        debugWindow.__FLIGHTSIM_GAMEPAD__ = Boolean(pad);
      }
      send({ type: "controls", controls: current });
    }, 16);
    return () => window.clearInterval(interval);
  }, [send, changeFlapTarget]);

  useEffect(() => {
    const activeElementIsControl = (target: EventTarget | null) => {
      const element = target as HTMLElement | null;
      return Boolean(element && ["INPUT", "SELECT", "TEXTAREA", "BUTTON"].includes(element.tagName));
    };
    const keyDown = (event: KeyboardEvent) => {
      if (activeElementIsControl(event.target)) return;
      const key = event.key.toLowerCase();
      if (menusActive.current && key !== "h" && key !== "g" && key !== "escape") return;
      if (["arrowup", "arrowdown", "arrowleft", "arrowright", " ", "escape", "[", "]", "pageup", "pagedown", "enter"].includes(key)) event.preventDefault();
      if (["arrowup", "arrowdown", "arrowleft", "arrowright", " ", "a", "d", "w", "s", "pageup", "pagedown"].includes(key)) keys.current.add(key);
      if (event.repeat) return;
      if (key === "]") changeFlapTarget(1);
      if (key === "[") changeFlapTarget(-1);
      if (key === "e") send({ type: "toggle-master" });
      if (key === "o") send({ type: "toggle-alternator" });
      if (key === "f") send({ type: "toggle-fuel" });
      if (key === "i") send({ type: "toggle-ignition" });
      if (key === "n") send({ type: "toggle-avionics" });
      if (key === "enter") send({ type: "start-request" });
      if (key === "x") send({ type: "engine-shutdown" });
      if (key === "escape") send({ type: "toggle-pause" });
      if (key === "r") {
        flapTarget.current = 0;
        send({ type: "reset" });
      }
      if (key === "h") setHudVisible((value) => !value);
      if (key === "g") setGuideVisible((value) => !value);
      if (key === "v") setCameraMode((value) => cameraModes[(cameraModes.indexOf(value) + 1) % cameraModes.length]);
      if (/^[1-4]$/.test(key)) setCameraMode(cameraModes[Number(key) - 1]);
    };
    const keyUp = (event: KeyboardEvent) => keys.current.delete(event.key.toLowerCase());
    const blur = () => {
      keys.current.clear();
      windowFocused.current = false;
      throttle.current = 0;
      brakeControl.current = 0;
    };
    const focus = () => { windowFocused.current = true; };
    const visibility = () => { if (document.hidden) blur(); else focus(); };
    window.addEventListener("keydown", keyDown);
    window.addEventListener("keyup", keyUp);
    window.addEventListener("blur", blur);
    window.addEventListener("focus", focus);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      window.removeEventListener("keydown", keyDown);
      window.removeEventListener("keyup", keyUp);
      window.removeEventListener("blur", blur);
      window.removeEventListener("focus", focus);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [send, changeFlapTarget]);

  const toggleFullscreen = useCallback(async () => {
    try {
      if (!document.fullscreenElement) await document.documentElement.requestFullscreen();
      else await document.exitFullscreen();
    } catch {
      setError("Fullscreen is not available in this browser session.");
    }
  }, []);
  const resetCamera = useCallback(() => window.dispatchEvent(new CustomEvent(RESET_CAMERA_EVENT)), []);
  const changeSensitivity = useCallback((value: number) => {
    cameraMotion.sensitivity = value;
    setSensitivity(value);
  }, []);
  const spawn = useCallback((preset: SpawnPreset) => {
    throttle.current = preset === "airborne" ? 0.72 : 0;
    flapTarget.current = 0;
    send({ type: "spawn", preset });
  }, [send]);
  const togglePause = useCallback(() => send({ type: "toggle-pause" }), [send]);
  const reset = useCallback(() => {
    flapTarget.current = 0;
    send({ type: "reset" });
    resetCamera();
  }, [send, resetCamera]);

  return (
    <main className="app-shell">
      <TopBar
        profile={profile}
        onProfileChange={setProfile}
        debug={debug}
        onDebugToggle={() => setDebug((value) => !value)}
        onSettingsToggle={() => setSettings((value) => !value)}
        onFullscreen={toggleFullscreen}
      />
      <section className="sim-stage">
        <WorldViewport
          profile={GRAPHICS_PROFILES[profile]}
          interpolator={snapshotInterpolator}
          cameraMode={cameraMode}
          onStats={setStats}
          onRendererReady={setRendererReady}
          onSceneryStatus={setSceneryStatus}
          onCockpitAction={(action) => {
            engineAudio.unlock();
            send({ type: action });
          }}
        />
        <FlightHud snapshot={snapshot} visible={hudVisible} />
        <NavigationPanel snapshot={snapshot} />
        <CockpitPanel
          snapshot={snapshot}
          onToggleMaster={() => { engineAudio.unlock(); send({ type: "toggle-master" }); }}
          onToggleAlternator={() => { engineAudio.unlock(); send({ type: "toggle-alternator" }); }}
          onToggleFuel={() => { engineAudio.unlock(); send({ type: "toggle-fuel" }); }}
          onToggleIgnition={() => { engineAudio.unlock(); send({ type: "toggle-ignition" }); }}
          onToggleAvionics={() => { engineAudio.unlock(); send({ type: "toggle-avionics" }); }}
          onStartEngine={() => { engineAudio.unlock(); send({ type: "start-request" }); }}
          onShutdownEngine={() => { engineAudio.unlock(); send({ type: "engine-shutdown" }); }}
          onThrottleChange={(value) => {
            throttle.current = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
            send({ type: "controls", controls: { throttle: throttle.current } });
          }}
          onPitchTrimChange={(value) => {
            pitchTrim.current = Math.max(-1, Math.min(1, Number.isFinite(value) ? value : 0));
            send({ type: "controls", controls: { pitchTrim: pitchTrim.current } });
          }}
          onBrakeChange={(value) => {
            brakeControl.current = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
            send({ type: "controls", controls: { brake: brakeControl.current } });
          }}
        />
        <FlightPanel
          snapshot={snapshot}
          onFlapsChange={setFlaps}
          flapDetents={C172P_CONFIGURATION.controlSurfaces.flapDetents}
          flapMaxDeflectionDeg={C172P_CONFIGURATION.controlSurfaces.flapMaxDeflectionRad * 180 / Math.PI}
          spawn={spawn}
          togglePower={() => send({ type: "toggle-master" })}
          togglePause={togglePause}
          reset={reset}
          cameraMode={cameraMode}
          setCameraMode={setCameraMode}
          hudVisible={hudVisible}
          setHudVisible={setHudVisible}
          guideVisible={guideVisible}
          toggleGuide={() => setGuideVisible((value) => !value)}
        />
        <StartupGuide
          snapshot={snapshot}
          visible={guideVisible}
          onRestartSimulation={reset}
          onClose={() => setGuideVisible(false)}
        />
        <div className="flight-readout">
          <div><span className="eyebrow">WORLD REFERENCE</span><b>WGS84 / LOCAL ENU</b></div>
          <i />
          <div>
            <span className="eyebrow">SCENERY MODE</span>
            <b>{sceneryStatus === "checking" ? "CHECKING LOCAL DATA" : sceneryStatus === "installed" ? "LOCAL DEM / NLCD / OSM" : sceneryStatus === "error" ? "SCENERY DATA ERROR" : "SYNTHETIC FALLBACK · DATA NOT INSTALLED"}</b>
            {sceneryStatus === "installed" && <a className="scenery-attribution" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors · ODbL 1.0</a>}
          </div>
          <i />
          <div><span className="eyebrow">RENDER API</span><b>{rendererReady === null ? "INITIALISING" : rendererReady ? "WEBGL 2" : "WEBGL 2 UNAVAILABLE"}</b></div>
        </div>
        {rendererReady === false && <div className="renderer-warning" role="alert">WebGL 2 is unavailable. Enable hardware acceleration or try a browser with WebGL 2 support.</div>}
        {error && <button className="toast" onClick={() => setError(null)}>{error} <span>×</span></button>}
        {debug && <DebugPanel stats={stats} />}
        {settings && (
          <SettingsPanel
            profile={profile}
            onProfileChange={setProfile}
            sensitivity={sensitivity}
            onSensitivityChange={changeSensitivity}
            onResetCamera={resetCamera}
            onClose={() => setSettings(false)}
          />
        )}
        <div className="loading-indicator" aria-live="polite">
          <span className={stats && stats.activeTileCount > 0 ? "loading-dot ready" : "loading-dot"} />
          {stats && stats.activeTileCount > 0 ? (sceneryStatus === "installed" ? "GEOGRAPHIC SCENERY STREAM ACTIVE" : "SYNTHETIC SCENERY STREAM ACTIVE") : "GENERATING TERRAIN"}
        </div>
      </section>
      <footer className="statusbar">
        <span>STAGE 03 <b>FLIGHT SYSTEMS SIMULATION</b></span>
        <span>{profile.toUpperCase()} PROFILE <i /> {stats ? stats.visibleTileCount + " VISIBLE TILES" : "SELECTING TILES"}</span>
        <span>BUILD 0.3.0 <i /> APPROXIMATE SIMULATION</span>
      </footer>
    </main>
  );
}

function THREEClamp(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}
