import type { Airport, NavWaypoint, Runway, RunwayEnd } from '../types/sim';

/**
 * Helper to compute runway end thresholds from center, headingDeg, and length.
 * In Three.js world space:
 *   North = -Z (heading 0 deg)
 *   East  = +X (heading 90 deg)
 *   South = +Z (heading 180 deg)
 *   West  = -X (heading 270 deg)
 */
export function headingToUnitVec(headingDeg: number): { x: number; z: number } {
  const rad = (headingDeg * Math.PI) / 180;
  return {
    x: Math.sin(rad),
    z: -Math.cos(rad),
  };
}

function makeRunway(
  centerX: number,
  centerZ: number,
  elevation: number,
  length: number,
  width: number,
  headingDeg: number,
  idA: string,
  idB: string
): Runway {
  const dir = headingToUnitVec(headingDeg);
  const half = length / 2 - 45; // threshold inset slightly from runway edge
  const threshA: RunwayEnd = {
    id: idA,
    headingDeg,
    threshold: {
      x: centerX - dir.x * half,
      y: elevation,
      z: centerZ - dir.z * half,
    },
  };
  const oppHeading = (headingDeg + 180) % 360;
  const threshB: RunwayEnd = {
    id: idB,
    headingDeg: oppHeading,
    threshold: {
      x: centerX + dir.x * half,
      y: elevation,
      z: centerZ + dir.z * half,
    },
  };
  return {
    id: `${idA}/${idB}`,
    length,
    width,
    center: { x: centerX, y: elevation, z: centerZ },
    headingDeg,
    ends: [threshA, threshB],
  };
}

export const AIRPORTS: Airport[] = [
  {
    icao: 'KSFO',
    name: 'Bayview International',
    city: 'Bayview Coast',
    elevation: 14,
    center: { x: 0, z: 0 },
    flattenRadius: 2400,
    atisFreq: '118.85',
    towerFreq: '120.50',
    groundFreq: '121.80',
    runways: [
      makeRunway(0, 0, 14, 2800, 46, 280, '28L', '10R'),
      makeRunway(40, -260, 14, 2400, 46, 280, '28R', '10L'),
      makeRunway(680, 420, 14, 2100, 44, 10, '01R', '19L'),
    ],
    parkingStands: [
      { id: 'Gate A1', position: { x: -240, y: 14, z: 320 }, headingDeg: 190, type: 'gate' },
      { id: 'Gate A2', position: { x: -120, y: 14, z: 320 }, headingDeg: 190, type: 'gate' },
      { id: 'Ramp B1', position: { x: 180, y: 14, z: 340 }, headingDeg: 10, type: 'ramp' },
    ],
    taxiPathPoints: [
      { x: -1100, y: 14, z: 160 },
      { x: 1100, y: 14, z: 160 },
      { x: -300, y: 14, z: 260 },
      { x: 240, y: 14, z: 260 },
    ],
    buildings: [
      { type: 'terminal', offsetX: -180, offsetZ: 440, width: 320, height: 22, depth: 75, rotationDeg: 10 },
      { type: 'tower', offsetX: 80, offsetZ: 400, width: 22, height: 68, depth: 22, rotationDeg: 0 },
      { type: 'hangar', offsetX: 340, offsetZ: 390, width: 90, height: 18, depth: 65, rotationDeg: 10 },
      { type: 'hangar', offsetX: 460, offsetZ: 370, width: 90, height: 18, depth: 65, rotationDeg: 10 },
    ],
  },
  {
    icao: 'KASE',
    name: 'Alpine Ridge Regional',
    city: 'Summit Valley',
    elevation: 380,
    center: { x: 14500, z: -12000 },
    flattenRadius: 1900,
    atisFreq: '120.40',
    towerFreq: '118.85',
    groundFreq: '121.90',
    runways: [
      makeRunway(14500, -12000, 380, 2100, 40, 150, '15', '33'),
      makeRunway(14250, -11650, 380, 1550, 36, 80, '08', '26'),
    ],
    parkingStands: [
      { id: 'Ramp N1', position: { x: 14780, y: 380, z: -12120 }, headingDeg: 240, type: 'ramp' },
      { id: 'Ramp N2', position: { x: 14810, y: 380, z: -12020 }, headingDeg: 240, type: 'ramp' },
    ],
    taxiPathPoints: [
      { x: 14680, y: 380, z: -12550 },
      { x: 14680, y: 380, z: -11650 },
    ],
    buildings: [
      { type: 'terminal', offsetX: 380, offsetZ: -60, width: 120, height: 14, depth: 45, rotationDeg: 60 },
      { type: 'tower', offsetX: 330, offsetZ: -200, width: 18, height: 42, depth: 18, rotationDeg: 0 },
      { type: 'hangar', offsetX: 360, offsetZ: 120, width: 70, height: 15, depth: 50, rotationDeg: 60 },
    ],
  },
  {
    icao: 'KLAX',
    name: 'Harborview Metro',
    city: 'South Harbor',
    elevation: 24,
    center: { x: 17000, z: 15000 },
    flattenRadius: 2500,
    atisFreq: '133.80',
    towerFreq: '119.80',
    groundFreq: '121.65',
    runways: [
      makeRunway(17000, 15000, 24, 3000, 50, 245, '24L', '06R'),
      makeRunway(17080, 14680, 24, 2700, 48, 245, '24R', '06L'),
    ],
    parkingStands: [
      { id: 'Gate T1', position: { x: 16850, y: 24, z: 15320 }, headingDeg: 155, type: 'gate' },
      { id: 'Gate T2', position: { x: 17020, y: 24, z: 15360 }, headingDeg: 155, type: 'gate' },
      { id: 'Cargo C1', position: { x: 17420, y: 24, z: 15280 }, headingDeg: 335, type: 'ramp' },
    ],
    taxiPathPoints: [
      { x: 16000, y: 24, z: 15180 },
      { x: 18000, y: 24, z: 15180 },
    ],
    buildings: [
      { type: 'terminal', offsetX: -40, offsetZ: 440, width: 380, height: 26, depth: 85, rotationDeg: -25 },
      { type: 'tower', offsetX: 190, offsetZ: 360, width: 24, height: 78, depth: 24, rotationDeg: 0 },
      { type: 'hangar', offsetX: 520, offsetZ: 340, width: 110, height: 22, depth: 75, rotationDeg: -25 },
    ],
  },
  {
    icao: 'KSEA',
    name: 'Emerald Sound Airfield',
    city: 'North Fjord',
    elevation: 78,
    center: { x: -15500, z: -13500 },
    flattenRadius: 2200,
    atisFreq: '118.00',
    towerFreq: '119.90',
    groundFreq: '121.70',
    runways: [
      makeRunway(-15500, -13500, 78, 2550, 45, 160, '16L', '34R'),
      makeRunway(-15220, -13400, 78, 1850, 40, 40, '04', '22'),
    ],
    parkingStands: [
      { id: 'Gate N1', position: { x: -15820, y: 78, z: -13550 }, headingDeg: 70, type: 'gate' },
      { id: 'Ramp E1', position: { x: -15820, y: 78, z: -13380 }, headingDeg: 70, type: 'ramp' },
    ],
    taxiPathPoints: [
      { x: -15700, y: 78, z: -14400 },
      { x: -15700, y: 78, z: -12600 },
    ],
    buildings: [
      { type: 'terminal', offsetX: -430, offsetZ: -40, width: 240, height: 20, depth: 70, rotationDeg: 70 },
      { type: 'tower', offsetX: -390, offsetZ: 180, width: 20, height: 58, depth: 20, rotationDeg: 0 },
      { type: 'hangar', offsetX: -420, offsetZ: -260, width: 85, height: 17, depth: 60, rotationDeg: 70 },
    ],
  },
];

export const AIRPORT_MAP: Record<string, Airport> = Object.fromEntries(
  AIRPORTS.map((a) => [a.icao, a])
);

export const ENROUTE_VORS: NavWaypoint[] = [
  { id: 'OAK', name: 'Oakland VOR', type: 'VOR', position: { x: 6500, y: 0, z: -4800 }, altitudeFt: 4500 },
  { id: 'RIDGE', name: 'Sierra Ridge Fix', type: 'FIX', position: { x: 12000, y: 0, z: 2500 }, altitudeFt: 6500 },
  { id: 'COAST', name: 'Pacific Coast VOR', type: 'VOR', position: { x: 7200, y: 0, z: 9800 }, altitudeFt: 4000 },
  { id: 'FJORD', name: 'Emerald Fjord Fix', type: 'FIX', position: { x: -8200, y: 0, z: -7200 }, altitudeFt: 5000 },
  { id: 'VALLEY', name: 'Pine Valley VOR', type: 'VOR', position: { x: -1500, y: 0, z: -13500 }, altitudeFt: 6000 },
];

export function getAirport(icao: string): Airport {
  return AIRPORT_MAP[icao] ?? AIRPORTS[0];
}
