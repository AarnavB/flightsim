import { afterEach, describe, expect, it, vi } from "vitest";
import { LocalTangentFrame } from "../../packages/geography/src/index";
import {
  OfflineGeographicTerrainProvider,
  buildTerrainPayload,
  sampleProceduralElevation,
  sharedBoundarySamples
} from "../../packages/terrain/src/index";

describe("terrain geometry and synthetic fixtures", () => {
  const request = {
    tileId: "4/3/7",
    bounds: { south: -11.25, west: -112.5, north: 0, east: -90 },
    origin: { latitude: 0, longitude: 0, height: 0 },
    segments: 8
  };

  it("generates deterministic typed-array geometry with coloured synthetic fallback", () => {
    const a = buildTerrainPayload(request);
    const b = buildTerrainPayload(request);
    expect(a.positions).toEqual(b.positions);
    expect(a.indices).toEqual(b.indices);
    expect(a.colors).toEqual(b.colors);
    expect(a.positions.length).toBe((9 * 9 + 9 * 4) * 3);
    expect(a.colors?.length).toBe(a.positions.length);
  });

  it("keeps the underlying terrain function continuous at the antimeridian", () => {
    for (const latitude of [-70, -31.5, 0, 37.6, 80]) {
      expect(sampleProceduralElevation(latitude, -180))
        .toBeCloseTo(sampleProceduralElevation(latitude, 180), 9);
    }
  });

  it("produces matching samples for a shared geographic edge", () => {
    const left = { south: 0, west: 0, north: 10, east: 10 };
    const right = { south: 0, west: 10, north: 10, east: 20 };
    expect(sharedBoundarySamples(left, 12, "east"))
      .toEqual(sharedBoundarySamples(right, 12, "west"));
  });

  it("returns finite synthetic elevations", () => {
    expect(Number.isFinite(sampleProceduralElevation(45, -122))).toBe(true);
  });

  it("uses actual sampled terrain heights and NLCD land-cover colours when provided", () => {
    const segments = 4;
    const count = (segments + 1) ** 2;
    const payload = buildTerrainPayload({
      tileId: "4/3/7",
      bounds: { south: 37.619, west: -122.381, north: 37.623, east: -122.377 },
      origin: { latitude: 37.621, longitude: -122.379, height: 0 },
      segments,
      heightSamples: new Float32Array(count).fill(35),
      landCoverSamples: new Uint8Array(count).fill(41)
    });
    expect(payload.positions[1]).toBeGreaterThan(34);
    expect(payload.positions[1]).toBeLessThan(36);
    expect(payload.colors?.[0]).toBeCloseTo(0.16, 5);
    expect(payload.colors?.[1]).toBeCloseTo(0.31, 5);
    expect(payload.colors?.[2]).toBeCloseTo(0.20, 5);
  });

  it("places NLCD open-water cells at the configured sea-level reference", () => {
    const segments = 4;
    const count = (segments + 1) ** 2;
    const payload = buildTerrainPayload({
      tileId: "4/3/7",
      bounds: { south: 37.619, west: -122.381, north: 37.623, east: -122.377 },
      origin: { latitude: 37.621, longitude: -122.379, height: 0 },
      segments,
      heightSamples: new Float32Array(count).fill(-32768),
      landCoverSamples: new Uint8Array(count).fill(11),
      seaLevelRelativeMeters: -12
    });
    expect(payload.positions[1]).toBeCloseTo(-12, 1);
    expect(payload.colors?.[0]).toBeCloseTo(0.12, 5);
    expect(payload.colors?.[1]).toBeCloseTo(0.29, 5);
    expect(payload.colors?.[2]).toBeCloseTo(0.39, 5);
  });
});

describe("offline geographic terrain provider", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("samples locally installed DEM and land-cover grids without external services", async () => {
    const width = 4, height = 4;
    const elevationBuffer = new ArrayBuffer(width * height * 2);
    const view = new DataView(elevationBuffer);
    for (let i = 0; i < width * height; i += 1) view.setInt16(i * 2, 110 + i, true);
    const landCoverBuffer = new Uint8Array(width * height).fill(41).buffer;
    const manifest = {
      schemaVersion: 1,
      id: "sf-bay",
      description: "Local test fixture",
      bounds: { south: 0, west: 0, north: 4, east: 4 },
      width, height,
      geoTransform: [0, 1, 0, 4, 0, -1],
      originElevationMeters: 100,
      seaLevelRelativeMeters: -100,
      elevationNoData: -32768,
      elevationUnits: "metres",
      elevationFile: "elevation.bin",
      landCoverFile: "landcover.bin",
      featuresFile: "features.geojson",
      sources: []
    };
    const requested: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      requested.push(url);
      if (url.endsWith("/manifest.json")) return new Response(JSON.stringify(manifest), { status: 200 });
      if (url.endsWith("/elevation.bin")) return new Response(elevationBuffer, { status: 200 });
      if (url.endsWith("/landcover.bin")) return new Response(landCoverBuffer, { status: 200 });
      return new Response("", { status: 404 });
    }));

    const frame = new LocalTangentFrame({ latitude: 2, longitude: 2, height: 0 });
    const provider = new OfflineGeographicTerrainProvider(frame);
    const request = {
      tileId: "4/3/7",
      bounds: { south: 1.999, west: 1.999, north: 2.001, east: 2.001 },
      origin: frame.origin,
      segments: 4
    };
    const payload = await provider.generate(request, new AbortController().signal);

    expect(provider.getSceneryStatus()).toBe("installed");
    expect(payload.colors?.[0]).toBeCloseTo(0.16, 5);
    expect(payload.colors?.[1]).toBeCloseTo(0.31, 5);
    expect(payload.colors?.[2]).toBeCloseTo(0.20, 5);
    expect(provider.sampleElevation(2, 2)).toBeCloseTo(17.5, 5);
    expect(payload.positions[1]).toBeGreaterThan(10);
    expect(requested).toEqual([
      "/scenery/sf-bay/manifest.json",
      "/scenery/sf-bay/elevation.bin",
      "/scenery/sf-bay/landcover.bin"
    ]);
    provider.dispose();
  });

  it("selects explicit synthetic fallback when the local manifest is absent", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 404 })));
    const provider = new OfflineGeographicTerrainProvider(
      new LocalTangentFrame({ latitude: 37.6213, longitude: -122.379, height: 0 })
    );
    expect(await provider.ready()).toBe(false);
    expect(provider.getSceneryStatus()).toBe("synthetic-fallback");
    provider.dispose();
  });
});
