# AeroSim 3D

A Three.js and Rapier-based browser flight simulator.

## Physics model

The aircraft dynamics and ground handling model are documented in [docs/PHYSICS_MODEL.md](docs/PHYSICS_MODEL.md). The model includes an ISA atmosphere, air-relative aerodynamics, separate propeller and turbofan propulsion, 6-DOF stability moments, explicit aircraft inertias, and raycast landing-gear suspension/tyre forces.

## Development

- `npm ci`
- `npm run dev`
- `npm run test:physics`
- `npm run build`

Physics regressions run in GitHub Actions before the production build. The current aerodynamic derivatives, propeller map, wind field and suspension parameters are transparent calibration estimates and should be compared against aircraft-specific POH/performance data and recorded flight traces before claiming real-world fidelity.
