import { useEffect, useMemo, useRef, useState } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { LocalTangentFrame } from "@flightsim/geography";
import { OfflineGeographicTerrainProvider, type SceneryFeatureCollection, type OfflineSceneryStatus } from "@flightsim/terrain";
import { WorldStreamer, type StreamerStats, type TileAsset } from "@flightsim/world-streaming";
import { ArcadeCameraRig, type CameraMode } from "../components/ArcadeCameraRig";
import { ArcadeAircraft, type CockpitAction } from "../components/ArcadeAircraft";
import { TestCityEnvironment } from "../components/TestCityEnvironment";
import { GeographicFeatureLayer } from "./GeographicFeatureLayer";
import type { ArcadeSnapshot } from "../simulation/arcade-flight";
import type { SnapshotInterpolator } from "../simulation/snapshot-interpolator";
import type { GraphicsProfile } from "../settings/profiles";

declare global {
  interface Window {
    __FLIGHTSIM_FRAME__?: {
      x: number;
      y: number;
      z: number;
      pitchDeg: number;
      bankDeg: number;
      headingDeg: number;
      timestamp: number;
      sequence: number;
      orientation: { x: number; y: number; z: number; w: number };
      velocityRender: { x: number; y: number; z: number };
      controlSurfaces: {
        elevatorRad: number; leftAileronRad: number; rightAileronRad: number;
        rudderRad: number; flapRad: number; flapPosition: number; flapTarget: number;
      };
    } | null;
  }
}

const WORLD_ORIGIN = { latitude: 37.6213, longitude: -122.379, height: 0 };

export function WorldScene(props: {
  profile: GraphicsProfile;
  interpolator: SnapshotInterpolator;
  cameraMode: CameraMode;
  onStats: (stats: StreamerStats) => void;
  onSceneryStatus: (status: OfflineSceneryStatus) => void;
  onCockpitAction: (action: CockpitAction) => void;
}) {
  const { camera, gl } = useThree();
  const perspectiveCamera = camera as THREE.PerspectiveCamera;
  const [assets, setAssets] = useState<TileAsset[]>([]);
  const [features, setFeatures] = useState<SceneryFeatureCollection | null>(null);
  const presentation = useRef<ArcadeSnapshot | null>(null);
  const frame = useMemo(() => new LocalTangentFrame(WORLD_ORIGIN), []);
  const provider = useMemo(() => new OfflineGeographicTerrainProvider(frame), [frame]);
  const streamer = useMemo(
    () => new WorldStreamer(provider, frame, props.profile),
    [frame, provider]
  );
  const anchor = useMemo(() => new THREE.Vector3(), []);
  const worldVelocity = useMemo(() => new THREE.Vector3(), []);
  const material = useMemo(() => new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.96,
    metalness: 0,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1
  }), []);

  useEffect(() => {
    let active = true;
    props.onSceneryStatus("checking");
    void provider.ready().then(async installed => {
      if (!active) return;
      props.onSceneryStatus(provider.getSceneryStatus());
      if (!installed) return;
      try {
        const collection = await provider.getFeatures();
        if (active) setFeatures(collection);
      } catch {
        // Raster terrain remains valid; flag missing/corrupt OSM overlays instead of claiming full scenery.
        if (active) {
          setFeatures(null);
          props.onSceneryStatus("error");
        }
      }
    });
    const unsubscribe = streamer.subscribe(() => setAssets(streamer.getRenderableAssets()));
    setAssets(streamer.getRenderableAssets());
    return () => {
      active = false;
      unsubscribe();
      streamer.dispose();
      material.dispose();
    };
  }, [streamer, material, provider, props.onSceneryStatus]);

  useEffect(() => {
    streamer.setProfile(props.profile);
    perspectiveCamera.far = props.profile.maxDistance * 1.5;
    perspectiveCamera.updateProjectionMatrix();
  }, [streamer, props.profile, perspectiveCamera]);

  const sampling = useMemo(() => ({ elapsed: 0, frames: 0 }), []);
  useFrame((_, delta) => {
    // This parent callback runs before the aircraft/camera callbacks (priority -2).
    // All presentation consumers therefore receive the exact same interpolated pose.
    const snapshot = props.interpolator.sample(performance.timeOrigin + performance.now());
    presentation.current = snapshot;
    if (import.meta.env.DEV) {
      window.__FLIGHTSIM_FRAME__ = snapshot ? {
        x: snapshot.position.x,
        y: snapshot.position.y,
        z: snapshot.position.z,
        pitchDeg: snapshot.pitchDeg,
        bankDeg: snapshot.bankDeg,
        headingDeg: snapshot.headingDeg,
        timestamp: snapshot.timestamp,
        sequence: snapshot.sequence,
        orientation: { ...snapshot.orientation },
        velocityRender: { ...snapshot.velocityRender },
        controlSurfaces: { ...snapshot.controlSurfaces }
      } : null;
    }
    if (snapshot) {
      anchor.set(snapshot.position.x, snapshot.position.y, snapshot.position.z);
      // Prefetch follows the authoritative ground-relative ENU velocity,
      // including wind, sideslip and banked turns, rather than heading alone.
      worldVelocity.set(
        snapshot.velocityRender.x,
        snapshot.velocityRender.y,
        snapshot.velocityRender.z
      );
      streamer.updateFrame(perspectiveCamera, { velocity: worldVelocity }, anchor);
    } else {
      streamer.updateFrame(perspectiveCamera, { velocity: worldVelocity.set(0, 0, 0) });
    }

    sampling.frames += 1;
    sampling.elapsed += delta;
    if (sampling.elapsed >= 0.5) {
      const fps = sampling.frames / sampling.elapsed;
      sampling.elapsed = 0;
      sampling.frames = 0;
      props.onStats(streamer.getStats(fps, gl.info.render));
    }
  }, -2);

  return (
    <>
      <ArcadeCameraRig snapshotRef={presentation} mode={props.cameraMode} />
      <hemisphereLight args={["#d7e5e9", "#39463f", 1.35]} />
      <directionalLight
        position={[12_000, 18_000, 8_000]}
        intensity={2.1}
        color="#fff0d7"
        castShadow={props.profile.shadows}
      />
      <fog attach="fog" args={["#b7c8ca", props.profile.maxDistance * 0.55, props.profile.maxDistance * 1.3]} />
      {provider.getSceneryStatus() === "installed" ? (
        <GeographicFeatureLayer collection={features} frame={frame} terrain={provider} />
      ) : <TestCityEnvironment />}
      <ArcadeAircraft snapshotRef={presentation} onCockpitAction={props.onCockpitAction} />
      {assets.map((asset) => (
        <mesh
          key={asset.id}
          geometry={asset.geometry}
          material={material}
          renderOrder={asset.level}
          frustumCulled
          receiveShadow={props.profile.shadows}
          dispose={null}
        />
      ))}
    </>
  );
}
