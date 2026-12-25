import { AIRPORTS } from '../data/airports.ts';

// Fast deterministic 2D gradient/value noise with FBM & ridged mountains
const PERM = new Uint8Array(512);
(() => {
  const p = new Uint8Array(256);
  for (let i = 0; i < 256; i++) p[i] = i;
  let seed = 133742;
  for (let i = 255; i > 0; i--) {
    seed = (seed * 16807) % 2147483647;
    const j = seed % (i + 1);
    const tmp = p[i];
    p[i] = p[j];
    p[j] = tmp;
  }
  for (let i = 0; i < 512; i++) PERM[i] = p[i & 255];
})();

function fade(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function lerp(a: number, b: number, t: number): number {
  return a + t * (b - a);
}

function grad(hash: number, x: number, y: number): number {
  switch (hash & 7) {
    case 0: return x + y;
    case 1: return -x + y;
    case 2: return x - y;
    case 3: return -x - y;
    case 4: return x;
    case 5: return -x;
    case 6: return y;
    default: return -y;
  }
}

export function noise2D(x: number, y: number): number {
  const X = Math.floor(x) & 255;
  const Y = Math.floor(y) & 255;
  const xf = x - Math.floor(x);
  const yf = y - Math.floor(y);
  const u = fade(xf);
  const v = fade(yf);

  const aa = PERM[PERM[X] + Y];
  const ab = PERM[PERM[X] + Y + 1];
  const ba = PERM[PERM[X + 1] + Y];
  const bb = PERM[PERM[X + 1] + Y + 1];

  const x1 = lerp(grad(aa, xf, yf), grad(ba, xf - 1, yf), u);
  const x2 = lerp(grad(ab, xf, yf - 1), grad(bb, xf - 1, yf - 1), u);
  return lerp(x1, x2, v); // roughly [-1, 1]
}

export function fbm2D(x: number, y: number, octaves = 5): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  for (let i = 0; i < octaves; i++) {
    sum += amp * noise2D(x * freq, y * freq);
    freq *= 2.03;
    amp *= 0.5;
  }
  return sum;
}

export function ridged2D(x: number, y: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let weight = 1;
  for (let i = 0; i < octaves; i++) {
    let n = 1 - Math.abs(noise2D(x * freq, y * freq));
    n = n * n * weight;
    weight = Math.min(1, Math.max(0, n * 1.8));
    sum += n * amp;
    freq *= 2.1;
    amp *= 0.5;
  }
  return sum;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Computes realistic procedural terrain height in meters (MSL) at world (x, z),
 * seamlessly flattening around every airport's plateau.
 */
export function getTerrainHeight(x: number, z: number): number {
  // Continental/coastal base
  const continent = fbm2D(x * 0.000045, z * 0.000045, 4);
  const hills = fbm2D(x * 0.00022 + 17.3, z * 0.00022 - 9.1, 4);
  const mountainMask = smoothstep(0.02, 0.45, continent + 0.15);
  const mountains = ridged2D(x * 0.00014 - 4.2, z * 0.00014 + 11.8, 4) * 1450 * mountainMask;

  // River / bay depression
  const river = Math.abs(fbm2D(x * 0.00008 + 50, z * 0.00008 + 50, 3));
  const riverCut = (1 - smoothstep(0.0, 0.06, river)) * 45;

  let h = continent * 260 + hills * 110 + mountains - riverCut + 28;

  // Ocean floor clamp
  if (h < -18) h = -18 + (h + 18) * 0.25;

  // Flatten smoothly around all airports
  for (let i = 0; i < AIRPORTS.length; i++) {
    const ap = AIRPORTS[i];
    const dx = x - ap.center.x;
    const dz = z - ap.center.z;
    const distSq = dx * dx + dz * dz;
    const outerR = ap.flattenRadius * 1.65;
    if (distSq < outerR * outerR) {
      const dist = Math.sqrt(distSq);
      const flatR = ap.flattenRadius * 0.85;
      if (dist <= flatR) {
        return ap.elevation;
      }
      const blend = smoothstep(flatR, outerR, dist);
      h = lerp(ap.elevation, h, blend);
    }
  }

  return h;
}

/**
 * Returns RGB [0..1] biome color for terrain vertex at (x, h, z).
 */
export function getBiomeColor(x: number, h: number, z: number): [number, number, number] {
  const detail = noise2D(x * 0.003, z * 0.003) * 0.04;

  // Underwater / seabed
  if (h < -1.5) {
    return [0.09, 0.22, 0.30];
  }
  // Beach / coastal sand
  if (h < 4.5) {
    return [0.76 + detail, 0.71 + detail, 0.54];
  }
  // Lowland grass & farmland
  if (h < 140) {
    const farm = noise2D(x * 0.0012, z * 0.0012);
    if (farm > 0.22) {
      return [0.24 + detail, 0.44 + detail, 0.19];
    }
    return [0.18 + detail, 0.39 + detail, 0.17];
  }
  // Foothill forest
  if (h < 420) {
    return [0.13 + detail, 0.30 + detail, 0.14];
  }
  // Alpine rock / scree
  if (h < 780) {
    const t = smoothstep(420, 780, h);
    return [
      lerp(0.24, 0.42, t) + detail,
      lerp(0.28, 0.40, t) + detail,
      lerp(0.20, 0.38, t) + detail,
    ];
  }
  // Snow-capped peaks
  const snowBlend = smoothstep(780, 960, h);
  return [
    lerp(0.42, 0.93, snowBlend),
    lerp(0.41, 0.95, snowBlend),
    lerp(0.40, 0.98, snowBlend),
  ];
}
