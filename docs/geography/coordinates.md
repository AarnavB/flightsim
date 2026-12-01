# Geographic coordinate model

## Source coordinates

The source-data contract uses WGS84 geodetic coordinates:

- Latitude in degrees, limited to [-90, 90].
- Longitude in degrees, normalised to [-180, 180).
- Ellipsoidal height in metres.

The geography package implements WGS84 geodetic-to-ECEF and ECEF-to-geodetic conversion using the ellipsoid's semi-major axis, flattening and eccentricity.

## Local render coordinates

A `LocalTangentFrame` is created from an explicit scene origin. The current procedural region uses a datum near San Francisco International Airport (37.6213°, -122.3790°). This is only the procedural test-scene origin, not a navigation fix.

The local axes follow Three.js convention:

- X = east
- Y = up
- Z = south (negative north)

The frame provides forward and inverse transformations. The origin and WGS84 source coordinates remain independent of local render coordinates. A future global scenery implementation will need origin rebasing or multiple local frames to preserve floating-point precision over long distances.

## Tile addressing

Tile IDs use `level/x/y`. Level zero spans the globe. X increases west-to-east and wraps modulo the number of columns at the antimeridian. Y increases south-to-north and is clamped to the valid polar row. Each parent can materialise exactly four children on demand.

The tree is sparse: only metadata traversed by the current selector or prefetch predictor is created. No array of all possible global tiles is allocated.

## Accuracy limits

The local tangent plane is intended for rendering around the current regional prototype. It is not a high-precision global map projection and must not be used as aircraft navigation, collision or flight-planning truth. Geodesic distance, terrain elevation accuracy and coordinate datum transformations for imported datasets need dedicated validation when real data sources are introduced.


## Stage 3 aircraft-body and simulation coordinates

The Stage 3 rigid-body core uses a conventional local NED (north, east, down) navigation frame and an aircraft body FRD frame:

- Body X = forward, body Y = right, body Z = down.
- The body-to-NED attitude is integrated as a normalised quaternion.
- Position and velocity are transformed into the existing Three.js render frame as X = east, Y = up, Z = south.
- The conversion from NED to render coordinates is `render = (east, up, south) = (ned.y, -ned.z, -ned.x)`.

Aerodynamic forces and angular moments are evaluated in body coordinates. Gravity is transformed from NED into body coordinates before the translational equations are integrated. Wind is configured as local east and north components and transformed through the same frame contract.

The simulation position remains local to the current synthetic scene origin. This milestone does not claim global geodesic navigation, Earth-rotation modelling, certified instrument values or high-precision terrain-relative altitude. Do not reinterpret the local simulation coordinates as a real navigation solution.


## Stage 3.1 elevation datum and local scenery origin

The installed San Francisco Bay DEM is transformed from the source DEM's NAD83 + NAVD88 coordinate reference to WGS84 latitude/longitude with ellipsoidal height using GDAL/PROJ's vertical shift. The manifest records the ellipsoidal height sampled at the unchanged local reference origin (37.6213° N, 122.3790° W). The terrain importer subtracts that origin height from each elevation sample, keeping the existing local ENU origin and aircraft runway reference unchanged. Sea level is also recorded relative to that same origin so no-data water cells can be placed consistently.

Never mix untransformed orthometric NAVD88 values with ellipsoidal WGS84 heights in the ENU transform. If the vertical grid or coordinate operation is unavailable, the dataset builder must fail; it must not silently relabel the raster or skip the vertical correction.

## Stage 3.1 aircraft presentation axes

The simulation uses body FRD axes (forward, right, down) and local NED navigation axes. The rendering frame is local ENU with Three.js coordinates (east, up, south). The aircraft model's forward direction is local render -Z, its right wing is +X, and its up direction is +Y.

Input semantics are expressed in aircraft attitude terms, not mesh Euler signs:
- Positive pitch: nose up.
- Negative pitch: nose down.
- Positive roll: right wing down.
- Negative roll: left wing down.
- Positive yaw: nose right.

The renderer applies the fixed FRD-to-ENU model sign conversion in one presentation path. Camera mouse-look is independent and is not part of the flight-control convention.


## Stage 3.2 runway contact and presentation

The runway's support reaction is evaluated in local NED coordinates. NED Z is positive down; while the aircraft is supported and is not already moving upward, downward acceleration is cancelled by the contact constraint. A residual downward NED velocity is removed at the contact plane. The constrained NED acceleration/velocity is transformed back into body FRD before body-frame integration continues. This avoids incorrectly setting body-FRD Z velocity to zero when pitch or bank has rotated the body axes away from world vertical.

The renderer consumes the normalized body-FRD-to-NED quaternion from the worker snapshot. One basis conversion maps it to the aircraft mesh's local axes and render ENU. Aircraft, camera follow and control-surface pose sample the same delayed snapshot buffer; Euler attitude fields remain telemetry rather than the renderer's orientation source.
