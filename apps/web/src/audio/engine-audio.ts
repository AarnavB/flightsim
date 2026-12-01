import type { EngineState } from "../simulation/aircraft-systems";

/**
 * Small, original Web Audio engine synthesizer for the fictional test simulator.
 * The AudioContext is created only from a user gesture; no external sound files
 * or network requests are required.
 */
export class EngineAudio {
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;
  private starterGain: GainNode | null = null;
  private fundamental: OscillatorNode | null = null;
  private harmonic: OscillatorNode | null = null;
  private starter: OscillatorNode | null = null;
  private disposed = false;

  unlock(): void {
    if (this.disposed || typeof window === "undefined") return;
    if (!this.context) this.createGraph();
    if (this.context?.state === "suspended") void this.context.resume();
  }

  private createGraph(): void {
    const context = new AudioContext();
    const master = context.createGain();
    master.gain.value = 0.34;

    const compressor = context.createDynamicsCompressor();
    compressor.threshold.value = -22;
    compressor.knee.value = 16;
    compressor.ratio.value = 5;
    compressor.attack.value = 0.012;
    compressor.release.value = 0.22;

    const filter = context.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 720;
    filter.Q.value = 0.65;
    const engineGain = context.createGain();
    engineGain.gain.value = 0;

    const fundamental = context.createOscillator();
    fundamental.type = "sawtooth";
    fundamental.frequency.value = 24;
    const harmonic = context.createOscillator();
    harmonic.type = "triangle";
    harmonic.frequency.value = 48;
    const harmonicGain = context.createGain();
    harmonicGain.gain.value = 0.28;

    fundamental.connect(filter);
    harmonic.connect(harmonicGain);
    harmonicGain.connect(filter);
    filter.connect(engineGain);
    engineGain.connect(master);

    const starter = context.createOscillator();
    starter.type = "square";
    starter.frequency.value = 38;
    const starterFilter = context.createBiquadFilter();
    starterFilter.type = "lowpass";
    starterFilter.frequency.value = 300;
    const starterGain = context.createGain();
    starterGain.gain.value = 0;
    starter.connect(starterFilter);
    starterFilter.connect(starterGain);
    starterGain.connect(master);

    master.connect(compressor);
    compressor.connect(context.destination);
    fundamental.start();
    harmonic.start();
    starter.start();

    this.context = context;
    this.master = master;
    this.engineFilter = filter;
    this.engineGain = engineGain;
    this.starterGain = starterGain;
    this.fundamental = fundamental;
    this.harmonic = harmonic;
    this.starter = starter;
  }

  update(state: EngineState, rpm: number, throttle: number, airspeedKts = 0): void {
    const context = this.context;
    if (!context || !this.engineGain || !this.engineFilter || !this.fundamental ||
        !this.harmonic || !this.starter || !this.starterGain) return;

    const now = context.currentTime;
    const safeRpm = Math.max(0, Number.isFinite(rpm) ? rpm : 0);
    const safeThrottle = Math.max(0, Math.min(1, Number.isFinite(throttle) ? throttle : 0));
    // A four-cylinder four-stroke approximation has two firing events per crank
    // revolution. Pitch follows RPM; this is a synthesized ambience, not a sample.
    const firingFrequency = Math.max(18, safeRpm / 30);
    this.fundamental.frequency.setTargetAtTime(firingFrequency, now, 0.08);
    this.harmonic.frequency.setTargetAtTime(firingFrequency * 2, now, 0.08);
    this.starter.frequency.setTargetAtTime(Math.max(32, safeRpm * 0.12 + 24), now, 0.08);
    this.engineFilter.frequency.setTargetAtTime(620 + safeThrottle * 680, now, 0.12);

    const engineLevel = state === "running" ? 0.05 + safeThrottle * 0.055 :
      state === "starting" || state === "unstable" ? 0.024 : 0;
    const starterLevel = state === "starting" ? 0.045 : 0;
    const windAndPropLevel = Math.min(0.012, Math.max(0, airspeedKts) / 250 * 0.012);
    this.engineGain.gain.setTargetAtTime(engineLevel + windAndPropLevel, now, 0.16);
    this.starterGain.gain.setTargetAtTime(starterLevel, now, 0.08);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    const context = this.context;
    this.fundamental?.stop();
    this.harmonic?.stop();
    this.starter?.stop();
    this.fundamental?.disconnect();
    this.harmonic?.disconnect();
    this.starter?.disconnect();
    this.master?.disconnect();
    if (context && context.state !== "closed") void context.close();
    this.context = null;
  }
}
