export type GameMode = 'takeoff' | 'landing' | 'route';

export type TimeOfDay = 'dawn' | 'day' | 'dusk' | 'night';
export type WeatherPreset = 'clear' | 'scattered' | 'overcast' | 'crosswind';
export type GraphicsQuality = 'low' | 'medium' | 'high';
export type CameraMode = 'cockpit' | 'chase' | 'orbit' | 'tower';

export type FlightPhase =
  | 'STARTUP'
  | 'TAXI_OUT'
  | 'TAKEOFF'
  | 'CLIMB_CRUISE'
  | 'DESCENT_APPROACH'
  | 'LANDING'
  | 'TAXI_IN'
  | 'PARKED';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface RunwayEnd {
  id: string; // e.g., "28L"
  headingDeg: number; // magnetic/true heading in degrees (0 = North/-Z, 90 = East/+X)
  threshold: Vec3; // exact threshold world position
}

export interface Runway {
  id: string; // e.g., "28L/10R"
  length: number; // meters
  width: number; // meters
  center: Vec3;
  headingDeg: number; // primary direction
  ends: [RunwayEnd, RunwayEnd];
}

export interface ParkingStand {
  id: string; // e.g., "Gate A1" or "Ramp B2"
  position: Vec3;
  headingDeg: number;
  type: 'gate' | 'ramp';
}

export interface AirportBuilding {
  type: 'tower' | 'terminal' | 'hangar';
  offsetX: number; // relative to airport center
  offsetZ: number;
  width: number;
  height: number;
  depth: number;
  rotationDeg: number;
}

export interface Airport {
  icao: string;
  name: string;
  city: string;
  elevation: number; // meters MSL
  center: { x: number; z: number };
  flattenRadius: number; // meters
  runways: Runway[];
  parkingStands: ParkingStand[];
  taxiPathPoints: Vec3[]; // taxiway visual spine segments
  buildings: AirportBuilding[];
  atisFreq: string;
  towerFreq: string;
  groundFreq: string;
}

export interface NavWaypoint {
  id: string;
  name: string;
  type: 'VOR' | 'FIX' | 'AIRPORT' | 'RUNWAY' | 'PARKING';
  position: Vec3;
  altitudeFt?: number;
}

export interface AircraftSpec {
  id: 'cessna172' | 'aerojet_cj4' | 'skybus_a320';
  name: string;
  callsign: string;
  category: string;
  description: string;
  massKg: number;
  wingAreaM2: number;
  wingspanM: number;
  lengthM: number;
  maxThrustN: number;
  propulsionType: 'propeller' | 'turbofan';
  shaftPowerW: number;
  propellerDiameterM: number;
  propellerRpm: number;
  propellerCt0: number;
  propellerZeroThrustAdvanceRatio: number;
  propellerEfficiency: number;
  engineSpoolUpSec: number;
  engineSpoolDownSec: number;
  wingMeanChordM: number;
  oswaldEfficiency: number;
  stallAngleDeg: number;
  horizontalTailAreaM2: number;
  verticalTailAreaM2: number;
  tailArmM: number;
  clBeta: number;
  clP: number;
  clDeltaAileron: number;
  cmAlpha: number;
  cmQ: number;
  cmDeltaElevator: number;
  cnBeta: number;
  cnR: number;
  cnDeltaRudder: number;
  maxAileronDeflectionDeg: number;
  maxElevatorDeflectionDeg: number;
  maxRudderDeflectionDeg: number;
  mainGearTrackM: number;
  mainGearZ: number;
  noseGearZ: number;
  wheelRadiusM: number;
  noseWheelSteeringDeg: number;
  tireFrictionCoefficient: number;
  rollingResistanceCoefficient: number;
  gearStaticDeflectionM: number;
  gearMaxCompressionM: number;
  cruiseSpeedKts: number;
  stallSpeedKts: number;
  vRotateKts: number;
  vFlapMaxKts: number;
  vNeKts: number;
  cL0: number;
  cLAlpha: number; // per radian
  cLMax: number;
  cD0: number;
  inducedDragK: number;
  pitchAuthority: number;
  rollAuthority: number;
  yawAuthority: number;
  cockpitOffset: Vec3;
  chaseDistance: number;
  chaseHeight: number;
  gearHeight: number;
  fuelCapacityKg: number;
  fuelBurnKgPerSec: number;
}

export interface FlightPlan {
  departureIcao: string;
  departureRunwayId: string;
  departureStandId: string;
  arrivalIcao: string;
  arrivalRunwayId: string;
  arrivalStandId: string;
  waypoints: NavWaypoint[];
  cruiseAltitudeFt: number;
}

export interface SimLaunchConfig {
  mode: GameMode;
  aircraftId: AircraftSpec['id'];
  airportIcao: string;
  runwayEndId: string;
  timeOfDay: TimeOfDay;
  weather: WeatherPreset;
  quality: GraphicsQuality;
  flightPlan?: FlightPlan;
}

export interface ControlInputs {
  elevator: number; // -1 (nose down) to +1 (nose up)
  aileron: number; // -1 (left roll) to +1 (right roll)
  rudder: number; // -1 (nose left) to +1 (nose right)
  throttle: number; // 0 to 1
  flapsIndex: number; // 0, 1, 2, 3 (0, 10, 20, 30 deg)
  gearDown: boolean;
  brakes: boolean;
  parkingBrake: boolean;
  spoilers: boolean;
  batteryOn: boolean;
  engineOn: boolean;
}

export interface TelemetryState {
  iasKts: number;
  tasKts: number;
  groundSpeedKts: number;
  altitudeFt: number;
  aglFt: number;
  verticalSpeedFpm: number;
  longitudinalAccelerationMps2: number;
  windSpeedKts: number;
  headingDeg: number;
  trackDeg: number;
  pitchDeg: number;
  rollDeg: number;
  yawRateDegSec: number;
  slipDeg: number;
  aoaDeg: number;
  throttlePct: number;
  rpmPct: number;
  fuelPct: number;
  gForce: number;
  onGround: boolean;
  stallWarning: boolean;
  stalled: boolean;
  gearContacts: number;
  wheelAngularVelocitiesRadSec: number[];
  collisionImpactKts?: number;
  overspeedWarning: boolean;
  terrainWarning: boolean;
  crashed: boolean;
  crashReason?: string;
  touchdownFpm?: number;
  phase: FlightPhase;
  activeWaypointIndex: number;
  activeWaypointName: string;
  distToWaypointNm: number;
  bearingToWaypointDeg: number;
  glideslopeDeviationDeg: number;
  localizerDeviationDeg: number;
  loadedChunksCount: number;
  fps: number;
  flightTimeSec: number;
  position: Vec3;
  controls: ControlInputs;
}

export interface AtcMessage {
  id: string;
  timestamp: string;
  station: string;
  freq: string;
  text: string;
}
