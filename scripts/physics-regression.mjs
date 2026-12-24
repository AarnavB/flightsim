import assert from 'node:assert/strict';
import {
  standardAtmosphere,
  liftCoefficient,
  liftDragCoefficients,
  groundEffectInducedDragFactor,
  propellerThrustN,
  turbofanThrustN,
  aerodynamicMoments,
  aircraftPrincipalInertia,
} from '../src/sim/aerodynamics.ts';

const cessna = {
  propulsionType: 'propeller',
  shaftPowerW: 134000,
  propellerDiameterM: 1.93,
  propellerRpm: 2700,
  propellerCt0: 0.077,
  propellerZeroThrustAdvanceRatio: 1.35,
  propellerEfficiency: 0.82,
  massKg: 1110, lengthM: 8.28, wingspanM: 11, wingAreaM2: 16.2,
  maxThrustN: 2650,
  wingMeanChordM: 1.47, oswaldEfficiency: 0.78, stallAngleDeg: 15,
  cL0: 0.34, cLAlpha: 5.1, cLMax: 1.88, cD0: 0.032,
  horizontalTailAreaM2: 3.5, verticalTailAreaM2: 2.8, tailArmM: 3.5,
  clBeta: -0.08, clP: -0.48, clDeltaAileron: -0.15,
  cmAlpha: -0.72, cmQ: -8, cmDeltaElevator: 0.62,
  cnBeta: -0.55, cnR: -0.24, cnDeltaRudder: -0.72,
  maxAileronDeflectionDeg: 20, maxElevatorDeflectionDeg: 25, maxRudderDeflectionDeg: 25,
};
const jet = {
  ...cessna,
  propulsionType: 'turbofan',
  maxThrustN: 242000,
  shaftPowerW: 0,
  propellerDiameterM: 0,
};

const sea = standardAtmosphere(0);
const high = standardAtmosphere(10000);
assert.ok(Math.abs(sea.densityKgM3 - 1.225) < 0.002, 'ISA sea-level density');
assert.ok(high.densityKgM3 < sea.densityKgM3, 'density falls with altitude');
assert.ok(high.speedOfSoundMps < sea.speedOfSoundMps, 'speed of sound follows temperature');

const lowAlphaCl = liftCoefficient(cessna, 4 * Math.PI / 180, 0);
const nearStallCl = liftCoefficient(cessna, 14 * Math.PI / 180, 0);
const postStallCl = liftCoefficient(cessna, 32 * Math.PI / 180, 0);
assert.ok(nearStallCl > lowAlphaCl, 'lift coefficient rises on the attached lift curve');
const clAtStall = liftCoefficient(cessna, cessna.stallAngleDeg * Math.PI / 180, 0);
assert.ok(Math.abs(clAtStall - cessna.cLMax) < 1e-9, 'C172 lift curve reaches calibrated CLmax at its stall angle');
assert.ok(postStallCl < nearStallCl, 'lift coefficient falls through post-stall transition');

const clean = liftDragCoefficients(cessna, 0.7, 0.08, 0.1, 0, true, false, 1000);
const highLift = liftDragCoefficients(cessna, 1.4, 0.24, 0.1, 2, true, false, 1000);
assert.ok(highLift.dragCoefficient > clean.dragCoefficient, 'induced and flap drag increase with lift');
assert.ok(groundEffectInducedDragFactor(0.2, 11) < groundEffectInducedDragFactor(20, 11), 'ground effect reduces induced drag near the surface');

const staticProp = propellerThrustN(cessna, 1.225, 0, 1);
const fastProp = propellerThrustN(cessna, 1.225, 55, 1);
const halfProp = propellerThrustN(cessna, 1.225, 0, 0.5);
assert.ok(staticProp > 0 && staticProp > fastProp, 'fixed-pitch propeller thrust falls with advance ratio');
assert.ok(Math.abs(halfProp / staticProp - 0.5) < 0.01, 'propeller thrust scales with power setting');

const seaLevelJet = turbofanThrustN(jet, 1, 0.15, 1);
const highAltitudeJet = turbofanThrustN(jet, 0.25, 0.15, 1);
assert.ok(seaLevelJet > highAltitudeJet, 'turbofan thrust lapses with pressure altitude');

const speedCurve = [0, 15, 30, 45, 55].map((speedMps) => {
  const density = sea.densityKgM3;
  const machAtSpeed = speedMps / sea.speedOfSoundMps;
  const clAtSpeed = liftCoefficient(cessna, 0.08, 0);
  const dragCd = liftDragCoefficients(
    cessna,
    clAtSpeed,
    0.08,
    machAtSpeed,
    0,
    true,
    false,
    1000
  ).dragCoefficient;
  const drag = dragCd * 0.5 * density * speedMps * speedMps * cessna.wingAreaM2;
  const thrust = propellerThrustN(cessna, density, speedMps, 1);
  const rolling = 0.018 * cessna.massKg * 9.80665;
  return (thrust - drag - rolling) / cessna.massKg;
});
assert.ok(speedCurve[0] > speedCurve[3], 'net propeller acceleration decreases with advance ratio and aerodynamic drag');
assert.ok(speedCurve[0] > 0 && speedCurve[4] < speedCurve[0], 'takeoff acceleration follows a nonlinear force balance instead of a linear speed ramp');

const momentInput = {
  wingDynamicPressurePa: 600,
  tailDynamicPressurePa: 800,
  airspeedMps: 30,
  angleOfAttackRad: 0.08,
  sideslipRad: 0.03,
  pitchRateRadSec: 0,
  yawRateRadSec: 0,
  rollRateRadSec: 0,
  elevator: 0,
  aileron: 1,
  rudder: 0,
  onGround: true,
};
const groundMoments = aerodynamicMoments(cessna, momentInput);
const airborneMoments = aerodynamicMoments(cessna, { ...momentInput, onGround: false });
const rudderMoments = aerodynamicMoments(cessna, { ...momentInput, aileron: 0, rudder: 1 });
assert.equal(groundMoments.rollNm, aerodynamicMoments(cessna, { ...momentInput, aileron: 0 }).rollNm, 'aileron command is suppressed while gear is load-bearing');
assert.notEqual(airborneMoments.rollNm, groundMoments.rollNm, 'aileron controls roll after lift-off');
assert.notEqual(rudderMoments.yawNm, groundMoments.yawNm, 'rudder independently controls yaw');
const inertia = aircraftPrincipalInertia(cessna);
assert.ok(inertia.x > 0 && inertia.y > 0 && inertia.z > 0, 'all principal inertias are finite and positive');

process.stdout.write('Physics regressions passed: ISA, lift/stall, drag polar, ground effect, propeller/turbofan thrust, control separation and inertia.\n');
