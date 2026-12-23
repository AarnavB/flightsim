import * as THREE from 'three';
import { AircraftSpec } from '../types/sim';

export interface AircraftModelHandle {
  root: THREE.Group;
  exteriorGroup: THREE.Group;
  cockpitGroup: THREE.Group;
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
  }) => void;
}

export function buildAircraftModel(spec: AircraftSpec): AircraftModelHandle {
  const root = new THREE.Group();
  const exteriorGroup = new THREE.Group();
  const cockpitGroup = new THREE.Group();
  root.add(exteriorGroup);
  root.add(cockpitGroup);

  const fanBlades: THREE.Group[] = [];
  let propeller: THREE.Group | undefined;

  const paintWhite = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.3, metalness: 0.2 });
  const paintBlue = new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.35, metalness: 0.3 });
  const paintRed = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.35, metalness: 0.25 });
  const darkMetal = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.45, metalness: 0.75 });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    roughness: 0.08,
    metalness: 0.9,
    transparent: true,
    opacity: 0.42,
  });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.9 });

  const gearGroup = new THREE.Group();
  exteriorGroup.add(gearGroup);

  // Control surfaces placeholders
  const aileronL = new THREE.Group();
  const aileronR = new THREE.Group();
  const flapL = new THREE.Group();
  const flapR = new THREE.Group();
  const elevator = new THREE.Group();
  const rudder = new THREE.Group();

  if (spec.id === 'cessna172') {
    // Fuselage
    const fuseGeo = new THREE.BoxGeometry(1.22, 1.32, 4.6);
    const fuse = new THREE.Mesh(fuseGeo, paintWhite);
    fuse.position.set(0, 0.15, 0.2);
    exteriorGroup.add(fuse);

    // Nose cowling
    const noseGeo = new THREE.CylinderGeometry(0.42, 0.62, 1.6, 12);
    noseGeo.rotateX(Math.PI / 2);
    const nose = new THREE.Mesh(noseGeo, paintWhite);
    nose.position.set(0, 0.1, -2.8);
    exteriorGroup.add(nose);

    // Tailboom
    const tailGeo = new THREE.CylinderGeometry(0.18, 0.52, 3.3, 10);
    tailGeo.rotateX(Math.PI / 2);
    const tail = new THREE.Mesh(tailGeo, paintWhite);
    tail.position.set(0, 0.15, 3.8);
    exteriorGroup.add(tail);

    // Accent stripe
    const stripeGeo = new THREE.BoxGeometry(1.25, 0.18, 5.2);
    const stripe = new THREE.Mesh(stripeGeo, paintBlue);
    stripe.position.set(0, 0.0, 0.3);
    exteriorGroup.add(stripe);

    // High Wing
    const wingGeo = new THREE.BoxGeometry(11.0, 0.16, 1.55);
    const wing = new THREE.Mesh(wingGeo, paintWhite);
    wing.position.set(0, 0.92, -0.35);
    exteriorGroup.add(wing);

    // Wing struts
    const strutGeo = new THREE.CylinderGeometry(0.035, 0.035, 2.3, 6);
    for (const s of [-1, 1]) {
      const strut = new THREE.Mesh(strutGeo, darkMetal);
      strut.position.set(s * 1.6, 0.25, -0.35);
      strut.rotation.z = s * 0.92;
      exteriorGroup.add(strut);
    }

    // Ailerons & Flaps
    const ailGeo = new THREE.BoxGeometry(2.1, 0.08, 0.35);
    aileronL.position.set(-4.1, 0.9, 0.55);
    aileronL.add(new THREE.Mesh(ailGeo, paintBlue));
    aileronR.position.set(4.1, 0.9, 0.55);
    aileronR.add(new THREE.Mesh(ailGeo, paintBlue));
    exteriorGroup.add(aileronL, aileronR);

    const flpGeo = new THREE.BoxGeometry(1.9, 0.08, 0.4);
    flapL.position.set(-1.8, 0.9, 0.55);
    flapL.add(new THREE.Mesh(flpGeo, paintWhite));
    flapR.position.set(1.8, 0.9, 0.55);
    flapR.add(new THREE.Mesh(flpGeo, paintWhite));
    exteriorGroup.add(flapL, flapR);

    // Horizontal & Vertical Stabilizer
    const hStab = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.1, 0.85), paintWhite);
    hStab.position.set(0, 0.25, 5.1);
    exteriorGroup.add(hStab);

    elevator.position.set(0, 0.25, 5.6);
    elevator.add(new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.08, 0.35), paintBlue));
    exteriorGroup.add(elevator);

    const vStab = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.45, 1.05), paintWhite);
    vStab.position.set(0, 0.95, 5.0);
    exteriorGroup.add(vStab);

    rudder.position.set(0, 0.95, 5.6);
    rudder.add(new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.35, 0.42), paintBlue));
    exteriorGroup.add(rudder);

    // Propeller
    propeller = new THREE.Group();
    propeller.position.set(0, 0.1, -3.65);
    const spinner = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.45, 12), darkMetal);
    spinner.rotation.x = -Math.PI / 2;
    propeller.add(spinner);
    const blade = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.14, 0.04), darkMetal);
    propeller.add(blade);
    exteriorGroup.add(propeller);

    // Tricycle fixed gear
    const wheelGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.16, 12);
    wheelGeo.rotateZ(Math.PI / 2);
    const noseWheel = new THREE.Mesh(wheelGeo, tireMat);
    noseWheel.position.set(0, -1.0, -2.5);
    const legN = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.9, 8), darkMetal);
    legN.position.set(0, -0.55, -2.5);
    gearGroup.add(noseWheel, legN);

    for (const s of [-1, 1]) {
      const mw = new THREE.Mesh(wheelGeo, tireMat);
      mw.position.set(s * 1.15, -1.0, 0.2);
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.95, 0.12), paintWhite);
      leg.position.set(s * 0.85, -0.58, 0.2);
      leg.rotation.z = s * 0.45;
      gearGroup.add(mw, leg);
    }
  } else if (spec.id === 'aerojet_cj4') {
    // Sleek Business Jet
    const fuse = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.85, 11.2, 16), paintWhite);
    fuse.rotation.x = Math.PI / 2;
    exteriorGroup.add(fuse);

    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.85, 3.2, 16), paintWhite);
    nose.rotation.x = -Math.PI / 2;
    nose.position.set(0, -0.05, -7.2);
    exteriorGroup.add(nose);

    const tailCone = new THREE.Mesh(new THREE.ConeGeometry(0.85, 3.2, 16), paintWhite);
    tailCone.rotation.x = Math.PI / 2;
    tailCone.position.set(0, 0.05, 7.2);
    exteriorGroup.add(tailCone);

    // Swept Wings
    for (const s of [-1, 1]) {
      const wing = new THREE.Mesh(new THREE.BoxGeometry(7.6, 0.18, 2.2), paintWhite);
      wing.position.set(s * 4.1, -0.25, 0.4);
      wing.rotation.y = s * -0.28;
      exteriorGroup.add(wing);

      const winglet = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.85, 0.7), paintBlue);
      winglet.position.set(s * 7.6, 0.18, 1.45);
      exteriorGroup.add(winglet);
    }

    // Rear-mounted Twin Turbofans
    for (const s of [-1, 1]) {
      const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.38, 2.8, 14), paintBlue);
      pod.rotation.x = Math.PI / 2;
      pod.position.set(s * 1.35, 0.45, 4.3);
      exteriorGroup.add(pod);

      const fan = new THREE.Group();
      fan.position.set(s * 1.35, 0.45, 2.9);
      const b1 = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.08, 0.04), darkMetal);
      const b2 = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.7, 0.04), darkMetal);
      fan.add(b1, b2);
      fanBlades.push(fan);
      exteriorGroup.add(fan);
    }

    // T-Tail
    const vStab = new THREE.Mesh(new THREE.BoxGeometry(0.16, 2.5, 1.8), paintWhite);
    vStab.position.set(0, 1.6, 6.4);
    vStab.rotation.x = 0.35;
    exteriorGroup.add(vStab);

    const hStab = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.12, 1.1), paintWhite);
    hStab.position.set(0, 2.85, 7.1);
    exteriorGroup.add(hStab);

    // Control surfaces
    aileronL.position.set(-5.8, -0.25, 1.6);
    aileronL.add(new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.08, 0.4), paintBlue));
    aileronR.position.set(5.8, -0.25, 1.6);
    aileronR.add(new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.08, 0.4), paintBlue));
    flapL.position.set(-2.5, -0.25, 1.4);
    flapL.add(new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.08, 0.5), paintWhite));
    flapR.position.set(2.5, -0.25, 1.4);
    flapR.add(new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.08, 0.5), paintWhite));
    elevator.position.set(0, 2.85, 7.75);
    elevator.add(new THREE.Mesh(new THREE.BoxGeometry(4.8, 0.08, 0.4), paintBlue));
    rudder.position.set(0, 1.6, 7.4);
    rudder.add(new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.2, 0.5), paintBlue));
    exteriorGroup.add(aileronL, aileronR, flapL, flapR, elevator, rudder);

    // Gear
    const wGeo = new THREE.CylinderGeometry(0.3, 0.3, 0.22, 12);
    wGeo.rotateZ(Math.PI / 2);
    const nw = new THREE.Mesh(wGeo, tireMat);
    nw.position.set(0, -1.25, -5.2);
    gearGroup.add(nw);
    for (const s of [-1, 1]) {
      const mw = new THREE.Mesh(wGeo, tireMat);
      mw.position.set(s * 1.5, -1.25, 0.8);
      const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 1.1, 8), darkMetal);
      strut.position.set(s * 1.5, -0.7, 0.8);
      gearGroup.add(mw, strut);
    }
  } else {
    // SkyBus A320neo Commercial Airliner
    const fuse = new THREE.Mesh(new THREE.CylinderGeometry(1.95, 1.95, 25.5, 20), paintWhite);
    fuse.rotation.x = Math.PI / 2;
    exteriorGroup.add(fuse);

    const nose = new THREE.Mesh(new THREE.SphereGeometry(1.95, 20, 14), paintWhite);
    nose.scale.set(1, 0.92, 2.2);
    nose.position.set(0, -0.1, -12.7);
    exteriorGroup.add(nose);

    const tailCone = new THREE.Mesh(new THREE.ConeGeometry(1.95, 7.5, 20), paintWhite);
    tailCone.rotation.x = Math.PI / 2;
    tailCone.position.set(0, 0.2, 16.5);
    exteriorGroup.add(tailCone);

    // Cockpit windshield band
    const ws = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.65, 1.2), glassMat);
    ws.position.set(0, 0.85, -14.1);
    exteriorGroup.add(ws);

    // Swept Airliner Wings
    for (const s of [-1, 1]) {
      const wing = new THREE.Mesh(new THREE.BoxGeometry(17.5, 0.35, 4.4), paintWhite);
      wing.position.set(s * 9.2, -0.75, 0.5);
      wing.rotation.y = s * -0.32;
      exteriorGroup.add(wing);

      const sharklet = new THREE.Mesh(new THREE.BoxGeometry(0.18, 2.1, 1.3), paintBlue);
      sharklet.position.set(s * 17.5, 0.25, 3.2);
      exteriorGroup.add(sharklet);

      // Underwing Turbofan
      const eng = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.05, 4.2, 18), paintWhite);
      eng.rotation.x = Math.PI / 2;
      eng.position.set(s * 5.8, -1.65, -1.5);
      exteriorGroup.add(eng);

      const fan = new THREE.Group();
      fan.position.set(s * 5.8, -1.65, -3.65);
      const b1 = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.18, 0.06), darkMetal);
      const b2 = new THREE.Mesh(new THREE.BoxGeometry(0.18, 2.0, 0.06), darkMetal);
      fan.add(b1, b2);
      fanBlades.push(fan);
      exteriorGroup.add(fan);
    }

    // Tail
    const vStab = new THREE.Mesh(new THREE.BoxGeometry(0.28, 6.2, 4.2), paintBlue);
    vStab.position.set(0, 3.6, 15.2);
    vStab.rotation.x = 0.35;
    exteriorGroup.add(vStab);

    const hStab = new THREE.Mesh(new THREE.BoxGeometry(12.2, 0.22, 2.4), paintWhite);
    hStab.position.set(0, 0.65, 16.8);
    exteriorGroup.add(hStab);

    aileronL.position.set(-13.5, -0.75, 3.2);
    aileronL.add(new THREE.Mesh(new THREE.BoxGeometry(4.5, 0.14, 0.7), paintBlue));
    aileronR.position.set(13.5, -0.75, 3.2);
    aileronR.add(new THREE.Mesh(new THREE.BoxGeometry(4.5, 0.14, 0.7), paintBlue));
    flapL.position.set(-6.5, -0.75, 2.8);
    flapL.add(new THREE.Mesh(new THREE.BoxGeometry(6.0, 0.14, 0.9), paintWhite));
    flapR.position.set(6.5, -0.75, 2.8);
    flapR.add(new THREE.Mesh(new THREE.BoxGeometry(6.0, 0.14, 0.9), paintWhite));
    elevator.position.set(0, 0.65, 18.2);
    elevator.add(new THREE.Mesh(new THREE.BoxGeometry(11.4, 0.14, 0.7), paintBlue));
    rudder.position.set(0, 3.6, 17.5);
    rudder.add(new THREE.Mesh(new THREE.BoxGeometry(0.22, 5.5, 1.0), paintRed));
    exteriorGroup.add(aileronL, aileronR, flapL, flapR, elevator, rudder);

    // Heavy Landing Gear
    const wGeo = new THREE.CylinderGeometry(0.55, 0.55, 0.42, 14);
    wGeo.rotateZ(Math.PI / 2);
    const nw = new THREE.Mesh(wGeo, tireMat);
    nw.position.set(0, -2.1, -11.5);
    const ns = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 1.6, 8), darkMetal);
    ns.position.set(0, -1.3, -11.5);
    gearGroup.add(nw, ns);

    for (const s of [-1, 1]) {
      const mw = new THREE.Mesh(wGeo, tireMat);
      mw.position.set(s * 3.8, -2.1, 1.2);
      const ms = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 1.8, 8), darkMetal);
      ms.position.set(s * 3.8, -1.2, 1.2);
      gearGroup.add(mw, ms);
    }
  }

  // Navigation Lights (Red Port, Green Starboard) & Tail Strobe
  const wingHalf = spec.wingspanM * 0.48;
  const navRed = new THREE.Mesh(
    new THREE.SphereGeometry(0.16, 8, 8),
    new THREE.MeshBasicMaterial({ color: 0xff2222 })
  );
  navRed.position.set(-wingHalf, 0.2, 0.5);
  const navGreen = new THREE.Mesh(
    new THREE.SphereGeometry(0.16, 8, 8),
    new THREE.MeshBasicMaterial({ color: 0x22ff44 })
  );
  navGreen.position.set(wingHalf, 0.2, 0.5);
  const strobeLight = new THREE.Mesh(
    new THREE.SphereGeometry(0.18, 8, 8),
    new THREE.MeshBasicMaterial({ color: 0xffffff })
  );
  strobeLight.position.set(0, 1.5, spec.lengthM * 0.45);
  exteriorGroup.add(navRed, navGreen, strobeLight);

  // Landing spotlight
  const landingLight = new THREE.SpotLight(0xfffbeb, 4, 450, Math.PI / 7, 0.5, 1.2);
  landingLight.position.set(0, -0.5, -spec.lengthM * 0.4);
  landingLight.target.position.set(0, -6, -80);
  exteriorGroup.add(landingLight, landingLight.target);

  // === REALISTIC 3D COCKPIT INTERIOR ===
  const co = spec.cockpitOffset;
  cockpitGroup.position.set(co.x, co.y - 0.35, co.z - 0.55);

  const dashMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.75, metalness: 0.2 });
  const bezelMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.5, metalness: 0.5 });

  // Glareshield & Main Instrument Panel
  const panel = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.42, 0.32), dashMat);
  panel.position.set(0.15, 0.05, -0.15);
  panel.rotation.x = -0.18;
  cockpitGroup.add(panel);

  const glare = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.06, 0.42), dashMat);
  glare.position.set(0.15, 0.26, -0.2);
  cockpitGroup.add(glare);

  // Windshield Frame Pillars
  const pillarGeo = new THREE.BoxGeometry(0.045, 0.65, 0.045);
  for (const px of [-0.45, 0.15, 0.75]) {
    const p = new THREE.Mesh(pillarGeo, dashMat);
    p.position.set(px, 0.52, -0.25);
    p.rotation.x = 0.42;
    cockpitGroup.add(p);
  }

  // Animated Yoke / Control Column
  const yoke = new THREE.Group();
  yoke.position.set(0, 0.02, 0.12);
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.28, 8), bezelMat);
  shaft.rotation.x = Math.PI / 2;
  const bar = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.035, 0.035), dashMat);
  bar.position.set(0, 0, 0.14);
  const gripL = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.14, 0.035), dashMat);
  gripL.position.set(-0.14, 0.05, 0.14);
  const gripR = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.14, 0.035), dashMat);
  gripR.position.set(0.14, 0.05, 0.14);
  yoke.add(shaft, bar, gripL, gripR);
  cockpitGroup.add(yoke);

  // Throttle Quadrant & Animated Lever
  const ped = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.25, 0.35), bezelMat);
  ped.position.set(0.28, -0.1, 0.02);
  cockpitGroup.add(ped);

  const throttleLever = new THREE.Group();
  throttleLever.position.set(0.26, 0.02, 0.05);
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.14, 6), bezelMat);
  stem.position.y = 0.07;
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.028, 8, 8), paintRed);
  knob.position.y = 0.14;
  throttleLever.add(stem, knob);
  cockpitGroup.add(throttleLever);

  // Glowing cockpit MFD / PFD screens on the 3D panel
  const screenMat = new THREE.MeshBasicMaterial({ color: 0x0f172a });
  const screenBorder = new THREE.MeshBasicMaterial({ color: 0x0284c7 });
  for (const sx of [-0.08, 0.38]) {
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.32, 0.22), screenMat);
    scr.position.set(sx, 0.07, 0.015);
    scr.rotation.x = -0.18;
    const brd = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.24), screenBorder);
    brd.position.set(sx, 0.07, 0.012);
    brd.rotation.x = -0.18;
    cockpitGroup.add(brd, scr);
  }

  let strobeTimer = 0;

  return {
    root,
    exteriorGroup,
    cockpitGroup,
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
    updateVisuals: ({ dt, rpmPct, pitch, roll, yaw, flapsDeg, gearDown, throttle, cockpitView }) => {
      // Spin prop / fans
      const spinSpeed = (rpmPct / 100) * 55 * dt;
      if (propeller) {
        propeller.rotation.z += spinSpeed;
      }
      for (const f of fanBlades) {
        f.rotation.z += spinSpeed * 1.4;
      }

      // Control surface deflections
      aileronL.rotation.x = roll * 0.42;
      aileronR.rotation.x = -roll * 0.42;
      elevator.rotation.x = -pitch * 0.45;
      rudder.rotation.y = yaw * 0.42;
      const flapRad = (flapsDeg * Math.PI) / 180;
      flapL.rotation.x = flapRad;
      flapR.rotation.x = flapRad;

      // Retractable gear animation (simple smooth scale/visibility)
      gearGroup.visible = gearDown;
      landingLight.intensity = gearDown ? 3.5 : 0;

      // Cockpit yoke & throttle animations
      yoke.rotation.z = -roll * 0.65;
      yoke.position.z = 0.12 + pitch * 0.08;
      throttleLever.rotation.x = -0.4 + throttle * 0.85;

      // Hide exterior fuselage nose/parts that clip cockpit camera if needed, keep wings visible!
      cockpitGroup.visible = cockpitView;

      // Strobe blink
      strobeTimer += dt;
      strobeLight.visible = (strobeTimer % 1.4) < 0.12;
    },
  };
}
