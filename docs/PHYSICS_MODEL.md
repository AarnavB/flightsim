# Flight dynamics and ground-contact model

## Ownership and time integration

FlightPhysics is the sole owner of aircraft position, orientation, linear velocity, body angular velocity, fuel, engine state, wheel state and incident state. The old Rapier aircraft body, Rapier world stepping and Rapier terrain/runway colliders have been removed. Three.js remains responsible for rendering only.

The simulation is advanced at a fixed 120 Hz by SimEngine. Each step evaluates the environment, air-relative velocity, propulsion, aerodynamic loads, landing-gear loads, collision probes, and rigid-body integration in a deterministic order. Translational motion is integrated from the sum of applied forces and mass. Rotational motion uses body-frame moments, principal-axis inertia and quaternion orientation.

Body axes are +X right, +Y up and +Z aft. Aircraft are aligned to local -Z forward. Positive elevator input commands nose-up pitch, positive aileron input commands right roll, and positive rudder input commands right yaw. Input axes are separate.

## Atmosphere and wind

standardAtmosphere evaluates a troposphere/lower-stratosphere ISA approximation and returns temperature, pressure, density and speed of sound. Aerodynamics and engine thrust use atmospheric density/pressure. Wind is a world-space velocity subtracted from aircraft ground velocity to obtain air-relative velocity. The weather preset selects the mean wind, while a smooth deterministic gust and altitude shear are added.

## Aerodynamics and stall

evaluateAerodynamics calculates body-frame aerodynamic force and moment. Dynamic pressure is calculated from local density and true airspeed. Lift uses the aircraft-specific lift curve, flap increment, configured critical angle and a smooth separated-flow transition. Post-stall lift decays and drag rises. Drag contains parasite, induced, flap, gear, spoiler, compressibility and post-stall terms. Ground effect reduces induced drag as the wing approaches the surface.

Pitch, roll and yaw moments use aircraft-specific stability/control derivatives, normalized angular rates, tail geometry and control-surface limits. Propeller slipstream increases the local tail flow estimate on the C172. Aileron command moment is inhibited while the aircraft remains supported by its landing gear; elevator and rudder remain independent. Control effectiveness follows dynamic pressure, so surfaces lose authority as airflow decreases.

Stall warning is predictive; the stalled state is set when the air-relative angle of attack reaches the configured critical angle while airborne. It is not triggered only by a low indicated-airspeed threshold.

## Propulsion

PropulsionSystem models finite engine spool response, fuel consumption and aircraft propulsion type. The C172 propeller thrust estimate uses a fixed-pitch coefficient/advance-ratio curve and available shaft power. The CJ4 and A320 use turbofan thrust with pressure-altitude and Mach lapse. The engine definition's maximum thrust/power bounds the result.

## Landing gear and tyres

solveLandingGear evaluates nose and main gear independently against the sampled surface. Each gear station has suspension compression and compression rate, producing spring/damper normal load. Gear retraction removes those contacts.

Tyre forces use the wheel's angular velocity, longitudinal slip and lateral slip angle. Longitudinal and lateral force demands are constrained by a friction circle scaled by the surface coefficient and normal load. Main wheels provide braking; the nose wheel steers at low speed using rudder input and progressively loses steering authority as speed rises. Rolling resistance is proportional to normal load. The tyre force is applied at the contact point to generate the corresponding aircraft moment, and wheel angular velocity is passed to the aircraft renderer.

Surface sampling distinguishes procedural terrain, runway, taxiway and apron, with material-specific friction and a finite-difference surface normal. The simulation uses the same terrain height function as the rendered world.

## Collision and incident handling

detectAirframeCollision tests nose, tail, belly, wing, wingtip and engine probe volumes against terrain and airport structures. Building tests use the airport building's oriented bounding box, expanded by the probe radius. A detected penetration returns a contact normal and penetration depth. The solver separates the airframe from the surface and removes/reflexes the normal component of inward velocity before setting the incident state.

Hard touchdown is evaluated from the vertical sink rate at the transition from airborne to gear contact. A landing-gear overload threshold is also checked. The HUD reports the incident reason and impact speed when available.

## Telemetry and validation

Physics telemetry includes IAS/TAS, ground speed, altitude/AGL, vertical speed, along-track acceleration, wind, attitude, angle of attack, slip, G load, stall state, gear contacts, wheel angular velocities, touchdown sink rate and crash information.

npm run test:physics exercises the atmosphere, lift/post-stall curve, dynamic-pressure scaling, independent control moments, on-ground aileron lock, propeller/turbofan response, static support for all three aircraft, wheel response, takeoff roll, stall state, gear retraction, terrain/building collision and hard-landing detection.

## Calibration limits

The model is intentionally explicit and testable, but its coefficients are estimates rather than verified flight-test fits. In particular, aerodynamic stability derivatives, propulsion maps, tyre cornering stiffness, brake bias, suspension geometry/damping and aircraft inertia approximations should be calibrated separately for the C172, CJ4 and A320. This implementation is not a certified flight model, does not simulate structural flex or detailed engine thermodynamics, and does not claim CFD fidelity. Deterministic regression tests do not establish that the complete browser experience feels correct; the aircraft must still be flown in the actual renderer and tuned against reference data.
