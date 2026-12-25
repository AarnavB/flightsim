import * as THREE from 'three';
import {
  AircraftSpec,
  AtcMessage,
  CameraMode,
  ControlInputs,
  FlightPhase,
  FlightPlan,
  GraphicsQuality,
  NavWaypoint,
  SimLaunchConfig,
  TelemetryState,
  TimeOfDay,
} from '../types/sim';
import { AIRCRAFT_SPECS } from '../data/aircraft';
import { AIRPORTS, getAirport, headingToUnitVec } from '../data/airports';
import { ChunkManager } from '../world/ChunkManager';
import { AirportBuilder } from '../world/AirportBuilder';
import { AircraftModelHandle, buildAircraftModel } from '../aircraft/AircraftBuilder';
import { FlightPhysics, PhysicsStepOutput } from './FlightPhysics';
import { AtcManager, SoundEngine } from '../audio/SoundAndAtc';

const M_TO_NM = 0.000539957;

export class SimEngine {
  private container: HTMLElement;
  private config: SimLaunchConfig;
  private spec: AircraftSpec;

  private renderer!: THREE.WebGLRenderer;
  private scene!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;

  private chunkManager!: ChunkManager;
  private airportBuilder!: AirportBuilder;
  private aircraftModel!: AircraftModelHandle;
  private physics!: FlightPhysics;
  public sound = new SoundEngine();
  public atc!: AtcManager;

  private sunLight!: THREE.DirectionalLight;
  private hemiLight!: THREE.HemisphereLight;
  private cloudsGroup = new THREE.Group();
  private routeVisualGroup = new THREE.Group();
  private waypointMeshes: THREE.Mesh[] = [];

  private rafId: number | null = null;
  private lastFrameTime = 0;
  private physicsAccumulator = 0;
  private readonly physicsFixedDt = 1 / 120;
  private readonly maxPhysicsSubsteps = 8;
  private lastPhysicsOutput: PhysicsStepOutput | null = null;
  private readonly previousPhysicsPosition = new THREE.Vector3();
  private readonly currentPhysicsPosition = new THREE.Vector3();
  private readonly previousPhysicsRotation = new THREE.Quaternion();
  private readonly currentPhysicsRotation = new THREE.Quaternion();
  private paused = false;
  private disposed = false;

  private cameraMode: CameraMode = 'cockpit';
  private orbitYaw = 0.35;
  private orbitPitch = 0.22;
  private orbitDist = 28;
  private cockpitLookYaw = 0;
  private cockpitLookPitch = 0;
  private isDragging = false;
  private lastMouseX = 0;
  private lastMouseY = 0;
  public mouseYokeEnabled = false;

  private keys = new Set<string>();
  private inputs: ControlInputs = {
    elevator: 0,
    aileron: 0,
    rudder: 0,
    throttle: 0,
    flapsIndex: 0,
    gearDown: true,
    brakes: false,
    parkingBrake: true,
    spoilers: false,
    batteryOn: false,
    engineOn: false,
  };

  // Route & Mission State
  private phase: FlightPhase = 'STARTUP';
  private waypoints: NavWaypoint[] = [];
  private activeWaypointIndex = 0;
  private flightTimeSec = 0;
  private fps = 60;
  private frameCounter = 0;
  private fpsTimer = 0;
  private lastAtcPhase: string = '';

  private onTelemetry: (t: TelemetryState) => void;
  private onAtcMessage: (m: AtcMessage) => void;
  private onPhaseChange?: (p: FlightPhase) => void;
  private onCameraModeChange?: (mode: CameraMode) => void;
  private onPauseChange?: (paused: boolean) => void;
  private onControlsRequested?: () => void;

  private camSmoothPos = new THREE.Vector3();
  private camSmoothTarget = new THREE.Vector3();
  private aircraftPos = new THREE.Vector3();
  private aircraftQuat = new THREE.Quaternion();
  private aircraftFwd = new THREE.Vector3();

  constructor(
    container: HTMLElement,
    config: SimLaunchConfig,
    callbacks: {
      onTelemetry: (t: TelemetryState) => void;
      onAtcMessage: (m: AtcMessage) => void;
      onPhaseChange?: (p: FlightPhase) => void;
      onCameraModeChange?: (mode: CameraMode) => void;
      onPauseChange?: (paused: boolean) => void;
      onControlsRequested?: () => void;
    }
  ) {
    this.container = container;
    this.config = config;
    this.spec = AIRCRAFT_SPECS[config.aircraftId];
    this.onTelemetry = callbacks.onTelemetry;
    this.onAtcMessage = callbacks.onAtcMessage;
    this.onPhaseChange = callbacks.onPhaseChange;
    this.onCameraModeChange = callbacks.onCameraModeChange;
    this.onPauseChange = callbacks.onPauseChange;
    this.onControlsRequested = callbacks.onControlsRequested;
    this.atc = new AtcManager(this.sound, this.onAtcMessage);
  }

  public init(): void {
    if (this.disposed) return;

    // Renderer
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, this.config.quality === 'low' ? 1 : 2));
    this.renderer.setSize(this.container.clientWidth, this.container.clientHeight);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.container.appendChild(this.renderer.domElement);

    // Scene & Camera
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(
      62,
      this.container.clientWidth / this.container.clientHeight,
      0.25,
      26000
    );

    this.setupAtmosphere(this.config.timeOfDay);

    // World & Airports
    this.chunkManager = new ChunkManager(this.scene, this.config.quality);
    this.airportBuilder = new AirportBuilder(this.scene);

    // Aircraft Model
    this.aircraftModel = buildAircraftModel(this.spec);
    this.scene.add(this.aircraftModel.root);

    // Spawn Setup
    const { spawnPos, headingDeg, initialSpeedKts } = this.computeSpawnState();
    this.chunkManager.ensureAreaLoaded(spawnPos.x, spawnPos.z);

    this.physics = new FlightPhysics(
      this.spec,
      spawnPos,
      headingDeg,
      initialSpeedKts,
      this.config.weather,
      this.getWindReferenceHeading(headingDeg),
      AIRPORTS
    );
    this.previousPhysicsPosition.copy(this.physics.position);
    this.currentPhysicsPosition.copy(this.previousPhysicsPosition);
    this.previousPhysicsRotation.copy(this.physics.rotation);
    this.currentPhysicsRotation.copy(this.previousPhysicsRotation);
    this.physicsAccumulator = this.physicsFixedDt;
    this.lastPhysicsOutput = null;

    this.buildClouds(spawnPos);
    this.buildRouteVisuals();

    // Initialize camera behind aircraft
    this.camSmoothPos.copy(spawnPos).add(new THREE.Vector3(0, 5, 20));
    this.camSmoothTarget.copy(spawnPos);

    this.bindEvents();
    this.sendInitialAtc();

    this.lastFrameTime = performance.now();
    this.loop(this.lastFrameTime);
  }

  private setupAtmosphere(tod: TimeOfDay): void {
    const presets: Record<TimeOfDay, { sky: number; fog: number; sunColor: number; sunInt: number; sunY: number; ambInt: number }> = {
      dawn: { sky: 0xf97316, fog: 0xfdba74, sunColor: 0xffedd5, sunInt: 1.6, sunY: 180, ambInt: 0.7 },
      day: { sky: 0x38bdf8, fog: 0xbae6fd, sunColor: 0xfffbeb, sunInt: 2.3, sunY: 900, ambInt: 0.95 },
      dusk: { sky: 0x312e81, fog: 0x6366f1, sunColor: 0xfb923c, sunInt: 1.3, sunY: 120, ambInt: 0.55 },
      night: { sky: 0x050814, fog: 0x0f172a, sunColor: 0x94a3b8, sunInt: 0.45, sunY: 600, ambInt: 0.35 },
    };
    const p = presets[tod];
    this.scene.background = new THREE.Color(p.sky);
    const fogDist = this.config.quality === 'low' ? 6500 : this.config.quality === 'medium' ? 9500 : 13500;
    this.scene.fog = new THREE.FogExp2(p.fog, 1.35 / fogDist);

    this.hemiLight = new THREE.HemisphereLight(p.sky, 0x1e293b, p.ambInt);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(p.sunColor, p.sunInt);
    this.sunLight.position.set(600, p.sunY, -400);
    this.scene.add(this.sunLight);
  }

  private getWindReferenceHeading(fallbackHeadingDeg: number): number {
    if (this.config.mode !== 'route' || !this.config.flightPlan) {
      return fallbackHeadingDeg;
    }

    const flightPlan = this.config.flightPlan;
    const departureAirport = getAirport(flightPlan.departureIcao);
    const departureRunway =
      departureAirport.runways.find((runway) =>
        runway.ends.some((end) => end.id === flightPlan.departureRunwayId)
      ) ?? departureAirport.runways[0];
    const departureEnd = departureRunway.ends.find(
      (end) => end.id === flightPlan.departureRunwayId
    );

    return departureEnd?.headingDeg ?? departureRunway.headingDeg;
  }

  private computeSpawnState(): { spawnPos: THREE.Vector3; headingDeg: number; initialSpeedKts: number } {
    if (this.config.mode === 'route' && this.config.flightPlan) {
      const fp = this.config.flightPlan;
      const depAp = getAirport(fp.departureIcao);
      const stand = depAp.parkingStands.find((s) => s.id === fp.departureStandId) ?? depAp.parkingStands[0];

      this.phase = 'STARTUP';
      this.inputs.batteryOn = false;
      this.inputs.engineOn = false;
      this.inputs.parkingBrake = true;
      this.inputs.throttle = 0;
      this.inputs.gearDown = true;
      this.inputs.flapsIndex = 0;

      this.setupRouteWaypoints(fp);
      return {
        spawnPos: new THREE.Vector3(stand.position.x, depAp.elevation + this.spec.gearHeight + 0.1, stand.position.z),
        headingDeg: stand.headingDeg,
        initialSpeedKts: 0,
      };
    }

    const ap = getAirport(this.config.airportIcao);
    const rwy = ap.runways.find((r) => r.ends.some((e) => e.id === this.config.runwayEndId)) ?? ap.runways[0];
    const end = rwy.ends.find((e) => e.id === this.config.runwayEndId) ?? rwy.ends[0];
    const dir = headingToUnitVec(end.headingDeg);

    if (this.config.mode === 'takeoff') {
      this.phase = 'TAKEOFF';
      this.inputs.batteryOn = true;
      this.inputs.engineOn = true;
      this.inputs.parkingBrake = false;
      // Hot-start takeoff configuration: full rated takeoff command.
      // Propeller thrust still falls with advance ratio; turbofans spool to rated thrust.
      this.inputs.throttle = 1;
      this.inputs.gearDown = true;
      this.inputs.flapsIndex = 1;

      this.waypoints = [
        {
          id: `${ap.icao}-${end.id}`,
          name: `${ap.icao} RWY ${end.id} Departure`,
          type: 'RUNWAY',
          position: { x: end.threshold.x + dir.x * 2500, y: ap.elevation + 300, z: end.threshold.z + dir.z * 2500 },
        },
      ];

      return {
        spawnPos: new THREE.Vector3(
          end.threshold.x + dir.x * 65,
          ap.elevation + this.spec.gearHeight + 0.1,
          end.threshold.z + dir.z * 65
        ),
        headingDeg: end.headingDeg,
        initialSpeedKts: 0,
      };
    } else {
      // Final Approach / Landing Mode: 4.5 km out on 3-degree glideslope
      this.phase = 'LANDING';
      this.inputs.batteryOn = true;
      this.inputs.engineOn = true;
      this.inputs.parkingBrake = false;
      this.inputs.throttle = 0.52;
      this.inputs.gearDown = true;
      this.inputs.flapsIndex = 2;

      const approachDist = 4200;
      const glideHeight = Math.tan((3.2 * Math.PI) / 180) * approachDist;

      this.waypoints = [
        {
          id: `${ap.icao}-${end.id}`,
          name: `${ap.icao} RWY ${end.id}`,
          type: 'RUNWAY',
          position: { x: end.threshold.x, y: ap.elevation, z: end.threshold.z },
        },
      ];

      return {
        spawnPos: new THREE.Vector3(
          end.threshold.x - dir.x * approachDist,
          ap.elevation + glideHeight,
          end.threshold.z - dir.z * approachDist
        ),
        headingDeg: end.headingDeg,
        initialSpeedKts: Math.round(this.spec.stallSpeedKts * 1.38),
      };
    }
  }

  private setupRouteWaypoints(fp: FlightPlan): void {
    const depAp = getAirport(fp.departureIcao);
    const depRwy = depAp.runways.find((r) => r.ends.some((e) => e.id === fp.departureRunwayId)) ?? depAp.runways[0];
    const depEnd = depRwy.ends.find((e) => e.id === fp.departureRunwayId) ?? depRwy.ends[0];

    const arrAp = getAirport(fp.arrivalIcao);
    const arrRwy = arrAp.runways.find((r) => r.ends.some((e) => e.id === fp.arrivalRunwayId)) ?? arrAp.runways[0];
    const arrEnd = arrRwy.ends.find((e) => e.id === fp.arrivalRunwayId) ?? arrRwy.ends[0];
    const arrStand = arrAp.parkingStands.find((s) => s.id === fp.arrivalStandId) ?? arrAp.parkingStands[0];

    const arrDir = headingToUnitVec(arrEnd.headingDeg);

    this.waypoints = [
      {
        id: `DEP-${depEnd.id}`,
        name: `${depAp.icao} RWY ${depEnd.id}`,
        type: 'RUNWAY',
        position: { x: depEnd.threshold.x, y: depAp.elevation, z: depEnd.threshold.z },
      },
      ...fp.waypoints,
      {
        id: `FAF-${arrEnd.id}`,
        name: `${arrAp.icao} Final ${arrEnd.id}`,
        type: 'FIX',
        position: {
          x: arrEnd.threshold.x - arrDir.x * 3800,
          y: arrAp.elevation + 220,
          z: arrEnd.threshold.z - arrDir.z * 3800,
        },
        altitudeFt: Math.round((arrAp.elevation + 220) * 3.28084),
      },
      {
        id: `ARR-${arrEnd.id}`,
        name: `${arrAp.icao} RWY ${arrEnd.id}`,
        type: 'RUNWAY',
        position: { x: arrEnd.threshold.x, y: arrAp.elevation, z: arrEnd.threshold.z },
      },
      {
        id: `PARK-${arrStand.id}`,
        name: `${arrAp.icao} ${arrStand.id}`,
        type: 'PARKING',
        position: { x: arrStand.position.x, y: arrAp.elevation, z: arrStand.position.z },
      },
    ];
    this.activeWaypointIndex = 0;
  }

  private buildClouds(center: THREE.Vector3): void {
    const cloudCount = this.config.weather === 'clear' ? 18 : this.config.weather === 'overcast' ? 75 : 42;
    const cloudMat = new THREE.MeshStandardMaterial({
      color: this.config.timeOfDay === 'night' ? 0x1e293b : 0xf8fafc,
      roughness: 1,
      transparent: true,
      opacity: this.config.weather === 'overcast' ? 0.85 : 0.65,
    });
    const puffGeo = new THREE.SphereGeometry(1, 7, 6);

    for (let i = 0; i < cloudCount; i++) {
      const cluster = new THREE.Group();
      const angle = Math.random() * Math.PI * 2;
      const dist = 1200 + Math.random() * 16000;
      const alt = (this.config.weather === 'overcast' ? 1100 : 1500) + Math.random() * 1400;
      cluster.position.set(center.x + Math.cos(angle) * dist, alt, center.z + Math.sin(angle) * dist);

      for (let p = 0; p < 4; p++) {
        const m = new THREE.Mesh(puffGeo, cloudMat);
        m.position.set((Math.random() - 0.5) * 380, (Math.random() - 0.5) * 60, (Math.random() - 0.5) * 280);
        m.scale.set(180 + Math.random() * 160, 55 + Math.random() * 45, 140 + Math.random() * 130);
        cluster.add(m);
      }
      this.cloudsGroup.add(cluster);
    }
    this.scene.add(this.cloudsGroup);
  }

  private buildRouteVisuals(): void {
    this.scene.add(this.routeVisualGroup);
    if (this.waypoints.length === 0) return;

    const linePoints: THREE.Vector3[] = [];
    const ringGeo = new THREE.TorusGeometry(45, 3.2, 8, 24);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xe879f9,
      transparent: true,
      opacity: 0.7,
    });

    for (const wp of this.waypoints) {
      const y = wp.type === 'PARKING' || wp.type === 'RUNWAY' ? wp.position.y + 8 : (wp.altitudeFt ?? 4000) / 3.28084;
      const pt = new THREE.Vector3(wp.position.x, y, wp.position.z);
      linePoints.push(pt);

      if (wp.type === 'VOR' || wp.type === 'FIX') {
        const ring = new THREE.Mesh(ringGeo, ringMat);
        ring.position.copy(pt);
        this.routeVisualGroup.add(ring);
        this.waypointMeshes.push(ring);
      }
    }

    if (linePoints.length >= 2) {
      const lineGeo = new THREE.BufferGeometry().setFromPoints(linePoints);
      const lineMat = new THREE.LineBasicMaterial({ color: 0xe879f9, transparent: true, opacity: 0.65 });
      const line = new THREE.Line(lineGeo, lineMat);
      this.routeVisualGroup.add(line);
    }
  }

  private sendInitialAtc(): void {
    const cs = this.spec.callsign;
    if (this.config.mode === 'route' && this.config.flightPlan) {
      const fp = this.config.flightPlan;
      const dep = getAirport(fp.departureIcao);
      const arr = getAirport(fp.arrivalIcao);
      this.atc.transmit(
        `${dep.city} Clearance`,
        dep.groundFreq,
        `${cs}, cleared to ${arr.name} via flight plan, climb ${fp.cruiseAltitudeFt} feet. Turn on Battery [B] and Engine [I] when ready.`
      );
    } else if (this.config.mode === 'takeoff') {
      const ap = getAirport(this.config.airportIcao);
      this.atc.transmit(
        `${ap.city} Tower`,
        ap.towerFreq,
        `${cs}, Runway ${this.config.runwayEndId}, wind calm, cleared for immediate takeoff.`
      );
    } else {
      const ap = getAirport(this.config.airportIcao);
      this.atc.transmit(
        `${ap.city} Tower`,
        ap.towerFreq,
        `${cs}, established on final Runway ${this.config.runwayEndId}, cleared to land.`
      );
    }
  }

  private loop = (now: number): void => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.loop);

    const rawDt = (now - this.lastFrameTime) / 1000;
    this.lastFrameTime = now;
    const dt = Math.max(0, Math.min(rawDt, 0.08));

    // FPS meter
    this.frameCounter++;
    this.fpsTimer += rawDt;
    if (this.fpsTimer >= 0.5) {
      this.fps = Math.round(this.frameCounter / this.fpsTimer);
      this.frameCounter = 0;
      this.fpsTimer = 0;
    }

    if (!this.paused) {
      this.flightTimeSec += dt;
      this.processContinuousInputs(dt);

      // The accumulator is the only clock that advances Rapier. Physics runs at
      // 120 Hz regardless of display refresh rate, with a bounded catch-up budget.
      this.physicsAccumulator = Math.min(
        this.physicsAccumulator + dt,
        this.physicsFixedDt * this.maxPhysicsSubsteps
      );
      let substeps = 0;
      while (
        this.physicsAccumulator + 1e-9 >= this.physicsFixedDt &&
        substeps < this.maxPhysicsSubsteps
      ) {
        this.previousPhysicsPosition.copy(this.currentPhysicsPosition);
        this.previousPhysicsRotation.copy(this.currentPhysicsRotation);
        this.lastPhysicsOutput = this.physics.step(this.physicsFixedDt, this.inputs);
        this.currentPhysicsPosition.copy(this.physics.position);
        this.currentPhysicsRotation.copy(this.physics.rotation);

        this.physicsAccumulator -= this.physicsFixedDt;
        substeps++;
      }

      const physOut = this.lastPhysicsOutput;
      if (!physOut) {
        this.renderer.render(this.scene, this.camera);
        return;
      }

      // Interpolate the latest two fixed states for smooth rendering between physics ticks.
      const interpolationAlpha = Math.min(1, this.physicsAccumulator / this.physicsFixedDt);
      this.aircraftPos
        .copy(this.previousPhysicsPosition)
        .lerp(this.currentPhysicsPosition, interpolationAlpha);
      this.aircraftQuat
        .copy(this.previousPhysicsRotation)
        .slerp(this.currentPhysicsRotation, interpolationAlpha);
      this.aircraftFwd.set(0, 0, -1).applyQuaternion(this.aircraftQuat);

      this.aircraftModel.root.position.copy(this.aircraftPos);
      this.aircraftModel.root.quaternion.copy(this.aircraftQuat);
      this.aircraftModel.updateVisuals({
        dt,
        rpmPct: physOut.rpmPct,
        elevator: this.inputs.elevator,
        aileron: this.inputs.aileron,
        rudder: this.inputs.rudder,
        flapsDeg: this.inputs.flapsIndex * 10,
        gearDown: this.inputs.gearDown,
        throttle: this.inputs.throttle,
        cockpitView: this.cameraMode === 'cockpit',
        wheelAngularVelocitiesRadSec: physOut.wheelAngularVelocitiesRadSec,
        instruments: {
          iasKts: physOut.iasKts,
          tasKts: physOut.tasKts,
          groundSpeedKts: physOut.groundSpeedKts,
          altitudeFt: physOut.altitudeFt,
          aglFt: physOut.aglFt,
          verticalSpeedFpm: physOut.verticalSpeedFpm,
          longitudinalAccelerationMps2: physOut.longitudinalAccelerationMps2,
          windSpeedKts: physOut.windSpeedKts,
          headingDeg: physOut.headingDeg,
          pitchDeg: physOut.pitchDeg,
          rollDeg: physOut.rollDeg,
          yawRateDegSec: physOut.yawRateDegSec,
          slipDeg: physOut.slipDeg,
          aoaDeg: physOut.aoaDeg,
          rpmPct: physOut.rpmPct,
          fuelPct: physOut.fuelPct,
          gForce: physOut.gForce,
          throttlePct: this.inputs.throttle * 100,
          batteryOn: this.inputs.batteryOn,
          engineOn: this.inputs.engineOn,
          gearDown: this.inputs.gearDown,
          parkingBrake: this.inputs.parkingBrake,
          spoilers: this.inputs.spoilers,
          flapsIndex: this.inputs.flapsIndex,
          onGround: physOut.onGround,
          stallWarning: physOut.stallWarning,
          overspeedWarning: physOut.overspeedWarning,
        },
      });

      // Intelligent chunk loading
      this.chunkManager.update(this.aircraftPos, this.aircraftFwd, now * 0.001);
      this.airportBuilder.update(
        this.aircraftPos,
        this.config.timeOfDay === 'night' || this.config.timeOfDay === 'dusk'
      );

      // Update Route Navigation & Flight Phase
      const navInfo = this.updateNavigationAndPhase(physOut);

      // Sound
      this.sound.update(physOut.rpmPct, physOut.iasKts, physOut.stallWarning);

      // Camera
      this.updateCamera(dt);

      // Emit telemetry to HUD
      this.onTelemetry({
        ...physOut,
        throttlePct: Math.round(this.inputs.throttle * 100),
        phase: this.phase,
        activeWaypointIndex: this.activeWaypointIndex,
        activeWaypointName: navInfo.wpName,
        distToWaypointNm: navInfo.distNm,
        bearingToWaypointDeg: navInfo.bearingDeg,
        glideslopeDeviationDeg: navInfo.gsDevDeg,
        localizerDeviationDeg: navInfo.locDevDeg,
        loadedChunksCount: this.chunkManager.getLoadedCount(),
        fps: this.fps,
        flightTimeSec: this.flightTimeSec,
        position: { x: this.aircraftPos.x, y: this.aircraftPos.y, z: this.aircraftPos.z },
        controls: { ...this.inputs },
      });
    }

    this.renderer.render(this.scene, this.camera);
  };

  private updateNavigationAndPhase(physOut: {
    iasKts: number;
    groundSpeedKts: number;
    aglFt: number;
    altitudeFt: number;
    onGround: boolean;
  }): { wpName: string; distNm: number; bearingDeg: number; gsDevDeg: number; locDevDeg: number } {
    const wp = this.waypoints[this.activeWaypointIndex];
    let wpName = wp ? wp.name : 'FREE FLIGHT';
    let distNm = 0;
    let bearingDeg = 0;
    let gsDevDeg = 0;
    let locDevDeg = 0;

    if (wp) {
      const dx = wp.position.x - this.aircraftPos.x;
      const dz = wp.position.z - this.aircraftPos.z;
      const distM = Math.hypot(dx, dz);
      distNm = distM * M_TO_NM;
      bearingDeg = (Math.atan2(dx, -dz) * 180) / Math.PI;
      if (bearingDeg < 0) bearingDeg += 360;

      // Glideslope deviation (relative to 3 deg slope)
      const altDiff = this.aircraftPos.y - wp.position.y;
      const slopeDeg = (Math.atan2(altDiff, Math.max(distM, 1)) * 180) / Math.PI;
      gsDevDeg = Math.max(-5, Math.min(5, slopeDeg - 3.0));

      // Localizer deviation
      let hdgDiff = bearingDeg - physOut.iasKts; // placeholder overridden below
      hdgDiff = ((bearingDeg - this.getAircraftHeadingDeg() + 540) % 360) - 180;
      locDevDeg = Math.max(-10, Math.min(10, hdgDiff));

      // Auto-advance waypoints in Route Mode
      if (this.config.mode === 'route') {
        const triggerRadius = wp.type === 'PARKING' ? 32 : wp.type === 'RUNWAY' ? 280 : 650;
        if (distM < triggerRadius && this.activeWaypointIndex < this.waypoints.length - 1) {
          if (wp.type === 'RUNWAY' && this.phase === 'TAXI_OUT') {
            // Only advance once airborne or lined up
            if (!physOut.onGround || physOut.iasKts > 45) {
              this.activeWaypointIndex++;
            }
          } else if (wp.type === 'RUNWAY' && this.phase === 'LANDING') {
            if (physOut.onGround && physOut.groundSpeedKts < 25) {
              this.activeWaypointIndex++;
            }
          } else if (wp.type !== 'RUNWAY') {
            this.activeWaypointIndex++;
          }
        }
      }
    }

    // Flight Phase State Machine (Route Mode)
    if (this.config.mode === 'route' && this.config.flightPlan) {
      const fp = this.config.flightPlan;
      const dep = getAirport(fp.departureIcao);
      const arr = getAirport(fp.arrivalIcao);
      const cs = this.spec.callsign;

      if (this.phase === 'STARTUP' && this.inputs.batteryOn && this.inputs.engineOn) {
        this.setPhase('TAXI_OUT');
        this.atc.transmit(
          `${dep.city} Ground`,
          dep.groundFreq,
          `${cs}, engine start approved. Release parking brake [P] and taxi to Runway ${fp.departureRunwayId}.`
        );
      } else if (this.phase === 'TAXI_OUT' && physOut.groundSpeedKts > 32 && this.activeWaypointIndex >= 0) {
        this.setPhase('TAKEOFF');
        this.atc.transmit(
          `${dep.city} Tower`,
          dep.towerFreq,
          `${cs}, Runway ${fp.departureRunwayId}, cleared for takeoff.`
        );
      } else if (this.phase === 'TAKEOFF' && !physOut.onGround && physOut.aglFt > 250) {
        this.setPhase('CLIMB_CRUISE');
        this.atc.transmit(
          `${dep.city} Departure`,
          '124.20',
          `${cs}, radar contact, climb and maintain ${fp.cruiseAltitudeFt} feet, proceed on course.`
        );
      } else if (
        this.phase === 'CLIMB_CRUISE' &&
        this.activeWaypointIndex >= this.waypoints.length - 3
      ) {
        this.setPhase('DESCENT_APPROACH');
        this.atc.transmit(
          `${arr.city} Approach`,
          '125.40',
          `${cs}, descend and maintain 2,500 feet, expect visual approach Runway ${fp.arrivalRunwayId}.`
        );
      } else if (
        this.phase === 'DESCENT_APPROACH' &&
        this.activeWaypointIndex >= this.waypoints.length - 2
      ) {
        this.setPhase('LANDING');
        this.atc.transmit(
          `${arr.city} Tower`,
          arr.towerFreq,
          `${cs}, Runway ${fp.arrivalRunwayId}, cleared to land.`
        );
      } else if (this.phase === 'LANDING' && physOut.onGround && physOut.groundSpeedKts < 22 && distNm < 1.5) {
        this.setPhase('TAXI_IN');
        const arrStand = arr.parkingStands.find((s) => s.id === fp.arrivalStandId) ?? arr.parkingStands[0];
        this.airportBuilder.setParkingMarker(
          new THREE.Vector3(arrStand.position.x, arr.elevation, arrStand.position.z)
        );
        this.atc.transmit(
          `${arr.city} Ground`,
          arr.groundFreq,
          `${cs}, welcome to ${arr.name}. Taxi to ${fp.arrivalStandId} and set parking brake.`
        );
      } else if (
        this.phase === 'TAXI_IN' &&
        distNm < 0.035 &&
        physOut.groundSpeedKts < 2 &&
        this.inputs.parkingBrake &&
        !this.inputs.engineOn
      ) {
        this.setPhase('PARKED');
        this.atc.transmit(
          `${arr.city} Ground`,
          arr.groundFreq,
          `${cs}, flight plan closed. Great flight!`
        );
      }
    }

    return { wpName, distNm, bearingDeg, gsDevDeg, locDevDeg };
  }

  private setPhase(p: FlightPhase): void {
    if (this.phase !== p) {
      this.phase = p;
      this.onPhaseChange?.(p);
    }
  }

  private getAircraftHeadingDeg(): number {
    const e = new THREE.Euler().setFromQuaternion(this.aircraftQuat, 'YXZ');
    let h = ((-e.y * 180) / Math.PI) % 360;
    if (h < 0) h += 360;
    return h;
  }

  private updateCamera(dt: number): void {
    if (this.cameraMode === 'cockpit') {
      const co = this.spec.cockpitOffset;
      const eyeLocal = new THREE.Vector3(co.x, co.y, co.z);
      const eyeWorld = eyeLocal.applyQuaternion(this.aircraftQuat).add(this.aircraftPos);

      const lookLocal = new THREE.Vector3(
        Math.sin(this.cockpitLookYaw) * 15,
        Math.sin(this.cockpitLookPitch) * 10 - 0.8,
        -Math.cos(this.cockpitLookYaw) * 15
      );
      const lookWorld = lookLocal.applyQuaternion(this.aircraftQuat).add(eyeWorld);

      this.camera.position.copy(eyeWorld);
      this.camera.up.set(0, 1, 0).applyQuaternion(this.aircraftQuat);
      this.camera.lookAt(lookWorld);
    } else if (this.cameraMode === 'chase') {
      this.camera.up.set(0, 1, 0);
      const back = new THREE.Vector3(0, this.spec.chaseHeight, this.spec.chaseDistance)
        .applyQuaternion(this.aircraftQuat)
        .add(this.aircraftPos);
      this.camSmoothPos.lerp(back, Math.min(1, dt * 6.5));
      this.camSmoothTarget.lerp(this.aircraftPos, Math.min(1, dt * 10));
      this.camera.position.copy(this.camSmoothPos);
      this.camera.lookAt(this.camSmoothTarget);
    } else if (this.cameraMode === 'orbit') {
      this.camera.up.set(0, 1, 0);
      const ox = Math.sin(this.orbitYaw) * Math.cos(this.orbitPitch) * this.orbitDist;
      const oy = Math.sin(this.orbitPitch) * this.orbitDist;
      const oz = Math.cos(this.orbitYaw) * Math.cos(this.orbitPitch) * this.orbitDist;
      this.camera.position.set(this.aircraftPos.x + ox, this.aircraftPos.y + oy, this.aircraftPos.z + oz);
      this.camera.lookAt(this.aircraftPos);
    } else if (this.cameraMode === 'tower') {
      this.camera.up.set(0, 1, 0);
      // Nearest airport tower
      let nearest = AIRPORTS[0];
      let bestD = Infinity;
      for (const ap of AIRPORTS) {
        const d = Math.hypot(ap.center.x - this.aircraftPos.x, ap.center.z - this.aircraftPos.z);
        if (d < bestD) {
          bestD = d;
          nearest = ap;
        }
      }
      const tower = nearest.buildings.find((b) => b.type === 'tower') ?? nearest.buildings[0];
      this.camera.position.set(
        nearest.center.x + (tower?.offsetX ?? 0),
        nearest.elevation + (tower?.height ?? 55) + 5,
        nearest.center.z + (tower?.offsetZ ?? 0)
      );
      this.camera.lookAt(this.aircraftPos);
    }
  }

  private processContinuousInputs(dt: number): void {
    const rate = 3.0;
    let targetElevator = 0;
    let targetAileron = 0;
    let targetRudder = 0;

    // Three independent primary controls: elevator (pitch), aileron (roll),
    // rudder (yaw). Ailerons are not converted into yaw or nose-wheel steering.
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) targetElevator = 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) targetElevator = -1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) targetAileron = -1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) targetAileron = 1;
    if (this.keys.has('KeyQ') || this.keys.has('KeyZ')) targetRudder = -1;
    if (this.keys.has('KeyE') || this.keys.has('KeyX')) targetRudder = 1;

    if (!this.mouseYokeEnabled) {
      this.inputs.elevator += (targetElevator - this.inputs.elevator) * Math.min(1, dt * rate * 2);
      this.inputs.aileron += (targetAileron - this.inputs.aileron) * Math.min(1, dt * rate * 2);
    }
    this.inputs.rudder += (targetRudder - this.inputs.rudder) * Math.min(1, dt * rate * 2);

    if (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.keys.has('PageUp')) {
      this.inputs.throttle = Math.min(1, this.inputs.throttle + dt * 0.45);
    }
    if (this.keys.has('ControlLeft') || this.keys.has('ControlRight') || this.keys.has('PageDown')) {
      this.inputs.throttle = Math.max(0, this.inputs.throttle - dt * 0.45);
    }

    this.inputs.brakes = this.keys.has('Space');
  }

  // Public Controls API for HUD buttons
  public setThrottle(v: number): void {
    this.inputs.throttle = Math.max(0, Math.min(1, v));
  }
  public toggleBattery(): void {
    this.sound.init();
    this.inputs.batteryOn = !this.inputs.batteryOn;
  }
  public toggleEngine(): void {
    this.sound.init();
    if (!this.inputs.batteryOn) this.inputs.batteryOn = true;
    this.inputs.engineOn = !this.inputs.engineOn;
  }
  public toggleGear(): void {
    this.inputs.gearDown = !this.inputs.gearDown;
  }
  public cycleFlaps(): void {
    this.inputs.flapsIndex = (this.inputs.flapsIndex + 1) % 4;
  }
  public toggleParkingBrake(): void {
    this.inputs.parkingBrake = !this.inputs.parkingBrake;
  }
  public toggleSpoilers(): void {
    this.inputs.spoilers = !this.inputs.spoilers;
  }
  public cycleCamera(): CameraMode {
    const order: CameraMode[] = ['cockpit', 'chase', 'orbit', 'tower'];
    const next = order[(order.indexOf(this.cameraMode) + 1) % order.length];
    this.cameraMode = next;
    this.onCameraModeChange?.(next);
    return next;
  }
  public setCameraMode(mode: CameraMode): void {
    this.cameraMode = mode;
    this.onCameraModeChange?.(mode);
  }
  public setPaused(p: boolean): void {
    this.paused = p;
    this.onPauseChange?.(p);
  }
  public setQuality(q: GraphicsQuality): void {
    this.config.quality = q;
    this.chunkManager.setQuality(q);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, q === 'low' ? 1 : 2));
  }
  public requestAtcCheckIn(): void {
    this.sound.init();
    const ap = AIRPORTS[0];
    this.atc.transmit(
      `${ap.city} Center`,
      '128.35',
      `${this.spec.callsign}, roger, altimeter 29.92, winds light and variable, continue as cleared.`
    );
  }

  private onKeyDown = (e: KeyboardEvent) => {
    const target = e.target as HTMLElement | null;
    if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
    this.sound.init();
    this.keys.add(e.code);
    if (e.repeat) return;
    if (e.code === 'Escape') {
      this.setPaused(!this.paused);
      return;
    }
    if (e.code === 'KeyH') {
      this.onControlsRequested?.();
      return;
    }
    if (e.code === 'KeyG') this.toggleGear();
    if (e.code === 'KeyF') this.cycleFlaps();
    if (e.code === 'KeyP') this.toggleParkingBrake();
    if (e.code === 'KeyB') this.toggleBattery();
    if (e.code === 'KeyI') this.toggleEngine();
    if (e.code === 'KeyK') this.toggleSpoilers();
    if (e.code === 'KeyC') this.cycleCamera();
    if (e.code === 'KeyV') this.mouseYokeEnabled = !this.mouseYokeEnabled;
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
  };

  private onMouseDown = (e: MouseEvent) => {
    this.sound.init();
    this.isDragging = true;
    this.lastMouseX = e.clientX;
    this.lastMouseY = e.clientY;
  };

  private onMouseMove = (e: MouseEvent) => {
    if (this.mouseYokeEnabled && this.container.clientWidth > 0) {
      const rect = this.renderer.domElement.getBoundingClientRect();
      const nx = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
      const ny = ((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 - 1;
      this.inputs.aileron = Math.max(-1, Math.min(1, nx * 1.2));
      this.inputs.elevator = Math.max(-1, Math.min(1, ny * 1.2));
      return;
    }

    if (!this.isDragging) return;
    const dx = e.clientX - this.lastMouseX;
    const dy = e.clientY - this.lastMouseY;
    this.lastMouseX = e.clientX;
    this.lastMouseY = e.clientY;

    if (this.cameraMode === 'orbit') {
      this.orbitYaw -= dx * 0.006;
      this.orbitPitch = Math.max(-0.3, Math.min(1.3, this.orbitPitch + dy * 0.006));
    } else if (this.cameraMode === 'cockpit') {
      this.cockpitLookYaw = Math.max(-1.4, Math.min(1.4, this.cockpitLookYaw - dx * 0.005));
      this.cockpitLookPitch = Math.max(-0.7, Math.min(0.7, this.cockpitLookPitch - dy * 0.005));
    }
  };

  private onMouseUp = () => {
    this.isDragging = false;
  };

  private onWheel = (e: WheelEvent) => {
    if (this.cameraMode === 'orbit') {
      this.orbitDist = Math.max(10, Math.min(120, this.orbitDist + e.deltaY * 0.04));
    }
  };

  private onResize = () => {
    if (!this.renderer || !this.camera) return;
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  private bindEvents(): void {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('resize', this.onResize);
    const dom = this.renderer.domElement;
    dom.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mousemove', this.onMouseMove);
    window.addEventListener('mouseup', this.onMouseUp);
    dom.addEventListener('wheel', this.onWheel, { passive: true });
  }

  public dispose(): void {
    this.disposed = true;
    if (this.rafId !== null) cancelAnimationFrame(this.rafId);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('mousemove', this.onMouseMove);
    window.removeEventListener('mouseup', this.onMouseUp);
    if (this.renderer) {
      this.renderer.domElement.removeEventListener('mousedown', this.onMouseDown);
      this.renderer.domElement.removeEventListener('wheel', this.onWheel);
      this.renderer.dispose();
      this.renderer.domElement.remove();
    }
    this.chunkManager?.disposeAll();
    this.airportBuilder?.dispose();
    this.physics?.destroy();
    this.aircraftModel?.dispose();
    this.sound.dispose();
  }
}
