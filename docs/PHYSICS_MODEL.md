# Flight dynamics model

## Purpose and scope

This document describes the simulator's engineering-oriented flight model. It is a deterministic, real-time 6-degree-of-freedom approximation, not a CFD solver and not a certified aircraft performance model. It is designed to produce coherent force and moment behaviour at the simulator's 120 Hz physics rate and to provide explicit places to calibrate each aircraft.

## Environment and wind

The atmosphere uses an International Standard Atmosphere approximation through the troposphere and lower stratosphere. Temperature, pressure, density and speed of sound are calculated from altitude. Aerodynamic forces use air-relative velocity, not ground velocity:

- Dynamic pressure: (q = \frac{1}{2}\rho V_{air}^{2})
- IAS is derived from TAS and the density ratio.
- Wind presets are resolved relative to the selected runway heading. A height-dependent shear term and smooth low-amplitude gust components alter the local wind vector.

The wind model is an idealized local field. It does not solve atmospheric boundary layers, terrain-induced flow, wake vortices, microbursts or weather fronts.

## Aerodynamics

The aerodynamic force calculation is based on the standard lift and drag relationships:

- Lift: (L = q S C_L)
- Drag: (D = q S C_D)

(C_L) changes with angle of attack and flap deployment. The lift curve ramps to the aircraft's configured maximum lift coefficient around its configured critical angle, then transitions into a lower separated-flow coefficient instead of abruptly clipping. This produces a bounded stall/post-stall response.

The drag polar includes:

- Profile drag from the aircraft's baseline (C_{D0}).
- Induced drag (C_{D_i} = \frac{C_L^2}{\pi e AR}), where aspect ratio is (AR=b^2/S).
- Additional profile drag for flaps, landing gear and spoilers.
- A simple compressibility/wave-drag rise at high Mach.
- Additional drag through the post-stall transition.

Ground effect reduces induced drag as height above the surface decreases. It is not represented as an unconditional multiplier on lift.

The lift vector is perpendicular to the relative airflow and is oriented to the aircraft's local wing-up direction. Drag opposes the relative airflow vector. This prevents wind from being silently treated as groundspeed.

## Propulsion and takeoff acceleration

The aircraft now has separate propulsion models:

- The C172 uses a fixed-pitch propeller approximation. A thrust-coefficient/advance-ratio curve reduces thrust as the aircraft accelerates through the propeller's operating envelope. Available shaft power also lapses with density for a normally aspirated piston engine, and propwash increases local tail dynamic pressure.
- The CJ4 and A320 use turbofan net thrust with pressure-altitude and Mach lapse.

Both models include first-order engine spool-up and spool-down. The engine does not add a hand-authored velocity increment. Rapier integrates the resultant forces, so acceleration emerges from thrust minus aerodynamic drag, rolling resistance, braking and gravity. As airspeed rises, propeller thrust generally falls while drag grows with dynamic pressure; therefore the speed-time curve is nonlinear.

## Stability, controls and inertia

The aircraft uses explicit principal moments of inertia estimated from its mass, length and wingspan instead of relying on the small fuselage collision shell to define rotational inertia.

Aerodynamic pitch, roll and yaw moments use separate stability and control derivatives, dimensionalized by wing/tail dynamic pressure, reference area, span/chord and tail arm. Aerodynamic control authority therefore grows with dynamic pressure rather than using a speed-independent torque command.

The control axes are independent:

- Elevator: pitch.
- Ailerons: roll.
- Rudder: yaw.

Aileron command moment is suppressed while landing-gear contact is supporting the aircraft. Rudder remains available for aerodynamic yaw and nose-wheel steering, with nose-wheel steering authority fading as groundspeed increases.

## Landing gear and ground handling

The previous fixed ball colliders attached to the fuselage were not rotating wheels and could create a locked-contact approximation. They have been replaced by three raycast gear stations: one nose gear and two main gears.

For each contact, the solver:

1. Casts from the gear mount toward the ground.
2. Computes suspension compression and compression rate.
3. Applies a spring/damper normal force at the contact point.
4. Computes longitudinal and lateral contact velocity.
5. Applies tyre forces limited by a friction circle using the configured tyre coefficient.
6. Applies rolling resistance and service/parking brake force within the remaining friction budget.

Applying the forces at the wheel contact points produces the corresponding body moments. The nose gear is steered by rudder input. These are suspension and tyre-force proxies, not individual wheel rigid bodies with detailed carcass deformation or a full Pacejka tyre model.

## Regression checks

The CI physics regression suite checks:

- ISA sea-level and altitude density behaviour.
- Lift-curve rise, configured (C_{Lmax}), and post-stall reduction.
- Drag increase with lift/flap deployment and ground-effect induced-drag reduction.
- Fixed-pitch propeller thrust reduction with advance ratio and throttle.
- Turbofan altitude thrust lapse.
- Nonlinear net acceleration trend from propeller thrust, drag and rolling resistance.
- Ground aileron suppression and independent rudder moment.
- Positive principal inertias.

The production build also type-checks the full integration with Rapier, Three.js and React.

## Calibration limits and next validation

The aircraft-specific stability derivatives, control effectiveness, propeller map, installed turbofan lapse, CG placement and inertia factors are engineering estimates, not manufacturer-provided aerodynamic derivative tables. The current ground model also omits detailed wheel angular inertia, anti-skid logic, full tyre relaxation length, runway friction contamination and touchdown gear-link geometry. The wind field is not CFD.

Before describing this as flight-test validated, calibrate each aircraft against its published operating handbook/performance data and compare recorded simulator traces for static thrust, takeoff distance, rotation speed, climb rate, stall speed, trim, phugoid/short-period damping, dutch roll, crosswind takeoff and landing. This PR adds an internally consistent physics foundation and regression guards; it does not claim exact real-world fidelity without that calibration.
