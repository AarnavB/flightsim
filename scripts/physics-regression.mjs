import assert from 'node:assert/strict';
import * as THREE from 'three';
import { AIRCRAFT_SPECS } from '../src/data/aircraft.ts';
import { AIRPORTS, headingToUnitVec } from '../src/data/airports.ts';
import { FlightPhysics } from '../src/sim/FlightPhysics.ts';
import { evaluateAerodynamics, liftCoefficient } from '../src/sim/physics/aerodynamics.ts';
import { detectAirframeCollision, getGroundSurface } from '../src/sim/physics/collision.ts';
import { standardAtmosphere, windAt } from '../src/sim/physics/environment.ts';
import { createWheelStates, solveLandingGear } from '../src/sim/physics/landingGear.ts';
import { PropulsionSystem } from '../src/sim/physics/propulsion.ts';

const DT = 1 / 120;
const C172 = AIRCRAFT_SPECS.cessna172;
const CJ4 = AIRCRAFT_SPECS.aerojet_cj4;
const A320 = AIRCRAFT_SPECS.skybus_a320;
const KSFO = AIRPORTS.find((airport) => airport.icao === 'KSFO');
assert.ok(KSFO, 'KSFO test airport must exist');

const neutral = {
  elevator: 0, aileron: 0, rudder: 0, throttle: 0, flapsIndex: 0,
  gearDown: true, brakes: false, parkingBrake: true, spoilers: false,
  batteryOn: false, engineOn: false,
};

function runwaySpawn(spec) {
  const runway = KSFO.runways[0];
  const end = runway.ends[0];
  const direction = headingToUnitVec(end.headingDeg);
  return {
    runway,
    headingDeg: end.headingDeg,
    position: new THREE.Vector3(
      end.threshold.x + direction.x * 65,
      KSFO.elevation + spec.gearHeight + 0.1,
      end.threshold.z + direction.z * 65
    ),
  };
}

function runEngine(spec, throttle, speed, pressureRatio, density) {
  const engine = new PropulsionSystem(spec);
  const inputs = {
    ...neutral, batteryOn: true, engineOn: true,
    throttle, parkingBrake: false,
  };
  let result;
  for (let i = 0; i < 600; i++) {
    result = engine.step(DT, inputs, density, pressureRatio, 0.2, speed, false);
  }
  return result;
}

// Atmosphere and environmental wind.
{
  const sea = standardAtmosphere(0);
  const altitude = standardAtmosphere(3048);
  assert.ok(Math.abs(sea.densityKgM3 - 1.225) < 0.002);
  assert.ok(altitude.densityKgM3 < sea.densityKgM3);
  assert.ok(altitude.pressurePa < sea.pressurePa);
  assert.ok(altitude.speedOfSoundMps < sea.speedOfSoundMps);
  assert.ok(windAt('crosswind', 280, 0, 2).length() >
    windAt('clear', 280, 0, 2).length() + 5);
}

// Lift curve, post-stall decay and dynamic-pressure scaling.
{
  const cl4 = liftCoefficient(C172, 4 * Math.PI / 180, 0);
  const cl10 = liftCoefficient(C172, 10 * Math.PI / 180, 0);
  const cl15 = liftCoefficient(C172, 15 * Math.PI / 180, 0);
  const cl32 = liftCoefficient(C172, 32 * Math.PI / 180, 0);
  assert.ok(cl10.cl > cl4.cl);
  assert.ok(cl15.cl > cl10.cl);
  assert.ok(cl32.cl < cl15.cl * 0.8);

  const alpha = 4 * Math.PI / 180;
  const v30 = new THREE.Vector3(0, -30 * Math.sin(alpha), -30 * Math.cos(alpha));
  const v60 = v30.clone().multiplyScalar(2);
  const aero30 = evaluateAerodynamics(C172, v30, new THREE.Vector3(), neutral, 1.225, 0.09, 100);
  const aero60 = evaluateAerodynamics(C172, v60, new THREE.Vector3(), neutral, 1.225, 0.18, 100);
  assert.ok(Math.abs(aero60.dynamicPressurePa / aero30.dynamicPressurePa - 4) < 1e-9);
  assert.ok(aero60.forceBody.length() > aero30.forceBody.length() * 3.8);
  assert.ok(aero60.dragCoefficient > 0);
}

// Independent axes and ground aileron inhibition.
{
  const speed = 50;
  const alpha = 3 * Math.PI / 180;
  const air = new THREE.Vector3(0, -speed * Math.sin(alpha), -speed * Math.cos(alpha));
  const zero = evaluateAerodynamics(C172, air, new THREE.Vector3(), neutral, 1.225, 0.15, 100);
  const elevator = evaluateAerodynamics(C172, air, new THREE.Vector3(),
    { ...neutral, elevator: 1 }, 1.225, 0.15, 100);
  const aileron = evaluateAerodynamics(C172, air, new THREE.Vector3(),
    { ...neutral, aileron: 1 }, 1.225, 0.15, 100);
  const rudder = evaluateAerodynamics(C172, air, new THREE.Vector3(),
    { ...neutral, rudder: 1 }, 1.225, 0.15, 100);
  const groundAileron = evaluateAerodynamics(C172, air, new THREE.Vector3(),
    { ...neutral, aileron: 1 }, 1.225, 0.15, 100, 0, true);
  const groundZero = evaluateAerodynamics(C172, air, new THREE.Vector3(),
    neutral, 1.225, 0.15, 100, 0, true);
  assert.ok(elevator.momentsBody.x > zero.momentsBody.x, 'elevator must command pitch');
  assert.ok(aileron.momentsBody.z < zero.momentsBody.z, 'aileron must command roll');
  assert.ok(rudder.momentsBody.y < zero.momentsBody.y, 'rudder must command yaw');
  assert.ok(Math.abs(groundAileron.momentsBody.z - groundZero.momentsBody.z) < 1e-9,
    'aileron must not create roll moment while on the ground');
}

// Engine spool, propeller advance ratio, fuel and turbofan altitude lapse.
{
  const staticFull = runEngine(C172, 1, 0, 1, 1.225);
  const cruiseFull = runEngine(C172, 1, 55, 1, 1.225);
  const staticHalf = runEngine(C172, 0.5, 0, 1, 1.225);
  assert.ok(staticFull.thrustN > cruiseFull.thrustN);
  assert.ok(staticFull.thrustN > staticHalf.thrustN * 1.7);
  assert.ok(staticFull.fuelKg < C172.fuelCapacityKg);
  const jetSea = runEngine(CJ4, 1, 100, 1, 1.225);
  const jetAltitude = runEngine(CJ4, 1, 100, 0.35, 0.48);
  assert.ok(jetAltitude.thrustN < jetSea.thrustN * 0.5);
}

// Stable static gear support on all three aircraft.
{
  for (const spec of [C172, CJ4, A320]) {
    const spawn = runwaySpawn(spec);
    const surface = getGroundSurface(spawn.position.x, spawn.position.z, AIRPORTS);
    assert.equal(surface.type, 'runway');
    assert.ok(surface.friction > 0.8);
    const aircraft = new FlightPhysics(
      spec, spawn.position, spawn.headingDeg, 0, 'clear', spawn.headingDeg, AIRPORTS
    );
    let output;
    for (let i = 0; i < 360; i++) output = aircraft.step(DT, neutral);
    assert.equal(output.onGround, true, spec.name + ' must rest on gear');
    assert.ok(output.gearContacts >= 2, spec.name + ' must have stable wheel contacts');
    assert.equal(output.crashed, false, spec.name + ' must not crash while parked');
    assert.ok(Math.abs(aircraft.position.y - spawn.position.y) < 0.5,
      spec.name + ' suspension must support its mass');
  }

  const spawn = runwaySpawn(C172);
  const q = new THREE.Quaternion().setFromAxisAngle(
    new THREE.Vector3(0, 1, 0), -spawn.headingDeg * Math.PI / 180
  );
  const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(q);
  const wheels = createWheelStates();
  const contact = solveLandingGear(
    C172, spawn.position, q, forward.clone().multiplyScalar(12), new THREE.Vector3(),
    { ...neutral, brakes: true, parkingBrake: false }, AIRPORTS, wheels,
    DT, new THREE.Vector3()
  );
  assert.ok(contact.contacts.length >= 2);
  assert.ok(contact.totalNormalLoadN > C172.massKg * 8,
    'resting suspension contact must carry most of the aircraft weight');
  assert.ok(wheels.some((wheel) => wheel.angularVelocityRadSec > 0),
    'wheel angular velocity must respond to tyre contact');

  function rollingForceWithBrake(braking) {
    const testWheels = createWheelStates();
    for (const wheel of testWheels) wheel.angularVelocityRadSec = 12 / C172.wheelRadiusM;
    let result;
    const rollingInputs = { ...neutral, brakes: braking, parkingBrake: false };
    for (let i = 0; i < 30; i++) {
      result = solveLandingGear(
        C172, spawn.position, q, forward.clone().multiplyScalar(12), new THREE.Vector3(),
        rollingInputs, AIRPORTS, testWheels, DT, new THREE.Vector3()
      );
    }
    return {
      force: result.forceWorld.dot(forward),
      contacts: result.contacts.map((contact) => ({
        index: contact.index,
        normalLoadN: contact.normalLoadN,
        slip: contact.longitudinalSlip,
      })),
      wheelSpeeds: testWheels.map((wheel) => wheel.angularVelocityRadSec),
    };
  }
  const freeRolling = rollingForceWithBrake(false);
  const serviceBraked = rollingForceWithBrake(true);
  const freeRollingForce = freeRolling.force;
  const serviceBrakeForce = serviceBraked.force;
  assert.ok(serviceBrakeForce < freeRollingForce - 100,
    'main-wheel brakes must create a measurable backward tyre force (free=' +
      JSON.stringify(freeRolling) + ', braked=' + JSON.stringify(serviceBraked) + ')');
}

// Crosswind must be reacted by parked tyre friction instead of moving the aircraft sideways.
{
  const spawn = runwaySpawn(C172);
  const aircraft = new FlightPhysics(
    C172, spawn.position, spawn.headingDeg, 0, 'crosswind', spawn.headingDeg, AIRPORTS
  );
  let output;
  for (let i = 0; i < 5 * 120; i++) output = aircraft.step(DT, neutral);
  const drift = Math.hypot(
    aircraft.position.x - spawn.position.x,
    aircraft.position.z - spawn.position.z
  );
  assert.ok(output.windSpeedKts > 10, 'crosswind weather must produce a meaningful wind');
  assert.ok(drift < 2, 'parked tyre friction must hold against the test crosswind');
}

// Full-power takeoff roll must accelerate from the net force, not a scripted speed ramp.
{
  const spawn = runwaySpawn(C172);
  const aircraft = new FlightPhysics(
    C172, spawn.position, spawn.headingDeg, 0, 'clear', spawn.headingDeg, AIRPORTS
  );
  const takeoff = {
    ...neutral, throttle: 1, flapsIndex: 1, parkingBrake: false,
    batteryOn: true, engineOn: true,
  };
  let output;
  for (let i = 0; i < 8 * 120; i++) output = aircraft.step(DT, takeoff);
  assert.ok(output.groundSpeedKts > 8, 'takeoff power must accelerate the C172');
  assert.ok(output.longitudinalAccelerationMps2 > 0, 'acceleration must come from net force');
  assert.equal(output.crashed, false, 'normal takeoff roll must not be a crash');
}

// Stall detection must use actual angle of attack, and retracted gear must not support the plane.
{
  const spawn = runwaySpawn(C172);
  const elevated = new THREE.Vector3(
    spawn.position.x, KSFO.elevation + 600, spawn.position.z
  );
  const aircraft = new FlightPhysics(
    C172, elevated, spawn.headingDeg, 100, 'clear', spawn.headingDeg, AIRPORTS
  );
  aircraft.rotation.multiply(new THREE.Quaternion().setFromAxisAngle(
    new THREE.Vector3(1, 0, 0), 24 * Math.PI / 180
  ));
  const output = aircraft.step(DT, { ...neutral, gearDown: false });
  assert.equal(output.stalled, true, 'high angle of attack must register a stall');
  assert.equal(output.gearContacts, 0);
  assert.equal(output.onGround, false);
}

// Terrain impact and airport-building collision both report a collision normal.
{
  const terrain = detectAirframeCollision(
    C172,
    new THREE.Vector3(0, KSFO.elevation + 0.3, 0),
    new THREE.Quaternion(),
    new THREE.Vector3(0, 0, -25),
    AIRPORTS
  );
  assert.equal(terrain.collided, true);
  assert.ok(terrain.penetrationM > 0.34);
  assert.ok(terrain.normalWorld && terrain.normalWorld.y > 0.8);

  const terminal = KSFO.buildings.find((building) => building.type === 'terminal');
  assert.ok(terminal);
  const building = detectAirframeCollision(
    C172,
    new THREE.Vector3(
      KSFO.center.x + terminal.offsetX,
      KSFO.elevation + terminal.height * 0.5,
      KSFO.center.z + terminal.offsetZ
    ),
    new THREE.Quaternion(),
    new THREE.Vector3(),
    AIRPORTS
  );
  assert.equal(building.collided, true);
  assert.ok((building.reason || '').includes('terminal'));
  assert.ok(building.normalWorld);
}

// Excessive touchdown sink rate must be flagged and reported.
{
  const spawn = runwaySpawn(C172);
  const surface = getGroundSurface(spawn.position.x, spawn.position.z, AIRPORTS);
  const position = spawn.position.clone();
  position.y = surface.height + C172.gearHeight + 2;
  const aircraft = new FlightPhysics(
    C172, position, spawn.headingDeg, 45, 'clear', spawn.headingDeg, AIRPORTS
  );
  aircraft.linearVelocity.y = -8;
  let output;
  for (let i = 0; i < 240; i++) {
    output = aircraft.step(DT, { ...neutral, parkingBrake: false });
    if (output.crashed) break;
  }
  assert.equal(output.crashed, true, 'high sink rate must trigger a hard-landing incident');
  assert.ok(output.touchdownFpm !== undefined && output.touchdownFpm > 950);
}

console.log('Physics regression passed: atmosphere, aerodynamics, control axes, propulsion, static gear support, wheel response, takeoff roll, stall, terrain/building impacts and hard landing.');
