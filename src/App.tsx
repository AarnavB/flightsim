import React, { useEffect, useRef, useState } from 'react';
import {
  AtcMessage,
  CameraMode,
  GraphicsQuality,
  NavWaypoint,
  SimLaunchConfig,
  TelemetryState,
} from './types/sim';
import { SimEngine } from './sim/SimEngine';
import { MainMenu } from './components/MainMenu';
import { FlightHud } from './components/FlightHud';
import { ControlsModal } from './components/ControlsModal';
import { getAirport, headingToUnitVec } from './data/airports';

export function App() {
  const [launchConfig, setLaunchConfig] = useState<SimLaunchConfig | null>(null);
  const [runKey, setRunKey] = useState(0);
  const [telemetry, setTelemetry] = useState<TelemetryState | null>(null);
  const [atcMessages, setAtcMessages] = useState<AtcMessage[]>([]);
  const [cameraMode, setCameraMode] = useState<CameraMode>('cockpit');
  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(false);
  const [mouseYoke, setMouseYoke] = useState(false);
  const [quality, setQuality] = useState<GraphicsQuality>('medium');
  const [controlsOpen, setControlsOpen] = useState(false);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<SimEngine | null>(null);

  useEffect(() => {
    if (!launchConfig || !containerRef.current) return;

    setPaused(false);
    setAtcMessages([]);
    setQuality(launchConfig.quality);
    setCameraMode('cockpit');

    const engine = new SimEngine(containerRef.current, launchConfig, {
      onTelemetry: (t) => setTelemetry(t),
      onAtcMessage: (m) => setAtcMessages((prev) => [...prev.slice(-12), m]),
      onCameraModeChange: setCameraMode,
      onPauseChange: setPaused,
      onControlsRequested: () => setControlsOpen(true),
    });
    engineRef.current = engine;
    engine.init();

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, [launchConfig, runKey]);

  const computeWaypointsForHud = (): NavWaypoint[] => {
    if (!launchConfig) return [];
    if (launchConfig.mode === 'route' && launchConfig.flightPlan) {
      const fp = launchConfig.flightPlan;
      const dep = getAirport(fp.departureIcao);
      const arr = getAirport(fp.arrivalIcao);
      return [
        { id: dep.icao, name: dep.name, type: 'AIRPORT', position: { x: dep.center.x, y: dep.elevation, z: dep.center.z } },
        ...fp.waypoints,
        { id: arr.icao, name: arr.name, type: 'AIRPORT', position: { x: arr.center.x, y: arr.elevation, z: arr.center.z } },
      ];
    }
    const ap = getAirport(launchConfig.airportIcao);
    const rwy = ap.runways.find((r) => r.ends.some((e) => e.id === launchConfig.runwayEndId)) ?? ap.runways[0];
    const end = rwy.ends.find((e) => e.id === launchConfig.runwayEndId) ?? rwy.ends[0];
    const dir = headingToUnitVec(end.headingDeg);
    return [
      {
        id: end.id,
        name: `${ap.icao} RWY ${end.id}`,
        type: 'RUNWAY',
        position:
          launchConfig.mode === 'takeoff'
            ? { x: end.threshold.x + dir.x * 2500, y: ap.elevation, z: end.threshold.z + dir.z * 2500 }
            : end.threshold,
      },
    ];
  };

  if (!launchConfig) {
    return (
      <>
        <MainMenu
          onLaunch={(cfg) => { setControlsOpen(false); setLaunchConfig(cfg); }}
          onShowControls={() => setControlsOpen(true)}
        />
        <ControlsModal open={controlsOpen} onClose={() => setControlsOpen(false)} />
      </>
    );
  }

  return (
    <div className="relative w-full h-full overflow-hidden bg-slate-950">
      <div ref={containerRef} className="w-full h-full" />

      {telemetry && (
        <FlightHud
          telemetry={telemetry}
          atcMessages={atcMessages}
          cameraMode={cameraMode}
          mode={launchConfig.mode}
          waypoints={computeWaypointsForHud()}
          quality={quality}
          muted={muted}
          mouseYoke={mouseYoke}
          paused={paused}
          onCycleCamera={() => {
            if (engineRef.current) setCameraMode(engineRef.current.cycleCamera());
          }}
          onTogglePause={() => {
            const next = !paused;
            setPaused(next);
            engineRef.current?.setPaused(next);
          }}
          onRestart={() => setRunKey((k) => k + 1)}
          onExitToMenu={() => setLaunchConfig(null)}
          onToggleMute={() => {
            const next = !muted;
            setMuted(next);
            engineRef.current?.sound.setMuted(next);
            if (engineRef.current) engineRef.current.atc.voiceEnabled = !next;
          }}
          onToggleMouseYoke={() => {
            if (engineRef.current) {
              const next = !mouseYoke;
              engineRef.current.mouseYokeEnabled = next;
              setMouseYoke(next);
            }
          }}
          onThrottleChange={(v) => engineRef.current?.setThrottle(v)}
          onToggleBattery={() => engineRef.current?.toggleBattery()}
          onToggleEngine={() => engineRef.current?.toggleEngine()}
          onToggleGear={() => engineRef.current?.toggleGear()}
          onCycleFlaps={() => engineRef.current?.cycleFlaps()}
          onToggleParkingBrake={() => engineRef.current?.toggleParkingBrake()}
          onToggleSpoilers={() => engineRef.current?.toggleSpoilers()}
          onRequestAtc={() => engineRef.current?.requestAtcCheckIn()}
          onQualityChange={(q) => {
            setQuality(q);
            engineRef.current?.setQuality(q);
          }}
          onShowControls={() => setControlsOpen(true)}
        />
      )}
      <ControlsModal open={controlsOpen} onClose={() => setControlsOpen(false)} />
    </div>
  );
}

export default App;
