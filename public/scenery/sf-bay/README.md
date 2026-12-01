# Optional local San Francisco Bay scenery pack

This directory is intentionally committed without raster or OSM data.

To populate it, download the three source products described in [the offline scenery installation guide](../../../docs/data/scenery-installation.md), inspect their licences, and run scripts/scenery/build-sf-bay.mjs from the repository root.

Expected generated contents are manifest.json, elevation.bin, elevation.hdr, landcover.bin, landcover.hdr and features.geojson.

Until those files are installed in the application's public directory, the UI reports **Synthetic fallback · data not installed**. The fallback is not real geographic data.
