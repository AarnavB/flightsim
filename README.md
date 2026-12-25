# AeroSim 3D

A Three.js browser flight simulator with a custom six-degree-of-freedom aircraft dynamics engine.

## Physics architecture

The aircraft simulation is implemented in src/sim/FlightPhysics.ts and the focused subsystems in src/sim/physics/:

- **Rigid-body flight:** fixed-step translational and rotational dynamics, body-frame moments, explicit aircraft inertia and quaternion orientation.
- **Aerodynamics:** air-relative flow, ISA atmospheric density, lift curve, post-stall lift loss, parasite/induced/flap/gear/spoiler drag, ground effect and stability derivatives.
- **Propulsion:** engine spool, fuel use, fixed-pitch propeller advance-ratio behaviour and turbofan pressure/Mach lapse.
- **Ground handling:** three independently loaded gear stations, spring/damper suspension, wheel angular velocity, longitudinal/lateral tyre slip, friction-circle force limits, nosewheel steering, rolling resistance and braking.
- **Collision and incidents:** terrain/runway contact sampling, airframe probe volumes, airport-building impacts, touchdown sink-rate and landing-gear overload detection.

The world renderer remains in Three.js. The aircraft's motion and ground constraints are owned by the custom fixed-step solver; no Rapier body, world step or collider participates in the application physics path. The existing @types/three development type package still brings Rapier in transitively, but the simulator does not import or execute it.

## Controls

Open the controls guide from the launch screen or press H during flight. It documents elevator, aileron and rudder independently, along with engine, gear, flap, brake and camera controls.

## Development

- npm ci
- npm run dev
- npm run test:physics
- npm run build

The physics regression suite is run in GitHub Actions before the production build.

## Model limitations

This is an engineering flight model for a browser game, not a certified training device or a CFD solver. The aircraft definitions use transparent approximate aerodynamic derivatives, propulsion maps and gear parameters. They still require calibration against each aircraft's published performance data and recorded flight traces. A passing deterministic test suite verifies the tested equations and scenarios, but does not replace observing the running simulator through takeoff, climb, stall recovery, crosswind landing and crash cases.
