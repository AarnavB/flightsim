import { AtcMessage } from '../types/sim';

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private engineOsc: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private windGain: GainNode | null = null;
  private stallOsc: OscillatorNode | null = null;
  private stallGain: GainNode | null = null;
  private muted = false;
  private initialized = false;

  public init(): void {
    if (this.initialized) return;
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();

      // Engine hum
      this.engineOsc = this.ctx.createOscillator();
      this.engineOsc.type = 'sawtooth';
      this.engineOsc.frequency.value = 55;

      const engineFilter = this.ctx.createBiquadFilter();
      engineFilter.type = 'lowpass';
      engineFilter.frequency.value = 260;

      this.engineGain = this.ctx.createGain();
      this.engineGain.gain.value = 0;

      this.engineOsc.connect(engineFilter);
      engineFilter.connect(this.engineGain);
      this.engineGain.connect(this.ctx.destination);
      this.engineOsc.start();

      // Wind rush (white noise buffer)
      const bufferSize = this.ctx.sampleRate * 2;
      const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      const noise = this.ctx.createBufferSource();
      noise.buffer = buffer;
      noise.loop = true;

      const windFilter = this.ctx.createBiquadFilter();
      windFilter.type = 'bandpass';
      windFilter.frequency.value = 420;

      this.windGain = this.ctx.createGain();
      this.windGain.gain.value = 0;

      noise.connect(windFilter);
      windFilter.connect(this.windGain);
      this.windGain.connect(this.ctx.destination);
      noise.start();

      // Stall warning horn
      this.stallOsc = this.ctx.createOscillator();
      this.stallOsc.type = 'square';
      this.stallOsc.frequency.value = 780;
      this.stallGain = this.ctx.createGain();
      this.stallGain.gain.value = 0;
      this.stallOsc.connect(this.stallGain);
      this.stallGain.connect(this.ctx.destination);
      this.stallOsc.start();

      this.initialized = true;
    } catch {
      // AudioContext blocked or unsupported
    }
  }

  public setMuted(m: boolean): void {
    this.muted = m;
    if (m && this.engineGain && this.windGain && this.stallGain && this.ctx) {
      this.engineGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05);
      this.windGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05);
      this.stallGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05);
    }
  }

  public update(rpmPct: number, iasKts: number, stallWarning: boolean): void {
    if (!this.initialized || !this.ctx || !this.engineOsc || !this.engineGain || !this.windGain || !this.stallGain) {
      return;
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    if (this.muted) return;

    const now = this.ctx.currentTime;
    const freq = 42 + (rpmPct / 100) * 115;
    const engVol = rpmPct > 1 ? 0.03 + (rpmPct / 100) * 0.075 : 0;
    this.engineOsc.frequency.setTargetAtTime(freq, now, 0.08);
    this.engineGain.gain.setTargetAtTime(engVol, now, 0.08);

    const windVol = Math.min(0.06, Math.max(0, (iasKts - 40) / 450) * 0.06);
    this.windGain.gain.setTargetAtTime(windVol, now, 0.1);

    const stallBeep = stallWarning && Math.floor(performance.now() / 220) % 2 === 0 ? 0.045 : 0;
    this.stallGain.gain.setTargetAtTime(stallBeep, now, 0.02);
  }

  public playRadioSquelch(): void {
    if (!this.initialized || !this.ctx || this.muted) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = 1150;
    gain.gain.setValueAtTime(0.035, this.ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + 0.09);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start();
    osc.stop(this.ctx.currentTime + 0.09);
  }

  public dispose(): void {
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}

export class AtcManager {
  private onMessage: (msg: AtcMessage) => void;
  private sound: SoundEngine;
  public voiceEnabled = true;

  constructor(sound: SoundEngine, onMessage: (msg: AtcMessage) => void) {
    this.sound = sound;
    this.onMessage = onMessage;
  }

  public transmit(station: string, freq: string, text: string): void {
    const now = new Date();
    const ts = now.toTimeString().slice(0, 8);
    this.onMessage({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: ts,
      station,
      freq,
      text,
    });

    this.sound.playRadioSquelch();

    if (this.voiceEnabled && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(text);
        utter.rate = 1.08;
        utter.pitch = 0.95;
        utter.volume = 0.85;
        window.speechSynthesis.speak(utter);
      } catch {
        // Ignore speech synthesis errors
      }
    }
  }
}
