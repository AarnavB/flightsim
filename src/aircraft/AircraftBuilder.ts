import * as THREE from 'three';
import { AircraftSpec, NavWaypoint, TelemetryState } from '../types/sim';
import { CockpitInstruments } from './CockpitInstruments';

export interface AircraftModelHandle {
  root: THREE.Group;
  exteriorGroup: THREE.Group;
  cockpitGroup: THREE.Group;
  cabinHideInCockpit: THREE.Object3D[];
  propeller?: THREE.Group;
  fanBlades: THREE.Group[];
  aileronL: THREE.Object3D;
  aileronR: THREE.Object3D;
  elevator: THREE.Object3D;
  rudder: THREE.Object3D;
  flapL: THREE.Object3D;
  flapR: THREE.Object3D;
  gearGroup: THREE.Group;
  yoke: THREE.Object3D;
  throttleLever: THREE.Object3D;
  strobeLight: THREE.Mesh;
  landingLight: THREE.SpotLight;
  instruments: CockpitInstruments;
  updateVisuals: (params: {
    dt: number;
    rpmPct: number;
    pitch: number;
    roll: number;
    yaw: number;
    flapsDeg: number;
    gearDown: boolean;
    throttle: number;
    cockpitView: boolean;
    telemetry?: TelemetryState;
    waypoints?: NavWaypoint[];
  }) => void;
}

/**
 * Creates a smooth tapered fuselage using LatheGeometry oriented along -Z (nose) to +Z (tail).
 * Profile points: [zPos, radius]
 */
function createLatheFuselage(profile: [number, number][], radialSegs = 24): THREE.BufferGeometry {
  const pts = profile.map(([z, r]) => new THREE.Vector2(r, z));
  const geo = new THREE.LatheGeometry(pts, radialSegs);
  geo.rotateX(Math.PI / 2); // Lathe Y axis -> Z axis
  return geo;
}

/**
 * Creates a tapered airfoil wing half extending along +X (or -X if mirrored).
 */
function createTaperedWing(
  span: number,
  rootChord: number,
  tipChord: number,
  thickness: number,
  sweepZ: number,
  side: 1 | -1
): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0, -rootChord * 0.5);
  shape.lineTo(side * span, sweepZ - tipChord * 0.5);
  shape.lineTo(side * span, sweepZ + tipChord * 0.5);
  shape.lineTo(0, rootChord * 0.5);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: true,
    bevelThickness: thickness * 0.35,
    bevelSize: 0.06,
    bevelSegments: 2,
  });
  geo.rotateX(Math.PI / 2);
  return geo;
}

export function buildAircraftModel(spec: AircraftSpec): AircraftModelHandle {
  const root = new THREE.Group();
  const exteriorGroup = new THREE.Group();
  const cockpitGroup = new THREE.Group();
  const cabinHideInCockpit: THREE.Object3D[] = [];
  root.add(exteriorGroup);
  root.add(cockpitGroup);

  const instruments = new CockpitInstruments();

  const fanBlades: THREE.Group[] = [];
  let propeller: THREE.Group | undefined;

  const paintWhite = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.25, metalness: 0.18 });
  const paintSilver = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.3, metalness: 0.35 });
  const paintBlue = new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.3, metalness: 0.35 });
  const paintAccent = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.4, metalness: 0.5 });
  const darkMetal = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.4, metalness: 0.8 });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    roughness: 0.06,
    metalness: 0.92,
    transparent: true,
    opacity: 0.36,
  });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.92 });

  const gearGroup = new THREE.Group();
  exteriorGroup.add(gearGroup);

  const aileronL = new THREE.Group();
  const aileronR = new THREE.Group();
  const flapL = new THREE.Group();
  const flapR = new THREE.Group();
  const elevator = new THREE.Group();
  const rudder = new THREE.Group();

  if (spec.id === 'cessna172') {
    // Smooth tapered Cessna fuselage
    const fuseGeo = createLatheFuselage([
      [-3.55, 0.05],
      [-3.4, 0.38],
      [-2.1, 0.62],
      [-0.6, 0.72],
      [1.2, 0.68],
      [3.2, 0.42],
      [5.4, 0.16],
      [5.7, 0.04],
    ]);
    fuseGeo.scale(0.92, 1.05, 1);
    const fuse = new THREE.Mesh(fuseGeo, paintWhite);
    fuse.position.y = 0.05;
    exteriorGroup.add(fuse);
    cabinHideInCockpit.push(fuse);

    // Blue livery cheatline
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.12, 4.8), paintBlue);
    stripe.position.set(0, 0.05, 0.4);
    exteriorGroup.add(stripe);
    cabinHideInCockpit.push(stripe);

    // High tapered wings
    for (const s of [-1, 1] as const) {
      const wing = new THREE.Mesh(createTaperedWing(5.5, 1.6, 1.12, 0.14, 0.18, s), paintWhite);
      wing.position.set(0, 0.94, -0.3);
      exteriorGroup.add(wing);

      // Wingtip fairing
      const tip = new THREE.Mesh(new THREE.SphereGeometry(0.18, 10, 8), paintBlue);
      tip.scale.set(1.2, 0.45, 3.2);
      tip.position.set(s * 5.5, 0.88, -0.15);
      exteriorGroup.add(tip);

      // Wing strut
      const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 2.35, 8), paintSilver);
      strut.position.set(s * 1.65, 0.25, -0.25);
      strut.rotation.z = s * 0.92;
      exteriorGroup.add(strut);
    }

    // Ailerons & Flaps
    const ailGeo = new THREE.BoxGeometry(2.1, 0.06, 0.34);
    aileronL.position.set(-4.1, 0.88, 0.55);
    aileronL.add(new THREE.Mesh(ailGeo, paintBlue));
    aileronR.position.set(4.1, 0.88, 0.55);
    aileronR.add(new THREE.Mesh(ailGeo, paintBlue));
    exteriorGroup.add(aileronL, aileronR);

    const flpGeo = new THREE.BoxGeometry(1.9, 0.06, 0.38);
    flapL.position.set(-1.8, 0.88, 0.58);
    flapL.add(new THREE.Mesh(flpGeo, paintSilver));
    flapR.position.set(1.8, 0.88, 0.58);
    flapR.add(new THREE.Mesh(flpGeo, paintSilver));
    exteriorGroup.add(flapL, flapR);

    // Empennage
    for (const s of [-1, 1] as const) {
      const hStab = new THREE.Mesh(createTaperedWing(1.75, 0.9, 0.55, 0.08, 0.15, s), paintWhite);
      hStab.position.set(0, 0.22, 4.9);
      exteriorGroup.add(hStab);
    }
    elevator.position.set(0, 0.18, 5.45);
    elevator.add(new THREE.Mesh(new THREE.BoxGeometry(3.1, 0.06, 0.32), paintBlue));
    exteriorGroup.add(elevator);

    const vStab = new THREE.Mesh(new THREE.BoxGeometry(0.11, 1.48, 1.05), paintWhite);
    vStab.position.set(0, 0.9, 4.95);
    vStab.rotation.x = 0.22;
    exteriorGroup.add(vStab);

    rudder.position.set(0, 0.9, 5.55);
    rudder.add(new THREE.Mesh(new THREE.BoxGeometry(0.09, 1.38, 0.4), paintBlue));
    exteriorGroup.add(rudder);

    // Propeller & Spinner
    propeller = new THREE.Group();
    propeller.position.set(0, 0.06, -3.55);
    const spinner = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.5, 16), paintSilver);
    spinner.rotation.x = -Math.PI / 2;
    propeller.add(spinner);
    const blade = new THREE.Mesh(new THREE.BoxGeometry(1.95, 0.13, 0.03), darkMetal);
    propeller.add(blade);
    exteriorGroup.add(propeller);

    // Tricycle Gear with wheel fairings
    const wheelGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.16, 16);
    wheelGeo.rotateZ(Math.PI / 2);
    const nw = new THREE.Mesh(wheelGeo, tireMat);
    nw.position.set(0, -1.0, -2.5);
    const legN = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.92, 10), paintSilver);
    legN.position.set(0, -0.55, -2.5);
    gearGroup.add(nw, legN);

    for (const s of [-1, 1]) {
      const mw = new THREE.Mesh(wheelGeo, tireMat);
      mw.position.set(s * 1.15, -1.0, 0.2);
      const pant = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), paintWhite);
      pant.scale.set(0.6, 0.75, 1.8);
      pant.position.set(s * 1.15, -0.95, 0.2);
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.98, 0.14), paintWhite);
      leg.position.set(s * 0.85, -0.56, 0.2);
      leg.rotation.z = s * 0.45;
      gearGroup.add(mw, pant, leg);
    }
  } else if (spec.id === 'aerojet_cj4') {
    // Sculpted Business Jet fuselage
    const fuseGeo = createLatheFuselage([
      [-8.5, 0.02],
      [-7.2, 0.52],
      [-5.6, 0.84],
      [-3.5, 0.92],
      [3.5, 0.92],
      [6.2, 0.65],
      [8.4, 0.18],
      [8.8, 0.04],
    ]);
    const fuse = new THREE.Mesh(fuseGeo, paintWhite);
    exteriorGroup.add(fuse);
    cabinHideInCockpit.push(fuse);

    // Swept Tapered Wings + Winglets
    for (const s of [-1, 1] as const) {
      const wing = new THREE.Mesh(createTaperedWing(7.7, 2.5, 1.0, 0.18, 1.8, s), paintWhite);
      wing.position.set(0, -0.22, -0.2);
      exteriorGroup.add(wing);

      const winglet = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.95, 0.65), paintBlue);
      winglet.position.set(s * 7.65, 0.22, 1.75);
      winglet.rotation.z = s * -0.18;
      exteriorGroup.add(winglet);

      // Rear Turbofan Nacelle
      const nacGeo = createLatheFuselage([
        [-1.5, 0.36],
        [-1.1, 0.46],
        [0.6, 0.44],
        [1.5, 0.28],
      ]);
      const nac = new THREE.Mesh(nacGeo, paintSilver);
      nac.position.set(s * 1.38, 0.46, 4.3);
      exteriorGroup.add(nac);

      const fan = new THREE.Group();
      fan.position.set(s * 1.38, 0.46, 2.95);
      fan.add(new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.07, 0.04), darkMetal));
      fan.add(new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.68, 0.04), darkMetal));
      fanBlades.push(fan);
      exteriorGroup.add(fan);
    }

    // T-Tail
    const vStab = new THREE.Mesh(new THREE.BoxGeometry(0.16, 2.6, 1.85), paintWhite);
    vStab.position.set(0, 1.65, 6.4);
    vStab.rotation.x = 0.35;
    exteriorGroup.add(vStab);

    for (const s of [-1, 1] as const) {
      const hStab = new THREE.Mesh(createTaperedWing(2.6, 1.15, 0.55, 0.1, 0.65, s), paintWhite);
      hStab.position.set(0, 2.92, 6.85);
      exteriorGroup.add(hStab);
    }

    aileronL.position.set(-5.8, -0.24, 1.6);
    aileronL.add(new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.07, 0.38), paintBlue));
    aileronR.position.set(5.8, -0.24, 1.6);
    aileronR.add(new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.07, 0.38), paintBlue));
    flapL.position.set(-2.5, -0.24, 1.4);
    flapL.add(new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.07, 0.48), paintSilver));
    flapR.position.set(2.5, -0.24, 1.4);
    flapR.add(new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.07, 0.48), paintSilver));
    elevator.position.set(0, 2.88, 7.75);
    elevator.add(new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.07, 0.36), paintBlue));
    rudder.position.set(0, 1.65, 7.45);
    rudder.add(new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.2, 0.48), paintBlue));
    exteriorGroup.add(aileronL, aileronR, flapL, flapR, elevator, rudder);

    // Gear
    const wGeo = new THREE.CylinderGeometry(0.3, 0.3, 0.22, 16);
    wGeo.rotateZ(Math.PI / 2);
    const nw = new THREE.Mesh(wGeo, tireMat);
    nw.position.set(0, -1.25, -5.2);
    const ns = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.0, 10), paintSilver);
    ns.position.set(0, -0.75, -5.2);
    gearGroup.add(nw, ns);
    for (const s of [-1, 1]) {
      const mw = new THREE.Mesh(wGeo, tireMat);
      mw.position.set(s * 1.5, -1.25, 0.8);
      const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 1.1, 10), paintSilver);
      strut.position.set(s * 1.5, -0.7, 0.8);
      gearGroup.add(mw, strut);
    }
  } else {
    // SkyBus A320neo Sculpted Airliner
    const fuseGeo = createLatheFuselage([
      [-17.8, 0.05],
      [-16.2, 1.05],
      [-13.5, 1.85],
      [-10.0, 1.98],
      [9.0, 1.98],
      [14.5, 1.4],
      [18.8, 0.35],
      [19.5, 0.08],
    ], 28);
    const fuse = new THREE.Mesh(fuseGeo, paintWhite);
    exteriorGroup.add(fuse);
    cabinHideInCockpit.push(fuse);

    // Cockpit windshield mask
    const ws = new THREE.Mesh(new THREE.BoxGeometry(2.35, 0.62, 1.1), glassMat);
    ws.position.set(0, 0.88, -14.8);
    exteriorGroup.add(ws);
    cabinHideInCockpit.push(ws);

    // Swept Tapered Airliner Wings + Underwing Turbofans
    for (const s of [-1, 1] as const) {
      const wing = new THREE.Mesh(createTaperedWing(17.8, 5.2, 1.65, 0.34, 4.8, s), paintWhite);
      wing.position.set(0, -0.65, -1.2);
      exteriorGroup.add(wing);

      const sharklet = new THREE.Mesh(new THREE.BoxGeometry(0.18, 2.2, 1.25), paintBlue);
      sharklet.position.set(s * 17.7, 0.35, 3.6);
      sharklet.rotation.z = s * -0.15;
      exteriorGroup.add(sharklet);

      const nacGeo = createLatheFuselage([
        [-2.2, 0.92],
        [-1.6, 1.18],
        [0.8, 1.12],
        [2.2, 0.72],
      ]);
      const eng = new THREE.Mesh(nacGeo, paintSilver);
      eng.position.set(s * 5.8, -1.65, -1.5);
      exteriorGroup.add(eng);

      const fan = new THREE.Group();
      fan.position.set(s * 5.8, -1.65, -3.55);
      fan.add(new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.16, 0.06), darkMetal));
      fan.add(new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.9, 0.06), darkMetal));
      fanBlades.push(fan);
      exteriorGroup.add(fan);

      const hStab = new THREE.Mesh(createTaperedWing(6.2, 2.5, 1.1, 0.18, 1.8, s), paintWhite);
      hStab.position.set(0, 0.65, 15.8);
      exteriorGroup.add(hStab);
    }

    const vStab = new THREE.Mesh(new THREE.BoxGeometry(0.28, 6.4, 4.2), paintBlue);
    vStab.position.set(0, 3.6, 15.2);
    vStab.rotation.x = 0.35;
    exteriorGroup.add(vStab);

    aileronL.position.set(-13.5, -0.75, 3.2);
    aileronL.add(new THREE.Mesh(new THREE.BoxGeometry(4.5, 0.14, 0.7), paintBlue));
    aileronR.position.set(13.5, -0.75, 3.2);
    aileronR.add(new THREE.Mesh(new THREE.BoxGeometry(4.5, 0.14, 0.7), paintBlue));
    flapL.position.set(-6.5, -0.75, 2.8);
    flapL.add(new THREE.Mesh(new THREE.BoxGeometry(6.0, 0.14, 0.9), paintSilver));
    flapR.position.set(6.5, -0.75, 2.8);
    flapR.add(new THREE.Mesh(new THREE.BoxGeometry(6.0, 0.14, 0.9), paintSilver));
    elevator.position.set(0, 0.65, 18.2);
    elevator.add(new THREE.Mesh(new THREE.BoxGeometry(11.4, 0.14, 0.7), paintBlue));
    rudder.position.set(0, 3.6, 17.5);
    rudder.add(new THREE.Mesh(new THREE.BoxGeometry(0.22, 5.5, 1.0), paintBlue));
    exteriorGroup.add(aileronL, aileronR, flapL, flapR, elevator, rudder);

    const wGeo = new THREE.CylinderGeometry(0.55, 0.55, 0.42, 16);
    wGeo.rotateZ(Math.PI / 2);
    const nw = new THREE.Mesh(wGeo, tireMat);
    nw.position.set(0, -2.1, -11.5);
    const ns = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 1.6, 10), paintSilver);
    ns.position.set(0, -1.3, -11.5);
    gearGroup.add(nw, ns);
    for (const s of [-1, 1]) {
      const mw = new THREE.Mesh(wGeo, tireMat);
      mw.position.set(s * 3.8, -2.1, 1.2);
      const ms = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 1.8, 10), paintSilver);
      ms.position.set(s * 3.8, -1.2, 1.2);
      gearGroup.add(mw, ms);
    }
  }

  // Navigation & Strobe Lights
  const wingHalf = spec.wingspanM * 0.48;
  const navRed = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 8), new THREE.MeshBasicMaterial({ color: 0xff2222 }));
  navRed.position.set(-wingHalf, 0.2, 0.5);
  const navGreen = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 8), new THREE.MeshBasicMaterial({ color: 0x22ff44 }));
  navGreen.position.set(wingHalf, 0.2, 0.5);
  const strobeLight = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 8), new THREE.MeshBasicMaterial({ color: 0xffffff }));
  strobeLight.position.set(0, 1.5, spec.lengthM * 0.45);
  exteriorGroup.add(navRed, navGreen, strobeLight);

  const landingLight = new THREE.SpotLight(0xfffbeb, 4, 450, Math.PI / 7, 0.5, 1.2);
  landingLight.position.set(0, -0.5, -spec.lengthM * 0.4);
  landingLight.target.position.set(0, -6, -80);
  exteriorGroup.add(landingLight, landingLight.target);

  // === REALISTIC 3D COCKPIT WITH LIVE PFD & MFD INSTRUMENTS ===
  const co = spec.cockpitOffset;
  cockpitGroup.position.set(co.x, co.y - 0.28, co.z - 0.72);

  const dashMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.8, metalness: 0.15 });
  const bezelMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.5, metalness: 0.55 });

  // Main Instrument Panel & Glareshield
  const panel = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.46, 0.24), dashMat);
  panel.position.set(0.22, -0.02, -0.05);
  panel.rotation.x = -0.14;
  cockpitGroup.add(panel);

  const glare = new THREE.Mesh(new THREE.BoxGeometry(1.44, 0.05, 0.36), paintAccent);
  glare.position.set(0.22, 0.22, -0.08);
  cockpitGroup.add(glare);

  // Subtle Windshield Pillars (wide view, unobtrusive)
  const pillarGeo = new THREE.BoxGeometry(0.032, 0.72, 0.035);
  for (const px of [-0.48, 0.92]) {
    const p = new THREE.Mesh(pillarGeo, dashMat);
    p.position.set(px, 0.52, -0.12);
    p.rotation.x = 0.45;
    cockpitGroup.add(p);
  }

  // Live 3D PFD Screen (Directly in front of pilot!)
  const pfdMat = new THREE.MeshBasicMaterial({ map: instruments.pfdTexture });
  const pfdScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.48, 0.32), pfdMat);
  pfdScreen.position.set(-0.02, 0.01, 0.08);
  pfdScreen.rotation.x = -0.14;
  cockpitGroup.add(pfdScreen);

  // Live 3D MFD / Engine & Map Screen (Center-right of pilot)
  const mfdMat = new THREE.MeshBasicMaterial({ map: instruments.mfdTexture });
  const mfdScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.48, 0.32), mfdMat);
  mfdScreen.position.set(0.50, 0.01, 0.08);
  mfdScreen.rotation.x = -0.14;
  cockpitGroup.add(mfdScreen);

  // Screen Bezels
  const bezelGeo = new THREE.BoxGeometry(0.51, 0.35, 0.015);
  for (const bx of [-0.02, 0.50]) {
    const bez = new THREE.Mesh(bezelGeo, bezelMat);
    bez.position.set(bx, 0.01, 0.068);
    bez.rotation.x = -0.14;
    cockpitGroup.add(bez);
  }

  // Animated Yoke
  const yoke = new THREE.Group();
  yoke.position.set(-0.02, -0.12, 0.24);
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.24, 8), bezelMat);
  shaft.rotation.x = Math.PI / 2;
  const bar = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.03, 0.03), dashMat);
  bar.position.set(0, 0, 0.12);
  const gripL = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.12, 0.03), dashMat);
  gripL.position.set(-0.13, 0.04, 0.12);
  const gripR = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.12, 0.03), dashMat);
  gripR.position.set(0.13, 0.04, 0.12);
  yoke.add(shaft, bar, gripL, gripR);
  cockpitGroup.add(yoke);

  // Center Console & Throttle Lever
  const ped = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.34), bezelMat);
  ped.position.set(0.26, -0.2, 0.14);
  cockpitGroup.add(ped);

  const throttleLever = new THREE.Group();
  throttleLever.position.set(0.26, -0.1, 0.14);
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.12, 8), bezelMat);
  stem.position.y = 0.06;
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.024, 10, 10), new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.3 }));
  knob.position.y = 0.12;
  throttleLever.add(stem, knob);
  cockpitGroup.add(throttleLever);

  let strobeTimer = 0;

  return {
    root,
    exteriorGroup,
    cockpitGroup,
    cabinHideInCockpit,
    propeller,
    fanBlades,
    aileronL,
    aileronR,
    elevator,
    rudder,
    flapL,
    flapR,
    gearGroup,
    yoke,
    throttleLever,
    strobeLight,
    landingLight,
    instruments,
    updateVisuals: ({ dt, rpmPct, pitch, roll, yaw, flapsDeg, gearDown, throttle, cockpitView, telemetry, waypoints }) => {
      const spinSpeed = (rpmPct / 100) * 55 * dt;
      if (propeller) propeller.rotation.z += spinSpeed;
      for (const f of fanBlades) f.rotation.z += spinSpeed * 1.4;

      aileronL.rotation.x = roll * 0.42;
      aileronR.rotation.x = -roll * 0.42;
      elevator.rotation.x = -pitch * 0.45;
      rudder.rotation.y = yaw * 0.42;
      const flapRad = (flapsDeg * Math.PI) / 180;
      flapL.rotation.x = flapRad;
      flapR.rotation.x = flapRad;

      gearGroup.visible = gearDown;
      landingLight.intensity = gearDown ? 3.5 : 0;

      yoke.rotation.z = -roll * 0.65;
      yoke.position.z = 0.24 + pitch * 0.07;
      throttleLever.rotation.x = -0.4 + throttle * 0.85;

      cockpitGroup.visible = cockpitView;
      for (const obj of cabinHideInCockpit) {
        obj.visible = !cockpitView;
      }

      if (cockpitView && telemetry) {
        instruments.update(telemetry, waypoints ?? []);
      }

      strobeTimer += dt;
      strobeLight.visible = (strobeTimer % 1.4) < 0.12;
    },
  };
}
