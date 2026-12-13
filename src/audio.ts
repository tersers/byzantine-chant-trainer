/**
 * Harmonic amplitudes for the reference voice, fundamental first. A chanter's Ni often sits
 * around 90 to 130 Hz, below what laptop and phone speakers can play, so a plain sine or
 * triangle there is close to silent. Strong upper harmonics let the ear hear the pitch
 * anyway (the "missing fundamental"), like a reed organ.
 */
const HARMONICS = [1, 0.85, 0.65, 0.5, 0.38, 0.28, 0.2, 0.14, 0.1, 0.07];

/** Peak level of a "give me the note" tone, after the voice is normalised to a peak of 1. */
const TONE_LEVEL = 0.6;
/** Level of the ison drone, kept below the tones so it supports rather than covers. */
const DRONE_LEVEL = 0.14;

/** Reference tones: a short "give me the note" tone and an optional ison drone on Ni. */
export class ReferenceAudio {
  private drone: { oscs: OscillatorNode[]; gain: GainNode } | null = null;
  private droneHz: number | null = null;
  private readonly voice: PeriodicWave;
  /** Everything goes through a limiter so a tone over the drone can't clip. */
  private readonly out: AudioNode;

  constructor(private ctx: AudioContext) {
    const real = new Float32Array(HARMONICS.length + 1);
    const imag = new Float32Array(HARMONICS.length + 1);
    HARMONICS.forEach((a, i) => (imag[i + 1] = a));
    this.voice = ctx.createPeriodicWave(real, imag);
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -6;
    limiter.knee.value = 6;
    limiter.ratio.value = 12;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.2;
    limiter.connect(ctx.destination);
    this.out = limiter;
  }

  /**
   * Play a tone at `hz`. Returns how long scoring should stay paused (tone plus a
   * 200 ms tail), because the microphone hears the speakers when echo cancellation is off.
   */
  playTone(hz: number, seconds = 0.9): number {
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    const t = this.ctx.currentTime;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(TONE_LEVEL, t + 0.02);
    gain.gain.setValueAtTime(TONE_LEVEL, t + seconds - 0.05);
    gain.gain.linearRampToValueAtTime(0, t + seconds);
    gain.connect(this.out);
    const osc = this.ctx.createOscillator();
    osc.setPeriodicWave(this.voice);
    osc.frequency.value = hz;
    osc.connect(gain);
    osc.start(t);
    osc.stop(t + seconds + 0.05);
    return seconds * 1000 + 200;
  }

  get droneOn(): boolean {
    return this.drone !== null;
  }

  /** Start a quiet, warm drone on Ni, like the isokratema held under a melody. */
  startDrone(hz: number): void {
    this.stopDrone();
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    // Soften the top harmonics for a warmer drone, but keep enough for small speakers.
    const lowpass = this.ctx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.value = Math.max(1200, hz * 8);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0, this.ctx.currentTime);
    gain.gain.linearRampToValueAtTime(DRONE_LEVEL, this.ctx.currentTime + 0.4);
    lowpass.connect(gain).connect(this.out);
    // Two voices a hair apart give the drone a slow, gentle beating instead of a buzz.
    const oscs = [0, 1.5].map((detune) => {
      const osc = this.ctx.createOscillator();
      osc.setPeriodicWave(this.voice);
      osc.frequency.value = hz;
      osc.detune.value = detune;
      osc.connect(lowpass);
      osc.start();
      return osc;
    });
    this.drone = { oscs, gain };
    this.droneHz = hz;
  }

  stopDrone(): void {
    if (!this.drone) return;
    const { oscs, gain } = this.drone;
    gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.08);
    oscs.forEach((o) => o.stop(this.ctx.currentTime + 0.5));
    this.drone = null;
  }

  /** Temporarily silence the drone (tab hidden) and bring it back later. */
  muteDrone(muted: boolean): void {
    if (muted) this.stopDrone();
    else if (this.droneHz !== null && !this.drone) this.startDrone(this.droneHz);
  }

  forgetDrone(): void {
    this.stopDrone();
    this.droneHz = null;
  }
}
