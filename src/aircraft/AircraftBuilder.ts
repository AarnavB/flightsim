import * as THREE from 'three';
import { AircraftSpec } from '../types/sim';

export interface AircraftInstrumentData {
  iasKts: number;
  tasKts: number;
  groundSpeedKts: number;
  altitudeFt: number;
  aglFt: number;
  verticalSpeedFpm: number;
  longitudinalAccelerationMps2: number;
  windSpeedKts: number;
  headingDeg: number;
  pitchDeg: number;
  rollDeg: number;
  yawRateDegSec: number;
  slipDeg: number;
  aoaDeg: number;
  rpmPct: number;
  fuelPct: number;
  gForce: number;
  throttlePct: number;
  batteryOn: boolean;
  engineOn: boolean;
  gearDown: boolean;
  parkingBrake: boolean;
  spoilers: boolean;
  flapsIndex: number;
  onGround: boolean;
  stallWarning: boolean;
  overspeedWarning: boolean;
}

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
  wheelMeshes: THREE.Mesh[];
  yoke: THREE.Object3D;
  throttleLever: THREE.Object3D;
  strobeLight: THREE.Mesh;
  dispose: () => void;
  landingLight: THREE.SpotLight;
  updateVisuals: (params: {
    dt: number;
    rpmPct: number;
    elevator: number;
    aileron: number;
    rudder: number;
    flapsDeg: number;
    gearDown: boolean;
    throttle: number;
    cockpitView: boolean;
    wheelAngularVelocitiesRadSec: number[];
    instruments: AircraftInstrumentData;
  }) => void;
}


type CockpitDisplay = {
  context: CanvasRenderingContext2D;
  texture: THREE.CanvasTexture;
};

function createCockpitDisplay(
  cockpitGroup: THREE.Group,
  x: number,
  bezelMat: THREE.Material
): CockpitDisplay {
  const bezel = new THREE.Mesh(
    new THREE.PlaneGeometry(0.455, 0.292),
    bezelMat
  );
  bezel.position.set(x, 0.07, 0.014);
  bezel.rotation.x = -0.18;
  cockpitGroup.add(bezel);

  const canvas = document.createElement('canvas');
  canvas.width = 768;
  canvas.height = 512;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Unable to create cockpit instrument canvas');

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  const face = new THREE.Mesh(
    new THREE.PlaneGeometry(0.438, 0.275),
    new THREE.MeshBasicMaterial({ map: texture, toneMapped: false })
  );
  face.position.set(x, 0.07, 0.018);
  face.rotation.x = -0.18;
  cockpitGroup.add(face);
  return { context, texture };
}

function drawPanelHeader(ctx: CanvasRenderingContext2D, title: string): void {
  ctx.fillStyle = '#07111d';
  ctx.fillRect(0, 0, 768, 512);
  ctx.fillStyle = '#0e2235';
  ctx.fillRect(0, 0, 768, 42);
  ctx.fillStyle = '#93c5fd';
  ctx.font = '600 19px "JetBrains Mono", monospace';
  ctx.fillText(title, 22, 27);
  ctx.fillStyle = '#38bdf8';
  ctx.fillRect(0, 40, 768, 2);
}

function drawText(
  ctx: CanvasRenderingContext2D,
  value: string,
  x: number,
  y: number,
  size = 22,
  color = '#e2e8f0',
  align: CanvasTextAlign = 'left'
): void {
  ctx.fillStyle = color;
  ctx.font = '600 ' + size + 'px "JetBrains Mono", monospace';
  ctx.textAlign = align;
  ctx.fillText(value, x, y);
  ctx.textAlign = 'left';
}

function drawDial(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  label: string,
  value: number,
  min: number,
  max: number,
  unit: string,
  decimals = 0,
  fullCircle = false
): void {
  const start = fullCircle ? -Math.PI / 2 : Math.PI * 0.75;
  const sweep = fullCircle ? Math.PI * 2 : Math.PI * 1.5;
  const ratio = Math.max(0, Math.min(1, (value - min) / Math.max(0.001, max - min)));
  ctx.save();
  ctx.fillStyle = '#0b1521';
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = 7;
  ctx.strokeStyle = '#334155';
  ctx.stroke();
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#38bdf8';
  ctx.beginPath();
  ctx.arc(cx, cy, radius - 8, start, start + sweep);
  ctx.stroke();

  for (let i = 0; i <= 10; i++) {
    const angle = start + (i / 10) * sweep;
    const inner = radius - (i % 2 === 0 ? 19 : 14);
    const outer = radius - 7;
    ctx.strokeStyle = i % 5 === 0 ? '#e2e8f0' : '#64748b';
    ctx.lineWidth = i % 5 === 0 ? 2.5 : 1.5;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(angle) * inner, cy + Math.sin(angle) * inner);
    ctx.lineTo(cx + Math.cos(angle) * outer, cy + Math.sin(angle) * outer);
    ctx.stroke();
  }

  const needle = start + ratio * sweep;
  ctx.strokeStyle = '#fb7185';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx + Math.cos(needle) * (radius - 23), cy + Math.sin(needle) * (radius - 23));
  ctx.stroke();
  ctx.fillStyle = '#f8fafc';
  ctx.beginPath();
  ctx.arc(cx, cy, 6, 0, Math.PI * 2);
  ctx.fill();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#7dd3fc';
  ctx.font = '600 18px "JetBrains Mono", monospace';
  ctx.fillText(label, cx, cy - radius + 29);
  ctx.fillStyle = '#f8fafc';
  ctx.font = '700 22px "JetBrains Mono", monospace';
  ctx.fillText(value.toFixed(decimals), cx, cy + 14);
  ctx.fillStyle = '#94a3b8';
  ctx.font = '13px "JetBrains Mono", monospace';
  ctx.fillText(unit, cx, cy + 34);
  ctx.textAlign = 'left';
  ctx.restore();
}

function drawAttitudeDial(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  pitchDeg: number,
  rollDeg: number
): void {
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius - 4, 0, Math.PI * 2);
  ctx.clip();
  ctx.fillStyle = '#0ea5e9';
  ctx.fillRect(cx - radius, cy - radius, radius * 2, radius);
  ctx.fillStyle = '#92400e';
  ctx.fillRect(cx - radius, cy, radius * 2, radius);
  ctx.translate(cx, cy + Math.max(-34, Math.min(34, pitchDeg * 2.4)));
  ctx.rotate((-rollDeg * Math.PI) / 180);
  ctx.fillStyle = '#38bdf8';
  ctx.fillRect(-radius * 2, -radius * 2, radius * 4, radius * 2);
  ctx.fillStyle = '#a16207';
  ctx.fillRect(-radius * 2, 0, radius * 4, radius * 2);
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-radius * 1.3, 0);
  ctx.lineTo(radius * 1.3, 0);
  ctx.stroke();
  ctx.restore();

  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(cx, cy, radius - 4, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = '#fbbf24';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(cx - 30, cy);
  ctx.lineTo(cx - 9, cy);
  ctx.moveTo(cx + 9, cy);
  ctx.lineTo(cx + 30, cy);
  ctx.stroke();
}

function drawSixPack(ctx: CanvasRenderingContext2D, d: AircraftInstrumentData): void {
  drawPanelHeader(ctx, 'CESSNA 172 · PRIMARY FLIGHT INSTRUMENTS');
  drawDial(ctx, 132, 155, 91, 'IAS', d.iasKts, 0, 200, 'KTS');
  drawAttitudeDial(ctx, 384, 155, 82, d.pitchDeg, d.rollDeg);
  drawText(ctx, 'ATT', 384, 266, 17, '#7dd3fc', 'center');
  drawDial(ctx, 636, 155, 91, 'ALT', Math.max(0, d.altitudeFt % 10000), 0, 10000, 'FT');
  drawDial(ctx, 132, 400, 91, 'VSI', d.verticalSpeedFpm, -3000, 3000, 'FT/MIN');
  drawDial(ctx, 384, 400, 91, 'HDG', d.headingDeg, 0, 360, 'DEG', 0, true);
  drawDial(ctx, 636, 400, 91, 'POWER', d.rpmPct, 0, 100, '%');
}

function drawJetPrimary(ctx: CanvasRenderingContext2D, d: AircraftInstrumentData): void {
  drawPanelHeader(ctx, 'PRIMARY FLIGHT DISPLAY');
  ctx.fillStyle = '#020a12';
  ctx.fillRect(20, 64, 728, 400);
  drawAttitudeDial(ctx, 388, 260, 136, d.pitchDeg, d.rollDeg);

  ctx.fillStyle = '#0f2534';
  ctx.fillRect(38, 106, 112, 280);
  ctx.fillRect(618, 106, 112, 280);
  drawText(ctx, 'IAS', 94, 91, 17, '#7dd3fc', 'center');
  drawText(ctx, Math.round(d.iasKts).toString(), 94, 248, 37, '#f8fafc', 'center');
  drawText(ctx, 'KTS', 94, 275, 16, '#94a3b8', 'center');
  drawText(ctx, 'ALT', 674, 91, 17, '#7dd3fc', 'center');
  drawText(ctx, Math.round(d.altitudeFt).toLocaleString(), 674, 248, 32, '#f8fafc', 'center');
  drawText(ctx, 'FT', 674, 275, 16, '#94a3b8', 'center');
  drawText(ctx, 'V/S ' + Math.round(d.verticalSpeedFpm).toString() + ' FPM', 384, 431, 20, '#7dd3fc', 'center');
  drawText(ctx, 'HDG ' + Math.round(d.headingDeg).toString().padStart(3, '0') + '°', 384, 458, 18, '#fbbf24', 'center');
}

function drawSystems(ctx: CanvasRenderingContext2D, d: AircraftInstrumentData): void {
  drawPanelHeader(ctx, 'ENGINE / AIRCRAFT SYSTEMS');
  const cells = [
    ['ENGINE', d.engineOn ? 'RUNNING' : 'OFF', d.engineOn ? '#4ade80' : '#f87171'],
    ['BATTERY', d.batteryOn ? 'ON' : 'OFF', d.batteryOn ? '#4ade80' : '#f87171'],
    ['POWER', Math.round(d.rpmPct) + '%', '#7dd3fc'],
    ['FUEL', Math.round(d.fuelPct) + '%', '#7dd3fc'],
    ['THROTTLE', Math.round(d.throttlePct) + '%', '#7dd3fc'],
    ['GROUND SPEED', Math.round(d.groundSpeedKts) + ' KTS', '#7dd3fc'],
    ['LONGITUDINAL ACCEL', d.longitudinalAccelerationMps2.toFixed(1) + ' M/S²', '#7dd3fc'],
    ['WIND', d.windSpeedKts.toFixed(1) + ' KTS', '#7dd3fc'],
    ['GEAR', d.gearDown ? 'DOWN' : 'UP', d.gearDown ? '#4ade80' : '#fbbf24'],
    ['FLAPS', (d.flapsIndex * 10) + '°', '#7dd3fc'],
    ['PARK BRAKE', d.parkingBrake ? 'SET' : 'RELEASED', d.parkingBrake ? '#fbbf24' : '#4ade80'],
    ['SLIP', d.slipDeg.toFixed(1) + '°', '#e2e8f0'],
    ['ANGLE OF ATTACK', d.aoaDeg.toFixed(1) + '°', '#e2e8f0'],
    ['LOAD FACTOR', d.gForce.toFixed(2) + ' G', '#e2e8f0'],
  ];
  const colW = 344;
  cells.forEach(([label, value, color], i) => {
    const col = i % 2;
    const row = Math.floor(i / 2);
    const x = 30 + col * 354;
    const y = 82 + row * 54;
    ctx.fillStyle = '#0b1a29';
    ctx.fillRect(x, y, colW, 46);
    drawText(ctx, label, x + 14, y + 18, 13, '#94a3b8');
    drawText(ctx, value, x + colW - 14, y + 31, 17, color, 'right');
  });

  const warning = d.stallWarning ? 'STALL WARNING' : d.overspeedWarning ? 'OVERSPEED' : d.onGround ? 'GROUND' : 'AIRBORNE';
  const warningColor = d.stallWarning || d.overspeedWarning ? '#fb7185' : '#4ade80';
  ctx.fillStyle = '#07111d';
  ctx.fillRect(30, 472, 708, 27);
  drawText(ctx, warning, 384, 492, 16, warningColor, 'center');
}

export function buildAircraftModel(spec: AircraftSpec): AircraftModelHandle {
  const root = new THREE.Group();
  const exteriorGroup = new THREE.Group();
  const cockpitGroup = new THREE.Group();
  root.add(exteriorGroup);
  root.add(cockpitGroup);

  const fanBlades: THREE.Group[] = [];
  const wheelMeshes: THREE.Mesh[] = [];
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
    wheelMeshes.push(noseWheel);

    for (const s of [-1, 1]) {
      const mw = new THREE.Mesh(wheelGeo, tireMat);
      mw.position.set(s * 1.15, -1.0, 0.2);
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.95, 0.12), paintWhite);
      leg.position.set(s * 0.85, -0.58, 0.2);
      leg.rotation.z = s * 0.45;
      gearGroup.add(mw, leg);
      wheelMeshes.push(mw);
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
    wheelMeshes.push(nw);
    for (const s of [-1, 1]) {
      const mw = new THREE.Mesh(wGeo, tireMat);
      mw.position.set(s * 1.5, -1.25, 0.8);
      const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 1.1, 8), darkMetal);
      strut.position.set(s * 1.5, -0.7, 0.8);
      gearGroup.add(mw, strut);
      wheelMeshes.push(mw);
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
    wheelMeshes.push(nw);

    for (const s of [-1, 1]) {
      const mw = new THREE.Mesh(wGeo, tireMat);
      mw.position.set(s * 3.8, -2.1, 1.2);
      const ms = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 1.8, 8), darkMetal);
      ms.position.set(s * 3.8, -1.2, 1.2);
      gearGroup.add(mw, ms);
      wheelMeshes.push(mw);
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
  const instrumentDisplays = [
    createCockpitDisplay(cockpitGroup, -0.08, bezelMat),
    createCockpitDisplay(cockpitGroup, 0.38, bezelMat),
  ];
  const instrumentTextures = instrumentDisplays.map((display) => display.texture);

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
    wheelMeshes,
    yoke,
    throttleLever,
    strobeLight,
    landingLight,
    dispose: () => {
      instrumentTextures.forEach((texture) => texture.dispose());
    },
    updateVisuals: ({ dt, rpmPct, elevator: elevatorInput, aileron, rudder: rudderInput, flapsDeg, gearDown, throttle, cockpitView, instruments, wheelAngularVelocitiesRadSec }) => {
      // Spin prop / fans
      const spinSpeed = (rpmPct / 100) * 55 * dt;
      if (propeller) {
        propeller.rotation.z += spinSpeed;
      }
      for (const f of fanBlades) {
        f.rotation.z += spinSpeed * 1.4;
      }

      // Control surface deflections
      aileronL.rotation.x = aileron * 0.42;
      aileronR.rotation.x = -aileron * 0.42;
      elevator.rotation.x = -elevatorInput * 0.45;
      rudder.rotation.y = rudderInput * 0.42;
      const flapRad = (flapsDeg * Math.PI) / 180;
      flapL.rotation.x = flapRad;
      flapR.rotation.x = flapRad;

      // Retractable gear animation (simple smooth scale/visibility)
      gearGroup.visible = gearDown;
      for (let i = 0; i < wheelMeshes.length; i++) {
        wheelMeshes[i].rotation.x -= (wheelAngularVelocitiesRadSec[i] ?? 0) * dt;
      }
      landingLight.intensity = gearDown ? 3.5 : 0;

      // Cockpit yoke & throttle animations
      yoke.rotation.z = -aileron * 0.65;
      yoke.position.z = 0.12 + elevatorInput * 0.08;
      throttleLever.rotation.x = -0.4 + throttle * 0.85;

      // Instruments are drawn from the same per-frame values used by the simulator HUD.
      const primaryCtx = instrumentDisplays[0].context;
      if (spec.id === 'cessna172') {
        drawSixPack(primaryCtx, instruments);
      } else {
        drawJetPrimary(primaryCtx, instruments);
      }
      instrumentDisplays[0].texture.needsUpdate = true;
      drawSystems(instrumentDisplays[1].context, instruments);
      instrumentDisplays[1].texture.needsUpdate = true;

      // Hide exterior fuselage nose/parts that clip cockpit camera if needed, keep wings visible!
      cockpitGroup.visible = cockpitView;

      // Strobe blink
      strobeTimer += dt;
      strobeLight.visible = (strobeTimer % 1.4) < 0.12;
    },
  };
}
