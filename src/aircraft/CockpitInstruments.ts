import * as THREE from 'three';
import { AIRPORTS } from '../data/airports';
import { NavWaypoint, TelemetryState } from '../types/sim';

export class CockpitInstruments {
  public pfdCanvas: HTMLCanvasElement;
  public mfdCanvas: HTMLCanvasElement;
  public pfdTexture: THREE.CanvasTexture;
  public mfdTexture: THREE.CanvasTexture;

  private pfdCtx: CanvasRenderingContext2D;
  private mfdCtx: CanvasRenderingContext2D;
  private frameSkip = 0;

  constructor() {
    this.pfdCanvas = document.createElement('canvas');
    this.pfdCanvas.width = 768;
    this.pfdCanvas.height = 512;
    this.pfdCtx = this.pfdCanvas.getContext('2d')!;
    this.pfdTexture = new THREE.CanvasTexture(this.pfdCanvas);
    this.pfdTexture.colorSpace = THREE.SRGBColorSpace;
    this.pfdTexture.minFilter = THREE.LinearFilter;

    this.mfdCanvas = document.createElement('canvas');
    this.mfdCanvas.width = 768;
    this.mfdCanvas.height = 512;
    this.mfdCtx = this.mfdCanvas.getContext('2d')!;
    this.mfdTexture = new THREE.CanvasTexture(this.mfdCanvas);
    this.mfdTexture.colorSpace = THREE.SRGBColorSpace;
    this.mfdTexture.minFilter = THREE.LinearFilter;
  }

  public update(t: TelemetryState, waypoints: NavWaypoint[]): void {
    // Update at ~30fps for crisp smoothness with low CPU cost
    this.frameSkip = (this.frameSkip + 1) % 2;
    if (this.frameSkip !== 0) return;

    this.drawPfd(t);
    this.drawMfd(t, waypoints);
    this.pfdTexture.needsUpdate = true;
    this.mfdTexture.needsUpdate = true;
  }

  private drawPfd(t: TelemetryState): void {
    const ctx = this.pfdCtx;
    const w = this.pfdCanvas.width;
    const h = this.pfdCanvas.height;

    ctx.clearRect(0, 0, w, h);

    if (!t.controls.batteryOn) {
      ctx.fillStyle = '#05080f';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#334155';
      ctx.font = 'bold 22px JetBrains Mono, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('AVIONICS OFF — PRESS [B]', w / 2, h / 2);
      return;
    }

    // 1. Artificial Horizon Background
    ctx.save();
    ctx.translate(w / 2, h * 0.44);
    ctx.rotate((-t.rollDeg * Math.PI) / 180);
    const pitchPx = Math.max(-160, Math.min(160, t.pitchDeg * 5.2));
    ctx.translate(0, pitchPx);

    // Sky
    const skyGrad = ctx.createLinearGradient(0, -500, 0, 0);
    skyGrad.addColorStop(0, '#0c4a6e');
    skyGrad.addColorStop(1, '#0284c7');
    ctx.fillStyle = skyGrad;
    ctx.fillRect(-600, -600, 1200, 600);

    // Ground
    const gndGrad = ctx.createLinearGradient(0, 0, 0, 500);
    gndGrad.addColorStop(0, '#78350f');
    gndGrad.addColorStop(1, '#451a03');
    ctx.fillStyle = gndGrad;
    ctx.fillRect(-600, 0, 1200, 600);

    // Horizon line
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-600, 0);
    ctx.lineTo(600, 0);
    ctx.stroke();

    // Pitch ladder
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 16px JetBrains Mono, monospace';
    ctx.textAlign = 'center';
    for (const deg of [-20, -10, 10, 20]) {
      const y = -deg * 5.2;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-70, y);
      ctx.lineTo(-22, y);
      ctx.moveTo(22, y);
      ctx.lineTo(70, y);
      ctx.stroke();
      ctx.fillText(`${Math.abs(deg)}`, -92, y + 5);
      ctx.fillText(`${Math.abs(deg)}`, 92, y + 5);
    }
    ctx.restore();

    // Fixed Aircraft Boresight
    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(w / 2 - 58, h * 0.44);
    ctx.lineTo(w / 2 - 18, h * 0.44);
    ctx.lineTo(w / 2 - 10, h * 0.44 + 10);
    ctx.moveTo(w / 2 + 58, h * 0.44);
    ctx.lineTo(w / 2 + 18, h * 0.44);
    ctx.lineTo(w / 2 + 10, h * 0.44 + 10);
    ctx.stroke();
    ctx.fillStyle = '#facc15';
    ctx.beginPath();
    ctx.arc(w / 2, h * 0.44, 4, 0, Math.PI * 2);
    ctx.fill();

    // Top Navigation Bar
    ctx.fillStyle = 'rgba(9, 14, 26, 0.88)';
    ctx.fillRect(0, 0, w, 46);
    ctx.fillStyle = '#e879f9';
    ctx.font = 'bold 18px JetBrains Mono, monospace';
    ctx.textAlign = 'left';
    ctx.fillText(`WPT ${t.activeWaypointName}`, 18, 29);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#38bdf8';
    ctx.fillText(
      `DIS ${t.distToWaypointNm.toFixed(1)} NM   BRG ${Math.round(t.bearingToWaypointDeg).toString().padStart(3, '0')}°`,
      w - 18,
      29
    );

    // Left Airspeed Tape
    ctx.fillStyle = 'rgba(9, 14, 26, 0.82)';
    ctx.fillRect(14, 66, 128, 300);
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.4)';
    ctx.lineWidth = 2;
    ctx.strokeRect(14, 66, 128, 300);

    ctx.fillStyle = '#94a3b8';
    ctx.font = 'bold 14px JetBrains Mono, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('IAS (KTS)', 78, 88);

    ctx.fillStyle = '#22ff88';
    ctx.font = 'bold 40px JetBrains Mono, monospace';
    ctx.fillText(`${Math.round(t.iasKts)}`, 78, 224);

    ctx.fillStyle = '#cbd5e1';
    ctx.font = '15px JetBrains Mono, monospace';
    ctx.fillText(`GS ${Math.round(t.groundSpeedKts)}`, 78, 318);
    ctx.fillText(`AOA ${t.aoaDeg.toFixed(1)}°`, 78, 344);

    // Right Altitude & VSI Tape
    ctx.fillStyle = 'rgba(9, 14, 26, 0.82)';
    ctx.fillRect(w - 156, 66, 142, 300);
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.4)';
    ctx.strokeRect(w - 156, 66, 142, 300);

    ctx.fillStyle = '#94a3b8';
    ctx.font = 'bold 14px JetBrains Mono, monospace';
    ctx.fillText('ALT (FT)', w - 85, 88);

    ctx.fillStyle = '#22ff88';
    ctx.font = 'bold 34px JetBrains Mono, monospace';
    ctx.fillText(`${Math.round(t.altitudeFt)}`, w - 85, 222);

    ctx.fillStyle = '#fbbf24';
    ctx.font = '15px JetBrains Mono, monospace';
    ctx.fillText(`AGL ${Math.round(t.aglFt)}`, w - 85, 318);

    ctx.fillStyle = t.verticalSpeedFpm < -1000 ? '#ef4444' : '#38bdf8';
    ctx.fillText(
      `VS ${t.verticalSpeedFpm >= 0 ? '+' : ''}${Math.round(t.verticalSpeedFpm)}`,
      w - 85,
      344
    );

    // Bottom HSI / Heading Bar
    ctx.fillStyle = 'rgba(9, 14, 26, 0.92)';
    ctx.fillRect(0, h - 104, w, 104);
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
    ctx.beginPath();
    ctx.moveTo(0, h - 104);
    ctx.lineTo(w, h - 104);
    ctx.stroke();

    ctx.fillStyle = '#22ff88';
    ctx.font = 'bold 28px JetBrains Mono, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`HDG ${Math.round(t.headingDeg).toString().padStart(3, '0')}°`, w / 2, h - 60);

    ctx.fillStyle = '#94a3b8';
    ctx.font = '16px JetBrains Mono, monospace';
    ctx.fillText(
      `TRK ${Math.round(t.trackDeg).toString().padStart(3, '0')}°   PIT ${t.pitchDeg.toFixed(1)}°   ROL ${t.rollDeg.toFixed(1)}°`,
      w / 2,
      h - 24
    );

    // Warnings
    if (t.stallWarning) {
      ctx.fillStyle = '#dc2626';
      ctx.fillRect(w / 2 - 80, 58, 160, 34);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 20px JetBrains Mono, monospace';
      ctx.fillText('STALL', w / 2, 82);
    } else if (t.terrainWarning) {
      ctx.fillStyle = '#dc2626';
      ctx.fillRect(w / 2 - 110, 58, 220, 34);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 20px JetBrains Mono, monospace';
      ctx.fillText('PULL UP · GEAR', w / 2, 82);
    }
  }

  private drawMfd(t: TelemetryState, waypoints: NavWaypoint[]): void {
    const ctx = this.mfdCtx;
    const w = this.mfdCanvas.width;
    const h = this.mfdCanvas.height;

    ctx.clearRect(0, 0, w, h);

    if (!t.controls.batteryOn) {
      ctx.fillStyle = '#05080f';
      ctx.fillRect(0, 0, w, h);
      return;
    }

    ctx.fillStyle = '#070d19';
    ctx.fillRect(0, 0, w, h);

    // Left Engine & Systems Column (250px wide)
    ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
    ctx.fillRect(0, 0, 260, h);
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.25)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(260, 0);
    ctx.lineTo(260, h);
    ctx.stroke();

    ctx.fillStyle = '#38bdf8';
    ctx.font = 'bold 18px JetBrains Mono, monospace';
    ctx.textAlign = 'left';
    ctx.fillText('ENGINE / SYS', 20, 34);

    // RPM Arc Gauge
    const cx = 130;
    const cy = 128;
    const r = 64;
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 14;
    ctx.beginPath();
    ctx.arc(cx, cy, r, Math.PI * 0.8, Math.PI * 2.2);
    ctx.stroke();

    const rpmFrac = Math.max(0, Math.min(1, t.rpmPct / 100));
    ctx.strokeStyle = t.rpmPct > 92 ? '#f59e0b' : '#22ff88';
    ctx.beginPath();
    ctx.arc(cx, cy, r, Math.PI * 0.8, Math.PI * (0.8 + 1.4 * rpmFrac));
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 28px JetBrains Mono, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`${Math.round(t.rpmPct)}%`, cx, cy + 8);
    ctx.fillStyle = '#94a3b8';
    ctx.font = '14px JetBrains Mono, monospace';
    ctx.fillText('RPM / N1', cx, cy + 32);

    // Systems rows
    const rows: [string, string, string][] = [
      ['THROTTLE', `${t.throttlePct}%`, '#38bdf8'],
      ['FUEL', `${Math.round(t.fuelPct)}%`, t.fuelPct < 15 ? '#ef4444' : '#22ff88'],
      ['FLAPS', `${t.controls.flapsIndex * 10}°`, '#f8fafc'],
      ['GEAR', t.controls.gearDown ? 'DOWN' : 'UP', t.controls.gearDown ? '#22ff88' : '#94a3b8'],
      ['PRK BRK', t.controls.parkingBrake ? 'SET' : 'OFF', t.controls.parkingBrake ? '#fbbf24' : '#64748b'],
      ['ENGINE', t.controls.engineOn ? 'RUN' : 'OFF', t.controls.engineOn ? '#22ff88' : '#ef4444'],
    ];

    let ry = 248;
    ctx.font = 'bold 17px JetBrains Mono, monospace';
    for (const [lbl, val, col] of rows) {
      ctx.fillStyle = '#94a3b8';
      ctx.textAlign = 'left';
      ctx.fillText(lbl, 22, ry);
      ctx.fillStyle = col;
      ctx.textAlign = 'right';
      ctx.fillText(val, 238, ry);
      ry += 40;
    }

    // Right Moving Map Display
    const mapCx = 260 + (w - 260) / 2;
    const mapCy = h / 2;
    const scale = 0.0085;

    ctx.save();
    ctx.beginPath();
    ctx.rect(260, 0, w - 260, h);
    ctx.clip();

    // Range rings
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.16)';
    ctx.lineWidth = 1.5;
    for (const rad of [65, 130, 195]) {
      ctx.beginPath();
      ctx.arc(mapCx, mapCy, rad, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.translate(mapCx, mapCy);
    ctx.rotate((-t.headingDeg * Math.PI) / 180);

    // Route
    if (waypoints.length > 1) {
      ctx.strokeStyle = '#e879f9';
      ctx.lineWidth = 3;
      ctx.beginPath();
      waypoints.forEach((wp, idx) => {
        const px = (wp.position.x - t.position.x) * scale;
        const py = (wp.position.z - t.position.z) * scale;
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.stroke();
    }

    // Airports
    for (const ap of AIRPORTS) {
      const px = (ap.center.x - t.position.x) * scale;
      const py = (ap.center.z - t.position.z) * scale;
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.arc(px, py, 6, 0, Math.PI * 2);
      ctx.fill();

      ctx.save();
      ctx.translate(px, py);
      ctx.rotate((t.headingDeg * Math.PI) / 180);
      ctx.fillStyle = '#f8fafc';
      ctx.font = 'bold 16px JetBrains Mono, monospace';
      ctx.textAlign = 'left';
      ctx.fillText(ap.icao, 10, 5);
      ctx.restore();
    }

    ctx.restore();

    // Own aircraft triangle
    ctx.fillStyle = '#22ff88';
    ctx.beginPath();
    ctx.moveTo(mapCx, mapCy - 12);
    ctx.lineTo(mapCx - 8, mapCy + 9);
    ctx.lineTo(mapCx + 8, mapCy + 9);
    ctx.closePath();
    ctx.fill();
  }
}
