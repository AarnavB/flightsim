# Stage 3 — Flight simulation and aircraft systems

## Scope and safety boundary

Stage 3 changes the Stage 2 arcade movement implementation into a modular educational simulation prototype. It is **not** certified, manufacturer-calibrated, flight-validated or suitable for real-world aircraft operation or training. The C172P system interactions are abstract software states; this document intentionally does not provide aircraft operating procedures or checklist sequences.

## Runtime architecture

- `aircraft-config.ts` provides aircraft-specific configuration. The C172P profile defines one piston engine, a fixed-pitch propeller and no APU. The fictional demonstration profile exercises an optional APU and a multi-engine count without claiming to model a real aircraft.
- `aircraft-systems.ts` owns electrical, fuel, ignition, engine, avionics and optional APU state. The simulation and guide read snapshots from this manager rather than deriving system state from UI switches.
- `startup-state-machine.ts` evaluates readiness from the systems snapshot. The guide is display/control UI only; completion is never user-editable.
- `flight-simulation.ts` performs fixed-step rigid-body and aerodynamic approximations independently of React and rendering. `environmental-system.ts` owns the local pressure/temperature/wind/visibility settings and density estimate; `propulsion-system.ts` owns the fixed-pitch thrust approximation.
- `arcade-flight.worker.ts` is retained as the worker entry path to preserve integration points, but now runs the Stage 3 simulation. Physics uses a 120 Hz accumulator, a 120 ms incoming-frame clamp, a 12-step catch-up ceiling, dropped-step accounting, and approximately 12 Hz snapshot publication.
- React consumes snapshots and publishes them to the instrument HUD and the existing aircraft renderer. Camera mode transitions do not write to the physics state.
- The existing WorldStreamer remains the owner of quadtree traversal, camera-frustum/LOD selection, request scheduling, cancellation, cache, memory budgets and disposal. Its aircraft position anchor remains local ENU (Three.js X east, Y up, Z south).

## Rigid-body and aerodynamic model

The state includes local position, body-frame velocity, body angular velocity and a normalised body-to-NED quaternion. Translational acceleration includes aerodynamic forces, propulsion, gravity and rotating-body coupling. Angular acceleration uses diagonal inertia and applied aerodynamic/control moments.

The aerodynamic approximation models dynamic pressure, lift coefficient response, parasite and induced drag, side force, angle of attack, sideslip, control authority and a simple stall-region transition. Density is derived from configurable pressure and temperature. Wind is configurable as east/north local components.

### Stage 3.2 articulated control surfaces

Aircraft profiles define maximum deflection and rate for the elevator, ailerons, rudder and flaps, plus flap detents and flap lift/drag increments. The C172P has independently represented left/right ailerons, split left/right elevators, an independently pivoted rudder and two inboard flap panels. The visual mesh reads only the authoritative worker snapshot: hinge deflections are rate-limited in `FlightSimulation`, timestamp-interpolated with the same render timeline as the aircraft pose, and applied to pivot groups around trailing-edge hinge lines. This is not a second animation clock.

Pilot inputs are not copied directly into the mesh. Elevator, aileron and rudder deflections are represented in radians and used by the aerodynamic moment calculation. Ailerons move in opposite directions. Flaps move between aircraft-profile detents and contribute configured lift and drag increments, with a small pitch-moment adjustment. The UI offers flap detents, keyboard `[ / ]`, and standard gamepad bumpers. These parameters are educational tuning assumptions, not measured C172P control derivatives.

The aircraft model frame is right/up/back on +X/+Y/+Z with its nose toward -Z. A fixed basis conversion maps the simulation's body-FRD-to-NED quaternion into model-local-to-render-ENU space. The camera and exterior mesh use this same interpolated quaternion; they no longer reconstruct separate orientations from Euler attitude values.

### Explicit approximations and limitations

- The current coefficients, mass/inertia and control derivatives are engineering placeholders, not verified or manufacturer-published coefficients.
- The `EnvironmentalSystem` uses a simple pressure/temperature density relation, not a complete ISA implementation. Temperature, pressure, wind and visibility are locally configurable in the simulation API; this milestone does not ship a weather editor or online weather provider.
- The `PropulsionSystem` is a compact normalized piston-engine/fixed-pitch-propeller approximation. It does not reproduce engine maps, mixture, carburettor physics, propeller blade-element aerodynamics, magneto timing or validated thermal limits.
- Ground contact is a local height clamp with simplified velocity damping, not a full landing-gear, tyre, runway-friction or terrain-collision model.
- Instruments are derived from simulation snapshots but indicated airspeed, altitude, vertical speed and other readouts remain approximate. No vacuum gyro, pitot-static failure, magnetic variation, barometric setting or certified instrument-error model is implemented.
- The aircraft mesh and cockpit interior are not a detailed or scale-accurate C172P. The procedural exterior has articulated trailing-edge surfaces, but it is not a manufacturer-accurate exterior or measured hinge/geometry model.
- The optional APU profile is a fictional architecture test. It is not a real aircraft system model. Hydraulics, pneumatics, detailed turbine dynamics, electrical load shedding and independent engine-specific controls are future work.

## Aircraft systems

The C172P profile has one engine system instance and no APU. Electrical state distinguishes battery charge, master state, alternator availability, bus voltage, estimated load and starter availability. Fuel quantity/flow is updated by the fuel subsystem and is consumed only while an engine is running. Ignition, engine RPM/state, propeller RPM, oil-temperature/pressure indications and avionics power are represented in the systems snapshot.

For future profiles, engine instances are allocated from the configured engine count and the APU subsystem is instantiated only when `hasApu` and an APU configuration are both present. This is an extension point; it does not imply that the current UI supports all multi-engine or APU operations. A C172P profile never receives an APU.

## Startup guide

The guide is a toggleable React overlay with a readiness phase, progress meter, state rows, blocked-transition explanations, expandable system notes, beginner explanations, guide-view reset and full simulation restart. Its status is computed from electrical, fuel, ignition, engine and avionics state. A start request is rejected with a reason if the required abstract dependencies are unavailable. The reset-guide-view action only resets presentation preferences; it does not fake a system state transition.

The guide uses broad educational states such as cold-and-dark, electrical initialisation, engine-start simulation, avionics readiness and systems ready. These are application states, not a checklist or an aircraft procedure.

## Instruments, controls and cameras

The HUD reads airspeed, local altitude, vertical speed, heading, attitude, engine RPM, fuel quantity, bus voltage and system warnings from one timestamped worker snapshot. Keyboard and gamepad input continue to use the central Stage 2 input polling path and send normalised controls to the worker. Keyboard focus, key-release and focus-loss handling remain in the existing application.

Cockpit/chase/orbit/free camera modes remain in the existing camera rig. Camera changes are presentation-only. A detailed interactive cockpit panel, clickable individual cockpit switches and accurate C172P interior geometry remain incomplete.

## Coordinate contract

Simulation body axes are X forward, Y right, Z down (FRD). Attitude is a quaternion mapping body coordinates to local NED (north, east, down). Conversion to the existing Three.js render frame is east/up/south: `(x, y, z) = (ned.east, -ned.down, -ned.north)`. The existing WGS84/local tangent frame and Stage 1 world-streaming origin are preserved. This local simulation position is not a navigation solution.

See [coordinate documentation](../geography/coordinates.md).

## JSBSim investigation and decision

JSBSim is not treated as abandoned. The [official upstream repository](https://github.com/JSBSim-Team/jsbsim) describes a C++17, CMake-based, LGPL-2.1 flight-dynamics library. The upstream [v1.3.3 release](https://github.com/JSBSim-Team/jsbsim/releases/tag/v1.3.3) is published in October 2026, and its release notes include an Emscripten portability fix. Upstream therefore has an active development/release stream and browser/WASM feasibility is credible.

A community project, [0x62/jsbsim-wasm](https://github.com/0x62/jsbsim-wasm), provides Emscripten build scripts and a TypeScript SDK, but its README labels the toolkit early development and describes an additional CMake/Emscripten toolchain and compatibility patch. It is not an upstream-maintained official binding. Its existence demonstrates a path, not production readiness.

**Stage 3 decision: investigate further, do not integrate yet.** No new dependency or generated binary is added. Before adoption, Stage 4 should pin upstream commit/tag and the Emscripten compiler image, produce a reproducible local build, test deterministic worker performance and memory, verify the JS/TS boundary and browser lifecycle, and audit every aircraft XML/configuration file and its licence header/source. The C172P coefficients in this Stage 3 internal model are not a reason to bypass those checks.

## Dependencies, cost and deployment

No npm package was added and no package manifest change was required. No external APIs, API keys, subscriptions, proprietary aircraft assets, paid scenery or online runtime service is required. Local development remains Node.js 22.12+ with the repository's existing scripts. The Vercel configuration remains static Vite: install `npm install --no-audit --no-fund`, build `npm run build`, output `dist`. Vercel preview availability and plan limits must be verified per deployment; local operation does not depend on Vercel.

## Validation matrix

The new unit tests cover C172P configuration validation, optional APU profile, dependency-gated engine start, engine state transitions, fuel/ignition interruption, electrical-to-avionics propagation, fuel consistency, control-moment response, atmosphere sensitivity, pause and reset. Browser tests exercise guide visibility, system-start interaction, aircraft controls, instruments, spawn and pause.

These checks validate software state consistency and basic behaviour only. They do not validate real aircraft handling, performance, flight-model fidelity, cockpit procedure accuracy, hardware-controller calibration or sustained runtime performance. CI and production build status must be read from the Stage 3 commit's GitHub Actions run before claiming success. No FPS or performance-improvement figure is asserted.

## Stage 4 priorities

1. Repair any CI/type/browser findings from this PR and run longer deterministic property tests.
2. Establish validated references and independently reviewable aerodynamic/engine parameter sources.
3. Build a detailed, licensed C172P exterior and functional cockpit instrument panel.
4. Add testable instrument-system and failure models, improved gear/ground contact and atmosphere.
5. Create a reproducible JSBSim/WASM proof-of-concept behind a selectable adapter only after licensing and performance gates pass.
6. Profile rendering, physics-worker timing, message queue pressure, memory and world streaming during long sessions.


## Stage 3.1 implementation note — geographic data, presentation timing and control signs

The Stage 3.1 code adds an optional local San Francisco Bay scenery pack. The importer supports USGS 3DEP elevation, NLCD 2021 land-cover classes and clipped OpenStreetMap vector infrastructure; see [the installation guide](../data/scenery-installation.md) and [licensing notes](../data/licensing.md). No raster or OSM source data is bundled in this repository. Until the user installs the local assets, the UI explicitly reports synthetic fallback; areas outside installed data coverage and source NoData cells also remain synthetic. The vector overlay supports roads, waterways, railways, runway/taxiway/apron surfaces and simplified building massing where mapped.

The existing WGS84 scene origin, ENU render frame, geographic quadtree, frustum/LOD selection, prefetch scheduler, cancellation, cache, residency budget and disposal path remain in use. Elevation processing explicitly transforms the source DEM from NAVD88 to WGS84 ellipsoidal height before subtraction of the height at the unchanged scene origin.

The browser now buffers monotonically sequenced worker snapshots, rejects duplicate/older messages, and samples a 100 ms delayed presentation time every rendered frame. Position is linearly interpolated and attitude is interpolated using quaternion SLERP. The same sampled state drives aircraft pose, camera follow and scenery-streaming anchor; worker and browser timestamps use the common performance.timeOrigin + performance.now() timebase. Reset/spawn acknowledgements clear pre-transition history. The 120 Hz fixed-step worker remains authoritative; interpolation changes only presentation. HUD React state is capped at 20 Hz.

Input values use aircraft attitude semantics centrally: positive pitch is nose-up, positive roll lowers the right wing, and positive yaw turns right. Keyboard arrows and standard gamepad axes are normalized to those same semantics. The aircraft renderer applies the documented FRD-to-ENU mesh sign conversion; camera mouse-look remains independent.

Tests cover deterministic fallback, installed local DEM/land-cover sampling, position and quaternion interpolation, reset and ordering, keyboard/gamepad deadzones and focus reset, plus direction of flight-model attitude response. Playwright scenarios sample the actual rendered interpolation pose and check directional inputs. These are software regression tests only, not aircraft certification or flight validation. On commit `58dbec68a81519c00f5c4080824d47e27e316463`, GitHub Actions passed source hygiene, TypeScript, 11 unit/integration test files (54 tests), all 9 Playwright browser tests, and the Vite production build. The optional regional scenery-data builder has not been run because its USGS DEM, NLCD and OSM input files were not supplied; no populated geographic pack or measured performance result is claimed.


## Stage 3.2 implementation and validation notes

The Stage 3.2 branch adds profile-configured surface deflection state and flap detents, timestamped visual surface pose, body-to-render quaternion mapping, runway-normal contact handling and force diagnostics. The runway contact constraint is expressed in local NED because local down is the runway-normal axis; FRD body-Z is not world vertical during pitch/bank manoeuvres. Altitude remains the render-frame ENU Y position in metres, and HUD altitude is converted from that same position to feet.

The approximate thrust model's prior 2,100 N output cap has been raised to 2,600 N following the runway acceleration investigation. This is a software tuning cap, not a validated propeller thrust curve. The new runway take-off, airborne climb, control-surface, attitude-mapping and numerical-stability tests are regression targets; CI results must be checked against the exact Stage 3.2 commit before reporting them as passed.

The geographic streamer keeps an aircraft-centred coarse coverage ring resident in addition to camera-frustum detail selection, predicts future coverage from ground-relative ENU velocity, permits higher configured maximum LODs, validates terrain indices/attributes/normals/bounds, and extends DEM-edge terrain heights from the nearest installed boundary sample plus deterministic synthetic relief. This is a graceful synthetic extension, not real source-data coverage. **No 3DEP, NLCD or OSM regional dataset is installed or claimed by this change.** The local install script still requires source downloads and GDAL/PROJ vertical-grid prerequisites described in [offline scenery installation](../data/scenery-installation.md).

The browser/unit tests are automated regression checks, not flight validation. No FPS benchmark, manual extreme-attitude screenshot or survey-grade geographic accuracy result is claimed by this implementation note.
