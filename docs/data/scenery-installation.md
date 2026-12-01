# Offline San Francisco Bay scenery installation

## Scope and source data

This optional regional scenery pack covers the existing San Francisco-area reference:

| Bound | Value |
| --- | ---: |
| West | -122.85° |
| East | -121.55° |
| South | 37.20° |
| North | 38.15° |
| Existing scene origin | 37.6213° N, 122.3790° W |

The importer combines:
1. USGS 3D Elevation Program (3DEP), 1/3 arc-second DEM GeoTIFF for elevation and terrain shape.
2. National Land Cover Database (NLCD) 2021, version 2.0 for land-cover classes.
3. A Geofabrik California OpenStreetMap PBF extract for roads, waterways, railways, mapped airport features and building footprints.

The project does not bundle these source datasets. Download the originals and review their metadata/licence before processing:

- [USGS 3DEP download](https://apps.nationalmap.gov/downloader/) and [3DEP programme page](https://www.usgs.gov/3d-elevation-program).
- [NLCD 2021 v2.0 source and release notes](https://www.usgs.gov/data/national-land-cover-database-nlcd-2021-products-ver-20-june-2026) or [MRLC data catalogue](https://www.mrlc.gov/data).
- [Geofabrik California OSM PBF extract](https://download.geofabrik.de/north-america/us/california.html).

The cited 3DEP DEM is public-domain US government data. NLCD 2021 v2.0 is identified by USGS as CC0 1.0 Universal. OpenStreetMap data is ODbL 1.0: retain visible “© OpenStreetMap contributors” attribution and link to [OSM copyright/licensing](https://www.openstreetmap.org/copyright); assess share-alike obligations before distributing a derivative database. See [dataset licensing](licensing.md).

## Processing requirements

- Node.js 22.12+.
- GDAL 3.6+ with the OSM vector driver.
- PROJ data files and the vertical grid required for source DEM NAVD88-to-WGS84 ellipsoidal-height conversion.
- Local USGS 3DEP 1/3 arc-second DEM GeoTIFF covering the full bounds, using NAD83 horizontal coordinates and NAVD88 vertical datum.
- Local NLCD 2021 v2.0 land-cover GeoTIFF.
- Local Geofabrik California OSM PBF.

The DEM importer assumes its source is NAD83 + NAVD88 (EPSG:4269+5703). It explicitly converts to WGS84 geographic 3D coordinates (EPSG:4979) using GDAL's vertical shift. It must fail if the coordinate operation is unavailable. Do not disable the vertical shift, falsify the source CRS or mix NAVD88 orthometric height with WGS84 ellipsoidal height.

## Build the local files

Run from repository root:

~~~bash
node scripts/scenery/build-sf-bay.mjs \
  --dem /path/to/usgs-3dep-1-3-arc-second.tif \
  --nlcd /path/to/nlcd-2021-land-cover.tif \
  --osm /path/to/california-latest.osm.pbf
~~~

Optional output override:

~~~bash
node scripts/scenery/build-sf-bay.mjs \
  --dem /path/to/dem.tif \
  --nlcd /path/to/nlcd.tif \
  --osm /path/to/california.osm.pbf \
  --output public/scenery/sf-bay
~~~

The script performs six stages:

1. Reproject and resample 3DEP to a 1-arc-second WGS84 ellipsoidal-height grid.
2. Resample NLCD to the exact same grid using nearest-neighbour interpolation.
3. Write the DEM as little-endian Int16 metres and land-cover classes as Uint8.
4. Clip OSM line and multipolygon layers to the same geographic extent and retain relevant infrastructure tags.
5. Merge selected features into GeoJSON and write a manifest including source names, licences, attribution, input filenames, source/build date, grid transform, coverage and scene-origin height.
6. Verify file byte counts and report actual storage and feature counts.

Expected output:

~~~text
public/scenery/sf-bay/
  manifest.json
  elevation.bin
  elevation.hdr
  landcover.bin
  landcover.hdr
  features.geojson
~~~

Keep the ENVI header files beside their raw grids. The app loads only files beneath this local directory. No API key, online tile server, account or credit card is involved. After assets are installed in the application's public directory, the runtime can operate offline.

## Storage estimate

The requested bounds at 1-arc-second spacing are approximately 4,680 × 3,420 pixels (about 16 million cells). Before headers and vector data, this is approximately 30.5 MiB for a 16-bit elevation grid and 15.3 MiB for an 8-bit land-cover grid (about 45.8 MiB total). Actual raster dimensions follow the resulting GDAL transform. OSM GeoJSON storage varies with the current California extract; use the importer's measured output rather than assuming a fixed size. The California PBF source is much larger than the clipped output.

## Runtime appearance and fallback

- Installed DEM samples provide actual hills, valleys, slopes and terrain elevations.
- NLCD classes supply water, developed areas, forest, shrub, grassland, pasture, crops and wetland colour classes.
- OSM vectors provide georeferenced roads, waterways, railways, runway/taxiway/apron surfaces and simplified building massing where mapped.
- Terrain tiles still flow through the existing quadtree, LOD selection, camera frustum, request scheduler, cache, cancellation and resource-disposal path. The aircraft's current geographic tile and a small ring of coarse neighbouring tiles are retained even if the camera points above the horizon; fine frustum-selected tiles replace overlapping coarse cells.
- Predictive requests are anchored at the aircraft position and follow its ground-relative ENU velocity. Higher graphics profiles permit deeper LOD, subject to the existing geometry-memory budget. Geometry payloads are checked for finite vertices/colours, valid triangle indices, usable normals and finite bounds before being admitted to the cache.
- Outside the installed DEM bounds, terrain height continues from the nearest installed edge height and adds the deterministic synthetic relief delta. This avoids restarting a separate height datum at the boundary, but the area beyond the pack remains **synthetic**, not surveyed or geographically sourced.
- A missing manifest reports **Synthetic fallback · data not installed**. Outside DEM/land-cover coverage or where source cells are NoData, the simulator uses deterministic synthetic fallback.
- OSM infrastructure is limited to the installed regional dataset.

Building footprints render as simplified box massing; road/waterway corridors are simplified geometry, not survey-grade widths. The initial airport presentation depends on OSM-mapped features and is not a complete authored airport model. This is not global terrain coverage or a flight-validated database.

## Redistribution caution

USGS 3DEP, NLCD and OpenStreetMap use different legal terms. Keep original metadata and the generated manifest, preserve attribution, and assess ODbL obligations for derived OSM databases before distributing them. The project repository deliberately does not commit source data by default.


## Stage 3.2 coverage caveat

The coarse aircraft-centred coverage ring prevents the renderer from relying exclusively on the camera frustum for nearby terrain residency, and predictive tile requests follow the simulated aircraft's ENU velocity rather than a fixed camera-direction offset. These changes improve continuity around the aircraft but do not make an absent data pack appear real. Until the 3DEP/NLCD/OSM sources are processed and installed, the displayed environment remains synthetic; the current environment has not been manually screenshot-validated at high altitude or at the dataset boundary.
