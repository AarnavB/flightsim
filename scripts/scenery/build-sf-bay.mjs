#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { mkdtemp, mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, resolve } from "node:path";

const REGION = { west: -122.85, south: 37.20, east: -121.55, north: 38.15 };
const CELL = 1 / 3600;
const DEFAULT_OUT = "public/scenery/sf-bay";
const args = new Map();
for (let i = 2; i < process.argv.length; i += 1) {
  const key = process.argv[i];
  if (key.startsWith("--") && process.argv[i + 1] && !process.argv[i + 1].startsWith("--")) {
    args.set(key, process.argv[++i]);
  }
}

const dem = args.get("--dem");
const nlcd = args.get("--nlcd");
const osm = args.get("--osm");
const outDir = resolve(args.get("--output") ?? DEFAULT_OUT);
if (!dem || !nlcd || !osm) {
  console.error([
    "Usage:",
    "  node scripts/scenery/build-sf-bay.mjs --dem <USGS-3DEP-GeoTIFF> --nlcd <NLCD-2021-GeoTIFF> --osm <Geofabrik-California.osm.pbf>",
    "",
    "Optional: --output public/scenery/sf-bay",
    "Inputs must be downloaded from their official sources; this script does not scrape tile servers."
  ].join("\n"));
  process.exit(2);
}

function run(command, commandArgs, options = {}) {
  const result = spawnSync(command, commandArgs, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, ...options });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(command + " failed (" + result.status + "):\n" + (result.stderr || result.stdout));
  }
  return result.stdout.trim();
}

function commandExists(command) {
  const result = spawnSync(command, ["--version"], { encoding: "utf8" });
  return !result.error && result.status === 0;
}

for (const tool of ["gdalwarp", "gdal_translate", "gdalinfo", "ogr2ogr"]) {
  if (!commandExists(tool)) throw new Error("Required command not found: " + tool + ". Install GDAL 3.6+ with the OSM driver and PROJ data grids.");
}

const [demStat, nlcdStat, osmStat] = await Promise.all([stat(dem), stat(nlcd), stat(osm)]);
if (!demStat.isFile() || !nlcdStat.isFile() || !osmStat.isFile()) {
  throw new Error("All three source arguments must point to regular files.");
}
await mkdir(outDir, { recursive: true });
const workDir = await mkdtemp(resolve(tmpdir(), "flightsim-scenery-"));
const temp = (name) => resolve(workDir, name);
const fmt = value => Number(value.toFixed(10));

try {
  console.log("1/6 · Warp USGS 3DEP from NAD83 + NAVD88 to WGS84 ellipsoidal height.");
  console.log("If this step fails, install the applicable PROJ vertical grid; do not skip the vertical transformation.");
  const elevationTif = temp("elevation-wgs84-ellipsoid.tif");
  run("gdalwarp", [
    "-overwrite", "-q",
    "-s_srs", "EPSG:4269+5703",
    "-t_srs", "EPSG:4979",
    "-vshift",
    "-r", "bilinear",
    "-te", String(REGION.west), String(REGION.south), String(REGION.east), String(REGION.north),
    "-tr", String(CELL), String(CELL),
    "-tap",
    "-dstnodata", "-32768",
    "-ot", "Int16",
    dem, elevationTif
  ]);

  const elevationInfo = JSON.parse(run("gdalinfo", ["-json", elevationTif]));
  const width = elevationInfo.size?.[0], height = elevationInfo.size?.[1];
  const geoTransform = elevationInfo.geoTransform;
  if (!Number.isInteger(width) || !Number.isInteger(height) || !geoTransform || width < 2 || height < 2) {
    throw new Error("GDAL returned invalid elevation raster dimensions/geotransform.");
  }

  console.log("2/6 · Resample NLCD 2021 classes to the identical regional grid.");
  const nlcdTif = temp("nlcd-grid.tif");
  const west = geoTransform[0];
  const north = geoTransform[3];
  const east = west + geoTransform[1] * width;
  const south = north + geoTransform[5] * height;
  run("gdalwarp", [
    "-overwrite", "-q",
    "-t_srs", "EPSG:4979",
    "-r", "near",
    "-te", String(west), String(south), String(east), String(north),
    "-ts", String(width), String(height),
    "-dstnodata", "0",
    "-ot", "Byte",
    nlcd, nlcdTif
  ]);

  console.log("3/6 · Export compact, little-endian local binary grids.");
  const elevationBin = resolve(outDir, "elevation.bin");
  const landCoverBin = resolve(outDir, "landcover.bin");
  run("gdal_translate", ["-q", "-of", "ENVI", "-ot", "Int16", "-co", "BYTE_ORDER=I", elevationTif, elevationBin]);
  run("gdal_translate", ["-q", "-of", "ENVI", "-ot", "Byte", "-co", "BYTE_ORDER=I", nlcdTif, landCoverBin]);

  const elevationBuffer = await readFile(elevationBin);
  if (elevationBuffer.byteLength !== width * height * 2) {
    throw new Error("Unexpected elevation binary byte count. Check GDAL ENVI output.");
  }
  const pixelX = (-122.379 - (geoTransform[0] + geoTransform[1] * 0.5)) / geoTransform[1];
  const pixelY = (37.6213 - (geoTransform[3] + geoTransform[5] * 0.5)) / geoTransform[5];
  const originColumn = Math.max(0, Math.min(width - 1, Math.round(pixelX)));
  const originRow = Math.max(0, Math.min(height - 1, Math.round(pixelY)));
  const originElevationMeters = elevationBuffer.readInt16LE((originRow * width + originColumn) * 2);
  if (originElevationMeters === -32768) {
    throw new Error("The DEM has no SFO origin sample; choose a source raster covering latitude 37.6213, longitude -122.3790.");
  }

  console.log("4/6 · Extract only geographically relevant OSM road, water, rail, airport and building features.");
  const linesJson = temp("osm-lines.geojson");
  const polygonsJson = temp("osm-polygons.geojson");
  const spatial = ["-spat", String(west), String(south), String(east), String(north), "-t_srs", "EPSG:4326"];
  run("ogr2ogr", [
    "-f", "GeoJSON", linesJson, osm, "lines",
    ...spatial,
    "-where", "highway IS NOT NULL OR waterway IS NOT NULL OR railway IS NOT NULL OR aeroway IS NOT NULL"
  ]);
  run("ogr2ogr", [
    "-f", "GeoJSON", polygonsJson, osm, "multipolygons",
    ...spatial,
    "-where", "building IS NOT NULL OR natural = 'water' OR water IS NOT NULL OR aeroway IN ('runway','taxiway','apron','terminal','aerodrome')"
  ]);

  console.log("5/6 · Merge OSM vector extracts and emit provenance manifest.");
  const [lines, polygons] = await Promise.all([
    readFile(linesJson, "utf8").then(JSON.parse),
    readFile(polygonsJson, "utf8").then(JSON.parse)
  ]);
  const features = [...(lines.features ?? []), ...(polygons.features ?? [])];
  const featureFile = resolve(outDir, "features.geojson");
  await writeFile(featureFile, JSON.stringify({ type: "FeatureCollection", features }));

  const manifest = {
    schemaVersion: 1,
    id: "sf-bay",
    description: "Offline San Francisco Bay region: USGS 3DEP elevation, NLCD land cover and OpenStreetMap vector infrastructure.",
    bounds: {
      west: fmt(west), south: fmt(south),
      east: fmt(east), north: fmt(north)
    },
    width, height,
    geoTransform: geoTransform.map(fmt),
    originElevationMeters,
    seaLevelRelativeMeters: -originElevationMeters,
    elevationNoData: -32768,
    elevationUnits: "metres",
    elevationFile: "elevation.bin",
    landCoverFile: "landcover.bin",
    featuresFile: "features.geojson",
    createdAt: new Date().toISOString(),
    sourceInputs: {
      demFile: basename(dem),
      landCoverFile: basename(nlcd),
      osmFile: basename(osm)
    },
    sources: [
      {
        name: "USGS 3D Elevation Program (3DEP), 1/3 arc-second DEM",
        version: "Source release recorded in the input GeoTIFF metadata",
        license: "Public domain (United States federal government work)",
        attribution: "USGS 3D Elevation Program",
        url: "https://www.usgs.gov/3d-elevation-program"
      },
      {
        name: "National Land Cover Database (NLCD) 2021",
        version: "Version 2.0",
        license: "CC0 1.0 Universal",
        attribution: "Multi-Resolution Land Characteristics (MRLC) Consortium / USGS",
        url: "https://www.mrlc.gov/data"
      },
      {
        name: "OpenStreetMap contributors, Geofabrik California extract",
        version: "Extract retrieved on " + new Date().toISOString().slice(0, 10),
        license: "Open Database License (ODbL) 1.0",
        attribution: "© OpenStreetMap contributors",
        url: "https://download.geofabrik.de/north-america/us/california.html"
      }
    ]
  };
  await writeFile(resolve(outDir, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");

  console.log("6/6 · Verify the installed payload.");
  const [landCoverStats, featureStats] = await Promise.all([
    stat(landCoverBin), stat(featureFile)
  ]);
  const rasterBytes = elevationBuffer.byteLength + landCoverStats.size;
  console.log(JSON.stringify({
    output: outDir,
    region: manifest.bounds,
    grid: width + " × " + height,
    rasterStorageMiB: Number((rasterBytes / 1024 / 1024).toFixed(2)),
    featureCount: features.length,
    featureStorageMiB: Number((featureStats.size / 1024 / 1024).toFixed(2)),
    originElevationMeters: originElevationMeters,
    totalStorageMiB: Number(((rasterBytes + featureStats.size) / 1024 / 1024).toFixed(2)),
    offlineReady: true
  }, null, 2));
  console.log("\nInstall complete. Keep the generated assets under public/scenery/sf-bay when building the web app.");
} finally {
  await rm(workDir, { recursive: true, force: true });
}
